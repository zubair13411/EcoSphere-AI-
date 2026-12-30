import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import { canonicalizeJson, normalizeCanonicalTimestamp } from './canonicalJson';
import { computeCurrentHash, computePayloadHash } from './hashChain';
import {
  ALLOWED_EVENT_TYPES,
  ALLOWED_SOURCE_TYPES,
  CANONICALIZATION_VERSION,
  EVENT_TYPE_CATEGORY_MAP,
  GENESIS_PREVIOUS_HASH,
  LEDGER_SCHEMA_VERSION,
  type AppendEvidenceEventInput,
  type CheckpointRecord,
  type EvidenceLedgerRecord,
  type LedgerBackupRecord,
  type LedgerEventType,
  type LedgerExportArtifactRecord,
  type LedgerSecurityEventRecord,
  type LedgerSourceType,
  type OutboxRecord,
  type VerificationResult,
} from './ledgerTypes';

const ALLOWED_EVENT_SET = new Set<string>(ALLOWED_EVENT_TYPES);
const ALLOWED_SOURCE_SET = new Set<string>(ALLOWED_SOURCE_TYPES);

function parseJsonSafe<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function mapLedgerRow(r: Record<string, unknown>): EvidenceLedgerRecord {
  return {
    id: String(r.id),
    sequenceNumber: Number(r.sequence_number),
    idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
    eventType: String(r.event_type) as LedgerEventType,
    sourceType: String(r.source_type) as LedgerSourceType,
    sourceRecordId: String(r.source_record_id),
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role),
    occurredAt: r.occurred_at ? String(r.occurred_at) : null,
    recordedAt: String(r.recorded_at),
    schemaVersion: String(r.schema_version),
    canonicalizationVersion: String(r.canonicalization_version),
    canonicalPayload: String(r.canonical_payload),
    payloadHash: String(r.payload_hash),
    previousHash: String(r.previous_hash),
    currentHash: String(r.current_hash),
    metadata: parseJsonSafe<Record<string, unknown>>(r.metadata_json, {}),
    supersedesEventId: r.supersedes_event_id ? String(r.supersedes_event_id) : null,
  };
}

function mapCheckpointRow(r: Record<string, unknown>): CheckpointRecord {
  return {
    id: String(r.id),
    ledgerId: String(r.ledger_id),
    highestSequenceNumber: Number(r.highest_sequence_number),
    latestEventId: r.latest_event_id ? String(r.latest_event_id) : null,
    latestEventHash: String(r.latest_event_hash),
    eventCount: Number(r.event_count),
    checkpointSchemaVersion: String(r.checkpoint_schema_version),
    verificationStatus: String(r.verification_status) as CheckpointRecord['verificationStatus'],
    signatureStatus: String(r.signature_status) === 'SIGNED' ? 'SIGNED' : 'UNSIGNED',
    signatureAlgorithm: r.signature_algorithm ? String(r.signature_algorithm) : null,
    signatureB64: r.signature_b64 ? String(r.signature_b64) : null,
    publicKeyFingerprint: r.public_key_fingerprint ? String(r.public_key_fingerprint) : null,
    storageFile: r.storage_file ? String(r.storage_file) : null,
    createdByUid: String(r.created_by_uid),
    createdAt: String(r.created_at),
  };
}

