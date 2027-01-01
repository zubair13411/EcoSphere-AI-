import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response, NextFunction } from 'express';
import type { Role } from '../app/roles';
import type { AuthenticatedPrincipal } from './types';

export const BOOTSTRAP_ADMIN_EMAIL = 'hossainzubair000@gmail.com';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

interface CertCache {
  certs: Record<string, string>;
  expiresAtMs: number;
}

let certCache: CertCache | null = null;

export class FirebaseAuthProviderUnavailableError extends Error {
  constructor(message = 'Firebase token verification is temporarily unavailable.') {
    super(message);
    this.name = 'FirebaseAuthProviderUnavailableError';
  }
}

function waitForCertRetry(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function readFirebaseProjectId(): string {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  try {
    const raw = fs.readFileSync(cfgPath, 'utf8');
    const parsed = JSON.parse(raw) as { projectId?: string };
    return parsed.projectId?.trim() || '';
  } catch {
    return '';
  }
}

function decodeBase64Url(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAtMs > now) {
    return certCache.certs;
  }

  const retryableStatuses = new Set([408, 429, 500, 502, 503, 504]);
  let lastFailure: unknown = null;

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const resp = await fetch(FIREBASE_CERTS_URL, {
        method: 'GET',
        signal: AbortSignal.timeout(8_000),
      });

      if (!resp.ok) {
        if (retryableStatuses.has(resp.status) && attempt < 3) {
          await waitForCertRetry(250 * 2 ** (attempt - 1));
          continue;
        }
        if (retryableStatuses.has(resp.status)) {
          throw new FirebaseAuthProviderUnavailableError();
        }
        throw new Error(`Failed to fetch Firebase public keys (HTTP ${resp.status})`);
      }

      const certs = (await resp.json()) as Record<string, string>;
      if (!certs || typeof certs !== 'object' || Array.isArray(certs) || Object.keys(certs).length === 0) {
        throw new FirebaseAuthProviderUnavailableError('Google returned an invalid Firebase signing-key response.');
      }
      const cacheControl = resp.headers.get('cache-control') || '';
      const match = cacheControl.match(/max-age=(\\d+)/i);
      const maxAgeSec = match ? Number(match[1]) : 3600;
      certCache = {
        certs,
        expiresAtMs: Date.now() + Math.max(60, maxAgeSec) * 1000,
      };
      return certs;
    } catch (error) {
      if (error instanceof FirebaseAuthProviderUnavailableError) throw error;
      lastFailure = error;
      if (attempt < 3) {
        await waitForCertRetry(250 * 2 ** (attempt - 1));
      }
    }
  }

  const detail = lastFailure instanceof Error ? lastFailure.name : 'network failure';
  throw new FirebaseAuthProviderUnavailableError(`Google Firebase signing keys could not be reached (${detail}).`);
}

