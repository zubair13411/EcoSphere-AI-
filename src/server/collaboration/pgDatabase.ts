import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

const { Pool } = pg;

export interface PgQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface PgExecutor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PgQueryResult<T>>;
}

export const F19_MIGRATION_VERSION = '001_f19_collaboration_portal_v1';

const F19_SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS f19_schema_migrations (
    version TEXT PRIMARY KEY,
    description TEXT NOT NULL,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS collab_users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT,
    password_algo TEXT,
    firebase_uid TEXT UNIQUE,
    auth_provider TEXT NOT NULL CHECK (auth_provider IN ('LOCAL_ARGON2ID', 'FIREBASE_LINKED', 'HYBRID')),
    email_verified BOOLEAN NOT NULL DEFAULT FALSE,
    platform_roles JSONB NOT NULL DEFAULT '["member"]'::jsonb,
    affiliation TEXT NOT NULL DEFAULT '',
    bio TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS collab_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    token_hash TEXT NOT NULL UNIQUE,
    auth_method TEXT NOT NULL DEFAULT 'LOCAL_SESSION',
    ip_hint TEXT NOT NULL DEFAULT '',
    user_agent_hint TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_sessions_user ON collab_sessions(user_id)`,
  `CREATE TABLE IF NOT EXISTS collab_password_reset_tokens (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS organizations (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    org_type TEXT NOT NULL CHECK (org_type IN (
      'RESEARCH_INSTITUTION','SCHOOL','UNIVERSITY','LABORATORY',
      'ENVIRONMENTAL_ORG','NGO','INDEPENDENT_GROUP','GOVERNMENT_AGENCY','PARTNER'
    )),
    description TEXT NOT NULL DEFAULT '',
    country TEXT NOT NULL DEFAULT '',
    location TEXT NOT NULL DEFAULT '',
    website TEXT,
    contact_email TEXT,
    logo_url TEXT,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
    verification_status TEXT NOT NULL DEFAULT 'UNVERIFIED' CHECK (verification_status IN ('UNVERIFIED', 'VERIFIED')),
    owner_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS organization_memberships (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    role TEXT NOT NULL CHECK (role IN (
      'OWNER','ADMIN','MEMBER','EDUCATION_COORDINATOR','LAB_CONTRIBUTOR','EXTERNAL_COLLABORATOR','VIEWER'
    )),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('INVITED','ACTIVE','SUSPENDED','REMOVED')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_org_members_user ON organization_memberships(user_id, status)`,
  `CREATE TABLE IF NOT EXISTS workspaces (
    id TEXT PRIMARY KEY,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    purpose TEXT NOT NULL DEFAULT '',
    admin_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    visibility TEXT NOT NULL DEFAULT 'ORGANIZATION' CHECK (visibility IN ('PRIVATE','ORGANIZATION','SHARED')),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ARCHIVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_workspaces_org ON workspaces(organization_id, status)`,
  `CREATE TABLE IF NOT EXISTS workspace_memberships (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    role TEXT NOT NULL CHECK (role IN ('ADMIN','RESEARCHER','CONTRIBUTOR','VIEWER')),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('INVITED','ACTIVE','SUSPENDED','REMOVED')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (workspace_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_ws_members_user ON workspace_memberships(user_id, status)`,
  `CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    objectives TEXT NOT NULL DEFAULT '',
    research_questions JSONB NOT NULL DEFAULT '[]'::jsonb,
    lead_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    category TEXT NOT NULL DEFAULT 'General Environmental Research',
    environmental_domains JSONB NOT NULL DEFAULT '[]'::jsonb,
    start_date DATE,
    target_end_date DATE,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('DRAFT','ACTIVE','ON_HOLD','COMPLETED','ARCHIVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_projects_ws ON projects(workspace_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_f19_projects_org ON projects(organization_id, status)`,
  `CREATE TABLE IF NOT EXISTS project_memberships (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    source_organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
    role TEXT NOT NULL CHECK (role IN (
      'LEAD','RESEARCHER','LAB_CONTRIBUTOR','EDUCATION_COORDINATOR','EXTERNAL_COLLABORATOR','VIEWER'
    )),
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('INVITED','ACTIVE','SUSPENDED','REMOVED')),
    joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, user_id)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_proj_members_user ON project_memberships(user_id, status)`,
  `CREATE TABLE IF NOT EXISTS invitations (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL CHECK (target_type IN ('ORGANIZATION','WORKSPACE','PROJECT')),
    target_id TEXT NOT NULL,
    organization_id TEXT REFERENCES organizations(id) ON DELETE RESTRICT,
    workspace_id TEXT REFERENCES workspaces(id) ON DELETE RESTRICT,
    project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT,
    invited_email TEXT NOT NULL,
    invited_user_id TEXT REFERENCES collab_users(id) ON DELETE SET NULL,
    invited_by_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    assigned_role TEXT NOT NULL,
    message TEXT NOT NULL DEFAULT '',
    token_hash TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACCEPTED','REJECTED','EXPIRED','REVOKED')),
    expires_at TIMESTAMPTZ NOT NULL,
    responded_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_invitations_email ON invitations(LOWER(invited_email), status)`,
  `CREATE INDEX IF NOT EXISTS idx_f19_invitations_target ON invitations(target_type, target_id, status)`,
  `CREATE TABLE IF NOT EXISTS milestones (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    start_date DATE,
    due_date DATE,
    completed_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (status IN ('NOT_STARTED','IN_PROGRESS','AT_RISK','COMPLETED','CANCELLED')),
    owner_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    requires_evidence BOOLEAN NOT NULL DEFAULT FALSE,
    requires_lead_approval BOOLEAN NOT NULL DEFAULT FALSE,
    approved_by_user_id TEXT REFERENCES collab_users(id) ON DELETE SET NULL,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_milestones_project ON milestones(project_id, status)`,
  `CREATE TABLE IF NOT EXISTS milestone_dependencies (
    milestone_id TEXT NOT NULL REFERENCES milestones(id) ON DELETE RESTRICT,
    depends_on_milestone_id TEXT NOT NULL REFERENCES milestones(id) ON DELETE RESTRICT,
    PRIMARY KEY (milestone_id, depends_on_milestone_id),
    CHECK (milestone_id <> depends_on_milestone_id)
  )`,
  `CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    milestone_id TEXT REFERENCES milestones(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    creator_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    primary_owner_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW','MEDIUM','HIGH','URGENT')),
    status TEXT NOT NULL DEFAULT 'TODO' CHECK (status IN ('BACKLOG','TODO','IN_PROGRESS','BLOCKED','IN_REVIEW','DONE')),
    start_date DATE,
    due_date DATE,
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_tasks_project ON tasks(project_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_f19_tasks_owner ON tasks(primary_owner_user_id, status)`,
  `CREATE TABLE IF NOT EXISTS task_assignments (
    id TEXT PRIMARY KEY,
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    assignment_role TEXT NOT NULL CHECK (assignment_role IN ('PRIMARY_OWNER','COLLABORATOR')),
    assigned_by_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    removed_at TIMESTAMPTZ
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_task_assignments_task ON task_assignments(task_id)`,
  `CREATE TABLE IF NOT EXISTS task_dependencies (
    task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    depends_on_task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE RESTRICT,
    created_by_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (task_id, depends_on_task_id),
    CHECK (task_id <> depends_on_task_id)
  )`,
  `CREATE TABLE IF NOT EXISTS evidence_items (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
    organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'Field Observation',
    source_type TEXT NOT NULL CHECK (source_type IN ('UPLOAD','ECOSPHERE_REF')),
    source_module TEXT,
    source_record_id TEXT,
    uploaded_by_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    access_level TEXT NOT NULL DEFAULT 'PRIVATE' CHECK (access_level IN ('PRIVATE','PROJECT','WORKSPACE','ORGANIZATION','SPECIFIC')),
    current_version INT NOT NULL DEFAULT 1,
    availability_status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (availability_status IN ('ACTIVE','MISSING','ARCHIVED')),
    malware_scan_status TEXT NOT NULL DEFAULT 'NOT_SCANNED_UNAVAILABLE',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_evidence_project ON evidence_items(project_id, access_level)`,
  `CREATE TABLE IF NOT EXISTS evidence_versions (
    id TEXT PRIMARY KEY,
    evidence_id TEXT NOT NULL REFERENCES evidence_items(id) ON DELETE RESTRICT,
    version_number INT NOT NULL,
    storage_rel_path TEXT,
    original_file_name TEXT,
    mime_type TEXT,
    size_bytes INT,
    sha256 TEXT,
    version_notes TEXT NOT NULL DEFAULT '',
    uploaded_by_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (evidence_id, version_number)
  )`,
  `CREATE TABLE IF NOT EXISTS evidence_access_grants (
    id TEXT PRIMARY KEY,
    evidence_id TEXT NOT NULL REFERENCES evidence_items(id) ON DELETE RESTRICT,
    grantee_type TEXT NOT NULL CHECK (grantee_type IN ('USER','ORGANIZATION','WORKSPACE','PROJECT')),
    grantee_id TEXT NOT NULL,
    granted_by_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    capabilities JSONB NOT NULL DEFAULT '["VIEW_META","VIEW"]'::jsonb,
    reason TEXT NOT NULL DEFAULT '',
    expires_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED','EXPIRED')),
    revoked_at TIMESTAMPTZ,
    revoked_by_user_id TEXT REFERENCES collab_users(id) ON DELETE SET NULL,
    revocation_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_grants_evidence ON evidence_access_grants(evidence_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_f19_grants_grantee ON evidence_access_grants(grantee_type, grantee_id, status)`,
  `CREATE TABLE IF NOT EXISTS evidence_permission_events (
    id TEXT PRIMARY KEY,
    evidence_id TEXT NOT NULL REFERENCES evidence_items(id) ON DELETE RESTRICT,
    grant_id TEXT REFERENCES evidence_access_grants(id) ON DELETE SET NULL,
    actor_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL CHECK (event_type IN ('GRANTED','MODIFIED','REVOKED','EXPIRED','VIEWED','DOWNLOADED','DENIED')),
    target_summary TEXT NOT NULL,
    capabilities JSONB NOT NULL DEFAULT '[]'::jsonb,
    reason TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_perm_events_evidence ON evidence_permission_events(evidence_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS project_comments (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    task_id TEXT REFERENCES tasks(id) ON DELETE RESTRICT,
    evidence_id TEXT REFERENCES evidence_items(id) ON DELETE RESTRICT,
    author_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_comments_project ON project_comments(project_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS collaboration_activity (
    id TEXT PRIMARY KEY,
    organization_id TEXT REFERENCES organizations(id) ON DELETE RESTRICT,
    workspace_id TEXT REFERENCES workspaces(id) ON DELETE RESTRICT,
    project_id TEXT REFERENCES projects(id) ON DELETE RESTRICT,
    actor_user_id TEXT REFERENCES collab_users(id) ON DELETE SET NULL,
    actor_name TEXT NOT NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    summary TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_activity_created ON collaboration_activity(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS collab_audit_events (
    id TEXT PRIMARY KEY,
    actor_user_id TEXT REFERENCES collab_users(id) ON DELETE SET NULL,
    actor_email TEXT NOT NULL DEFAULT '',
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('ALLOW','DENY','SUCCESS','FAILURE')),
    reason TEXT NOT NULL DEFAULT '',
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_audit_created ON collab_audit_events(created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS collab_notifications (
    id TEXT PRIMARY KEY,
    recipient_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    event_type TEXT NOT NULL,
    title TEXT NOT NULL,
    summary TEXT NOT NULL DEFAULT '',
    link TEXT NOT NULL DEFAULT '/app/collaboration',
    resource_type TEXT NOT NULL DEFAULT '',
    resource_id TEXT NOT NULL DEFAULT '',
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE INDEX IF NOT EXISTS idx_f19_notif_recipient ON collab_notifications(recipient_user_id, created_at DESC)`,
  `CREATE TABLE IF NOT EXISTS source_module_references (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE RESTRICT,
    milestone_id TEXT REFERENCES milestones(id) ON DELETE SET NULL,
    evidence_id TEXT REFERENCES evidence_items(id) ON DELETE SET NULL,
    source_module TEXT NOT NULL,
    source_record_id TEXT NOT NULL,
    source_record_type TEXT NOT NULL,
    source_version TEXT NOT NULL DEFAULT '',
    linked_by_user_id TEXT NOT NULL REFERENCES collab_users(id) ON DELETE RESTRICT,
    access_notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, source_module, source_record_id)
  )`,
  `CREATE TABLE IF NOT EXISTS storage_object_manifest (
    id TEXT PRIMARY KEY,
    backend TEXT NOT NULL CHECK (backend IN ('local', 'gcs', 'neon')),
    bucket_name TEXT,
    object_key TEXT NOT NULL,
    privacy_class TEXT NOT NULL CHECK (privacy_class IN ('private', 'public_derivative')),
    content_type TEXT NOT NULL,
    size_bytes BIGINT NOT NULL CHECK (size_bytes >= 0),
    sha256 TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    owner_uid TEXT,
    metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (backend, object_key)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_storage_manifest_entity
    ON storage_object_manifest (entity_type, entity_id)`,
  `CREATE INDEX IF NOT EXISTS idx_storage_manifest_sha256
    ON storage_object_manifest (sha256)`,
  `INSERT INTO f19_schema_migrations (version, description)
   VALUES ('${F19_MIGRATION_VERSION}', 'F19 Multi-Stakeholder Research & Collaboration Intelligence Portal PostgreSQL schema')
   ON CONFLICT (version) DO NOTHING`,
];

export interface CollaborationPgDatabaseOptions {
  dataDir?: string;
  storageDir?: string;
  inMemory?: boolean;
  forceExternal?: boolean;
  /** Store an isolated in-memory-mode database under the supplied temporary session directory. */
  temporaryDisk?: boolean;
}

/**
 * Dual-mode PostgreSQL persistence layer for F19:
 * - Uses external node-postgres Pool when PGHOST/PGDATABASE/PGUSER or F19_PG_CONNECTION_STRING is configured.
 * - Otherwise uses embedded Apache-2.0 PGlite (real PostgreSQL WASM engine) persisted under <dataDir>/f19-postgres.
 */
export class CollaborationPgDatabase implements PgExecutor {
  public readonly mode: 'pg-external' | 'pglite-embedded' | 'pglite-memory';
  public readonly storageDir: string;
  private readonly pgDataPath: string | null = null;
  private pool: pg.Pool | null = null;
  private pglite: PGlite | null = null;
  private initPromise: Promise<void> | null = null;
  private closed = false;

  constructor(options: CollaborationPgDatabaseOptions = {}) {
    const baseDataDir = path.resolve(
      process.cwd(),
      options.dataDir ?? process.env.ECOSPHERE_DATA_DIR ?? '.ecosphere-data',
    );
    this.storageDir = path.resolve(
      options.storageDir ?? path.join(baseDataDir, 'f19-evidence-objects'),
    );

    const resolvedConnStr =
      process.env.F19_PG_CONNECTION_STRING?.trim() ||
      process.env.DATABASE_URL?.trim() ||
      process.env.CLOUD_SQL_DATABASE_URL?.trim() ||
      '';

    const hasExternalEnv = Boolean(
      !options.inMemory &&
        ((resolvedConnStr && !resolvedConnStr.startsWith('MY_')) ||
          (process.env.PGHOST?.trim() &&
            process.env.PGDATABASE?.trim() &&
            process.env.PGUSER?.trim())),
    );

    if (options.inMemory) {
      this.mode = 'pglite-memory';
      if (options.temporaryDisk && options.storageDir) {
        this.pgDataPath = path.join(this.storageDir, 'pglite-data');
      }
    } else if (hasExternalEnv || options.forceExternal) {
      this.mode = 'pg-external';
    } else {
      this.mode = 'pglite-embedded';
    }

    if (this.mode === 'pg-external') {
      const connStr = resolvedConnStr && !resolvedConnStr.startsWith('MY_') ? resolvedConnStr : '';
      const poolMax = Number(process.env.PG_POOL_MAX || 10);
      const useSsl =
        process.env.PGSSL === 'true' ||
        process.env.PGSSL === 'require' ||
        (connStr.includes('sslmode=require') && !connStr.includes('host=%2Fcloudsql'));
      this.pool = connStr
        ? new Pool({
            connectionString: connStr,
            max: Number.isFinite(poolMax) && poolMax > 0 ? poolMax : 10,
            idleTimeoutMillis: 30_000,
            ssl: useSsl ? { rejectUnauthorized: true } : undefined,
          })
        : new Pool({
            host: process.env.PGHOST,
            port: Number(process.env.PGPORT || 5432),
            database: process.env.PGDATABASE,
            user: process.env.PGUSER,
            password: process.env.PGPASSWORD,
            ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : false,
            max: Number.isFinite(poolMax) && poolMax > 0 ? poolMax : 10,
            idleTimeoutMillis: 30_000,
          });
    } else if (this.mode === 'pglite-embedded') {
      this.pgDataPath = path.join(baseDataDir, 'f19-postgres');
    }

    if (!options.inMemory || options.storageDir) {
      fs.mkdirSync(this.storageDir, { recursive: true });
    }
  }

  private isPgDataDirIntact(dirPath: string): boolean {
    if (!fs.existsSync(dirPath)) return true;
    const entries = fs.readdirSync(dirPath);
    if (entries.length === 0) return true;
    const pgVersion = path.join(dirPath, 'PG_VERSION');
    const pgControl = path.join(dirPath, 'global', 'pg_control');
    const baseDir = path.join(dirPath, 'base');
    return fs.existsSync(pgVersion) && fs.existsSync(pgControl) && fs.existsSync(baseDir);
  }

  private resetEmbeddedPgDataDir(dirPath: string): void {
    fs.rmSync(dirPath, { recursive: true, force: true });
    fs.mkdirSync(dirPath, { recursive: true });
  }

  private async openEmbeddedPglite(allowReset: boolean): Promise<void> {
    if (this.mode === 'pglite-memory') {
      if (!this.pglite) {
        if (this.pgDataPath) {
          // Demo sessions are disposable, but the PostgreSQL WASM heap must not
          // keep every page in Node memory. Use a per-session temp directory and
          // a small PostgreSQL cache profile on Render's 512 MiB service.
          const compactOptions = {
            dataDir: this.pgDataPath,
            initialMemory: 64 * 1024 * 1024,
            startParams: [
              ...PGlite.defaultStartParams,
              '-c', 'shared_buffers=16MB',
              '-c', 'work_mem=4MB',
              '-c', 'maintenance_work_mem=16MB',
              '-c', 'max_wal_size=32MB',
              '-c', 'min_wal_size=8MB',
            ],
          };
          if (!this.isPgDataDirIntact(this.pgDataPath)) {
            this.resetEmbeddedPgDataDir(this.pgDataPath);
          } else {
            fs.mkdirSync(this.pgDataPath, { recursive: true });
          }
          try {
            this.pglite = new PGlite(compactOptions);
            await this.pglite.waitReady;
          } catch (err) {
            await this.pglite?.close().catch(() => {});
            this.pglite = null;
            if (!allowReset) throw err;
            this.resetEmbeddedPgDataDir(this.pgDataPath);
            this.pglite = new PGlite(compactOptions);
            await this.pglite.waitReady;
          }
          return;
        }
        this.pglite = new PGlite();
      }
      await this.pglite.waitReady;
      return;
    }

    if (this.mode !== 'pglite-embedded' || !this.pgDataPath) return;

    if (!this.isPgDataDirIntact(this.pgDataPath)) {
      console.warn('[f19-pg] Incomplete embedded PostgreSQL data directory detected; reinitializing.');
      this.resetEmbeddedPgDataDir(this.pgDataPath);
    } else {
      fs.mkdirSync(this.pgDataPath, { recursive: true });
    }

    try {
      if (!this.pglite) {
        this.pglite = new PGlite(this.pgDataPath);
      }
      await this.pglite.waitReady;
    } catch (err) {
      if (this.pglite) {
        await this.pglite.close().catch(() => {});
        this.pglite = null;
      }
      if (!allowReset) throw err;
      console.warn(
        '[f19-pg] Embedded PostgreSQL failed to start; recreating data directory:',
        err instanceof Error ? err.message.slice(0, 160) : String(err).slice(0, 160),
      );
      this.resetEmbeddedPgDataDir(this.pgDataPath);
      this.pglite = new PGlite(this.pgDataPath);
      await this.pglite.waitReady;
    }
  }

  public async ensureInitialized(): Promise<void> {
    if (this.closed) {
      throw new Error('Collaboration PostgreSQL database has been closed.');
    }
    if (!this.initPromise) {
      // A pre-applied schema is only meaningful for an external PostgreSQL service.
      // Isolated PGlite databases (including showcase demo sessions) must always
      // create their own schema, even when production skips external migrations.
      const runDatabaseMigrations =
        this.mode !== 'pg-external' ||
        (process.env.RUN_DATABASE_MIGRATIONS ?? 'true').trim().toLowerCase() !== 'false';
      const initialize = runDatabaseMigrations
        ? this.runMigrations()
        : this.verifyPreAppliedSchema();
      this.initPromise = initialize.catch((err) => {
        this.initPromise = null;
        throw err;
      });
    }
    return this.initPromise;
  }

  private async runMigrations(): Promise<void> {
    if (this.mode !== 'pg-external') {
      await this.openEmbeddedPglite(true);
    }
    await this.runInTransactionInternal(async (tx) => {
      for (const stmt of F19_SCHEMA_STATEMENTS) {
        await tx.query(stmt);
      }
    });
  }

  private async verifyPreAppliedSchema(): Promise<void> {
    if (this.mode !== 'pg-external') {
      throw new Error('RUN_DATABASE_MIGRATIONS=false requires an external PostgreSQL database.');
    }
    const migration = await this.rawQuery<{ version: string }>(
      'SELECT version FROM f19_schema_migrations WHERE version = $1',
      [F19_MIGRATION_VERSION],
    );
    if (migration.rows.length !== 1) {
      throw new Error('F19 PostgreSQL migration is missing. Apply the collaboration schema before starting the service.');
    }

    const requiredTables = F19_SCHEMA_STATEMENTS
      .map((statement) => statement.match(/CREATE TABLE IF NOT EXISTS\s+([a-zA-Z0-9_]+)/i)?.[1])
      .filter((name): name is string => Boolean(name));
    const tableCheck = await this.rawQuery<{ table_count: string | number }>(
      `SELECT COUNT(*)::int AS table_count
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = ANY($1::text[])`,
      [requiredTables],
    );
    if (Number(tableCheck.rows[0]?.table_count ?? 0) !== requiredTables.length) {
      throw new Error('F19 PostgreSQL schema is incomplete. Apply the collaboration migration before starting the service.');
    }
  }

  public async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<PgQueryResult<T>> {
    await this.ensureInitialized();
    return this.rawQuery<T>(sql, params);
  }

  private async rawQuery<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<PgQueryResult<T>> {
    try {
      if (this.pool) {
        const res = await this.pool.query(sql, params);
        return {
          rows: res.rows as T[],
          rowCount: res.rowCount ?? res.rows.length,
        };
      }
      if (this.pglite) {
        const res = await this.pglite.query<T>(sql, params);
        return {
          rows: res.rows,
          rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0),
        };
      }
      throw new Error('PostgreSQL engine not initialized.');
    } catch (err) {
      console.error('[f19-pg] query error:', err instanceof Error ? err.message : String(err));
      throw new Error('A database operation failed.', { cause: err });
    }
  }

  private async runInTransactionInternal<R>(fn: (tx: PgExecutor) => Promise<R>): Promise<R> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn({
          query: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
            const res = await client.query(sql, params);
            return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
          },
        });
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    }
    if (this.pglite) {
      await this.pglite.waitReady;
      return this.pglite.transaction(async (tx) => {
        return fn({
          query: async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
            const res = await tx.query<T>(sql, params);
            return { rows: res.rows, rowCount: res.rows.length > 0 ? res.rows.length : (res.affectedRows ?? 0) };
          },
        });
      });
    }
    throw new Error('PostgreSQL engine not initialized.');
  }

  public async transaction<R>(fn: (tx: PgExecutor) => Promise<R>): Promise<R> {
    await this.ensureInitialized();
    try {
      return await this.runInTransactionInternal(fn);
    } catch (err) {
      if (err instanceof Error && err.message === 'A database operation failed.') {
        throw err;
      }
      // Preserve application errors thrown explicitly inside transactions
      throw err;
    }
  }

  public async checkHealth(): Promise<{ ok: boolean; version: string | null }> {
    try {
      const res = await this.query<{ version: string }>('SELECT version() AS version');
      return { ok: true, version: res.rows[0]?.version ?? null };
    } catch {
      return { ok: false, version: null };
    }
  }

  public async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.pool) {
      await this.pool.end().catch(() => {});
    }
    if (this.pglite) {
      await this.pglite.close().catch(() => {});
    }
  }
}
