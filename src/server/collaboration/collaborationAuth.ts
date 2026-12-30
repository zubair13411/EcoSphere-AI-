import crypto from 'node:crypto';
import { argon2id, argon2Verify } from 'hash-wasm';
import type { NextFunction, Request, Response } from 'express';
import { verifyFirebaseIdToken, type TokenVerifierFn } from '../authMiddleware';
import { generateOpaqueToken, hashOpaqueToken } from './collaborationPolicies';
import type { CollaborationPgDatabase } from './pgDatabase';
import type { CollabPrincipal } from './collaborationTypes';

export const F19_SESSION_COOKIE_NAME = 'ecosphere_f19_session';
export const F19_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const F19_RESET_TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

const ARGON2_PARAMS = {
  parallelism: 1,
  iterations: 2,
  memorySize: 19456, // 19 MiB (OWASP baseline)
  hashLength: 32,
  outputType: 'encoded' as const,
};

export async function hashPasswordArgon2id(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  return argon2id({
    password,
    salt,
    ...ARGON2_PARAMS,
  });
}

export async function verifyPasswordArgon2id(password: string, encodedHash: string): Promise<boolean> {
  if (!encodedHash || !encodedHash.startsWith('$argon2id$')) return false;
  try {
    return await argon2Verify({
      password,
      hash: encodedHash,
    });
  } catch {
    return false;
  }
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

export function setSessionCookie(res: Response, rawToken: string): void {
  const maxAgeSec = Math.floor(F19_SESSION_TTL_MS / 1000);
  const cookie = `${F19_SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/api/v1/collaboration; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=${maxAgeSec}`;
  res.append('Set-Cookie', cookie);
}

export function clearSessionCookie(res: Response): void {
  const cookie = `${F19_SESSION_COOKIE_NAME}=; Path=/api/v1/collaboration; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=0`;
  res.append('Set-Cookie', cookie);
}

export function isCsrfSafeForCookieMutation(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  if (req.headers['x-requested-with'] === 'EcoSphere-F19') return true;

  const origin = req.headers.origin;
  if (!origin) return false;
  let originHost = '';
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
  const host = String(req.headers.host || '').trim().toLowerCase();
  return (Boolean(forwardedHost) && originHost === forwardedHost) || (Boolean(host) && originHost === host);
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      collabPrincipal?: CollabPrincipal;
      collabSessionRawToken?: string;
    }
  }
}

export interface CollabAuthOptions {
  pgDb: CollaborationPgDatabase;
  verifyFirebaseToken?: TokenVerifierFn;
  isDemoSandbox?: boolean;
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  firebase_uid: string | null;
  auth_provider: string;
  email_verified: boolean;
  platform_roles: string[];
  status: string;
}

/**
 * Maps a verified Firebase Auth identity into ONE canonical F19 collab_users row
 * so cross-provider sign-ins never duplicate accounts.
 */
export async function upsertCanonicalFirebaseUser(
  pgDb: CollaborationPgDatabase,
  claims: { uid: string; email: string; emailVerified: boolean; displayName: string },
): Promise<UserRow> {
  const normalizedEmail = claims.email.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new Error('Verified email address is required to access collaboration workspaces.');
  }

  const byFb = await pgDb.query<UserRow>(
    `SELECT id, email, display_name, firebase_uid, auth_provider, email_verified, platform_roles, status
     FROM collab_users WHERE firebase_uid = $1`,
    [claims.uid],
  );
  if (byFb.rows[0]) {
    return byFb.rows[0];
  }

  const byEmail = await pgDb.query<UserRow>(
    `SELECT id, email, display_name, firebase_uid, auth_provider, email_verified, platform_roles, status
     FROM collab_users WHERE LOWER(email) = $1`,
    [normalizedEmail],
  );
  if (byEmail.rows[0]) {
    const existing = byEmail.rows[0];
    if (!claims.emailVerified) {
      // Do not automatically link an unverified Firebase token to an existing account
      return existing;
    }
    const nextProvider = existing.auth_provider === 'LOCAL_ARGON2ID' ? 'HYBRID' : existing.auth_provider;
    const updated = await pgDb.query<UserRow>(
      `UPDATE collab_users
       SET firebase_uid = COALESCE(firebase_uid, $1),
           auth_provider = $2,
           email_verified = email_verified OR $3,
           updated_at = NOW()
       WHERE id = $4
       RETURNING id, email, display_name, firebase_uid, auth_provider, email_verified, platform_roles, status`,
      [claims.uid, nextProvider, claims.emailVerified, existing.id],
    );
    return updated.rows[0];
  }

  const newId = `cusr-${crypto.randomUUID().slice(0, 12)}`;
  const inserted = await pgDb.query<UserRow>(
    `INSERT INTO collab_users (id, email, display_name, firebase_uid, auth_provider, email_verified, platform_roles)
     VALUES ($1, $2, $3, $4, 'FIREBASE_LINKED', $5, '["member"]'::jsonb)
     RETURNING id, email, display_name, firebase_uid, auth_provider, email_verified, platform_roles, status`,
    [newId, normalizedEmail, claims.displayName.slice(0, 100), claims.uid, claims.emailVerified],
  );
  return inserted.rows[0];
}

