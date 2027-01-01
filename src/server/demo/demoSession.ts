import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Request, Response, Router } from 'express';
import { BackendDatabase } from '../db';
import { CollaborationPgDatabase } from '../collaboration/pgDatabase';
import type { AuthenticatedPrincipal } from '../types';

export const DEMO_COOKIE_NAME = 'ecosphere_demo_sid';
export const DEMO_SESSION_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours idle TTL
// Each active demo includes an isolated SQLite DB and a PostgreSQL WASM sandbox.
// Keep the production cap small enough for Render's 512 MiB container.
export const DEMO_MAX_ACTIVE_SESSIONS = process.env.NODE_ENV === 'production' ? 2 : 200;
export const DEMO_MAX_MUTATIONS_PER_SESSION = 180;
export const DEMO_SANDBOX_ROOT_DIR = path.join(os.tmpdir(), 'ecosphere-demo-sandboxes');

export interface ShowcaseIdentity {
  uid: string;
  email: string;
  displayName: string;
  accountBadge: 'DEMO ACCOUNT';
  organizationName: string;
  organizationId: string;
  areaOfInterest: string;
  bio: string;
  roles: ['member', 'researcher', 'reviewer', 'admin'];
}

export const SHOWCASE_USER_IDENTITY: ShowcaseIdentity = {
  uid: 'demo-showcase-researcher',
  email: 'showcase-researcher@demo.ecosphere.invalid',
  displayName: 'EcoSphere Showcase Researcher',
  accountBadge: 'DEMO ACCOUNT',
  organizationName: 'EcoSphere Demonstration Research Institute',
  organizationId: 'org-demo-institute',
  areaOfInterest: 'Sample Creek Basin & Regional Restoration Sites',
  bio: 'Unified showcase researcher account demonstrating end-to-end environmental monitoring, verification, modeling, collaboration, and deployment planning inside an isolated sandbox.',
  roles: ['member', 'researcher', 'reviewer', 'admin'],
};

export interface DemoSandboxInstance {
  sessionId: string;
  internalToken: string;
  storageDir: string;
  exportsDir: string;
  sqliteDb: BackendDatabase;
  pgDb: CollaborationPgDatabase;
  sandboxRouter: Router;
  createdAtMs: number;
  lastAccessedAtMs: number;
  expiresAtMs: number;
  mutationCount: number;
  seedManifest: Record<string, unknown>;
}

export function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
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

export function readDemoSessionIdFromRequest(req: Request): string | null {
  const cookies = parseCookieHeader(req.headers.cookie);
  const raw = cookies[DEMO_COOKIE_NAME];
  if (!raw || !/^demo_[a-f0-9]{32}$/.test(raw)) {
    return null;
  }
  return raw;
}

export function setDemoSessionCookie(req: Request, res: Response, sessionId: string): void {
  const maxAgeSec = Math.floor(DEMO_SESSION_TTL_MS / 1000);
  const https = isHttpsRequest(req);
  const sameSiteAttrs = https ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax';
  const cookie = `${DEMO_COOKIE_NAME}=${encodeURIComponent(sessionId)}; Path=/api/v1/demo; HttpOnly; ${sameSiteAttrs}; Max-Age=${maxAgeSec}`;
  res.append('Set-Cookie', cookie);
}

export function clearDemoSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const sameSiteAttrs = https ? 'Secure; SameSite=None; Partitioned' : 'SameSite=Lax';
  const cookie = `${DEMO_COOKIE_NAME}=; Path=/api/v1/demo; HttpOnly; ${sameSiteAttrs}; Max-Age=0`;
  res.append('Set-Cookie', cookie);
}

export function isCsrfSafeForDemoRequest(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const xrw = String(req.headers['x-requested-with'] || '');
  if (xrw === 'EcoSphere-Demo' || xrw === 'EcoSphere-F19') {
    return true;
  }

  const origin = req.headers.origin;
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const host = String(req.headers.host || '')
      .trim()
      .toLowerCase();
    return (Boolean(forwardedHost) && originHost === forwardedHost) || (Boolean(host) && originHost === host);
  } catch {
    return false;
  }
}

