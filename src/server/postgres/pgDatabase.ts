import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import pg from 'pg';

const { Pool } = pg;

export interface PgQueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount: number;
}

export interface PgQueryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<PgQueryResult<T>>;
}

export type PostgresDriverMode = 'pg' | 'pglite';

export interface ProductionPgOptions {
  connectionString?: string;
  pglitePath?: string; // ':memory:' or directory path
  migrationsDir?: string;
  maxPoolSize?: number;
  ssl?: boolean;
  driver?: PostgresDriverMode;
}

export interface WorkerLeaseRecord {
  leaseName: string;
  holderId: string;
  acquiredAt: string;
  renewedAt: string;
  expiresAt: string;
}

export interface RealtimeOutboxEvent {
  eventId: number;
  eventType: string;
  deviceId: string | null;
  payload: Record<string, unknown>;
  createdAt: string;
}

export interface AppliedMigrationInfo {
  version: string;
  checksumSha256: string;
  appliedNow: boolean;
}

export interface PgHealthSummary {
  ok: boolean;
  driver: PostgresDriverMode;
  tableCount: number;
  migrationCount: number;
  latencyMs: number;
  error?: string;
}

export function resolvePostgresConnectionString(): string | null {
  const explicit =
    process.env.DATABASE_URL?.trim() ||
    process.env.CLOUD_SQL_DATABASE_URL?.trim() ||
    process.env.F19_PG_CONNECTION_STRING?.trim();
  if (explicit && !explicit.startsWith('MY_')) {
    return explicit;
  }

  const host = process.env.PGHOST?.trim();
  const database = process.env.PGDATABASE?.trim();
  const user = process.env.PGUSER?.trim();
  if (host && database && user) {
    const port = process.env.PGPORT?.trim() || '5432';
    const password = process.env.PGPASSWORD ?? '';
    const encUser = encodeURIComponent(user);
    const encPass = encodeURIComponent(password);
    const encDb = encodeURIComponent(database);
    // Support Cloud SQL Unix socket paths (e.g. /cloudsql/project:region:instance)
    if (host.startsWith('/')) {
      return `postgresql://${encUser}:${encPass}@localhost/${encDb}?host=${encodeURIComponent(host)}`;
    }
    return `postgresql://${encUser}:${encPass}@${host}:${port}/${encDb}`;
  }

  return null;
}

/**
 * Splits a SQL migration script into executable top-level statements while respecting
 * single-quoted strings, dollar-quoted PL/pgSQL blocks ($$ ... $$), and -- line comments.
 */
