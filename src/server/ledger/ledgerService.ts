import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { BackendDatabase } from '../db';
import {
  buildCheckpointSigningMessage,
  readCheckpointSigningConfig,
  sha256HexFromBytes,
  signCheckpointPayload,
  verifyCheckpointSignature,
  verifyLedgerChain,
} from './hashChain';
import { LedgerRepository } from './ledgerRepository';
import {
  CANONICALIZATION_VERSION,
  CHECKPOINT_SCHEMA_VERSION,
  GENESIS_PREVIOUS_HASH,
  HASH_CHAIN_VERSION,
  LEDGER_IDENTIFIER,
  LEDGER_SCHEMA_VERSION,
  LEDGER_TAMPER_EVIDENT_NOTICE,
  type AppendEvidenceEventInput,
  type CheckpointRecord,
  type EvidenceLedgerRecord,
  type LedgerBackupRecord,
  type LedgerExportArtifactRecord,
  type VerificationMode,
  type VerificationResult,
} from './ledgerTypes';

function escapeCsvCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  let s = String(val);
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export class LedgerService {
  readonly db: BackendDatabase;
  readonly repo: LedgerRepository;

  constructor(db: BackendDatabase) {
    this.db = db;
    this.repo = new LedgerRepository(db);
  }

  /**
   * Reliable integration helper used inside an existing transaction (same DB atomicity)
   * with safe fallback into evidence_ledger_outbox if called outside a transaction and an error occurs.
   */
  recordIntegrationEvent(
    input: AppendEvidenceEventInput,
    options?: { insideTransaction?: boolean },
  ): EvidenceLedgerRecord | null {
    if (options?.insideTransaction) {
      return this.repo.appendEvent(input, { insideTransaction: true }).record;
    }
    try {
      return this.repo.appendEvent(input, { insideTransaction: false }).record;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ledger integration write failed';
      try {
        this.repo.enqueueOutbox(input, msg);
      } catch {
        // Re-throw nothing silently only if outbox succeeds; otherwise surface error
        throw err;
      }
      return null;
    }
  }

  retryOutboxEvents(actorUid: string, actorRole: string): {
    processed: number;
    committed: number;
    failed: number;
    results: Array<{ outboxId: string; status: string; eventId?: string; error?: string }>;
  } {
    const items = [
      ...this.repo.listOutbox('PENDING', 100),
      ...this.repo.listOutbox('FAILED', 100),
    ];
    let committed = 0;
    let failed = 0;
    const results: Array<{ outboxId: string; status: string; eventId?: string; error?: string }> = [];

    for (const item of items) {
      try {
        const out = this.repo.appendEvent({
          idempotencyKey: item.idempotencyKey,
          eventType: item.eventType,
          sourceType: item.sourceType,
          sourceRecordId: item.sourceRecordId,
          actorId: item.actorId,
          actorRole: item.actorRole,
          occurredAt: item.occurredAt,
          payload: JSON.parse(item.payloadJson) as Record<string, unknown>,
          metadata: JSON.parse(item.metadataJson) as Record<string, unknown>,
          supersedesEventId: item.supersedesEventId,
        });
        this.repo.markOutboxCommitted(item.id, out.record.id);
        committed += 1;
        results.push({ outboxId: item.id, status: 'COMMITTED', eventId: out.record.id });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Retry failed';
        this.repo.markOutboxFailed(item.id, msg);
        failed += 1;
        results.push({ outboxId: item.id, status: 'FAILED', error: msg });
      }
    }

    this.repo.logSecurityEvent({
      actorUid,
      actorRole,
      eventCategory: 'VALIDATION',
      action: 'OUTBOX_RETRY_EXECUTED',
      outcome: failed > 0 ? 'FAILED' : 'ALLOWED',
      targetType: 'evidence_ledger_outbox',
      targetId: null,
      detail: { processed: items.length, committed, failed },
    });

    return { processed: items.length, committed, failed, results };
  }

  /**
   * Runs cryptographic integrity verification in any of the 6 supported modes.
   */
  verify(params: {
    mode: VerificationMode;
    triggeredByUid: string;
    eventId?: string;
    startSeq?: number;
    endSeq?: number;
    sourceType?: string;
    sourceRecordId?: string;
    checkpointId?: string;
    persist?: boolean;
  }): VerificationResult {
    const { mode } = params;
    let events: EvidenceLedgerRecord[] = [];
    let expectedInitialPrevHash = GENESIS_PREVIOUS_HASH;
    let expectedInitialSeq = 1;
    let checkpoint: CheckpointRecord | null = null;

    if (mode === 'full' || mode === 'post_restore') {
      events = this.repo.listAllEventsAsc();
      checkpoint = params.checkpointId
        ? this.repo.getCheckpoint(params.checkpointId)
        : this.repo.getLatestCheckpoint();
    } else if (mode === 'checkpoint') {
      checkpoint = params.checkpointId
        ? this.repo.getCheckpoint(params.checkpointId)
        : this.repo.getLatestCheckpoint();
      if (!checkpoint) {
        const res: VerificationResult = {
          mode: 'checkpoint',
          status: 'VERIFICATION_INCOMPLETE',
          verifiedAt: new Date().toISOString(),
          totalExamined: 0,
          validCount: 0,
          invalidCount: 0,
          unsupportedCount: 0,
          firstInvalidSequence: null,
          affectedEventId: null,
          expectedHash: null,
          actualHash: null,
          failureCategory: null,
          summaryMessage: 'No checkpoint exists yet to verify against.',
          rangeStart: null,
          rangeEnd: null,
          sourceType: null,
          sourceRecordId: null,
          checkpointId: null,
          orphanedSourceReferences: [],
          findings: [],
        };
        if (params.persist !== false) this.repo.saveVerificationResult(res, params.triggeredByUid);
        return res;
      }
      events = this.repo.listAllEventsAsc();
    } else if (mode === 'single') {
      const target = params.eventId ? this.repo.getEventById(params.eventId) : null;
      if (target) {
        events = [target];
        expectedInitialSeq = target.sequenceNumber;
        if (target.sequenceNumber > 1) {
          const prev = this.repo.getEventBySequence(target.sequenceNumber - 1);
          if (prev) expectedInitialPrevHash = prev.currentHash;
        }
      }
    } else if (mode === 'range') {
      const tip = this.repo.getLatestEvent();
      const start = Math.max(1, Math.floor(params.startSeq ?? 1));
      const end = Math.max(start, Math.floor(params.endSeq ?? tip?.sequenceNumber ?? start));
      events = this.repo.listEventsInRangeAsc(start, end);
      expectedInitialSeq = start;
      if (start > 1) {
        const prev = this.repo.getEventBySequence(start - 1);
        if (prev) expectedInitialPrevHash = prev.currentHash;
      }
    } else if (mode === 'source') {
      if (params.sourceType && params.sourceRecordId) {
        events = this.repo.listSourceHistory(params.sourceType, params.sourceRecordId);
      }
    }

    const result = verifyLedgerChain({
      mode,
      events,
      expectedInitialPreviousHash: expectedInitialPrevHash,
      expectedInitialSequence: expectedInitialSeq,
      checkpoint,
      targetEventId: params.eventId ?? null,
      rangeStart: params.startSeq ?? null,
      rangeEnd: params.endSeq ?? null,
      sourceType: params.sourceType ?? null,
      sourceRecordId: params.sourceRecordId ?? null,
      sourceExists: (st, sid) => this.repo.sourceRecordExists(st, sid),
    });

    if (result.status === 'TAMPER_DETECTED') {
      this.repo.logSecurityEvent({
        actorUid: params.triggeredByUid,
        actorRole: 'verifier',
        eventCategory: 'TAMPER',
        action: `VERIFICATION_${mode.toUpperCase()}_TAMPER_DETECTED`,
        outcome: 'DETECTED',
        targetType: 'evidence_ledger',
        targetId: result.affectedEventId,
        detail: {
          firstInvalidSequence: result.firstInvalidSequence,
          failureCategory: result.failureCategory,
          expectedHash: result.expectedHash,
          actualHash: result.actualHash,
        },
      });
    }

    if (params.persist !== false) {
      return this.repo.saveVerificationResult(result, params.triggeredByUid);
    }
    return result;
  }

  /**
   * Creates an append-only checkpoint, writing a separate JSON artifact under ledger-checkpoints/.
   * Signs with Ed25519 when LEDGER_SIGNING_PRIVATE_KEY_PEM is configured; otherwise explicitly UNSIGNED.
   */
  createCheckpoint(actorUid: string, actorRole: string): {
    checkpoint: CheckpointRecord;
    verification: VerificationResult;
    signingConfigured: boolean;
  } {
    const verification = this.verify({ mode: 'full', triggeredByUid: actorUid, persist: true });
    if (verification.status === 'TAMPER_DETECTED' || verification.status === 'UNSUPPORTED_SCHEMA') {
      throw new Error(
        `Refusing to create checkpoint while ledger verification status is ${verification.status}: ${verification.summaryMessage}`,
      );
    }

    const latest = this.repo.getLatestEvent();
    const counts = this.repo.getDashboardCounts();
    const id = `cp-${crypto.randomUUID().slice(0, 12)}`;
    const createdAt = new Date().toISOString();
    const highestSequenceNumber = latest?.sequenceNumber ?? 0;
    const latestEventId = latest?.id ?? null;
    const latestEventHash = latest?.currentHash ?? GENESIS_PREVIOUS_HASH;

    const signingConfig = readCheckpointSigningConfig();
    const msg = buildCheckpointSigningMessage({
      id,
      ledgerId: LEDGER_IDENTIFIER,
      highestSequenceNumber,
      latestEventId,
      latestEventHash,
      eventCount: counts.totalEvents,
      checkpointSchemaVersion: CHECKPOINT_SCHEMA_VERSION,
      verificationStatus: verification.status,
      createdAt,
    });
    const sig = signCheckpointPayload(msg, signingConfig);

    let storageFile: string | null = null;
    if (this.db.dbPath !== ':memory:') {
      fs.mkdirSync(this.db.ledgerCheckpointsDir, { recursive: true });
      const fileName = `${id}.checkpoint.json`;
      const fullPath = path.resolve(this.db.ledgerCheckpointsDir, fileName);
      if (fullPath.startsWith(path.resolve(this.db.ledgerCheckpointsDir) + path.sep)) {
        const artifact = {
          id,
          ledgerId: LEDGER_IDENTIFIER,
          highestSequenceNumber,
          latestEventId,
          latestEventHash,
          eventCount: counts.totalEvents,
          checkpointSchemaVersion: CHECKPOINT_SCHEMA_VERSION,
          verificationStatus: verification.status,
          ...sig,
          canonicalizationVersion: CANONICALIZATION_VERSION,
          hashChainVersion: HASH_CHAIN_VERSION,
          createdByUid: actorUid,
          createdAt,
          notice:
            sig.signatureStatus === 'SIGNED'
              ? 'Signed locally using server-configured key. External off-host retention is still recommended against full host compromise.'
              : 'UNSIGNED checkpoint (no LEDGER_SIGNING_PRIVATE_KEY_PEM configured). Stored outside SQLite database file on local disk only.',
        };
        fs.writeFileSync(fullPath, JSON.stringify(artifact, null, 2), 'utf8');
        storageFile = fileName;
      }
    }

    const checkpoint: CheckpointRecord = {
      id,
      ledgerId: LEDGER_IDENTIFIER,
      highestSequenceNumber,
      latestEventId,
      latestEventHash,
      eventCount: counts.totalEvents,
      checkpointSchemaVersion: CHECKPOINT_SCHEMA_VERSION,
      verificationStatus: verification.status,
      signatureStatus: sig.signatureStatus,
      signatureAlgorithm: sig.signatureAlgorithm,
      signatureB64: sig.signatureB64,
      publicKeyFingerprint: sig.publicKeyFingerprint,
      storageFile,
      createdByUid: actorUid,
      createdAt,
    };

    this.repo.saveCheckpoint(checkpoint);
    this.repo.logSecurityEvent({
      actorUid,
      actorRole,
      eventCategory: 'CHECKPOINT',
      action: 'CHECKPOINT_CREATED',
      outcome: 'ALLOWED',
      targetType: 'checkpoint',
      targetId: id,
      detail: {
        highestSequenceNumber,
        latestEventHash,
        signatureStatus: checkpoint.signatureStatus,
      },
    });

    return { checkpoint, verification, signingConfigured: signingConfig.configured };
  }

  verifyCheckpoint(checkpointId: string, triggeredByUid: string): {
    checkpoint: CheckpointRecord;
    signature: ReturnType<typeof verifyCheckpointSignature>;
    chainVerification: VerificationResult;
    overallStatus: string;
  } {
    const cp = this.repo.getCheckpoint(checkpointId);
    if (!cp) {
      throw new Error(`Checkpoint "${checkpointId}" not found.`);
    }
    const signature = verifyCheckpointSignature(cp);
    const chainVerification = this.verify({
      mode: 'checkpoint',
      checkpointId: cp.id,
      triggeredByUid,
      persist: true,
    });
    const overallStatus =
      chainVerification.status === 'TAMPER_DETECTED' || signature.status === 'INVALID'
        ? 'TAMPER_DETECTED'
        : cp.signatureStatus === 'UNSIGNED'
          ? 'UNSIGNED_CHECKPOINT'
          : signature.valid
            ? 'VERIFIED'
            : 'VERIFICATION_INCOMPLETE';
    return { checkpoint: cp, signature, chainVerification, overallStatus };
  }

  /**
   * Safe SQLite hot backup + integrity check + full ledger chain verification.
   */
  createVerifiedBackup(actorUid: string, actorRole: string): LedgerBackupRecord {
    if (this.db.dbPath === ':memory:') {
      throw new Error('Hot SQLite backup requires a file-backed database.');
    }
    const verification = this.verify({ mode: 'full', triggeredByUid: actorUid, persist: true });
    const latest = this.repo.getLatestEvent();
    const id = `bkp-${crypto.randomUUID().slice(0, 12)}`;
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupRoot = path.resolve(this.db.storageDir, 'ledger-backups');
    const snapshotDir = path.join(backupRoot, `${id}-${stamp}`);
    fs.mkdirSync(snapshotDir, { recursive: true });
    const targetSqlite = path.join(snapshotDir, 'ecosphere-backend.sqlite');

    const hotResult = this.db.createHotBackup(targetSqlite);

    // Copy latest checkpoint JSON if available
    const latestCp = this.repo.getLatestCheckpoint();
    if (latestCp?.storageFile) {
      const srcCp = path.resolve(this.db.ledgerCheckpointsDir, path.basename(latestCp.storageFile));
      if (fs.existsSync(srcCp)) {
        fs.copyFileSync(srcCp, path.join(snapshotDir, path.basename(latestCp.storageFile)));
      }
    }

    const externalRetentionNote =
      'Local server snapshot created with SHA-256 checksum. This backup is NOT immutable by itself; copy snapshot and signed checkpoint to independent off-host WORM storage for full disaster & insider resistance.';

    const manifest = {
      id,
      createdAt: new Date().toISOString(),
      sqliteSha256: hotResult.sha256,
      sizeBytes: hotResult.sizeBytes,
      sqliteIntegrityOk: hotResult.integrityOk,
      highestSequenceNumber: latest?.sequenceNumber ?? 0,
      latestEventHash: latest?.currentHash ?? GENESIS_PREVIOUS_HASH,
      ledgerVerificationStatus: verification.status,
      externalRetentionNote,
    };
    fs.writeFileSync(path.join(snapshotDir, 'backup-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    const rec: LedgerBackupRecord = {
      id,
      snapshotDir,
      sqlitePath: targetSqlite,
      sqliteSha256: hotResult.sha256,
      sizeBytes: hotResult.sizeBytes,
      highestSequenceNumber: latest?.sequenceNumber ?? 0,
      latestEventHash: latest?.currentHash ?? GENESIS_PREVIOUS_HASH,
      sqliteIntegrityOk: hotResult.integrityOk,
      ledgerVerificationStatus: verification.status,
      externalRetentionNote,
      createdByUid: actorUid,
      createdAt: manifest.createdAt,
    };
    this.repo.saveBackup(rec);
    this.repo.logSecurityEvent({
      actorUid,
      actorRole,
      eventCategory: 'BACKUP',
      action: 'LEDGER_BACKUP_CREATED',
      outcome: hotResult.integrityOk ? 'ALLOWED' : 'FAILED',
      targetType: 'backup',
      targetId: id,
      detail: { sqliteSha256: hotResult.sha256, verificationStatus: verification.status },
    });
    return rec;
  }

  verifyBackup(backupId: string, actorUid: string, actorRole: string): {
    backup: LedgerBackupRecord;
    fileExists: boolean;
    sha256Matches: boolean;
    actualSha256: string | null;
    sqliteIntegrityOk: boolean;
    ledgerVerification: VerificationResult | null;
    ok: boolean;
  } {
    const backup = this.repo.getBackup(backupId);
    if (!backup) {
      throw new Error(`Backup "${backupId}" not found.`);
    }
    const backupRoot = path.resolve(this.db.storageDir, 'ledger-backups');
    const resolvedSqlite = path.resolve(backup.sqlitePath);
    if (!resolvedSqlite.startsWith(backupRoot + path.sep) || !fs.existsSync(resolvedSqlite)) {
      return {
        backup,
        fileExists: false,
        sha256Matches: false,
        actualSha256: null,
        sqliteIntegrityOk: false,
        ledgerVerification: null,
        ok: false,
      };
    }

    const bytes = fs.readFileSync(resolvedSqlite);
    const actualSha256 = sha256HexFromBytes(bytes);
    const sha256Matches = actualSha256 === backup.sqliteSha256;

    let sqliteIntegrityOk = false;
    let ledgerVerification: VerificationResult | null = null;
    const tempConn = new DatabaseSync(resolvedSqlite, { readOnly: true });
    try {
      const row = tempConn.prepare('PRAGMA integrity_check;').get() as Record<string, unknown> | undefined;
      sqliteIntegrityOk = row ? String(Object.values(row)[0] ?? '').toLowerCase() === 'ok' : false;
      const evRows = tempConn
        .prepare('SELECT * FROM evidence_ledger ORDER BY sequence_number ASC')
        .all() as Array<Record<string, unknown>>;
      const events: EvidenceLedgerRecord[] = evRows.map((r) => ({
        id: String(r.id),
        sequenceNumber: Number(r.sequence_number),
        idempotencyKey: r.idempotency_key ? String(r.idempotency_key) : null,
        eventType: String(r.event_type) as EvidenceLedgerRecord['eventType'],
        sourceType: String(r.source_type) as EvidenceLedgerRecord['sourceType'],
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
        metadata: JSON.parse(String(r.metadata_json || '{}')) as Record<string, unknown>,
        supersedesEventId: r.supersedes_event_id ? String(r.supersedes_event_id) : null,
      }));
      ledgerVerification = verifyLedgerChain({ mode: 'post_restore', events });
    } finally {
      tempConn.close();
    }

    const ok = sha256Matches && sqliteIntegrityOk && ledgerVerification?.status === 'VERIFIED';
    this.repo.logSecurityEvent({
      actorUid,
      actorRole,
      eventCategory: 'BACKUP',
      action: 'LEDGER_BACKUP_VERIFIED',
      outcome: ok ? 'ALLOWED' : 'DETECTED',
      targetType: 'backup',
      targetId: backupId,
      detail: { sha256Matches, sqliteIntegrityOk, status: ledgerVerification?.status ?? null },
    });

    return {
      backup,
      fileExists: true,
      sha256Matches,
      actualSha256,
      sqliteIntegrityOk,
      ledgerVerification,
      ok,
    };
  }

  /**
   * Sanitizes actor identifiers for non-privileged viewers while preserving hash verification fields.
   * NOTE: Full actor_id is required to independently recalculate current_hash, so portable
   * verification JSON packages expose a role/pseudonymous UID (Firebase UID, never email/PII).
   */
  sanitizeEventForViewer(ev: EvidenceLedgerRecord, viewerUid: string, isPrivileged: boolean): EvidenceLedgerRecord {
    // Firebase UIDs are opaque non-PII identifiers already required inside the hash envelope.
    // We only redact optional metadata fields if a non-owner/non-privileged user views them.
    if (isPrivileged || ev.actorId === viewerUid) {
      return ev;
    }
    const cleanMeta: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(ev.metadata)) {
      if (!/email|phone|address|name|exact|private/i.test(k)) {
        cleanMeta[k] = v;
      }
    }
    return {
      ...ev,
      metadata: cleanMeta,
    };
  }

  /**
   * Generates a portable, independently verifiable evidence export package (JSON, CSV, or TXT report).
   */
  generateExportPackage(params: {
    format: 'JSON' | 'CSV' | 'REPORT_TXT';
    actorUid: string;
    actorRole: string;
    startSeq?: number;
    endSeq?: number;
    sourceType?: string;
    sourceRecordId?: string;
  }): LedgerExportArtifactRecord {
    const allEvents = this.repo.listAllEventsAsc();
    let selected = allEvents;
    let isCompleteLedger = true;

    if (params.sourceType && params.sourceRecordId) {
      selected = allEvents.filter(
        (e) => e.sourceType === params.sourceType && e.sourceRecordId === params.sourceRecordId,
      );
      isCompleteLedger = selected.length === allEvents.length && allEvents.length > 0;
    } else if (params.startSeq !== undefined || params.endSeq !== undefined) {
      const start = Math.max(1, Math.floor(params.startSeq ?? 1));
      const end = Math.max(start, Math.floor(params.endSeq ?? (allEvents[allEvents.length - 1]?.sequenceNumber ?? start)));
      selected = allEvents.filter((e) => e.sequenceNumber >= start && e.sequenceNumber <= end);
      isCompleteLedger =
        selected.length === allEvents.length &&
        (allEvents.length === 0 || (start <= allEvents[0].sequenceNumber && end >= allEvents[allEvents.length - 1].sequenceNumber));
    }

    // Anchoring hash for partial range exports so external verifier can verify sub-chain continuity
    let expectedInitialPreviousHash = GENESIS_PREVIOUS_HASH;
    if (!isCompleteLedger && selected.length > 0 && selected[0].sequenceNumber > 1) {
      const prev = allEvents.find((e) => e.sequenceNumber === selected[0].sequenceNumber - 1);
      if (prev) expectedInitialPreviousHash = prev.currentHash;
    }

    const verification = verifyLedgerChain({
      mode: isCompleteLedger ? 'full' : params.sourceRecordId ? 'source' : 'range',
      events: selected,
      expectedInitialPreviousHash,
      expectedInitialSequence: selected[0]?.sequenceNumber ?? 1,
    });
    const latestCp = this.repo.getLatestCheckpoint();
    const signingCfg = readCheckpointSigningConfig();

    const id = `lexp-${crypto.randomUUID().slice(0, 12)}`;
    const exportedAt = new Date().toISOString();
    const stamp = exportedAt.slice(0, 10);

    let fileName: string;
    let mimeType: string;
    let content: Buffer;

    if (params.format === 'JSON') {
      fileName = `ecosphere-evidence-ledger-${isCompleteLedger ? 'full' : 'subset'}-${stamp}.json`;
      mimeType = 'application/json; charset=utf-8';
      const pkg = {
        manifest: {
          packageFormat: 'ecosphere-evidence-package-v1',
          ledgerId: LEDGER_IDENTIFIER,
          exportedAt,
          exportedByUid: params.actorUid,
          isCompleteLedger,
          scopeDescription: isCompleteLedger
            ? `Complete ledger export (${selected.length} event(s))`
            : `Partial subset export (${selected.length} of ${allEvents.length} event(s)) — does NOT represent the entire ledger`,
          totalLedgerEventsAtExport: allEvents.length,
          exportedEventCount: selected.length,
          rangeStart: selected[0]?.sequenceNumber ?? null,
          rangeEnd: selected[selected.length - 1]?.sequenceNumber ?? null,
          genesisPreviousHash: GENESIS_PREVIOUS_HASH,
          expectedInitialPreviousHash,
          schemaVersion: LEDGER_SCHEMA_VERSION,
          canonicalizationVersion: CANONICALIZATION_VERSION,
          hashChainVersion: HASH_CHAIN_VERSION,
          hashAlgorithm: 'SHA-256',
          domainSeparatorUtf8: 'ECOSPHERE-LEDGER-V1\\0',
          verificationInstructions: [
            'Run independently without EcoSphere AI login using Python 3 standard library:',
            `python3 scripts/verify_evidence_package.py ${fileName}`,
            'The independent verifier recalculates every payload_hash and current_hash from raw bytes and checks sequence continuity.',
          ],
          securityNotice: LEDGER_TAMPER_EVIDENT_NOTICE,
        },
        serverReportedVerification: {
          status: verification.status,
          summaryMessage: verification.summaryMessage,
          validCount: verification.validCount,
          invalidCount: verification.invalidCount,
          unsupportedCount: verification.unsupportedCount,
          note: 'External verifiers MUST NOT trust serverReportedVerification; recalculate all hashes independently.',
        },
        checkpoint: latestCp
          ? {
              ...latestCp,
              publicKeyPem: signingCfg.publicKeyPem ?? null,
            }
          : null,
        events: selected.map((e) => ({
          id: e.id,
          sequence_number: e.sequenceNumber,
          event_type: e.eventType,
          source_type: e.sourceType,
          source_record_id: e.sourceRecordId,
          actor_id: e.actorId,
          actor_role: e.actorRole,
          occurred_at: e.occurredAt,
          recorded_at: e.recordedAt,
          schema_version: e.schemaVersion,
          canonicalization_version: e.canonicalizationVersion,
          canonical_payload: e.canonicalPayload,
          payload_hash: e.payloadHash,
          previous_hash: e.previousHash,
          current_hash: e.currentHash,
          supersedes_event_id: e.supersedesEventId,
          metadata: e.metadata,
        })),
      };
      content = Buffer.from(JSON.stringify(pkg, null, 2), 'utf8');
    } else if (params.format === 'CSV') {
      fileName = `ecosphere-evidence-ledger-${isCompleteLedger ? 'full' : 'subset'}-${stamp}.csv`;
      mimeType = 'text/csv; charset=utf-8';
      const headers = [
        'sequence_number',
        'id',
        'event_type',
        'source_type',
        'source_record_id',
        'actor_id',
        'actor_role',
        'occurred_at',
        'recorded_at',
        'schema_version',
        'canonicalization_version',
        'payload_hash',
        'previous_hash',
        'current_hash',
        'supersedes_event_id',
        'is_complete_ledger',
        'canonical_payload',
      ];
      const lines = [
        headers.join(','),
        ...selected.map((e) =>
          [
            e.sequenceNumber,
            e.id,
            e.eventType,
            e.sourceType,
            e.sourceRecordId,
            e.actorId,
            e.actorRole,
            e.occurredAt ?? '',
            e.recordedAt,
            e.schemaVersion,
            e.canonicalizationVersion,
            e.payloadHash,
            e.previousHash,
            e.currentHash,
            e.supersedesEventId ?? '',
            isCompleteLedger ? 'true' : 'false',
            e.canonicalPayload,
          ]
            .map(escapeCsvCell)
            .join(','),
        ),
      ];
      content = Buffer.from(lines.join('\n') + '\n', 'utf8');
    } else {
      fileName = `ecosphere-evidence-verification-report-${stamp}.txt`;
      mimeType = 'text/plain; charset=utf-8';
      const lines = [
        'ECOSPHERE AI — TAMPER-EVIDENT ENVIRONMENTAL EVIDENCE LEDGER VERIFICATION REPORT',
        '================================================================================',
        `Ledger ID:              ${LEDGER_IDENTIFIER}`,
        `Exported At (UTC):      ${exportedAt}`,
        `Scope:                  ${isCompleteLedger ? 'COMPLETE LEDGER' : `PARTIAL SUBSET (${selected.length} of ${allEvents.length} events)`}`,
        `Events Examined:        ${verification.totalExamined}`,
        `Valid Events:           ${verification.validCount}`,
        `Invalid Events:         ${verification.invalidCount}`,
        `Unsupported Schema:     ${verification.unsupportedCount}`,
        `Verification Status:    ${verification.status}`,
        `Summary:                ${verification.summaryMessage}`,
        `Canonicalization:       ${CANONICALIZATION_VERSION}`,
        `Hash Chain Spec:        ${HASH_CHAIN_VERSION} (SHA-256)`,
        `Genesis Previous Hash:  ${GENESIS_PREVIOUS_HASH}`,
        '',
        'LATEST CHECKPOINT',
        '-----------------',
        latestCp
          ? `${latestCp.id} | seq=${latestCp.highestSequenceNumber} | hash=${latestCp.latestEventHash} | sig=${latestCp.signatureStatus}`
          : 'None recorded yet.',
        '',
        'SECURITY & LIMITATION NOTICE',
        '----------------------------',
        LEDGER_TAMPER_EVIDENT_NOTICE,
        '',
        'EVENTS',
        '------',
        ...selected.map(
          (e) =>
            `#${e.sequenceNumber} [${e.eventType}] ${e.id} source=${e.sourceType}:${e.sourceRecordId}\n  recorded=${e.recordedAt} actor=${e.actorRole}\n  payload_hash=${e.payloadHash}\n  prev_hash=   ${e.previousHash}\n  curr_hash=   ${e.currentHash}`,
        ),
      ];
      content = Buffer.from(lines.join('\n') + '\n', 'utf8');
    }

    const sha256 = sha256HexFromBytes(content);
    const safeStorageName = `${id}.${params.format === 'JSON' ? 'json' : params.format === 'CSV' ? 'csv' : 'txt'}`;
    if (this.db.dbPath !== ':memory:') {
      fs.mkdirSync(this.db.ledgerArtifactsDir, { recursive: true });
      const resolved = path.resolve(this.db.ledgerArtifactsDir, safeStorageName);
      if (!resolved.startsWith(path.resolve(this.db.ledgerArtifactsDir) + path.sep)) {
        throw new Error('Invalid export storage path.');
      }
      fs.writeFileSync(resolved, content);
    }

    const artifact: LedgerExportArtifactRecord = {
      id,
      format: params.format,
      fileName,
      safeStorageName,
      mimeType,
      sizeBytes: content.byteLength,
      sha256,
      isCompleteLedger,
      eventCount: selected.length,
      rangeStart: selected[0]?.sequenceNumber ?? null,
      rangeEnd: selected[selected.length - 1]?.sequenceNumber ?? null,
      checkpointId: latestCp?.id ?? null,
      createdByUid: params.actorUid,
      createdAt: exportedAt,
    };
    this.repo.saveExportArtifact(artifact);
    this.repo.logSecurityEvent({
      actorUid: params.actorUid,
      actorRole: params.actorRole,
      eventCategory: 'EXPORT',
      action: `LEDGER_EXPORT_${params.format}`,
      outcome: 'ALLOWED',
      targetType: 'export',
      targetId: id,
      detail: { isCompleteLedger, eventCount: selected.length, sha256 },
    });
    return artifact;
  }
}
