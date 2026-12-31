import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response, type Router } from 'express';
import { z } from 'zod';
import type { TokenVerifierFn } from '../authMiddleware';
import type { BackendDatabase } from '../db';
import type { ObjectStorageAdapter } from '../storage/objectStorage';
import { createRateLimitMiddleware, SlidingWindowRateLimiter } from '../rateLimit';
import {
  clearSessionCookie,
  createCollabAuthMiddleware,
  createCollabSession,
  F19_RESET_TOKEN_TTL_MS,
  hashPasswordArgon2id,
  setSessionCookie,
  verifyPasswordArgon2id,
} from './collaborationAuth';
import { generateOpaqueToken, getConfiguredMaxUploadBytes, hashOpaqueToken } from './collaborationPolicies';
import { CollaborationError, CollaborationService } from './collaborationService';
import type { CollaborationEngineStatus, EvidenceCapability, TaskPriority, TaskStatus } from './collaborationTypes';
import { CollaborationPgDatabase, F19_MIGRATION_VERSION } from './pgDatabase';

export interface CollaborationRouterOptions {
  sqliteDb: BackendDatabase;
  pgDb?: CollaborationPgDatabase;
  objectStorage?: ObjectStorageAdapter;
  verifyFirebaseToken?: TokenVerifierFn;
  isDemoSandbox?: boolean;
}

const registerSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(10, 'Password must be at least 10 characters.').max(128),
  displayName: z.string().trim().min(2).max(100),
  affiliation: z.string().trim().max(160).optional(),
});

const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(128),
});

const orgCreateSchema = z.object({
  name: z.string().trim().min(2).max(140),
  orgType: z.enum([
    'RESEARCH_INSTITUTION',
    'SCHOOL',
    'UNIVERSITY',
    'LABORATORY',
    'ENVIRONMENTAL_ORG',
    'NGO',
    'INDEPENDENT_GROUP',
    'GOVERNMENT_AGENCY',
    'PARTNER',
  ]),
  description: z.string().max(1000).optional(),
  country: z.string().max(100).optional(),
  location: z.string().max(160).optional(),
  website: z.string().url().optional().or(z.literal('')).nullable(),
  contactEmail: z.string().email().optional().or(z.literal('')).nullable(),
});

const wsCreateSchema = z.object({
  organizationId: z.string().min(2).max(64),
  name: z.string().trim().min(2).max(140),
  description: z.string().max(1000).optional(),
  purpose: z.string().max(600).optional(),
  visibility: z.enum(['PRIVATE', 'ORGANIZATION', 'SHARED']).optional(),
});

const projectCreateSchema = z.object({
  workspaceId: z.string().min(2).max(64),
  name: z.string().trim().min(2).max(160),
  description: z.string().max(2000).optional(),
  objectives: z.string().max(2000).optional(),
  researchQuestions: z.array(z.string().max(300)).max(20).optional(),
  category: z.string().max(120).optional(),
  environmentalDomains: z.array(z.string().max(80)).max(15).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
  targetEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
  status: z.enum(['DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']).optional(),
});

const invitationCreateSchema = z.object({
  targetType: z.enum(['ORGANIZATION', 'WORKSPACE', 'PROJECT']),
  targetId: z.string().min(2).max(64),
  invitedEmail: z.string().email().max(160),
  assignedRole: z.string().min(2).max(40),
  message: z.string().max(500).optional(),
  expiresInDays: z.number().int().min(1).max(30).optional(),
});

const taskCreateSchema = z.object({
  projectId: z.string().min(2).max(64),
  milestoneId: z.string().max(64).optional().nullable(),
  title: z.string().trim().min(2).max(180),
  description: z.string().max(2000).optional(),
  primaryOwnerUserId: z.string().max(64).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  status: z.enum(['BACKLOG', 'TODO', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'DONE']).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
});

const milestoneCreateSchema = z.object({
  projectId: z.string().min(2).max(64),
  title: z.string().trim().min(2).max(180),
  description: z.string().max(1500).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')).nullable(),
  requiresEvidence: z.boolean().optional(),
  requiresLeadApproval: z.boolean().optional(),
});

const evidenceUploadSchema = z.object({
  projectId: z.string().min(2).max(64),
  title: z.string().trim().min(2).max(180),
  description: z.string().max(1500).optional(),
  category: z.string().max(100).optional(),
  accessLevel: z.enum(['PRIVATE', 'PROJECT', 'WORKSPACE', 'ORGANIZATION', 'SPECIFIC']).optional(),
  fileName: z.string().min(1).max(200),
  mimeType: z.string().max(120).optional().default('application/octet-stream'),
  base64Data: z.string().min(1),
  versionNotes: z.string().max(400).optional(),
});