function mapOutboxRow(r: Record<string, unknown>): OutboxRecord {
  return {
    id: String(r.id),
    idempotencyKey: String(r.idempotency_key),
    eventType: String(r.event_type) as LedgerEventType,
    sourceType: String(r.source_type) as LedgerSourceType,
    sourceRecordId: String(r.source_record_id),
    payloadJson: String(r.payload_json),
    actorId: String(r.actor_id),
    actorRole: String(r.actor_role),
    occurredAt: r.occurred_at ? String(r.occurred_at) : null,
    metadataJson: String(r.metadata_json),
    supersedesEventId: r.supersedes_event_id ? String(r.supersedes_event_id) : null,
    status: String(r.status) as OutboxRecord['status'],
    attempts: Number(r.attempts),
    lastError: r.last_error ? String(r.last_error) : null,
    committedEventId: r.committed_event_id ? String(r.committed_event_id) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export interface ListLedgerEventsFilter {
  eventType?: string;
  sourceType?: string;
  sourceRecordId?: string;
  actorId?: string;
  search?: string;
  fromIso?: string;
  toIso?: string;
  order?: 'asc' | 'desc';
  limit?: number;
  offset?: number;
}

export class LedgerRepository {
  readonly db: BackendDatabase;

  constructor(db: BackendDatabase) {
    this.db = db;
  }

  private getLatestTipInternal(): { sequenceNumber: number; currentHash: string; id: string } | null {
    const row = this.db.db
      .prepare('SELECT id, sequence_number, current_hash FROM evidence_ledger ORDER BY sequence_number DESC LIMIT 1')
      .get() as { id?: string; sequence_number?: number; current_hash?: string } | undefined;
    if (!row || !row.id) return null;
    return {
      id: String(row.id),
      sequenceNumber: Number(row.sequence_number),
      currentHash: String(row.current_hash),
    };
  }

  /**
   * Appends a single evidence event inside the caller's existing transaction (if insideTx=true)
   * or atomically wraps it in a BEGIN IMMEDIATE transaction.
   * Enforces server-controlled sequence, timestamps, canonicalization, and SHA-256 chain linkage.
   */
  appendEvent(
    input: AppendEvidenceEventInput,
    options?: { insideTransaction?: boolean; rejectDuplicateIdempotency?: boolean },
  ): { record: EvidenceLedgerRecord; duplicate: boolean } {
    if (!ALLOWED_EVENT_SET.has(input.eventType)) {
      throw new Error(`Unsupported ledger event_type: "${input.eventType}".`);
    }
    if (!ALLOWED_SOURCE_SET.has(input.sourceType)) {
      throw new Error(`Unsupported ledger source_type: "${input.sourceType}".`);
    }
    const sourceRecordId = String(input.sourceRecordId || '').trim();
    if (!sourceRecordId || sourceRecordId.length > 160) {
      throw new Error('sourceRecordId must be a non-empty identifier up to 160 characters.');
    }
    const actorId = String(input.actorId || '').trim();
    const actorRole = String(input.actorRole || '').trim();
    if (!actorId || !actorRole) {
      throw new Error('actorId and actorRole are required.');
    }

    const occurredAt = normalizeCanonicalTimestamp(input.occurredAt ?? null);
    const canonicalPayload = canonicalizeJson(input.payload ?? {}, { rejectSecrets: true });
    const metadataJson = canonicalizeJson(input.metadata ?? {}, { rejectSecrets: true });
    const payloadHash = computePayloadHash(canonicalPayload);
    const idempotencyKey = input.idempotencyKey?.trim() || null;

    const executeAppend = () => {
      if (idempotencyKey) {
        const existing = this.db.db
          .prepare('SELECT * FROM evidence_ledger WHERE idempotency_key = ?')
          .get(idempotencyKey) as Record<string, unknown> | undefined;
        if (existing) {
          if (options?.rejectDuplicateIdempotency) {
            const err = new Error(`Duplicate idempotency_key "${idempotencyKey}".`);
            (err as Error & { code?: string }).code = 'DUPLICATE_IDEMPOTENCY_KEY';
            throw err;
          }
          return { record: mapLedgerRow(existing), duplicate: true };
        }
      }

      const tip = this.getLatestTipInternal();
      const sequenceNumber = tip ? tip.sequenceNumber + 1 : 1;
      const previousHash = tip ? tip.currentHash : GENESIS_PREVIOUS_HASH;
      const recordedAt = new Date().toISOString();
      const id = input.id?.trim() || `evl-${crypto.randomUUID()}`;
      const supersedesEventId = input.supersedesEventId?.trim() || null;

      if (supersedesEventId) {
        const target = this.db.db
          .prepare('SELECT id FROM evidence_ledger WHERE id = ?')
          .get(supersedesEventId) as { id?: string } | undefined;
        if (!target) {
          throw new Error(`supersedesEventId "${supersedesEventId}" does not reference an existing ledger event.`);
        }
      }

      const currentHash = computeCurrentHash({
        id,
        sequenceNumber,
        eventType: input.eventType,
        sourceType: input.sourceType,
        sourceRecordId,
        actorId,
        actorRole,
        occurredAt,
        recordedAt,
        schemaVersion: LEDGER_SCHEMA_VERSION,
        canonicalizationVersion: CANONICALIZATION_VERSION,
        payloadHash,
        previousHash,
        canonicalPayload,
        supersedesEventId,
      });

      this.db.db
        .prepare(
          `INSERT INTO evidence_ledger (
            id, sequence_number, idempotency_key, event_type, source_type, source_record_id,
            actor_id, actor_role, occurred_at, recorded_at, schema_version, canonicalization_version,
            canonical_payload, payload_hash, previous_hash, current_hash, metadata_json, supersedes_event_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          sequenceNumber,
          idempotencyKey,
          input.eventType,
          input.sourceType,
          sourceRecordId,
          actorId,
          actorRole,
          occurredAt,
          recordedAt,
          LEDGER_SCHEMA_VERSION,
          CANONICALIZATION_VERSION,
          canonicalPayload,
          payloadHash,
          previousHash,
          currentHash,
          metadataJson,
          supersedesEventId,
        );

      const record: EvidenceLedgerRecord = {
        id,
        sequenceNumber,
        idempotencyKey,
        eventType: input.eventType,
        sourceType: input.sourceType,
        sourceRecordId,
        actorId,
        actorRole,
        occurredAt,
        recordedAt,
        schemaVersion: LEDGER_SCHEMA_VERSION,
        canonicalizationVersion: CANONICALIZATION_VERSION,
        canonicalPayload,
        payloadHash,
        previousHash,
        currentHash,
        metadata: JSON.parse(metadataJson) as Record<string, unknown>,
        supersedesEventId,
      };
      return { record, duplicate: false };
    };

    if (options?.insideTransaction) {
      return executeAppend();
    }
    return this.db.runTransaction(executeAppend);
  }

  getEventById(id: string): EvidenceLedgerRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapLedgerRow(row) : null;
  }

  getEventBySequence(seq: number): EvidenceLedgerRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger WHERE sequence_number = ?')
      .get(seq) as Record<string, unknown> | undefined;
    return row ? mapLedgerRow(row) : null;
  }

  getLatestEvent(): EvidenceLedgerRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger ORDER BY sequence_number DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    return row ? mapLedgerRow(row) : null;
  }

  listAllEventsAsc(): EvidenceLedgerRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM evidence_ledger ORDER BY sequence_number ASC')
      .all() as Array<Record<string, unknown>>;
    return rows.map(mapLedgerRow);
  }

  listEventsInRangeAsc(startSeq: number, endSeq: number): EvidenceLedgerRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM evidence_ledger WHERE sequence_number >= ? AND sequence_number <= ? ORDER BY sequence_number ASC')
      .all(startSeq, endSeq) as Array<Record<string, unknown>>;
    return rows.map(mapLedgerRow);
  }

  listSourceHistory(sourceType: string, sourceRecordId: string): EvidenceLedgerRecord[] {
    const rows = this.db.db
      .prepare(
        'SELECT * FROM evidence_ledger WHERE source_type = ? AND source_record_id = ? ORDER BY sequence_number ASC',
      )
      .all(sourceType, sourceRecordId) as Array<Record<string, unknown>>;
    return rows.map(mapLedgerRow);
  }

  listEvents(filter: ListLedgerEventsFilter): { events: EvidenceLedgerRecord[]; total: number } {
    const where: string[] = [];
    const params: Array<string | number> = [];

    if (filter.eventType && filter.eventType.trim()) {
      where.push('event_type = ?');
      params.push(filter.eventType.trim());
    }
    if (filter.sourceType && filter.sourceType.trim()) {
      where.push('source_type = ?');
      params.push(filter.sourceType.trim());
    }
    if (filter.sourceRecordId && filter.sourceRecordId.trim()) {
      where.push('source_record_id = ?');
      params.push(filter.sourceRecordId.trim());
    }
    if (filter.actorId && filter.actorId.trim()) {
      where.push('actor_id = ?');
      params.push(filter.actorId.trim());
    }
    if (filter.fromIso && filter.fromIso.trim()) {
      where.push('recorded_at >= ?');
      params.push(filter.fromIso.trim());
    }
    if (filter.toIso && filter.toIso.trim()) {
      where.push('recorded_at <= ?');
      params.push(filter.toIso.trim());
    }
    if (filter.search && filter.search.trim()) {
      const q = `%${filter.search.trim()}%`;
      where.push('(id LIKE ? OR source_record_id LIKE ? OR event_type LIKE ? OR current_hash LIKE ?)');
      params.push(q, q, q, q);
    }

    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const countRow = this.db.db
      .prepare(`SELECT COUNT(*) AS n FROM evidence_ledger ${whereSql}`)
      .get(...params) as { n?: number } | undefined;
    const total = Number(countRow?.n ?? 0);

    const limit = Math.min(200, Math.max(1, Number(filter.limit ?? 50)));
    const offset = Math.max(0, Number(filter.offset ?? 0));
    const orderDir = filter.order === 'asc' ? 'ASC' : 'DESC';

    const rows = this.db.db
      .prepare(`SELECT * FROM evidence_ledger ${whereSql} ORDER BY sequence_number ${orderDir} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Array<Record<string, unknown>>;

    return { events: rows.map(mapLedgerRow), total };
  }

  getDashboardCounts(): {
    totalEvents: number;
    citizenReportEvents: number;
    measurementEvents: number;
    verificationEvents: number;
    interventionEvents: number;
    otherEvents: number;
    pendingOutboxCount: number;
    failedOutboxCount: number;
    checkpointsCount: number;
    unsignedCheckpointsCount: number;
  } {
    const typeRows = this.db.db
      .prepare('SELECT event_type, COUNT(*) AS n FROM evidence_ledger GROUP BY event_type')
      .all() as Array<{ event_type: string; n: number }>;

    let totalEvents = 0;
    let citizenReportEvents = 0;
    let measurementEvents = 0;
    let verificationEvents = 0;
    let interventionEvents = 0;
    let otherEvents = 0;

    for (const r of typeRows) {
      const n = Number(r.n);
      totalEvents += n;
      const cat = EVENT_TYPE_CATEGORY_MAP[r.event_type as LedgerEventType] ?? 'other';
      if (cat === 'citizen_reports') citizenReportEvents += n;
      else if (cat === 'measurements') measurementEvents += n;
      else if (cat === 'verifications') verificationEvents += n;
      else if (cat === 'interventions') interventionEvents += n;
      else otherEvents += n;
    }

    const pendingOutboxCount = Number(
      (this.db.db.prepare("SELECT COUNT(*) AS n FROM evidence_ledger_outbox WHERE status = 'PENDING'").get() as { n?: number })?.n ?? 0,
    );
    const failedOutboxCount = Number(
      (this.db.db.prepare("SELECT COUNT(*) AS n FROM evidence_ledger_outbox WHERE status = 'FAILED'").get() as { n?: number })?.n ?? 0,
    );
    const checkpointsCount = Number(
      (this.db.db.prepare('SELECT COUNT(*) AS n FROM evidence_ledger_checkpoints').get() as { n?: number })?.n ?? 0,
    );
    const unsignedCheckpointsCount = Number(
      (
        this.db.db
          .prepare("SELECT COUNT(*) AS n FROM evidence_ledger_checkpoints WHERE signature_status = 'UNSIGNED'")
          .get() as { n?: number }
      )?.n ?? 0,
    );

    return {
      totalEvents,
      citizenReportEvents,
      measurementEvents,
      verificationEvents,
      interventionEvents,
      otherEvents,
      pendingOutboxCount,
      failedOutboxCount,
      checkpointsCount,
      unsignedCheckpointsCount,
    };
  }

  // --------------------------------------------------------------------------
  // Transactional Outbox
  // --------------------------------------------------------------------------
  enqueueOutbox(input: AppendEvidenceEventInput, errorMsg?: string): OutboxRecord {
    const nowIso = new Date().toISOString();
    const id = `obx-${crypto.randomUUID().slice(0, 12)}`;
    const idempotencyKey =
      input.idempotencyKey?.trim() ||
      `obx:${input.eventType}:${input.sourceType}:${input.sourceRecordId}:${nowIso}`;
    const payloadJson = JSON.stringify(input.payload ?? {});
    const metadataJson = JSON.stringify(input.metadata ?? {});
    const status = errorMsg ? 'FAILED' : 'PENDING';
    this.db.db
      .prepare(
        `INSERT INTO evidence_ledger_outbox (
          id, idempotency_key, event_type, source_type, source_record_id, payload_json,
          actor_id, actor_role, occurred_at, metadata_json, supersedes_event_id,
          status, attempts, last_error, committed_event_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
        ON CONFLICT(idempotency_key) DO UPDATE SET
          attempts = evidence_ledger_outbox.attempts + 1,
          last_error = excluded.last_error,
          status = excluded.status,
          updated_at = excluded.updated_at`,
      )
      .run(
        id,
        idempotencyKey,
        input.eventType,
        input.sourceType,
        input.sourceRecordId,
        payloadJson,
        input.actorId,
        input.actorRole,
        input.occurredAt ?? null,
        metadataJson,
        input.supersedesEventId ?? null,
        status,
        errorMsg ? 1 : 0,
        errorMsg ?? null,
        nowIso,
        nowIso,
      );
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger_outbox WHERE idempotency_key = ?')
      .get(idempotencyKey) as Record<string, unknown>;
    return mapOutboxRow(row);
  }

  markOutboxCommitted(outboxId: string, eventId: string): void {
    this.db.db
      .prepare(
        `UPDATE evidence_ledger_outbox
         SET status = 'COMMITTED', committed_event_id = ?, last_error = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(eventId, new Date().toISOString(), outboxId);
  }

  markOutboxFailed(outboxId: string, errMsg: string): void {
    this.db.db
      .prepare(
        `UPDATE evidence_ledger_outbox
         SET status = 'FAILED', attempts = attempts + 1, last_error = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(errMsg.slice(0, 500), new Date().toISOString(), outboxId);
  }

  listOutbox(status?: string, limit = 100): OutboxRecord[] {
    const rows = status
      ? (this.db.db
          .prepare('SELECT * FROM evidence_ledger_outbox WHERE status = ? ORDER BY updated_at DESC LIMIT ?')
          .all(status, limit) as Array<Record<string, unknown>>)
      : (this.db.db
          .prepare('SELECT * FROM evidence_ledger_outbox ORDER BY updated_at DESC LIMIT ?')
          .all(limit) as Array<Record<string, unknown>>);
    return rows.map(mapOutboxRow);
  }

  // --------------------------------------------------------------------------
  // Checkpoints (append-only)
  // --------------------------------------------------------------------------
  saveCheckpoint(cp: CheckpointRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO evidence_ledger_checkpoints (
          id, ledger_id, highest_sequence_number, latest_event_id, latest_event_hash,
          event_count, checkpoint_schema_version, verification_status, signature_status,
          signature_algorithm, signature_b64, public_key_fingerprint, storage_file,
          created_by_uid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        cp.id,
        cp.ledgerId,
        cp.highestSequenceNumber,
        cp.latestEventId,
        cp.latestEventHash,
        cp.eventCount,
        cp.checkpointSchemaVersion,
        cp.verificationStatus,
        cp.signatureStatus,
        cp.signatureAlgorithm,
        cp.signatureB64,
        cp.publicKeyFingerprint,
        cp.storageFile,
        cp.createdByUid,
        cp.createdAt,
      );
  }

  getCheckpoint(id: string): CheckpointRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger_checkpoints WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return row ? mapCheckpointRow(row) : null;
  }

  getLatestCheckpoint(): CheckpointRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger_checkpoints ORDER BY highest_sequence_number DESC, created_at DESC LIMIT 1')
      .get() as Record<string, unknown> | undefined;
    return row ? mapCheckpointRow(row) : null;
  }

  listCheckpoints(limit = 50): CheckpointRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM evidence_ledger_checkpoints ORDER BY highest_sequence_number DESC, created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map(mapCheckpointRow);
  }

  // --------------------------------------------------------------------------
  // Verifications
  // --------------------------------------------------------------------------
  saveVerificationResult(res: VerificationResult, triggeredByUid: string): VerificationResult {
    const id = res.id || `ver-${crypto.randomUUID().slice(0, 12)}`;
    const stored: VerificationResult = { ...res, id };
    this.db.db
      .prepare(
        `INSERT INTO evidence_ledger_verifications (
          id, mode, status, first_invalid_sequence, affected_event_id, expected_hash, actual_hash,
          failure_category, total_examined, valid_count, invalid_count, unsupported_count,
          range_start, range_end, source_type, source_record_id, checkpoint_id,
          summary_message, result_json, triggered_by_uid, verified_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        stored.mode,
        stored.status,
        stored.firstInvalidSequence,
        stored.affectedEventId,
        stored.expectedHash,
        stored.actualHash,
        stored.failureCategory,
        stored.totalExamined,
        stored.validCount,
        stored.invalidCount,
        stored.unsupportedCount,
        stored.rangeStart,
        stored.rangeEnd,
        stored.sourceType,
        stored.sourceRecordId,
        stored.checkpointId,
        stored.summaryMessage,
        JSON.stringify({ ...stored, findings: stored.findings.slice(0, 500) }),
        triggeredByUid,
        stored.verifiedAt,
      );
    return stored;
  }

  getLatestVerification(): VerificationResult | null {
    const row = this.db.db
      .prepare('SELECT result_json FROM evidence_ledger_verifications WHERE mode = ? ORDER BY verified_at DESC LIMIT 1')
      .get('full') as { result_json?: string } | undefined;
    if (!row?.result_json) return null;
    return parseJsonSafe<VerificationResult | null>(row.result_json, null);
  }

  listVerifications(limit = 25): Array<Omit<VerificationResult, 'findings'> & { triggeredByUid: string }> {
    const rows = this.db.db
      .prepare(
        `SELECT id, mode, status, first_invalid_sequence, affected_event_id, expected_hash, actual_hash,
                failure_category, total_examined, valid_count, invalid_count, unsupported_count,
                range_start, range_end, source_type, source_record_id, checkpoint_id,
                summary_message, triggered_by_uid, verified_at
         FROM evidence_ledger_verifications ORDER BY verified_at DESC LIMIT ?`,
      )
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      mode: String(r.mode) as VerificationResult['mode'],
      status: String(r.status) as VerificationResult['status'],
      verifiedAt: String(r.verified_at),
      totalExamined: Number(r.total_examined),
      validCount: Number(r.valid_count),
      invalidCount: Number(r.invalid_count),
      unsupportedCount: Number(r.unsupported_count),
      firstInvalidSequence: r.first_invalid_sequence === null ? null : Number(r.first_invalid_sequence),
      affectedEventId: r.affected_event_id ? String(r.affected_event_id) : null,
      expectedHash: r.expected_hash ? String(r.expected_hash) : null,
      actualHash: r.actual_hash ? String(r.actual_hash) : null,
      failureCategory: r.failure_category ? (String(r.failure_category) as VerificationResult['failureCategory']) : null,
      summaryMessage: String(r.summary_message),
      rangeStart: r.range_start === null ? null : Number(r.range_start),
      rangeEnd: r.range_end === null ? null : Number(r.range_end),
      sourceType: r.source_type ? String(r.source_type) : null,
      sourceRecordId: r.source_record_id ? String(r.source_record_id) : null,
      checkpointId: r.checkpoint_id ? String(r.checkpoint_id) : null,
      orphanedSourceReferences: [],
      triggeredByUid: String(r.triggered_by_uid),
    }));
  }

  // --------------------------------------------------------------------------
  // Backups
  // --------------------------------------------------------------------------
  saveBackup(b: LedgerBackupRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO evidence_ledger_backups (
          id, snapshot_dir, sqlite_path, sqlite_sha256, size_bytes, highest_sequence_number,
          latest_event_hash, sqlite_integrity_ok, ledger_verification_status,
          external_retention_note, created_by_uid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        b.id,
        b.snapshotDir,
        b.sqlitePath,
        b.sqliteSha256,
        b.sizeBytes,
        b.highestSequenceNumber,
        b.latestEventHash,
        b.sqliteIntegrityOk ? 1 : 0,
        b.ledgerVerificationStatus,
        b.externalRetentionNote,
        b.createdByUid,
        b.createdAt,
      );
  }

  getBackup(id: string): LedgerBackupRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger_backups WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      snapshotDir: String(row.snapshot_dir),
      sqlitePath: String(row.sqlite_path),
      sqliteSha256: String(row.sqlite_sha256),
      sizeBytes: Number(row.size_bytes),
      highestSequenceNumber: Number(row.highest_sequence_number),
      latestEventHash: String(row.latest_event_hash),
      sqliteIntegrityOk: Number(row.sqlite_integrity_ok) === 1,
      ledgerVerificationStatus: String(row.ledger_verification_status) as LedgerBackupRecord['ledgerVerificationStatus'],
      externalRetentionNote: String(row.external_retention_note),
      createdByUid: String(row.created_by_uid),
      createdAt: String(row.created_at),
    };
  }

  listBackups(limit = 30): LedgerBackupRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM evidence_ledger_backups ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      snapshotDir: String(row.snapshot_dir),
      sqlitePath: String(row.sqlite_path),
      sqliteSha256: String(row.sqlite_sha256),
      sizeBytes: Number(row.size_bytes),
      highestSequenceNumber: Number(row.highest_sequence_number),
      latestEventHash: String(row.latest_event_hash),
      sqliteIntegrityOk: Number(row.sqlite_integrity_ok) === 1,
      ledgerVerificationStatus: String(row.ledger_verification_status) as LedgerBackupRecord['ledgerVerificationStatus'],
      externalRetentionNote: String(row.external_retention_note),
      createdByUid: String(row.created_by_uid),
      createdAt: String(row.created_at),
    }));
  }

  // --------------------------------------------------------------------------
  // Security Events
  // --------------------------------------------------------------------------
  logSecurityEvent(ev: Omit<LedgerSecurityEventRecord, 'id' | 'createdAt'>): void {
    this.db.db
      .prepare(
        `INSERT INTO evidence_ledger_security_events (
          id, actor_uid, actor_role, event_category, action, outcome,
          target_type, target_id, detail_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        `lsec-${crypto.randomUUID().slice(0, 12)}`,
        ev.actorUid,
        ev.actorRole,
        ev.eventCategory,
        ev.action,
        ev.outcome,
        ev.targetType,
        ev.targetId,
        JSON.stringify(ev.detail ?? {}),
        new Date().toISOString(),
      );
  }

  listSecurityEvents(limit = 100): LedgerSecurityEventRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM evidence_ledger_security_events ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      actorUid: String(r.actor_uid),
      actorRole: String(r.actor_role),
      eventCategory: String(r.event_category) as LedgerSecurityEventRecord['eventCategory'],
      action: String(r.action),
      outcome: String(r.outcome) as LedgerSecurityEventRecord['outcome'],
      targetType: r.target_type ? String(r.target_type) : null,
      targetId: r.target_id ? String(r.target_id) : null,
      detail: parseJsonSafe<Record<string, unknown>>(r.detail_json, {}),
      createdAt: String(r.created_at),
    }));
  }

  // --------------------------------------------------------------------------
  // Exports
  // --------------------------------------------------------------------------
  saveExportArtifact(art: LedgerExportArtifactRecord): void {
    this.db.db
      .prepare(
        `INSERT INTO evidence_ledger_exports (
          id, format, file_name, safe_storage_name, mime_type, size_bytes, sha256,
          is_complete_ledger, event_count, range_start, range_end, checkpoint_id,
          created_by_uid, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        art.id,
        art.format,
        art.fileName,
        art.safeStorageName,
        art.mimeType,
        art.sizeBytes,
        art.sha256,
        art.isCompleteLedger ? 1 : 0,
        art.eventCount,
        art.rangeStart,
        art.rangeEnd,
        art.checkpointId,
        art.createdByUid,
        art.createdAt,
      );
  }

  getExportArtifact(id: string): LedgerExportArtifactRecord | null {
    const row = this.db.db
      .prepare('SELECT * FROM evidence_ledger_exports WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: String(row.id),
      format: String(row.format) as LedgerExportArtifactRecord['format'],
      fileName: String(row.file_name),
      safeStorageName: String(row.safe_storage_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      sha256: String(row.sha256),
      isCompleteLedger: Number(row.is_complete_ledger) === 1,
      eventCount: Number(row.event_count),
      rangeStart: row.range_start === null ? null : Number(row.range_start),
      rangeEnd: row.range_end === null ? null : Number(row.range_end),
      checkpointId: row.checkpoint_id ? String(row.checkpoint_id) : null,
      createdByUid: String(row.created_by_uid),
      createdAt: String(row.created_at),
    };
  }

  listExportArtifacts(limit = 30): LedgerExportArtifactRecord[] {
    const rows = this.db.db
      .prepare('SELECT * FROM evidence_ledger_exports ORDER BY created_at DESC LIMIT ?')
      .all(limit) as Array<Record<string, unknown>>;
    return rows.map((row) => ({
      id: String(row.id),
      format: String(row.format) as LedgerExportArtifactRecord['format'],
      fileName: String(row.file_name),
      safeStorageName: String(row.safe_storage_name),
      mimeType: String(row.mime_type),
      sizeBytes: Number(row.size_bytes),
      sha256: String(row.sha256),
      isCompleteLedger: Number(row.is_complete_ledger) === 1,
      eventCount: Number(row.event_count),
      rangeStart: row.range_start === null ? null : Number(row.range_start),
      rangeEnd: row.range_end === null ? null : Number(row.range_end),
      checkpointId: row.checkpoint_id ? String(row.checkpoint_id) : null,
      createdByUid: String(row.created_by_uid),
      createdAt: String(row.created_at),
    }));
  }

  // --------------------------------------------------------------------------
  // Canonical source record existence & reconciliation checks
  // --------------------------------------------------------------------------
  sourceRecordExists(sourceType: string, sourceRecordId: string): boolean {
    try {
      switch (sourceType) {
        case 'citizen_report':
          return Boolean(this.db.db.prepare('SELECT 1 FROM reports WHERE id = ?').get(sourceRecordId));
        case 'scientific_measurement':
          return Boolean(
            this.db.db.prepare('SELECT 1 FROM environmental_measurements WHERE id = ?').get(sourceRecordId),
          );
        case 'verification_decision':
          return Boolean(
            this.db.db.prepare('SELECT 1 FROM verification_reviews WHERE id = ?').get(sourceRecordId) ||
              this.db.db.prepare('SELECT 1 FROM disputes WHERE id = ?').get(sourceRecordId) ||
              this.db.db.prepare('SELECT 1 FROM appeals WHERE id = ?').get(sourceRecordId),
          );
        case 'intervention':
          return Boolean(this.db.db.prepare('SELECT 1 FROM interventions WHERE id = ?').get(sourceRecordId));
        case 'hydrology_analysis':
          return Boolean(
            this.db.db.prepare('SELECT 1 FROM hydrology_analysis_runs WHERE id = ?').get(sourceRecordId),
          );
        case 'satellite_analysis':
          return Boolean(
            this.db.db.prepare('SELECT 1 FROM satellite_analysis_runs WHERE id = ?').get(sourceRecordId),
          );
        case 'soil_sample':
          return Boolean(
            this.db.db.prepare('SELECT 1 FROM soil_samples WHERE id = ?').get(sourceRecordId),
          );
        case 'sensor_device':
          return Boolean(
            this.db.db.prepare('SELECT 1 FROM environmental_devices WHERE device_id = ?').get(sourceRecordId),
          );
        case 'comparison_dataset':
          return Boolean(
            this.db.db.prepare('SELECT 1 FROM comparison_datasets WHERE id = ?').get(sourceRecordId),
          );
        case 'evidence_ledger_correction':
          return true;
        default:
          return false;
      }
    } catch {
      return false;
    }
  }

  getReconciliationReport(): {
    reports: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    verificationReviews: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    scientificMeasurements: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    interventions: { totalCanonical: number; ledgeredCount: number; missingIds: string[] };
    pendingOutboxCount: number;
    failedOutboxCount: number;
  } {
    const check = (table: string, sourceType: string) => {
      try {
        const canonicalRows = this.db.db.prepare(`SELECT id FROM ${table}`).all() as Array<{ id: string }>;
        const ledgerRows = this.db.db
          .prepare('SELECT DISTINCT source_record_id FROM evidence_ledger WHERE source_type = ?')
          .all(sourceType) as Array<{ source_record_id: string }>;
        const ledgerSet = new Set(ledgerRows.map((r) => String(r.source_record_id)));
        const missingIds = canonicalRows.map((r) => String(r.id)).filter((id) => !ledgerSet.has(id));
        return {
          totalCanonical: canonicalRows.length,
          ledgeredCount: canonicalRows.length - missingIds.length,
          missingIds: missingIds.slice(0, 100),
        };
      } catch {
        return { totalCanonical: 0, ledgeredCount: 0, missingIds: [] };
      }
    };

    const counts = this.getDashboardCounts();
    return {
      reports: check('reports', 'citizen_report'),
      verificationReviews: check('verification_reviews', 'verification_decision'),
      scientificMeasurements: check('environmental_measurements', 'scientific_measurement'),
      interventions: check('interventions', 'intervention'),
      pendingOutboxCount: counts.pendingOutboxCount,
      failedOutboxCount: counts.failedOutboxCount,
    };
  }
}