export function buildDemoPrincipal(): AuthenticatedPrincipal {
  return {
    uid: SHOWCASE_USER_IDENTITY.uid,
    email: SHOWCASE_USER_IDENTITY.email,
    emailVerified: true,
    displayName: SHOWCASE_USER_IDENTITY.displayName,
    roles: [...SHOWCASE_USER_IDENTITY.roles],
    authSource: 'test-harness',
  };
}

export class DemoSandboxStore {
  private readonly sessions = new Map<string, DemoSandboxInstance>();
  private readonly cleanupTimer: ReturnType<typeof setInterval>;

  constructor(private readonly rootDir = DEMO_SANDBOX_ROOT_DIR) {
    fs.mkdirSync(this.rootDir, { recursive: true });
    this.cleanupTimer = setInterval(() => {
      void this.sweepExpired();
    }, 5 * 60 * 1000);
    if (typeof this.cleanupTimer.unref === 'function') {
      this.cleanupTimer.unref();
    }
  }

  generateSessionId(): string {
    return `demo_${crypto.randomBytes(16).toString('hex')}`;
  }

  getActiveCount(): number {
    return this.sessions.size;
  }

  get(sessionId: string): DemoSandboxInstance | null {
    const inst = this.sessions.get(sessionId);
    if (!inst) return null;
    const now = Date.now();
    if (now > inst.expiresAtMs) {
      void this.destroy(sessionId);
      return null;
    }
    inst.lastAccessedAtMs = now;
    inst.expiresAtMs = now + DEMO_SESSION_TTL_MS;
    return inst;
  }

  async reserveSlot(): Promise<void> {
    while (this.sessions.size >= DEMO_MAX_ACTIVE_SESSIONS) {
      let oldestId: string | null = null;
      let oldestAccess = Infinity;
      for (const [id, entry] of this.sessions.entries()) {
        if (entry.lastAccessedAtMs < oldestAccess) {
          oldestAccess = entry.lastAccessedAtMs;
          oldestId = id;
        }
      }
      if (!oldestId) return;
      await this.destroy(oldestId);
    }
  }

  async put(inst: DemoSandboxInstance): Promise<void> {
    if (!this.sessions.has(inst.sessionId)) {
      await this.reserveSlot();
    }
    this.sessions.set(inst.sessionId, inst);
  }

  async destroy(sessionId: string): Promise<boolean> {
    const existing = this.sessions.get(sessionId);
    if (!existing) return false;
    this.sessions.delete(sessionId);
    try {
      await existing.pgDb.close();
    } catch {
      // Ignore cleanup errors on shutdown
    }
    try {
      existing.sqliteDb.close();
    } catch {
      // Ignore cleanup errors on shutdown
    }
    try {
      const resolvedRoot = path.resolve(this.rootDir);
      const resolvedDir = path.resolve(existing.storageDir);
      if (resolvedDir.startsWith(resolvedRoot + path.sep)) {
        fs.rmSync(resolvedDir, { recursive: true, force: true });
      }
    } catch {
      // Best-effort temp cleanup
    }
    return true;
  }

  async sweepExpired(): Promise<number> {
    const now = Date.now();
    const expiredIds: string[] = [];
    for (const [id, inst] of this.sessions.entries()) {
      if (now > inst.expiresAtMs) {
        expiredIds.push(id);
      }
    }
    for (const id of expiredIds) {
      await this.destroy(id);
    }
    return expiredIds.length;
  }

  async destroyAll(): Promise<void> {
    clearInterval(this.cleanupTimer);
    const ids = Array.from(this.sessions.keys());
    for (const id of ids) {
      await this.destroy(id);
    }
  }
}