const grantSchema = z.object({
  granteeType: z.enum(['USER', 'ORGANIZATION', 'WORKSPACE', 'PROJECT']),
  granteeId: z.string().min(2).max(160),
  capabilities: z.array(z.enum(['VIEW_META', 'VIEW', 'DOWNLOAD', 'COMMENT', 'ATTACH', 'MANAGE_SHARING'])).min(1),
  reason: z.string().max(400).optional(),
  expiresAt: z.string().optional().nullable(),
});

function handleRouteError(res: Response, err: unknown): void {
  if (err instanceof CollaborationError) {
    res.status(err.statusCode).json({ ok: false, error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '),
      },
    });
    return;
  }
  console.error('[f19-router] error:', err instanceof Error ? err.message : String(err));
  res.status(500).json({
    ok: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
  });
}

function asyncHandler(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    void fn(req, res).catch((err) => handleRouteError(res, err));
  };
}

export function createCollaborationRouter(options: CollaborationRouterOptions): Router {
  const router = express.Router();
  const pgDb =
    options.pgDb ??
    new CollaborationPgDatabase(
      options.sqliteDb.dbPath === ':memory:'
        ? { inMemory: true }
        : process.env.ECOSPHERE_DATA_DIR
          ? undefined
          : { dataDir: path.dirname(options.sqliteDb.dbPath) },
    );
  const service = new CollaborationService(pgDb, options.sqliteDb, options.objectStorage);
  const auth = createCollabAuthMiddleware({
    pgDb,
    verifyFirebaseToken: options.verifyFirebaseToken,
    isDemoSandbox: options.isDemoSandbox,
  });

  // Dedicated auth rate limiter to prevent credential stuffing / brute force
  const authLimiter = new SlidingWindowRateLimiter({
    windowMs: 60_000,
    maxRequests: 30,
    keyPrefix: 'f19-auth',
  });
  const authRateLimit = createRateLimitMiddleware(authLimiter);

  // --------------------------------------------------------------------------
  // Status & Engine Capabilities (Public, zero secrets)
  // --------------------------------------------------------------------------
  router.get(
    '/status',
    asyncHandler(async (_req, res) => {
      const health = await pgDb.checkHealth();
      const emailConfigured = Boolean(process.env.SMTP_HOST?.trim());
      const status: CollaborationEngineStatus = {
        postgresMode: pgDb.mode,
        postgresConnected: health.ok,
        postgresVersion: health.version ? health.version.split(',')[0] : null,
        openSourceAuthEnabled: true,
        passwordAlgorithm: 'argon2id',
        firebaseIdentityBridgeEnabled: true,
        emailDeliveryConfigured: emailConfigured,
        emailDeliveryNote: emailConfigured
          ? 'SMTP delivery host configured.'
          : 'No SMTP provider configured. Invitations and password resets persist in PostgreSQL with one-time tokens; emails are not dispatched.',
        malwareScanningAvailable: false,
        malwareScanningNote: 'ClamAV/antivirus scanning is not configured in this environment. Magic-byte signature checks and executable blocking are active.',
        maxUploadBytes: getConfiguredMaxUploadBytes(),
        migrationVersion: F19_MIGRATION_VERSION,
      };
      res.json({ ok: true, status, ecoSphereModules: service.bridge.listModuleSummaries() });
    }),
  );

  // --------------------------------------------------------------------------
  // Open-Source Auth (Argon2id + PostgreSQL SHA-256 Sessions)
  // --------------------------------------------------------------------------
  router.post(
    '/auth/register',
    authRateLimit,
    asyncHandler(async (req, res) => {
      const body = registerSchema.parse(req.body);
      const email = body.email.trim().toLowerCase();
      const existing = await pgDb.query(`SELECT id FROM collab_users WHERE LOWER(email) = $1`, [email]);
      if (existing.rowCount > 0) {
        // Generic message avoids exposing account details beyond necessary conflict notice
        res.status(409).json({
          ok: false,
          error: { code: 'REGISTRATION_FAILED', message: 'An account could not be registered with this email address.' },
        });
        return;
      }
      const passwordHash = await hashPasswordArgon2id(body.password);
      const userId = `cusr-${crypto.randomUUID().slice(0, 12)}`;
      await pgDb.query(
        `INSERT INTO collab_users (id, email, display_name, password_hash, password_algo, auth_provider, email_verified, platform_roles, affiliation)
         VALUES ($1,$2,$3,$4,'argon2id','LOCAL_ARGON2ID',TRUE,'["member"]'::jsonb,$5)`,
        [userId, email, body.displayName, passwordHash, (body.affiliation ?? '').trim()],
      );
      const sess = await createCollabSession(pgDb, userId, {
        ipHint: req.ip,
        userAgentHint: req.headers['user-agent'],
        authMethod: 'LOCAL_SESSION',
      });
      await service.recordAudit(pgDb, {
        actorUserId: userId,
        actorEmail: email,
        action: 'AUTH_REGISTER',
        resourceType: 'user',
        resourceId: userId,
        outcome: 'SUCCESS',
        reason: 'Registered local Argon2id collaboration account.',
      });
      setSessionCookie(res, sess.rawToken);
      res.status(201).json({
        ok: true,
        sessionToken: sess.rawToken,
        expiresAt: sess.expiresAt,
        user: { id: userId, email, displayName: body.displayName, authProvider: 'LOCAL_ARGON2ID', platformRoles: ['member'] },
      });
    }),
  );

  router.post(
    '/auth/login',
    authRateLimit,
    asyncHandler(async (req, res) => {
      const body = loginSchema.parse(req.body);
      const email = body.email.trim().toLowerCase();
      const userRes = await pgDb.query<{
        id: string;
        email: string;
        display_name: string;
        password_hash: string | null;
        auth_provider: string;
        platform_roles: string[];
        status: string;
      }>(
        `SELECT id, email, display_name, password_hash, auth_provider, platform_roles, status
         FROM collab_users WHERE LOWER(email) = $1`,
        [email],
      );
      const user = userRes.rows[0];
      const valid = user?.password_hash ? await verifyPasswordArgon2id(body.password, user.password_hash) : false;
      if (!user || !valid) {
        await service.recordAudit(pgDb, {
          actorEmail: email,
          action: 'AUTH_LOGIN_FAILED',
          resourceType: 'user',
          resourceId: user?.id ?? 'unknown',
          outcome: 'FAILURE',
          reason: 'Invalid email or password.',
        });
        res.status(401).json({
          ok: false,
          error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' },
        });
        return;
      }
      if (user.status !== 'ACTIVE') {
        res.status(403).json({
          ok: false,
          error: { code: 'ACCOUNT_SUSPENDED', message: 'This account has been suspended.' },
        });
        return;
      }
      const sess = await createCollabSession(pgDb, user.id, {
        ipHint: req.ip,
        userAgentHint: req.headers['user-agent'],
        authMethod: 'LOCAL_SESSION',
      });
      await service.recordAudit(pgDb, {
        actorUserId: user.id,
        actorEmail: user.email,
        action: 'AUTH_LOGIN_SUCCESS',
        resourceType: 'session',
        resourceId: sess.sessionId,
        outcome: 'SUCCESS',
        reason: 'Authenticated via Argon2id.',
      });
      setSessionCookie(res, sess.rawToken);
      res.json({
        ok: true,
        sessionToken: sess.rawToken,
        expiresAt: sess.expiresAt,
        user: {
          id: user.id,
          email: user.email,
          displayName: user.display_name,
          authProvider: user.auth_provider,
          platformRoles: user.platform_roles,
        },
      });
    }),
  );

  router.post(
    '/auth/logout',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      if (req.collabPrincipal?.sessionId) {
        await pgDb.query(`UPDATE collab_sessions SET revoked_at = NOW() WHERE id = $1`, [req.collabPrincipal.sessionId]);
      }
      clearSessionCookie(res);
      res.json({ ok: true });
    }),
  );

  router.get(
    '/auth/me',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const p = req.collabPrincipal!;
      const uRes = await pgDb.query<Record<string, unknown>>(
        `SELECT id, email, display_name, auth_provider, email_verified, platform_roles, affiliation, bio, created_at
         FROM collab_users WHERE id = $1`,
        [p.userId],
      );
      const u = uRes.rows[0];
      res.json({
        ok: true,
        user: {
          id: p.userId,
          email: p.email,
          displayName: p.displayName,
          authMethod: p.authMethod,
          authProvider: u ? String(u.auth_provider) : p.authMethod,
          emailVerified: p.emailVerified,
          platformRoles: p.platformRoles,
          affiliation: u ? String(u.affiliation ?? '') : '',
          bio: u ? String(u.bio ?? '') : '',
          createdAt: u ? new Date(String(u.created_at)).toISOString() : null,
        },
      });
    }),
  );

  router.get(
    '/auth/session',
    asyncHandler(async (req, res) => {
      if (options.isDemoSandbox === true) {
        const uRes = await pgDb.query<Record<string, unknown>>(
          `SELECT id, email, display_name, auth_provider, email_verified, platform_roles, affiliation, bio, created_at
           FROM collab_users WHERE id = $1`,
          ['cusr-demo-researcher'],
        );
        const u = uRes.rows[0];
        if (u) {
          res.json({
            ok: true,
            authenticated: true,
            user: {
              id: u.id,
              email: u.email,
              displayName: u.display_name,
              authProvider: u.auth_provider,
              emailVerified: Boolean(u.email_verified),
              platformRoles: Array.isArray(u.platform_roles) ? u.platform_roles : ['member', 'researcher', 'reviewer', 'admin'],
              affiliation: u.affiliation || 'EcoSphere Demonstration Research Institute',
              bio: u.bio || 'Lead field investigator and restoration coordinator.',
              createdAt: u.created_at ? new Date(String(u.created_at)).toISOString() : null,
            },
          });
          return;
        }
      }

      const hasAuthHeader = Boolean(req.headers.authorization?.startsWith('Bearer '));
      const hasSessionCookie = Boolean(req.headers.cookie?.includes('ecosphere_f19_session='));
      if (!hasAuthHeader && !hasSessionCookie) {
        res.json({ ok: true, authenticated: false, user: null });
        return;
      }

      const authPassed = await new Promise<boolean>((resolve) => {
        const mockRes = {
          status: () => mockRes,
          json: () => {
            resolve(false);
            return mockRes;
          },
        } as unknown as express.Response;
        void auth.authenticate(req, mockRes, () => resolve(true));
      });

      if (!authPassed || !req.collabPrincipal) {
        res.json({ ok: true, authenticated: false, user: null });
        return;
      }

      const p = req.collabPrincipal;
      const uRes = await pgDb.query<Record<string, unknown>>(
        `SELECT id, email, display_name, auth_provider, email_verified, platform_roles, affiliation, bio, created_at
         FROM collab_users WHERE id = $1`,
        [p.userId],
      );
      const u = uRes.rows[0];
      res.json({
        ok: true,
        authenticated: true,
        user: {
          id: p.userId,
          email: p.email,
          displayName: p.displayName,
          authMethod: p.authMethod,
          authProvider: u ? String(u.auth_provider) : p.authMethod,
          emailVerified: p.emailVerified,
          platformRoles: p.platformRoles,
          affiliation: u ? String(u.affiliation ?? '') : '',
          bio: u ? String(u.bio ?? '') : '',
          createdAt: u ? new Date(String(u.created_at)).toISOString() : null,
        },
      });
    }),
  );

  router.get(
    '/auth/sessions',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const p = req.collabPrincipal!;
      const sRes = await pgDb.query<Record<string, unknown>>(
        `SELECT id, auth_method, ip_hint, user_agent_hint, created_at, expires_at, revoked_at
         FROM collab_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 20`,
        [p.userId],
      );
      res.json({
        ok: true,
        currentSessionId: p.sessionId,
        sessions: sRes.rows.map((s) => ({
          id: String(s.id),
          authMethod: String(s.auth_method),
          ipHint: String(s.ip_hint ?? ''),
          userAgentHint: String(s.user_agent_hint ?? ''),
          createdAt: new Date(String(s.created_at)).toISOString(),
          expiresAt: new Date(String(s.expires_at)).toISOString(),
          revokedAt: s.revoked_at ? new Date(String(s.revoked_at)).toISOString() : null,
          isCurrent: String(s.id) === p.sessionId,
        })),
      });
    }),
  );

  router.delete(
    '/auth/sessions/:sessionId',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const p = req.collabPrincipal!;
      await pgDb.query(`UPDATE collab_sessions SET revoked_at = NOW() WHERE id = $1 AND user_id = $2`, [
        req.params.sessionId,
        p.userId,
      ]);
      res.json({ ok: true, revokedSessionId: req.params.sessionId });
    }),
  );

  router.post(
    '/auth/password-reset/request',
    authRateLimit,
    asyncHandler(async (req, res) => {
      const email = z.string().email().parse(req.body?.email).trim().toLowerCase();
      const uRes = await pgDb.query<{ id: string }>(`SELECT id FROM collab_users WHERE LOWER(email) = $1`, [email]);
      let resetTokenIssued: string | null = null;
      if (uRes.rows[0]) {
        const { rawToken, tokenHash } = generateOpaqueToken('f19_rst');
        const expiresAt = new Date(Date.now() + F19_RESET_TOKEN_TTL_MS).toISOString();
        await pgDb.query(
          `INSERT INTO collab_password_reset_tokens (id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)`,
          [`prst-${crypto.randomUUID().slice(0, 12)}`, uRes.rows[0].id, tokenHash, expiresAt],
        );
        resetTokenIssued = rawToken;
      }
      // Generic response prevents account enumeration; emailDeliveryConfigured is honestly disclosed.
      res.json({
        ok: true,
        emailDelivered: false,
        message: 'If an eligible account exists, a password reset token has been generated. SMTP email delivery is not configured in this environment.',
      });
    }),
  );

  router.post(
    '/auth/password-reset/confirm',
    authRateLimit,
    asyncHandler(async (req, res) => {
      const body = z
        .object({ token: z.string().min(10), newPassword: z.string().min(10).max(128) })
        .parse(req.body);
      const tokenHash = hashOpaqueToken(body.token.trim());
      const rRes = await pgDb.query<{ id: string; user_id: string; expires_at: string; used_at: string | null }>(
        `SELECT id, user_id, expires_at, used_at FROM collab_password_reset_tokens WHERE token_hash = $1`,
        [tokenHash],
      );
      const tok = rRes.rows[0];
      if (!tok || tok.used_at || new Date(tok.expires_at).getTime() <= Date.now()) {
        res.status(400).json({ ok: false, error: { code: 'INVALID_RESET_TOKEN', message: 'Reset token is invalid or expired.' } });
        return;
      }
      const nextHash = await hashPasswordArgon2id(body.newPassword);
      await pgDb.transaction(async (tx) => {
        await tx.query(`UPDATE collab_password_reset_tokens SET used_at = NOW() WHERE id = $1`, [tok.id]);
        await tx.query(
          `UPDATE collab_users SET password_hash = $1, password_algo = 'argon2id', auth_provider = CASE WHEN auth_provider = 'FIREBASE_LINKED' THEN 'HYBRID' ELSE auth_provider END, updated_at = NOW() WHERE id = $2`,
          [nextHash, tok.user_id],
        );
        await tx.query(`UPDATE collab_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [tok.user_id]);
      });
      res.json({ ok: true, message: 'Password updated and previous sessions revoked.' });
    }),
  );

  // --------------------------------------------------------------------------
  // Dashboard, Search, Notifications, Activity, Audit
  // --------------------------------------------------------------------------
  router.get(
    '/dashboard',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const data = await service.getDashboard(req.collabPrincipal!);
      res.json({ ok: true, ...data });
    }),
  );

  router.get(
    '/search',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const q = String(req.query.q ?? '');
      const results = await service.searchAuthorized(req.collabPrincipal!, q);
      res.json({ ok: true, query: q, results });
    }),
  );

  router.get(
    '/activity',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const limit = Number(req.query.limit) || 40;
      const items = await service.listActivity(req.collabPrincipal!, limit);
      res.json({ ok: true, items });
    }),
  );

  router.get(
    '/audit',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const limit = Number(req.query.limit) || 80;
      const events = await service.listSecurityAudit(req.collabPrincipal!, limit);
      res.json({ ok: true, events });
    }),
  );

  router.get(
    '/notifications',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const items = await service.listNotifications(req.collabPrincipal!, Number(req.query.limit) || 40);
      res.json({ ok: true, items });
    }),
  );

  router.post(
    '/notifications/:id/read',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const result = await service.markNotificationRead(req.params.id, req.collabPrincipal!);
      res.json({ ok: true, ...result });
    }),
  );

  // --------------------------------------------------------------------------
  // Organizations
  // --------------------------------------------------------------------------
  router.get(
    '/organizations',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const organizations = await service.listMyOrganizations(req.collabPrincipal!);
      res.json({ ok: true, organizations });
    }),
  );

  router.post(
    '/organizations',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = orgCreateSchema.parse(req.body);
      const organization = await service.createOrganization(req.collabPrincipal!, body);
      res.status(201).json({ ok: true, organization });
    }),
  );

  router.get(
    '/organizations/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const detail = await service.getOrganizationDetail(req.params.id, req.collabPrincipal!);
      res.json({ ok: true, ...detail });
    }),
  );

  router.patch(
    '/organizations/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const patch = orgCreateSchema.partial().omit({ orgType: true }).parse(req.body);
      const organization = await service.updateOrganization(req.params.id, req.collabPrincipal!, patch);
      res.json({ ok: true, organization });
    }),
  );

  router.patch(
    '/organizations/:id/members/:userId',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          role: z
            .enum(['OWNER', 'ADMIN', 'MEMBER', 'EDUCATION_COORDINATOR', 'LAB_CONTRIBUTOR', 'EXTERNAL_COLLABORATOR', 'VIEWER'])
            .optional(),
          status: z.enum(['ACTIVE', 'SUSPENDED', 'REMOVED']).optional(),
        })
        .parse(req.body);
      const result = await service.updateOrgMember(req.params.id, req.params.userId, req.collabPrincipal!, body);
      res.json({ ok: true, member: result });
    }),
  );

  // --------------------------------------------------------------------------
  // Workspaces
  // --------------------------------------------------------------------------
  router.get(
    '/workspaces',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const workspaces = await service.listMyWorkspaces(req.collabPrincipal!);
      res.json({ ok: true, workspaces });
    }),
  );

  router.post(
    '/workspaces',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = wsCreateSchema.parse(req.body);
      const workspace = await service.createWorkspace(req.collabPrincipal!, body);
      res.status(201).json({ ok: true, workspace });
    }),
  );

  router.get(
    '/workspaces/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const detail = await service.getWorkspaceDetail(req.params.id, req.collabPrincipal!);
      res.json({ ok: true, ...detail });
    }),
  );

  router.patch(
    '/workspaces/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const patch = z
        .object({
          name: z.string().trim().min(2).max(140).optional(),
          description: z.string().max(1000).optional(),
          purpose: z.string().max(600).optional(),
          visibility: z.enum(['PRIVATE', 'ORGANIZATION', 'SHARED']).optional(),
          status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
        })
        .parse(req.body);
      const workspace = await service.updateWorkspace(req.params.id, req.collabPrincipal!, patch);
      res.json({ ok: true, workspace });
    }),
  );

  router.post(
    '/workspaces/:id/members',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z
        .object({ userId: z.string().min(2).max(64), role: z.enum(['ADMIN', 'RESEARCHER', 'CONTRIBUTOR', 'VIEWER']) })
        .parse(req.body);
      const member = await service.upsertWorkspaceMember(req.params.id, req.collabPrincipal!, body.userId, body.role);
      res.status(201).json({ ok: true, member });
    }),
  );

  router.delete(
    '/workspaces/:id/members/:userId',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const member = await service.upsertWorkspaceMember(req.params.id, req.collabPrincipal!, req.params.userId, 'VIEWER', true);
      res.json({ ok: true, member });
    }),
  );

  // --------------------------------------------------------------------------
  // Projects
  // --------------------------------------------------------------------------
  router.get(
    '/projects',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const projects = await service.listMyProjects(req.collabPrincipal!, {
        workspaceId: typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined,
        organizationId: typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
      });
      res.json({ ok: true, projects });
    }),
  );

  router.post(
    '/projects',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = projectCreateSchema.parse(req.body);
      const project = await service.createProject(req.collabPrincipal!, body);
      res.status(201).json({ ok: true, project });
    }),
  );

  router.get(
    '/projects/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const detail = await service.getProjectDetail(req.params.id, req.collabPrincipal!);
      res.json({ ok: true, ...detail });
    }),
  );

  router.patch(
    '/projects/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const patch = z
        .object({
          name: z.string().trim().min(2).max(160).optional(),
          description: z.string().max(2000).optional(),
          objectives: z.string().max(2000).optional(),
          category: z.string().max(120).optional(),
          status: z.enum(['DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'ARCHIVED']).optional(),
          startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
          targetEndDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
        })
        .parse(req.body);
      const project = await service.updateProject(req.params.id, req.collabPrincipal!, patch);
      res.json({ ok: true, project });
    }),
  );

  router.post(
    '/projects/:id/members',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          userId: z.string().min(2).max(64),
          role: z.enum(['LEAD', 'RESEARCHER', 'LAB_CONTRIBUTOR', 'EDUCATION_COORDINATOR', 'EXTERNAL_COLLABORATOR', 'VIEWER']),
        })
        .parse(req.body);
      const member = await service.upsertProjectMember(req.params.id, req.collabPrincipal!, body.userId, body.role);
      res.status(201).json({ ok: true, member });
    }),
  );

  router.delete(
    '/projects/:id/members/:userId',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const member = await service.upsertProjectMember(req.params.id, req.collabPrincipal!, req.params.userId, 'VIEWER', true);
      res.json({ ok: true, member });
    }),
  );

  router.post(
    '/projects/:id/comments',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          body: z.string().trim().min(1).max(2000),
          taskId: z.string().max(64).optional().nullable(),
          evidenceId: z.string().max(64).optional().nullable(),
        })
        .parse(req.body);
      const comment = await service.addComment(req.params.id, req.collabPrincipal!, body);
      res.status(201).json({ ok: true, comment });
    }),
  );

  // --------------------------------------------------------------------------
  // Invitations
  // --------------------------------------------------------------------------
  router.get(
    '/invitations',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const data = await service.listInvitations(req.collabPrincipal!);
      res.json({ ok: true, ...data });
    }),
  );

  router.post(
    '/invitations',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = invitationCreateSchema.parse(req.body);
      const invitation = await service.createInvitation(req.collabPrincipal!, body);
      res.status(201).json({ ok: true, invitation });
    }),
  );

  router.post(
    '/invitations/accept',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z.object({ invitationId: z.string().optional(), token: z.string().optional() }).parse(req.body);
      const result = await service.respondToInvitation(req.collabPrincipal!, {
        invitationId: body.invitationId,
        rawToken: body.token,
        action: 'ACCEPT',
      });
      res.json({ ok: true, invitation: result });
    }),
  );

  router.post(
    '/invitations/reject',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z.object({ invitationId: z.string().optional(), token: z.string().optional() }).parse(req.body);
      const result = await service.respondToInvitation(req.collabPrincipal!, {
        invitationId: body.invitationId,
        rawToken: body.token,
        action: 'REJECT',
      });
      res.json({ ok: true, invitation: result });
    }),
  );

  router.post(
    '/invitations/:id/revoke',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const result = await service.revokeInvitation(req.params.id, req.collabPrincipal!);
      res.json({ ok: true, invitation: result });
    }),
  );

  // --------------------------------------------------------------------------
  // Tasks & Dependencies
  // --------------------------------------------------------------------------
  router.get(
    '/tasks',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const tasks = await service.listTasks(req.collabPrincipal!, {
        projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        workspaceId: typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined,
        organizationId: typeof req.query.organizationId === 'string' ? req.query.organizationId : undefined,
        ownerUserId: typeof req.query.ownerUserId === 'string' ? req.query.ownerUserId : undefined,
        milestoneId: typeof req.query.milestoneId === 'string' ? req.query.milestoneId : undefined,
        status: typeof req.query.status === 'string' ? (req.query.status as TaskStatus) : undefined,
        priority: typeof req.query.priority === 'string' ? (req.query.priority as TaskPriority) : undefined,
        mineOnly: req.query.mine === 'true',
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        limit: Number(req.query.limit) || 100,
      });
      res.json({ ok: true, tasks });
    }),
  );

  router.post(
    '/tasks',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = taskCreateSchema.parse(req.body);
      const task = await service.createTask(req.collabPrincipal!, body);
      res.status(201).json({ ok: true, task });
    }),
  );

  router.patch(
    '/tasks/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const patch = z
        .object({
          title: z.string().trim().min(2).max(180).optional(),
          description: z.string().max(2000).optional(),
          status: z.enum(['BACKLOG', 'TODO', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'DONE']).optional(),
          priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
          primaryOwnerUserId: z.string().max(64).optional(),
          milestoneId: z.string().max(64).optional().nullable(),
          dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
        })
        .parse(req.body);
      const task = await service.updateTask(req.params.id, req.collabPrincipal!, patch);
      res.json({ ok: true, task });
    }),
  );

  router.post(
    '/tasks/:id/dependencies',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z.object({ dependsOnTaskId: z.string().min(2).max(64) }).parse(req.body);
      const dep = await service.addTaskDependency(req.params.id, body.dependsOnTaskId, req.collabPrincipal!);
      res.status(201).json({ ok: true, dependency: dep });
    }),
  );

  router.get(
    '/tasks/:id/history',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const history = await service.getTaskHistory(req.params.id, req.collabPrincipal!);
      res.json({ ok: true, ...history });
    }),
  );

  // --------------------------------------------------------------------------
  // Milestones
  // --------------------------------------------------------------------------
  router.get(
    '/milestones',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const milestones = await service.listMilestones(
        req.collabPrincipal!,
        typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
      );
      res.json({ ok: true, milestones });
    }),
  );

  router.post(
    '/milestones',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = milestoneCreateSchema.parse(req.body);
      const milestone = await service.createMilestone(req.collabPrincipal!, body);
      res.status(201).json({ ok: true, milestone });
    }),
  );

  router.patch(
    '/milestones/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const patch = z
        .object({
          title: z.string().trim().min(2).max(180).optional(),
          description: z.string().max(1500).optional(),
          dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable(),
          status: z.enum(['NOT_STARTED', 'IN_PROGRESS', 'AT_RISK', 'COMPLETED', 'CANCELLED']).optional(),
        })
        .parse(req.body);
      const milestone = await service.updateMilestone(req.params.id, req.collabPrincipal!, patch);
      res.json({ ok: true, milestone });
    }),
  );

  // --------------------------------------------------------------------------
  // Evidence Sharing, Versioning & Permissions
  // --------------------------------------------------------------------------
  router.get(
    '/evidence',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const items = await service.listAuthorizedEvidence(
        req.collabPrincipal!,
        typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        typeof req.query.category === 'string' ? req.query.category : undefined,
      );
      res.json({ ok: true, items });
    }),
  );

  router.post(
    '/evidence/upload',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = evidenceUploadSchema.parse(req.body);
      const item = await service.uploadEvidenceFile(req.collabPrincipal!, {
        ...body,
        declaredMimeType: body.mimeType,
      });
      res.status(201).json({ ok: true, evidence: item });
    }),
  );

  router.post(
    '/evidence/link-source',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          projectId: z.string().min(2).max(64),
          milestoneId: z.string().max(64).optional().nullable(),
          sourceModule: z.string().min(2).max(40),
          sourceRecordId: z.string().min(1).max(128),
          title: z.string().max(180).optional(),
          description: z.string().max(600).optional(),
          accessLevel: z.enum(['PRIVATE', 'PROJECT', 'WORKSPACE', 'ORGANIZATION', 'SPECIFIC']).optional(),
          accessNotes: z.string().max(300).optional(),
        })
        .parse(req.body);
      const linked = await service.linkEcoSphereSource(req.collabPrincipal!, body);
      res.status(201).json({ ok: true, linked });
    }),
  );

  router.get(
    '/evidence/:id',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const detail = await service.getEvidenceDetail(req.params.id, req.collabPrincipal!);
      res.json({ ok: true, ...detail });
    }),
  );

  router.patch(
    '/evidence/:id/access-level',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z
        .object({ accessLevel: z.enum(['PRIVATE', 'PROJECT', 'WORKSPACE', 'ORGANIZATION', 'SPECIFIC']) })
        .parse(req.body);
      const result = await service.updateEvidenceAccessLevel(req.params.id, req.collabPrincipal!, body.accessLevel);
      res.json({ ok: true, ...result });
    }),
  );

  router.post(
    '/evidence/:id/versions',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = z
        .object({
          fileName: z.string().min(1).max(200),
          mimeType: z.string().max(120).optional().default('application/octet-stream'),
          base64Data: z.string().min(1),
          versionNotes: z.string().max(400).optional(),
        })
        .parse(req.body);
      const version = await service.addEvidenceVersion(req.params.id, req.collabPrincipal!, {
        fileName: body.fileName,
        declaredMimeType: body.mimeType,
        base64Data: body.base64Data,
        versionNotes: body.versionNotes,
      });
      res.status(201).json({ ok: true, version });
    }),
  );

  router.get(
    '/evidence/:id/download',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const versionNum = req.query.version ? Number(req.query.version) : undefined;
      const file = await service.resolveAuthorizedDownload(req.params.id, req.collabPrincipal!, versionNum);
      const safeFileName = file.fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
      res.setHeader('Content-Type', file.mimeType);
      res.setHeader('Content-Length', String(file.bytes.byteLength));
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Evidence-Sha256', file.sha256);
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(file.bytes);
    }),
  );

  router.post(
    '/evidence/:id/grants',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const body = grantSchema.parse(req.body);
      const grant = await service.grantEvidenceAccess(req.params.id, req.collabPrincipal!, {
        ...body,
        capabilities: body.capabilities as EvidenceCapability[],
      });
      res.status(201).json({ ok: true, grant });
    }),
  );

  router.post(
    '/evidence/:id/grants/:grantId/revoke',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : 'Access revoked by evidence manager.';
      const result = await service.revokeEvidenceGrant(req.params.id, req.params.grantId, req.collabPrincipal!, reason);
      res.json({ ok: true, grant: result });
    }),
  );

  // --------------------------------------------------------------------------
  // EcoSphere Canonical Source Browser
  // --------------------------------------------------------------------------
  router.get(
    '/ecosphere-sources',
    auth.authenticate,
    asyncHandler(async (_req, res) => {
      res.json({ ok: true, modules: service.bridge.listModuleSummaries() });
    }),
  );

  router.get(
    '/ecosphere-sources/:moduleId',
    auth.authenticate,
    asyncHandler(async (req, res) => {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const result = service.bridge.listAuthorizedCandidates(req.collabPrincipal!, req.params.moduleId, q, 30);
      res.json({ ok: true, moduleId: req.params.moduleId, ...result });
    }),
  );

  return router;
}