export interface VerifiedFirebaseJwtClaims {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

/**
 * Cryptographically verifies a Firebase ID token using Google's RS256 x509 public certs.
 * Zero IAM dependency; works cleanly on Google-hosted Starter Tier & custom projects.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string = readFirebaseProjectId(),
): Promise<VerifiedFirebaseJwtClaims> {
  if (!expectedProjectId) {
    throw new Error('Firebase project ID is not configured on the server.');
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported or missing JWT signing algorithm/kid.');
  }

  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    iss?: string;
    aud?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    email_verified?: boolean;
    name?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== expectedProjectId) {
    throw new Error('Firebase token audience mismatch.');
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    throw new Error('Firebase token issuer mismatch.');
  }
  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    throw new Error('Firebase token subject is invalid.');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Firebase token has expired.');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Firebase token issued-at timestamp is invalid.');
  }

  let certs = await fetchGooglePublicCerts(false);
  let pem = certs[header.kid];
  if (!pem) {
    certs = await fetchGooglePublicCerts(true);
    pem = certs[header.kid];
  }
  if (!pem) {
    throw new Error('Firebase signing key was not found in Google public certificates.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = decodeBase64Url(sigB64);
  if (!verifier.verify(pem, signature)) {
    throw new Error('Invalid Firebase token signature.');
  }

  const email = typeof payload.email === 'string' ? payload.email : '';
  const displayName =
    typeof payload.name === 'string' && payload.name.trim()
      ? payload.name.trim()
      : email
        ? email.split('@')[0]
        : `User ${payload.sub.slice(0, 6)}`;

  return {
    uid: payload.sub,
    email,
    emailVerified: Boolean(payload.email_verified),
    displayName,
  };
}

export type TokenVerifierFn = (token: string) => Promise<VerifiedFirebaseJwtClaims>;
export type RoleLookupFn = (uid: string, email: string, emailVerified: boolean) => Role[];

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: AuthenticatedPrincipal;
      rawBearerToken?: string;
    }
  }
}

export function createAuthMiddleware(options: {
  verifyToken?: TokenVerifierFn;
  resolveRoles: RoleLookupFn;
}) {
  const verifyToken = options.verifyToken ?? ((t: string) => verifyFirebaseIdToken(t));
  const resolveRoles = options.resolveRoles;

  const authenticate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required. Supply a valid Firebase ID token in Authorization: Bearer <token>.',
        },
      });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      res.status(401).json({
        ok: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Empty Bearer token.',
        },
      });
      return;
    }

    try {
      const claims = await verifyToken(token);
      const roles = resolveRoles(claims.uid, claims.email, claims.emailVerified);
      req.rawBearerToken = token;
      req.principal = {
        uid: claims.uid,
        email: claims.email,
        emailVerified: claims.emailVerified,
        displayName: claims.displayName,
        roles,
        authSource: options.verifyToken ? 'test-harness' : 'firebase-jwt',
      };
      next();
    } catch (err) {
      if (err instanceof FirebaseAuthProviderUnavailableError) {
        res.status(503).json({
          ok: false,
          error: {
            code: 'AUTH_PROVIDER_UNAVAILABLE',
            message: 'Firebase could not complete token verification right now. Retry the request shortly.',
          },
        });
        return;
      }
      res.status(401).json({
        ok: false,
        error: {
          code: 'INVALID_TOKEN',
          message: err instanceof Error ? err.message : 'Invalid or expired authentication token.',
        },
      });
    }
  };

  const requireVerifiedEmail = (req: Request, res: Response, next: NextFunction): void => {
    if (!req.principal) {
      res.status(401).json({
        ok: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
      });
      return;
    }
    if (!req.principal.emailVerified) {
      res.status(403).json({
        ok: false,
        error: {
          code: 'EMAIL_NOT_VERIFIED',
          message: 'A verified email address is required for this operation.',
        },
      });
      return;
    }
    next();
  };

  const requireRoles = (allowedRoles: Role[]) => {
    return (req: Request, res: Response, next: NextFunction): void => {
      if (!req.principal) {
        res.status(401).json({
          ok: false,
          error: { code: 'UNAUTHORIZED', message: 'Authentication required.' },
        });
        return;
      }
      const hasRole = allowedRoles.some((r) => req.principal!.roles.includes(r));
      if (!hasRole) {
        res.status(403).json({
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
          },
        });
        return;
      }
      next();
    };
  };

  return {
    authenticate,
    requireVerifiedEmail,
    requireRoles,
  };
}

export function generateDeviceCredential(): {
  rawToken: string;
  tokenHash: string;
  credentialReference: string;
} {
  const secretBytes = crypto.randomBytes(24).toString('hex');
  const rawToken = `eco_dev_${secretBytes}`;
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(rawToken, salt, 32).toString('hex');
  const credentialReference = `cred_${secretBytes.slice(0, 8)}`;
  return {
    rawToken,
    tokenHash: `${salt}:${derived}`,
    credentialReference,
  };
}

export function verifyDeviceCredential(rawToken: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const actual = crypto.scryptSync(rawToken, salt, 32);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}