export async function createCollabSession(
  pgDb: CollaborationPgDatabase,
  userId: string,
  meta: { ipHint?: string; userAgentHint?: string; authMethod?: string } = {},
): Promise<{ sessionId: string; rawToken: string; expiresAt: string }> {
  const { rawToken, tokenHash } = generateOpaqueToken('f19_sess');
  const sessionId = `csess-${crypto.randomUUID().slice(0, 12)}`;
  const expiresAt = new Date(Date.now() + F19_SESSION_TTL_MS).toISOString();

  await pgDb.query(
    `INSERT INTO collab_sessions (id, user_id, token_hash, auth_method, ip_hint, user_agent_hint, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      sessionId,
      userId,
      tokenHash,
      meta.authMethod ?? 'LOCAL_SESSION',
      (meta.ipHint ?? '').slice(0, 64),
      (meta.userAgentHint ?? '').slice(0, 180),
      expiresAt,
    ],
  );
  return { sessionId, rawToken, expiresAt };
}

export function createCollabAuthMiddleware(options: CollabAuthOptions) {
  const { pgDb } = options;
  const verifyFirebase = options.verifyFirebaseToken ?? ((t: string) => verifyFirebaseIdToken(t));

  const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (options.isDemoSandbox === true || (req as unknown as { isDemoSandbox?: boolean }).isDemoSandbox === true) {
        req.collabPrincipal = {
          userId: 'cusr-demo-researcher',
          email: 'researcher@showcase.ecosphere.local',
          displayName: 'EcoSphere Showcase Researcher',
          emailVerified: true,
          platformRoles: ['member', 'researcher', 'reviewer', 'admin'],
          authMethod: 'TEST_HARNESS',
          sessionId: 'sess-demo-collab-01',
          firebaseUid: null,
        };
        next();
        return;
      }

      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice('Bearer '.length).trim()
          : '';
      const cookies = parseCookies(req.headers.cookie);
      const cookieToken = cookies[F19_SESSION_COOKIE_NAME] || '';

      const usingCookieOnly = !bearerToken && Boolean(cookieToken);
      const candidateToken = bearerToken || cookieToken;

      if (!candidateToken) {
        res.status(401).json({
          ok: false,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Sign in with an EcoSphere F19 collaboration account or verified EcoSphere session.',
          },
        });
        return;
      }

      if (usingCookieOnly && !isCsrfSafeForCookieMutation(req)) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'CSRF_VALIDATION_FAILED',
            message: 'Cross-site request validation failed for cookie-authenticated mutation.',
          },
        });
        return;
      }

      if (candidateToken.startsWith('f19_sess_')) {
        const tokenHash = hashOpaqueToken(candidateToken);
        const sessRes = await pgDb.query<
          UserRow & { session_id: string; expires_at: string; revoked_at: string | null }
        >(
          `SELECT s.id AS session_id, s.expires_at, s.revoked_at,
                  u.id, u.email, u.display_name, u.firebase_uid, u.auth_provider,
                  u.email_verified, u.platform_roles, u.status
           FROM collab_sessions s
           JOIN collab_users u ON u.id = s.user_id
           WHERE s.token_hash = $1`,
          [tokenHash],
        );
        const row = sessRes.rows[0];
        if (!row || row.revoked_at || new Date(row.expires_at).getTime() <= Date.now()) {
          res.status(401).json({
            ok: false,
            error: {
              code: 'SESSION_INVALID',
              message: 'Session has expired or been revoked. Please sign in again.',
            },
          });
          return;
        }
        if (row.status !== 'ACTIVE') {
          res.status(403).json({
            ok: false,
            error: { code: 'ACCOUNT_SUSPENDED', message: 'This collaboration account is suspended.' },
          });
          return;
        }
        req.collabSessionRawToken = candidateToken;
        req.collabPrincipal = {
          userId: row.id,
          email: row.email,
          displayName: row.display_name,
          emailVerified: Boolean(row.email_verified),
          platformRoles: Array.isArray(row.platform_roles) ? row.platform_roles : ['member'],
          authMethod: 'LOCAL_SESSION',
          sessionId: row.session_id,
          firebaseUid: row.firebase_uid,
        };
        next();
        return;
      }

      // Firebase ID Token bridge (maps to ONE canonical collab_users record)
      const claims = await verifyFirebase(candidateToken);
      const user = await upsertCanonicalFirebaseUser(pgDb, claims);
      if (user.status !== 'ACTIVE') {
        res.status(403).json({
          ok: false,
          error: { code: 'ACCOUNT_SUSPENDED', message: 'This collaboration account is suspended.' },
        });
        return;
      }
      req.collabPrincipal = {
        userId: user.id,
        email: user.email,
        displayName: user.display_name,
        emailVerified: Boolean(claims.emailVerified || user.email_verified),
        platformRoles: Array.isArray(user.platform_roles) ? user.platform_roles : ['member'],
        authMethod: options.verifyFirebaseToken ? 'TEST_HARNESS' : 'FIREBASE_JWT',
        sessionId: null,
        firebaseUid: user.firebase_uid,
      };
      next();
    } catch {
      res.status(401).json({
        ok: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid or expired authentication credentials.',
        },
      });
    }
  };

  return { authenticate };
}