export function splitSqlStatements(script: string): string[] {
  const statements: string[] = [];
  let current = '';
  let inSingle = false;
  let inLineComment = false;
  let dollarTag: string | null = null;

  for (let i = 0; i < script.length; i++) {
    const ch = script[i];
    const next = script[i + 1] ?? '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }

    if (dollarTag) {
      if (script.startsWith(dollarTag, i)) {
        current += dollarTag;
        i += dollarTag.length - 1;
        dollarTag = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (inSingle) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i++;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      i++;
      continue;
    }

    if (ch === "'") {
      inSingle = true;
      current += ch;
      continue;
    }

    if (ch === '$') {
      const rest = script.slice(i);
      const tagMatch = rest.match(/^(\$[a-zA-Z0-9_]*\$)/);
      if (tagMatch) {
        dollarTag = tagMatch[1];
        current += dollarTag;
        i += dollarTag.length - 1;
        continue;
      }
    }

    if (ch === ';') {
      const trimmed = current.trim();
      if (trimmed.length > 0) {
        statements.push(trimmed);
      }
      current = '';
      continue;
    }

    current += ch;
  }

  const tail = current.trim();
  if (tail.length > 0) {
    statements.push(tail);
  }
  return statements;
}

export class ProductionPgDatabase implements PgQueryable {
  readonly driver: PostgresDriverMode;
  readonly migrationsDir: string;
  private pool: pg.Pool | null = null;
  private pglite: PGlite | null = null;
  private listenClient: pg.PoolClient | null = null;
  private realtimeUnsubscribe: (() => Promise<void>) | null = null;
  private initialized = false;
  private closed = false;

  constructor(private readonly options: ProductionPgOptions = {}) {
    this.migrationsDir = path.resolve(
      options.migrationsDir ?? path.join(process.cwd(), 'migrations', 'postgres'),
    );

    const connStr = options.connectionString ?? resolvePostgresConnectionString();
    if (options.driver === 'pglite' || (!connStr && options.pglitePath)) {
      this.driver = 'pglite';
      const dataPath = options.pglitePath === ':memory:' ? undefined : options.pglitePath;
      if (dataPath) {
        fs.mkdirSync(dataPath, { recursive: true });
      }
      this.pglite = new PGlite(dataPath);
    } else if (connStr) {
      this.driver = 'pg';
      const useSsl =
        options.ssl ??
        (process.env.PGSSL === 'true' ||
          process.env.PGSSL === 'require' ||
          (connStr.includes('sslmode=require') && !connStr.includes('host=%2Fcloudsql')));
      this.pool = new Pool({
        connectionString: connStr,
        max: options.maxPoolSize ?? Number(process.env.PG_POOL_MAX || 10),
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
        ssl: useSsl ? { rejectUnauthorized: true } : undefined,
      });
      this.pool.on('error', (error: Error) => {
        const code =
          typeof (error as NodeJS.ErrnoException).code === 'string'
            ? (error as NodeJS.ErrnoException).code
            : undefined;
        console.error(JSON.stringify({
          event: 'postgres_pool_idle_client_error',
          message: 'An idle PostgreSQL pool connection was disconnected unexpectedly.',
          code,
        }));
      });
    } else {
      throw new Error(
        'PostgreSQL configuration missing. Provide DATABASE_URL / PGHOST+PGDATABASE+PGUSER or explicit pglitePath for embedded testing.',
      );
    }
  }

  async query<T = Record<string, unknown>>(
    sql: string,
    params: unknown[] = [],
  ): Promise<PgQueryResult<T>> {
    if (this.closed) {
      throw new Error('ProductionPgDatabase is closed.');
    }
    if (this.pool) {
      const res = await this.pool.query(sql, params);
      return {
        rows: (res.rows ?? []) as T[],
        rowCount: res.rowCount ?? res.rows?.length ?? 0,
      };
    }
    const res = await this.pglite!.query<T>(sql, params);
    return {
      rows: (res.rows ?? []) as T[],
      rowCount: res.affectedRows ?? res.rows?.length ?? 0,
    };
  }

  async execScript(script: string): Promise<void> {
    if (this.pglite) {
      await this.pglite.exec(script);
      return;
    }
    const stmts = splitSqlStatements(script);
    for (const stmt of stmts) {
      await this.query(stmt);
    }
  }

  async transaction<T>(fn: (tx: PgQueryable) => Promise<T>): Promise<T> {
    if (this.pool) {
      const client = await this.pool.connect();
      try {
        await client.query('BEGIN');
        const tx: PgQueryable = {
          query: async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
            const res = await client.query(sql, params);
            return {
              rows: (res.rows ?? []) as R[],
              rowCount: res.rowCount ?? res.rows?.length ?? 0,
            };
          },
        };
        const result = await fn(tx);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK');
        throw err;
      } finally {
        client.release();
      }
    }

    // PGlite single-connection transaction
    return await this.pglite!.transaction(async (rawTx) => {
      const tx: PgQueryable = {
        query: async <R = Record<string, unknown>>(sql: string, params: unknown[] = []) => {
          const res = await rawTx.query<R>(sql, params);
          return {
            rows: (res.rows ?? []) as R[],
            rowCount: res.affectedRows ?? res.rows?.length ?? 0,
          };
        },
      };
      return await fn(tx);
    });
  }

  async runMigrations(): Promise<AppliedMigrationInfo[]> {
    if (!fs.existsSync(this.migrationsDir)) {
      throw new Error(`PostgreSQL migrations directory missing: ${this.migrationsDir}`);
    }

    await this.query(`
      CREATE TABLE IF NOT EXISTS ecosphere_schema_migrations (
        version TEXT PRIMARY KEY,
        checksum_sha256 TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

    const appliedRows = await this.query<{ version: string; checksum_sha256: string }>(
      'SELECT version, checksum_sha256 FROM ecosphere_schema_migrations ORDER BY version',
    );
    const appliedMap = new Map(appliedRows.rows.map((r) => [r.version, r.checksum_sha256]));

    const files = fs
      .readdirSync(this.migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const results: AppliedMigrationInfo[] = [];

    for (const file of files) {
      const fullPath = path.join(this.migrationsDir, file);
      const sql = fs.readFileSync(fullPath, 'utf8');
      const checksum = crypto.createHash('sha256').update(sql, 'utf8').digest('hex');

      const existingChecksum = appliedMap.get(file);
      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Migration checksum mismatch for ${file}: expected ${existingChecksum}, got ${checksum}.`,
          );
        }
        results.push({ version: file, checksumSha256: checksum, appliedNow: false });
        continue;
      }

      const statements = splitSqlStatements(sql);
      await this.transaction(async (tx) => {
        for (const stmt of statements) {
          await tx.query(stmt);
        }
        await tx.query(
          'INSERT INTO ecosphere_schema_migrations (version, checksum_sha256) VALUES ($1, $2)',
          [file, checksum],
        );
      });

      results.push({ version: file, checksumSha256: checksum, appliedNow: true });
    }

    this.initialized = true;
    return results;
  }

  /**
   * Read-only production startup check for deployments where migrations are applied
   * separately with an owner credential and the app uses a least-privilege role.
   * Verifies every checked-in migration file exists in the DB tracker with its exact checksum.
   */
  async verifyMigrations(): Promise<AppliedMigrationInfo[]> {
    if (!fs.existsSync(this.migrationsDir)) {
      throw new Error(`PostgreSQL migrations directory missing: ${this.migrationsDir}`);
    }

    const appliedRows = await this.query<{ version: string; checksum_sha256: string }>(
      'SELECT version, checksum_sha256 FROM ecosphere_schema_migrations ORDER BY version',
    );
    const appliedMap = new Map(appliedRows.rows.map((row) => [row.version, row.checksum_sha256]));
    const files = fs
      .readdirSync(this.migrationsDir)
      .filter((file) => file.endsWith('.sql'))
      .sort();

    const results: AppliedMigrationInfo[] = [];
    for (const file of files) {
      const sql = fs.readFileSync(path.join(this.migrationsDir, file), 'utf8');
      const checksum = crypto.createHash('sha256').update(sql, 'utf8').digest('hex');
      const appliedChecksum = appliedMap.get(file);
      if (!appliedChecksum) {
        throw new Error(`PostgreSQL migration is missing: ${file}. Apply migrations before starting the service.`);
      }
      if (appliedChecksum !== checksum) {
        throw new Error(`PostgreSQL migration checksum mismatch for ${file}; refusing startup.`);
      }
      results.push({ version: file, checksumSha256: checksum, appliedNow: false });
    }

    const unexpected = [...appliedMap.keys()].filter((version) => !files.includes(version));
    if (unexpected.length > 0) {
      throw new Error(`PostgreSQL contains migrations not present in this build: ${unexpected.join(', ')}`);
    }

    return results;
  }

  async listTables(): Promise<string[]> {
    const res = await this.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
       ORDER BY table_name`,
    );
    return res.rows.map((r) => r.table_name);
  }

  async acquireWorkerLease(
    leaseName: string,
    holderId: string,
    ttlSeconds = 45,
    metadata: Record<string, unknown> = {},
  ): Promise<WorkerLeaseRecord | null> {
    const res = await this.query<{
      lease_name: string;
      holder_id: string;
      acquired_at: string | Date;
      renewed_at: string | Date;
      expires_at: string | Date;
    }>(
      `INSERT INTO worker_leases (lease_name, holder_id, acquired_at, renewed_at, expires_at, metadata_json)
       VALUES ($1, $2, NOW(), NOW(), NOW() + ($3 || ' seconds')::interval, $4::jsonb)
       ON CONFLICT (lease_name) DO UPDATE
         SET holder_id = EXCLUDED.holder_id,
             acquired_at = CASE
               WHEN worker_leases.holder_id = EXCLUDED.holder_id THEN worker_leases.acquired_at
               ELSE NOW()
             END,
             renewed_at = NOW(),
             expires_at = NOW() + ($3 || ' seconds')::interval,
             metadata_json = EXCLUDED.metadata_json
       WHERE worker_leases.holder_id = EXCLUDED.holder_id
          OR worker_leases.expires_at < NOW()
       RETURNING lease_name, holder_id, acquired_at, renewed_at, expires_at`,
      [leaseName, holderId, String(Math.max(5, Math.round(ttlSeconds))), JSON.stringify(metadata)],
    );

    const row = res.rows[0];
    if (!row) return null;
    return {
      leaseName: row.lease_name,
      holderId: row.holder_id,
      acquiredAt: new Date(row.acquired_at).toISOString(),
      renewedAt: new Date(row.renewed_at).toISOString(),
      expiresAt: new Date(row.expires_at).toISOString(),
    };
  }

  async renewWorkerLease(leaseName: string, holderId: string, ttlSeconds = 45): Promise<boolean> {
    const res = await this.query(
      `UPDATE worker_leases
       SET renewed_at = NOW(),
           expires_at = NOW() + ($3 || ' seconds')::interval
       WHERE lease_name = $1 AND holder_id = $2`,
      [leaseName, holderId, String(Math.max(5, Math.round(ttlSeconds)))],
    );
    return res.rowCount > 0;
  }

  async releaseWorkerLease(leaseName: string, holderId: string): Promise<boolean> {
    const res = await this.query(
      'DELETE FROM worker_leases WHERE lease_name = $1 AND holder_id = $2',
      [leaseName, holderId],
    );
    return res.rowCount > 0;
  }

  async publishRealtimeEvent(
    eventType: string,
    payload: Record<string, unknown>,
    deviceId: string | null = null,
    tx?: PgQueryable,
  ): Promise<RealtimeOutboxEvent> {
    const exec = tx ?? this;
    const res = await exec.query<{
      event_id: string | number;
      event_type: string;
      device_id: string | null;
      payload_json: Record<string, unknown>;
      created_at: string | Date;
    }>(
      `INSERT INTO realtime_event_outbox (event_type, device_id, payload_json)
       VALUES ($1, $2, $3::jsonb)
       RETURNING event_id, event_type, device_id, payload_json, created_at`,
      [eventType, deviceId, JSON.stringify(payload)],
    );
    const row = res.rows[0];
    return {
      eventId: Number(row.event_id),
      eventType: row.event_type,
      deviceId: row.device_id,
      payload: row.payload_json,
      createdAt: new Date(row.created_at).toISOString(),
    };
  }

  async listRealtimeEventsSince(afterEventId: number, limit = 100): Promise<RealtimeOutboxEvent[]> {
    const res = await this.query<{
      event_id: string | number;
      event_type: string;
      device_id: string | null;
      payload_json: Record<string, unknown>;
      created_at: string | Date;
    }>(
      `SELECT event_id, event_type, device_id, payload_json, created_at
       FROM realtime_event_outbox
       WHERE event_id > $1
       ORDER BY event_id ASC
       LIMIT $2`,
      [afterEventId, limit],
    );
    return res.rows.map((row) => ({
      eventId: Number(row.event_id),
      eventType: row.event_type,
      deviceId: row.device_id,
      payload: row.payload_json,
      createdAt: new Date(row.created_at).toISOString(),
    }));
  }

  async subscribeRealtimeNotifications(
    onNotify: (msg: { eventId?: number; eventType?: string; deviceId?: string | null }) => void,
  ): Promise<() => Promise<void>> {
    if (this.realtimeUnsubscribe) {
      throw new Error('A PostgreSQL realtime notification subscription is already active.');
    }

    if (this.pool) {
      type ListenClientEntry = {
        client: pg.PoolClient;
        notificationHandler: (notification: pg.Notification) => void;
        errorHandler: (error: Error) => void;
        released: boolean;
        failed: boolean;
      };

      let activeEntry: ListenClientEntry | null = null;
      let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
      let reconnectDelayMs = 1_000;
      let connecting = false;
      let initialReady = false;
      let closed = false;

      const releaseEntry = (entry: ListenClientEntry, destroy: boolean): void => {
        if (entry.released) return;
        entry.released = true;
        entry.client.off('notification', entry.notificationHandler);
        entry.client.off('error', entry.errorHandler);
        if (activeEntry === entry) activeEntry = null;
        if (this.listenClient === entry.client) this.listenClient = null;
        try {
          entry.client.release(destroy);
        } catch {
          // A client that emitted an error may already have been removed from the pool.
        }
      };

      const scheduleReconnect = (): void => {
        if (closed || !initialReady || reconnectTimer) return;
        const delay = reconnectDelayMs;
        reconnectDelayMs = Math.min(30_000, reconnectDelayMs * 2);
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null;
          void connectAndListen(false);
        }, delay);
        reconnectTimer.unref?.();
      };

      const connectAndListen = async (isInitialConnection: boolean): Promise<void> => {
        if (closed || this.closed) return;
        if (connecting) {
          scheduleReconnect();
          return;
        }
        connecting = true;
        let entry: ListenClientEntry | null = null;
        try {
          const pool = this.pool;
          if (!pool) throw new Error('PostgreSQL connection pool is unavailable.');
          const client = await pool.connect();
          if (closed || this.closed) {
            try {
              client.release();
            } catch {
              // Ignore release during shutdown.
            }
            return;
          }

          entry = {
            client,
            released: false,
            failed: false,
            notificationHandler: (notification: pg.Notification) => {
              if (notification.channel !== 'ecosphere_realtime' || !notification.payload) return;
              try {
                onNotify(JSON.parse(notification.payload));
              } catch {
                try {
                  onNotify({});
                } catch {
                  // Notification callbacks must never destabilize the PostgreSQL client.
                }
              }
            },
            errorHandler: (error: Error) => {
              if (!entry || entry.released) return;
              entry.failed = true;
              const code =
                typeof (error as NodeJS.ErrnoException).code === 'string'
                  ? (error as NodeJS.ErrnoException).code
                  : undefined;
              console.error(JSON.stringify({
                event: 'postgres_realtime_listener_disconnected',
                message: 'The PostgreSQL realtime listener disconnected; reconnecting with outbox catch-up.',
                code,
              }));
              releaseEntry(entry, true);
              scheduleReconnect();
            },
          };

          activeEntry = entry;
          this.listenClient = client;
          client.on('notification', entry.notificationHandler);
          // A dedicated PoolClient must always handle its own errors. Otherwise an
          // expected Neon/PG connection reset emits an unhandled EventEmitter error.
          client.on('error', entry.errorHandler);
          await client.query('LISTEN ecosphere_realtime');

          if (entry.failed || closed || this.closed) {
            releaseEntry(entry, entry.failed);
            return;
          }

          reconnectDelayMs = 1_000;
          if (isInitialConnection) {
            initialReady = true;
          } else {
            // LISTEN/NOTIFY is only a wake-up signal. Replay the durable outbox
            // after every reconnect so notifications missed while offline are recovered.
            try {
              onNotify({});
            } catch {
              // The event bus can retry on a later notification/reconnect.
            }
          }
        } catch (error) {
          if (entry) releaseEntry(entry, true);
          if (isInitialConnection) {
            throw error;
          }
          const code =
            typeof (error as NodeJS.ErrnoException)?.code === 'string'
              ? (error as NodeJS.ErrnoException).code
              : undefined;
          console.error(JSON.stringify({
            event: 'postgres_realtime_listener_reconnect_failed',
            message: 'The PostgreSQL realtime listener could not reconnect; retrying with backoff.',
            code,
          }));
          scheduleReconnect();
        } finally {
          connecting = false;
        }
      };

      await connectAndListen(true);

      let unsubscribe: () => Promise<void>;
      unsubscribe = async () => {
        if (closed) return;
        closed = true;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        const entry = activeEntry;
        if (entry) {
          if (!entry.failed) {
            try {
              await entry.client.query('UNLISTEN ecosphere_realtime');
            } catch {
              // Ignore connection loss during shutdown.
            }
          }
          releaseEntry(entry, entry.failed);
        }
        if (this.realtimeUnsubscribe === unsubscribe) {
          this.realtimeUnsubscribe = null;
        }
      };

      this.realtimeUnsubscribe = unsubscribe;
      return unsubscribe;
    }

    // PGlite supports LISTEN/NOTIFY directly on its embedded engine
    const unsub = await this.pglite!.listen('ecosphere_realtime', (payload) => {
      try {
        onNotify(JSON.parse(payload));
      } catch {
        try {
          onNotify({});
        } catch {
          // Ignore notification callback failures.
        }
      }
    });
    let pgliteUnsubscribed = false;
    const unsubscribe = async () => {
      if (pgliteUnsubscribed) return;
      pgliteUnsubscribed = true;
      await unsub();
      if (this.realtimeUnsubscribe === unsubscribe) {
        this.realtimeUnsubscribe = null;
      }
    };
    this.realtimeUnsubscribe = unsubscribe;
    return unsubscribe;
  }

  async healthCheck(): Promise<PgHealthSummary> {
    const start = Date.now();
    try {
      await this.query('SELECT 1 AS ok');
      const tables = await this.listTables();
      let migrationCount = 0;
      if (tables.includes('ecosphere_schema_migrations')) {
        const mRes = await this.query<{ n: string | number }>(
          'SELECT COUNT(*) AS n FROM ecosphere_schema_migrations',
        );
        migrationCount = Number(mRes.rows[0]?.n ?? 0);
      }
      return {
        ok: true,
        driver: this.driver,
        tableCount: tables.length,
        migrationCount,
        latencyMs: Date.now() - start,
      };
    } catch (err) {
      return {
        ok: false,
        driver: this.driver,
        tableCount: 0,
        migrationCount: 0,
        latencyMs: Date.now() - start,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  isInitialized(): boolean {
    return this.initialized;
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    if (this.realtimeUnsubscribe) {
      const unsubscribe = this.realtimeUnsubscribe;
      this.realtimeUnsubscribe = null;
      await unsubscribe();
    }
    if (this.listenClient) {
      try {
        this.listenClient.release();
      } catch {
        // ignore
      }
      this.listenClient = null;
    }
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite) {
      await this.pglite.close();
      this.pglite = null;
    }
  }
}
