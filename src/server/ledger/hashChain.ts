import crypto from 'node:crypto';
import { canonicalizeJson, verifyCanonicalJsonString } from './canonicalJson';
import {
  ALLOWED_EVENT_TYPES,
  ALLOWED_SOURCE_TYPES,
  CANONICALIZATION_VERSION,
  GENESIS_PREVIOUS_HASH,
  HASH_CHAIN_VERSION,
  LEDGER_SCHEMA_VERSION,
  SUPPORTED_CANONICALIZATION_VERSIONS,
  SUPPORTED_SCHEMA_VERSIONS,
  type CheckpointRecord,
  type EventVerificationFinding,
  type EvidenceLedgerRecord,
  type FailureCategory,
  type VerificationMode,
  type VerificationResult,
} from './ledgerTypes';

const DOMAIN_SEPARATOR = Buffer.from('ECOSPHERE-LEDGER-V1\x00', 'utf8');
const SHA256_HEX_RE = /^[a-f0-9]{64}$/;
const ALLOWED_EVENT_SET = new Set<string>(ALLOWED_EVENT_TYPES);
const ALLOWED_SOURCE_SET = new Set<string>(ALLOWED_SOURCE_TYPES);

export function sha256HexFromBytes(bytes: Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

export function sha256HexFromUtf8(text: string): string {
  return sha256HexFromBytes(Buffer.from(text, 'utf8'));
}

export function computePayloadHash(canonicalPayload: string): string {
  return sha256HexFromUtf8(canonicalPayload);
}

export interface ChainHashEnvelopeInput {
  id: string;
  sequenceNumber: number;
  eventType: string;
  sourceType: string;
  sourceRecordId: string;
  actorId: string;
  actorRole: string;
  occurredAt: string | null;
  recordedAt: string;
  schemaVersion: string;
  canonicalizationVersion: string;
  payloadHash: string;
  previousHash: string;
  canonicalPayload: string;
  supersedesEventId: string | null;
}

/**
 * Unambiguous length-prefixed binary SHA-256 hash-chain formula (ecosphere-ledger-chain-v1):
 *   digestInput = "ECOSPHERE-LEDGER-V1\0"
 *               || bytes.fromhex(previousHash) [32 bytes]
 *               || uint32be(len(metaBytes)) || metaBytes
 *               || uint32be(len(payloadBytes)) || payloadBytes
 *   currentHash = sha256(digestInput).hexdigest()
 */
export function buildChainDigestInput(input: ChainHashEnvelopeInput): Buffer {
  if (!SHA256_HEX_RE.test(input.previousHash)) {
    throw new Error(`Invalid previous_hash hex format: "${input.previousHash}"`);
  }
  const prevBytes = Buffer.from(input.previousHash, 'hex');
  if (prevBytes.length !== 32) {
    throw new Error('previous_hash must decode to exactly 32 bytes.');
  }

  const envelopeMeta = {
    actor_id: input.actorId,
    actor_role: input.actorRole,
    canonicalization_version: input.canonicalizationVersion,
    chain_version: HASH_CHAIN_VERSION,
    event_type: input.eventType,
    id: input.id,
    occurred_at: input.occurredAt,
    payload_hash: input.payloadHash,
    recorded_at: input.recordedAt,
    schema_version: input.schemaVersion,
    sequence_number: input.sequenceNumber,
    source_record_id: input.sourceRecordId,
    source_type: input.sourceType,
    supersedes_event_id: input.supersedesEventId,
  };
  const metaBytes = Buffer.from(canonicalizeJson(envelopeMeta, { rejectSecrets: false }), 'utf8');
  const payloadBytes = Buffer.from(input.canonicalPayload, 'utf8');

  const metaLenBuf = Buffer.alloc(4);
  metaLenBuf.writeUInt32BE(metaBytes.length, 0);
  const payloadLenBuf = Buffer.alloc(4);
  payloadLenBuf.writeUInt32BE(payloadBytes.length, 0);

  return Buffer.concat([
    DOMAIN_SEPARATOR,
    prevBytes,
    metaLenBuf,
    metaBytes,
    payloadLenBuf,
    payloadBytes,
  ]);
}

export function computeCurrentHash(input: ChainHashEnvelopeInput): string {
  return sha256HexFromBytes(buildChainDigestInput(input));
}

export interface CheckpointSigningConfig {
  configured: boolean;
  algorithm: string | null;
  privateKeyPem: string | null;
  publicKeyPem: string | null;
  publicKeyFingerprint: string | null;
}

export function readCheckpointSigningConfig(): CheckpointSigningConfig {
  const privRaw = process.env.LEDGER_SIGNING_PRIVATE_KEY_PEM?.trim() || '';
  const pubRaw = process.env.LEDGER_SIGNING_PUBLIC_KEY_PEM?.trim() || '';
  if (!privRaw) {
    return {
      configured: false,
      algorithm: null,
      privateKeyPem: null,
      publicKeyPem: pubRaw ? pubRaw.replace(/\\n/g, '\n') : null,
      publicKeyFingerprint: pubRaw
        ? sha256HexFromUtf8(pubRaw.replace(/\\n/g, '\n'))
        : null,
    };
  }
  const privateKeyPem = privRaw.replace(/\\n/g, '\n');
  let publicKeyPem = pubRaw ? pubRaw.replace(/\\n/g, '\n') : '';
  try {
    const keyObj = crypto.createPrivateKey(privateKeyPem);
    if (!publicKeyPem) {
      publicKeyPem = crypto
        .createPublicKey(keyObj)
        .export({ type: 'spki', format: 'pem' })
        .toString();
    }
    const algo = keyObj.asymmetricKeyType === 'ed25519' ? 'Ed25519' : String(keyObj.asymmetricKeyType || 'unknown');
    return {
      configured: true,
      algorithm: algo,
      privateKeyPem,
      publicKeyPem,
      publicKeyFingerprint: sha256HexFromUtf8(publicKeyPem.trim()),
    };
  } catch {
    return {
      configured: false,
      algorithm: null,
      privateKeyPem: null,
      publicKeyPem: null,
      publicKeyFingerprint: null,
    };
  }
}

export function buildCheckpointSigningMessage(cp: {
  id: string;
  ledgerId: string;
  highestSequenceNumber: number;
  latestEventId: string | null;
  latestEventHash: string;
  eventCount: number;
  checkpointSchemaVersion: string;
  verificationStatus: string;
  createdAt: string;
}): string {
  return canonicalizeJson(
    {
      checkpoint_schema_version: cp.checkpointSchemaVersion,
      created_at: cp.createdAt,
      event_count: cp.eventCount,
      highest_sequence_number: cp.highestSequenceNumber,
      id: cp.id,
      latest_event_hash: cp.latestEventHash,
      latest_event_id: cp.latestEventId,
      ledger_id: cp.ledgerId,
      verification_status: cp.verificationStatus,
    },
    { rejectSecrets: false },
  );
}

export function signCheckpointPayload(
  message: string,
  config: CheckpointSigningConfig = readCheckpointSigningConfig(),
): {
  signatureStatus: 'SIGNED' | 'UNSIGNED';
  signatureAlgorithm: string | null;
  signatureB64: string | null;
  publicKeyFingerprint: string | null;
} {
  if (!config.configured || !config.privateKeyPem || !config.publicKeyFingerprint) {
    return {
      signatureStatus: 'UNSIGNED',
      signatureAlgorithm: null,
      signatureB64: null,
      publicKeyFingerprint: null,
    };
  }
  const keyObj = crypto.createPrivateKey(config.privateKeyPem);
  const sig =
    keyObj.asymmetricKeyType === 'ed25519'
      ? crypto.sign(null, Buffer.from(message, 'utf8'), keyObj)
      : crypto.sign('sha256', Buffer.from(message, 'utf8'), keyObj);
  return {
    signatureStatus: 'SIGNED',
    signatureAlgorithm: config.algorithm,
    signatureB64: sig.toString('base64'),
    publicKeyFingerprint: config.publicKeyFingerprint,
  };
}

export function verifyCheckpointSignature(
  cp: CheckpointRecord,
  publicKeyPem?: string | null,
): { valid: boolean; status: 'VALID' | 'UNSIGNED' | 'INVALID' | 'KEY_MISSING'; message: string } {
  if (cp.signatureStatus !== 'SIGNED' || !cp.signatureB64) {
    return {
      valid: false,
      status: 'UNSIGNED',
      message: 'Checkpoint is unsigned (LEDGER_SIGNING_PRIVATE_KEY_PEM not configured when created).',
    };
  }
  const resolvedPub = publicKeyPem || readCheckpointSigningConfig().publicKeyPem;
  if (!resolvedPub) {
    return {
      valid: false,
      status: 'KEY_MISSING',
      message: 'Public verification key is not configured to verify this signed checkpoint.',
    };
  }
  try {
    const pubKey = crypto.createPublicKey(resolvedPub);
    const msg = buildCheckpointSigningMessage(cp);
    const sigBuf = Buffer.from(cp.signatureB64, 'base64');
    const ok =
      pubKey.asymmetricKeyType === 'ed25519'
        ? crypto.verify(null, Buffer.from(msg, 'utf8'), pubKey, sigBuf)
        : crypto.verify('sha256', Buffer.from(msg, 'utf8'), pubKey, sigBuf);
    return ok
      ? { valid: true, status: 'VALID', message: 'Checkpoint cryptographic signature verified.' }
      : { valid: false, status: 'INVALID', message: 'Checkpoint signature verification failed.' };
  } catch (err) {
    return {
      valid: false,
      status: 'INVALID',
      message: err instanceof Error ? err.message : 'Unable to verify checkpoint signature.',
    };
  }
}

export interface VerifyChainOptions {
  mode: VerificationMode;
  events: EvidenceLedgerRecord[];
  /** Previous hash before events[0] when verifying a subset/range (defaults to genesis). */
  expectedInitialPreviousHash?: string;
  /** Expected sequence number for events[0] when verifying a range (defaults to 1). */
  expectedInitialSequence?: number;
  /** Optional checkpoint to detect tail truncation / hash mismatch. */
  checkpoint?: CheckpointRecord | null;
  /** Optional single target event ID when mode === 'single'. */
  targetEventId?: string | null;
  rangeStart?: number | null;
  rangeEnd?: number | null;
  sourceType?: string | null;
  sourceRecordId?: string | null;
  /** Optional source existence predicate to flag orphaned source references. */
  sourceExists?: (sourceType: string, sourceRecordId: string) => boolean;
}

/**
 * Pure, independent cryptographic verification engine.
 * Recalculates every payload hash and chain hash from scratch and never skips invalid records.
 */
export function verifyLedgerChain(options: VerifyChainOptions): VerificationResult {
  const verifiedAt = new Date().toISOString();
  const events = options.events;
  const findings: EventVerificationFinding[] = [];
  const orphanedSourceReferences: VerificationResult['orphanedSourceReferences'] = [];

  const seenIds = new Set<string>();
  const seenSeqs = new Set<number>();

  let validCount = 0;
  let invalidCount = 0;
  let unsupportedCount = 0;

  let firstInvalidSequence: number | null = null;
  let affectedEventId: string | null = null;
  let expectedHash: string | null = null;
  let actualHash: string | null = null;
  let failureCategory: FailureCategory | null = null;
  let firstErrorMsg: string | null = null;

  const recordFailure = (
    ev: EvidenceLedgerRecord,
    cat: FailureCategory,
    msg: string,
    exp: string | null = null,
    act: string | null = null,
    status: 'INVALID' | 'UNSUPPORTED' = 'INVALID',
  ) => {
    if (status === 'UNSUPPORTED') {
      unsupportedCount += 1;
    } else {
      invalidCount += 1;
    }
    findings.push({
      sequenceNumber: ev.sequenceNumber,
      eventId: ev.id,
      status,
      failureCategory: cat,
      message: msg,
      expectedHash: exp,
      actualHash: act,
    });
    if (firstInvalidSequence === null) {
      firstInvalidSequence = ev.sequenceNumber;
      affectedEventId = ev.id;
      failureCategory = cat;
      expectedHash = exp;
      actualHash = act;
      firstErrorMsg = msg;
    }
  };

  let expectedPrevHash = options.expectedInitialPreviousHash ?? GENESIS_PREVIOUS_HASH;
  let expectedSeq = options.expectedInitialSequence ?? 1;
  const checkStrictSequenceAndLink =
    options.mode === 'full' || options.mode === 'range' || options.mode === 'post_restore' || options.mode === 'checkpoint';

  for (let i = 0; i < events.length; i++) {
    const ev = events[i];

    // 1. Structure check
    if (
      !ev.id ||
      typeof ev.sequenceNumber !== 'number' ||
      !Number.isInteger(ev.sequenceNumber) ||
      ev.sequenceNumber < 1 ||
      !ev.eventType ||
      !ev.sourceType ||
      !ev.sourceRecordId ||
      !ev.actorId ||
      !ev.actorRole ||
      !ev.recordedAt ||
      !ev.canonicalPayload ||
      !ev.payloadHash ||
      !ev.previousHash ||
      !ev.currentHash
    ) {
      recordFailure(ev, 'INVALID_STRUCTURE', `Event at index ${i} is missing required ledger fields.`);
      expectedPrevHash = ev.currentHash || expectedPrevHash;
      expectedSeq = (Number.isInteger(ev.sequenceNumber) ? ev.sequenceNumber : expectedSeq) + 1;
      continue;
    }

    // 2. Duplicate ID check
    if (seenIds.has(ev.id)) {
      recordFailure(ev, 'DUPLICATE_EVENT_ID', `Duplicate event ID "${ev.id}" detected.`);
      continue;
    }
    seenIds.add(ev.id);

    // 3. Duplicate sequence check
    if (seenSeqs.has(ev.sequenceNumber)) {
      recordFailure(ev, 'DUPLICATE_SEQUENCE', `Duplicate sequence number ${ev.sequenceNumber} detected.`);
      continue;
    }
    seenSeqs.add(ev.sequenceNumber);

    // 4. Schema & canonicalization version check (explicitly flagged unsupported, never skipped as valid)
    if (!SUPPORTED_SCHEMA_VERSIONS.has(ev.schemaVersion)) {
      recordFailure(
        ev,
        'UNSUPPORTED_SCHEMA_VERSION',
        `Unsupported schema_version "${ev.schemaVersion}" on event ${ev.id}.`,
        LEDGER_SCHEMA_VERSION,
        ev.schemaVersion,
        'UNSUPPORTED',
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    if (!SUPPORTED_CANONICALIZATION_VERSIONS.has(ev.canonicalizationVersion)) {
      recordFailure(
        ev,
        'UNSUPPORTED_CANONICALIZATION_VERSION',
        `Unsupported canonicalization_version "${ev.canonicalizationVersion}" on event ${ev.id}.`,
        CANONICALIZATION_VERSION,
        ev.canonicalizationVersion,
        'UNSUPPORTED',
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    if (!ALLOWED_EVENT_SET.has(ev.eventType) || !ALLOWED_SOURCE_SET.has(ev.sourceType)) {
      recordFailure(
        ev,
        'INVALID_STRUCTURE',
        `Unknown event_type "${ev.eventType}" or source_type "${ev.sourceType}".`,
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    // 5. Sequence continuity check
    if (checkStrictSequenceAndLink && ev.sequenceNumber !== expectedSeq) {
      recordFailure(
        ev,
        'SEQUENCE_GAP_OR_ORDER',
        `Expected sequence ${expectedSeq}, found ${ev.sequenceNumber} (gap, deletion, or reordering detected).`,
        String(expectedSeq),
        String(ev.sequenceNumber),
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    // 6. Canonical payload structural validity
    const canonCheck = verifyCanonicalJsonString(ev.canonicalPayload);
    if (!canonCheck.valid) {
      recordFailure(
        ev,
        'INVALID_CANONICAL_PAYLOAD',
        canonCheck.error || 'Canonical payload failed strict JCS validation.',
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    // 7. Payload hash verification
    const recomputedPayloadHash = computePayloadHash(ev.canonicalPayload);
    if (recomputedPayloadHash !== ev.payloadHash) {
      recordFailure(
        ev,
        'PAYLOAD_HASH_MISMATCH',
        `Payload hash mismatch at sequence ${ev.sequenceNumber} (event ${ev.id}). Canonical payload may have been altered.`,
        recomputedPayloadHash,
        ev.payloadHash,
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    // 8. Previous hash linkage verification
    if (checkStrictSequenceAndLink && ev.previousHash !== expectedPrevHash) {
      recordFailure(
        ev,
        'PREVIOUS_HASH_MISMATCH',
        `Previous hash mismatch at sequence ${ev.sequenceNumber} (event ${ev.id}). Chain continuity broken.`,
        expectedPrevHash,
        ev.previousHash,
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    // 9. Current event hash recalculation
    const recomputedCurrentHash = computeCurrentHash({
      id: ev.id,
      sequenceNumber: ev.sequenceNumber,
      eventType: ev.eventType,
      sourceType: ev.sourceType,
      sourceRecordId: ev.sourceRecordId,
      actorId: ev.actorId,
      actorRole: ev.actorRole,
      occurredAt: ev.occurredAt,
      recordedAt: ev.recordedAt,
      schemaVersion: ev.schemaVersion,
      canonicalizationVersion: ev.canonicalizationVersion,
      payloadHash: ev.payloadHash,
      previousHash: ev.previousHash,
      canonicalPayload: ev.canonicalPayload,
      supersedesEventId: ev.supersedesEventId,
    });
    if (recomputedCurrentHash !== ev.currentHash) {
      recordFailure(
        ev,
        'CURRENT_HASH_MISMATCH',
        `Current hash mismatch at sequence ${ev.sequenceNumber} (event ${ev.id}). Event record or envelope was altered.`,
        recomputedCurrentHash,
        ev.currentHash,
      );
      expectedPrevHash = ev.currentHash;
      expectedSeq = ev.sequenceNumber + 1;
      continue;
    }

    // 10. Optional source reference check (warning/orphan tracking; does not skip crypto failure)
    if (options.sourceExists && ev.sourceType !== 'evidence_ledger_correction') {
      if (!options.sourceExists(ev.sourceType, ev.sourceRecordId)) {
        orphanedSourceReferences.push({
          eventId: ev.id,
          sequenceNumber: ev.sequenceNumber,
          sourceType: ev.sourceType,
          sourceRecordId: ev.sourceRecordId,
        });
      }
    }

    validCount += 1;
    findings.push({ sequenceNumber: ev.sequenceNumber, eventId: ev.id, status: 'VALID' });
    expectedPrevHash = ev.currentHash;
    expectedSeq = ev.sequenceNumber + 1;
  }

  // 11. Checkpoint tail-deletion & hash check
  if (options.checkpoint) {
    const cp = options.checkpoint;
    if (cp.highestSequenceNumber > 0) {
      const lastEv = events.length > 0 ? events[events.length - 1] : null;
      const matchingEv = events.find((e) => e.sequenceNumber === cp.highestSequenceNumber) ?? null;
      if (!matchingEv) {
        if (!lastEv || lastEv.sequenceNumber < cp.highestSequenceNumber) {
          invalidCount += 1;
          if (firstInvalidSequence === null) {
            firstInvalidSequence = cp.highestSequenceNumber;
            affectedEventId = cp.latestEventId;
            failureCategory = 'MISSING_TAIL_VS_CHECKPOINT';
            expectedHash = cp.latestEventHash;
            actualHash = lastEv?.currentHash ?? null;
            firstErrorMsg = `Tail deletion detected: checkpoint ${cp.id} expects sequence ${cp.highestSequenceNumber}, but ledger ends at ${lastEv?.sequenceNumber ?? 0}.`;
          }
        }
      } else if (matchingEv.currentHash !== cp.latestEventHash || (cp.latestEventId && matchingEv.id !== cp.latestEventId)) {
        invalidCount += 1;
        if (firstInvalidSequence === null) {
          firstInvalidSequence = cp.highestSequenceNumber;
          affectedEventId = matchingEv.id;
          failureCategory = 'CHECKPOINT_HASH_MISMATCH';
          expectedHash = cp.latestEventHash;
          actualHash = matchingEv.currentHash;
          firstErrorMsg = `Ledger at sequence ${cp.highestSequenceNumber} does not match checkpoint ${cp.id} hash.`;
        }
      }
    }
  }

  let status: VerificationResult['status'];
  let summaryMessage: string;

  if (invalidCount > 0) {
    status = 'TAMPER_DETECTED';
    summaryMessage = firstErrorMsg || `Tamper detected: ${invalidCount} invalid event(s) found.`;
  } else if (unsupportedCount > 0) {
    status = 'UNSUPPORTED_SCHEMA';
    summaryMessage = firstErrorMsg || `${unsupportedCount} event(s) use an unsupported schema or canonicalization version.`;
  } else if (options.checkpoint && options.checkpoint.signatureStatus === 'UNSIGNED' && options.mode === 'checkpoint') {
    status = 'UNSIGNED_CHECKPOINT';
    summaryMessage = `Chain matches checkpoint ${options.checkpoint.id} (all ${validCount} event(s) cryptographically valid), but checkpoint is UNSIGNED because no signing key is configured.`;
  } else if (events.length === 0) {
    status = options.mode === 'single' || options.mode === 'source' ? 'VERIFICATION_INCOMPLETE' : 'VERIFIED';
    summaryMessage =
      options.mode === 'single' || options.mode === 'source'
        ? 'No matching ledger events found to verify.'
        : 'Ledger is empty (0 events). No integrity violations detected.';
  } else {
    status = 'VERIFIED';
    const orphanSuffix =
      orphanedSourceReferences.length > 0
        ? ` Note: ${orphanedSourceReferences.length} event(s) reference source records no longer present in primary tables.`
        : '';
    summaryMessage = `All ${validCount} event(s) independently recalculated and verified intact.${orphanSuffix}`;
  }

  return {
    mode: options.mode,
    status,
    verifiedAt,
    totalExamined: events.length,
    validCount,
    invalidCount,
    unsupportedCount,
    firstInvalidSequence,
    affectedEventId,
    expectedHash,
    actualHash,
    failureCategory,
    summaryMessage,
    rangeStart: options.rangeStart ?? (events[0]?.sequenceNumber ?? null),
    rangeEnd: options.rangeEnd ?? (events[events.length - 1]?.sequenceNumber ?? null),
    sourceType: options.sourceType ?? null,
    sourceRecordId: options.sourceRecordId ?? null,
    checkpointId: options.checkpoint?.id ?? null,
    orphanedSourceReferences,
    findings,
  };
}
