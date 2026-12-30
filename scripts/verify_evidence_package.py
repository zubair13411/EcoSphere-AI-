#!/usr/bin/env python3
"""
EcoSphere AI — Independent Offline Evidence Ledger Package Verifier
-------------------------------------------------------------------
Uses ONLY Python 3 standard library modules (no EcoSphere login, no Node.js,
no third-party packages required).

Recalculates every payload_hash, envelope previous_hash linkage, current_hash,
sequence continuity, and checkpoint match directly from raw exported bytes.
Never trusts serverReportedVerification flags.

Usage:
    python3 scripts/verify_evidence_package.py path/to/ecosphere-evidence-ledger-full-YYYY-MM-DD.json
    python3 scripts/verify_evidence_package.py path/to/package.json --json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import struct
import sys
import unicodedata
from typing import Any, Dict, List, Optional

DOMAIN_SEPARATOR = b"ECOSPHERE-LEDGER-V1\x00"
GENESIS_PREVIOUS_HASH = "0" * 64
SUPPORTED_SCHEMA_VERSIONS = {"1.0.0"}
SUPPORTED_CANON_VERSIONS = {"ecosphere-jcs-v1"}
CHAIN_VERSION = "ecosphere-ledger-chain-v1"
SHA256_RE = re.compile(r"^[a-f0-9]{64}$")


def _js_number_repr(value: float) -> str:
    if not math.isfinite(value):
        raise ValueError(f"Non-finite number not allowed in canonical JSON: {value!r}")
    if value == 0.0:
        return "0"
    if value.is_integer() and abs(value) < 1e21:
        return str(int(value))
    return json.dumps(value)


def canonicalize_json(value: Any) -> str:
    """Strict ecosphere-jcs-v1 canonical JSON serializer matching Node.js implementation."""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, int):
        return str(value)
    if isinstance(value, float):
        return _js_number_repr(value)
    if isinstance(value, str):
        return json.dumps(unicodedata.normalize("NFC", value), ensure_ascii=False)
    if isinstance(value, list):
        return "[" + ",".join(canonicalize_json(v) for v in value) + "]"
    if isinstance(value, dict):
        norm_entries = []
        seen = set()
        for raw_k, v in value.items():
            if not isinstance(raw_k, str):
                raise ValueError("Object keys must be strings.")
            nk = unicodedata.normalize("NFC", raw_k)
            if nk in seen:
                raise ValueError(f"Duplicate key after NFC normalization: {nk!r}")
            seen.add(nk)
            norm_entries.append((nk, v))
        # Sort by UTF-16 code units to match RFC 8785 / JS comparator identically
        norm_entries.sort(key=lambda kv: kv[0].encode("utf-16-be"))
        return "{" + ",".join(
            json.dumps(k, ensure_ascii=False) + ":" + canonicalize_json(v)
            for k, v in norm_entries
        ) + "}"
    raise ValueError(f"Unsupported JSON value type: {type(value).__name__}")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def compute_current_hash(ev: Dict[str, Any]) -> str:
    prev_hex = ev["previous_hash"]
    if not isinstance(prev_hex, str) or not SHA256_RE.match(prev_hex):
        raise ValueError(f"Invalid previous_hash format: {prev_hex!r}")
    prev_bytes = bytes.fromhex(prev_hex)

    envelope_meta = {
        "actor_id": ev["actor_id"],
        "actor_role": ev["actor_role"],
        "canonicalization_version": ev["canonicalization_version"],
        "chain_version": CHAIN_VERSION,
        "event_type": ev["event_type"],
        "id": ev["id"],
        "occurred_at": ev.get("occurred_at"),
        "payload_hash": ev["payload_hash"],
        "recorded_at": ev["recorded_at"],
        "schema_version": ev["schema_version"],
        "sequence_number": ev["sequence_number"],
        "source_record_id": ev["source_record_id"],
        "source_type": ev["source_type"],
        "supersedes_event_id": ev.get("supersedes_event_id"),
    }
    meta_bytes = canonicalize_json(envelope_meta).encode("utf-8")
    payload_bytes = ev["canonical_payload"].encode("utf-8")

    digest_input = (
        DOMAIN_SEPARATOR
        + prev_bytes
        + struct.pack(">I", len(meta_bytes))
        + meta_bytes
        + struct.pack(">I", len(payload_bytes))
        + payload_bytes
    )
    return sha256_hex(digest_input)


def verify_package(pkg: Dict[str, Any]) -> Dict[str, Any]:
    manifest = pkg.get("manifest")
    events = pkg.get("events")
    checkpoint = pkg.get("checkpoint")

    if not isinstance(manifest, dict) or not isinstance(events, list):
        return {
            "status": "INVALID_PACKAGE",
            "valid": False,
            "error": "Export package must contain 'manifest' object and 'events' list.",
        }

    is_complete = bool(manifest.get("isCompleteLedger", False))
    expected_prev = manifest.get("expectedInitialPreviousHash", GENESIS_PREVIOUS_HASH)
    expected_seq = manifest.get("rangeStart") if not is_complete and manifest.get("rangeStart") else 1

    seen_ids = set()
    seen_seqs = set()
    valid_count = 0
    invalid_count = 0
    unsupported_count = 0
    first_failure: Optional[Dict[str, Any]] = None

    def fail(seq: Any, ev_id: Any, category: str, msg: str, exp: Any = None, act: Any = None, unsupported: bool = False):
        nonlocal invalid_count, unsupported_count, first_failure
        if unsupported:
            unsupported_count += 1
        else:
            invalid_count += 1
        if first_failure is None:
            first_failure = {
                "sequence_number": seq,
                "event_id": ev_id,
                "failure_category": category,
                "message": msg,
                "expected": exp,
                "actual": act,
            }

    for idx, ev in enumerate(events):
        if not isinstance(ev, dict):
            fail(None, None, "INVALID_STRUCTURE", f"Event at index {idx} is not an object.")
            continue
        req_fields = [
            "id", "sequence_number", "event_type", "source_type", "source_record_id",
            "actor_id", "actor_role", "recorded_at", "schema_version",
            "canonicalization_version", "canonical_payload", "payload_hash",
            "previous_hash", "current_hash",
        ]
        missing = [f for f in req_fields if f not in ev or ev[f] in (None, "")]
        seq = ev.get("sequence_number")
        ev_id = ev.get("id")
        if missing:
            fail(seq, ev_id, "INVALID_STRUCTURE", f"Missing required fields: {', '.join(missing)}")
            continue
        if ev_id in seen_ids:
            fail(seq, ev_id, "DUPLICATE_EVENT_ID", f"Duplicate event id {ev_id}")
            continue
        seen_ids.add(ev_id)
        if seq in seen_seqs:
            fail(seq, ev_id, "DUPLICATE_SEQUENCE", f"Duplicate sequence number {seq}")
            continue
        seen_seqs.add(seq)

        if ev["schema_version"] not in SUPPORTED_SCHEMA_VERSIONS:
            fail(seq, ev_id, "UNSUPPORTED_SCHEMA_VERSION", f"Unsupported schema_version {ev['schema_version']}", unsupported=True)
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue
        if ev["canonicalization_version"] not in SUPPORTED_CANON_VERSIONS:
            fail(seq, ev_id, "UNSUPPORTED_CANONICALIZATION_VERSION", f"Unsupported canonicalization_version {ev['canonicalization_version']}", unsupported=True)
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue

        if seq != expected_seq:
            fail(seq, ev_id, "SEQUENCE_GAP_OR_ORDER", f"Expected sequence {expected_seq}, got {seq}", expected_seq, seq)
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue

        try:
            parsed_payload = json.loads(ev["canonical_payload"])
            recanon = canonicalize_json(parsed_payload)
        except Exception as exc:
            fail(seq, ev_id, "INVALID_CANONICAL_PAYLOAD", f"Canonical payload parse/check failed: {exc}")
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue

        if recanon != ev["canonical_payload"]:
            fail(seq, ev_id, "INVALID_CANONICAL_PAYLOAD", "Stored canonical_payload is not strictly ecosphere-jcs-v1 canonicalized.")
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue

        calc_payload_hash = sha256_hex(ev["canonical_payload"].encode("utf-8"))
        if calc_payload_hash != ev["payload_hash"]:
            fail(seq, ev_id, "PAYLOAD_HASH_MISMATCH", "Payload SHA-256 mismatch.", calc_payload_hash, ev["payload_hash"])
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue

        if ev["previous_hash"] != expected_prev:
            fail(seq, ev_id, "PREVIOUS_HASH_MISMATCH", "Chain previous_hash mismatch.", expected_prev, ev["previous_hash"])
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue

        calc_curr_hash = compute_current_hash(ev)
        if calc_curr_hash != ev["current_hash"]:
            fail(seq, ev_id, "CURRENT_HASH_MISMATCH", "Event current_hash mismatch.", calc_curr_hash, ev["current_hash"])
            expected_prev = ev["current_hash"]
            expected_seq = seq + 1
            continue

        valid_count += 1
        expected_prev = ev["current_hash"]
        expected_seq = seq + 1

    # Verify checkpoint match if present and package covers the checkpoint sequence
    checkpoint_note = "No checkpoint embedded in package."
    if isinstance(checkpoint, dict) and checkpoint.get("highestSequenceNumber", 0) > 0:
        cp_seq = checkpoint["highestSequenceNumber"]
        cp_hash = checkpoint["latestEventHash"]
        matching = [e for e in events if e.get("sequence_number") == cp_seq]
        if is_complete:
            if not matching:
                fail(cp_seq, checkpoint.get("latestEventId"), "MISSING_TAIL_VS_CHECKPOINT", f"Complete export missing checkpoint sequence #{cp_seq}.", cp_hash, None)
            elif matching[0].get("current_hash") != cp_hash:
                fail(cp_seq, matching[0].get("id"), "CHECKPOINT_HASH_MISMATCH", f"Event #{cp_seq} hash does not match checkpoint.", cp_hash, matching[0].get("current_hash"))
            else:
                checkpoint_note = f"Checkpoint {checkpoint.get('id')} matched seq #{cp_seq} (signatureStatus={checkpoint.get('signatureStatus')})."
        elif matching and matching[0].get("current_hash") != cp_hash:
            fail(cp_seq, matching[0].get("id"), "CHECKPOINT_HASH_MISMATCH", f"Event #{cp_seq} hash does not match checkpoint.", cp_hash, matching[0].get("current_hash"))
        else:
            checkpoint_note = f"Subset export; checkpoint {checkpoint.get('id')} signatureStatus={checkpoint.get('signatureStatus')}."

    if invalid_count > 0:
        status = "TAMPER_DETECTED"
        ok = False
    elif unsupported_count > 0:
        status = "UNSUPPORTED_SCHEMA"
        ok = False
    else:
        status = "VERIFIED"
        ok = True

    return {
        "status": status,
        "valid": ok,
        "is_complete_ledger": is_complete,
        "total_examined": len(events),
        "valid_count": valid_count,
        "invalid_count": invalid_count,
        "unsupported_count": unsupported_count,
        "first_failure": first_failure,
        "checkpoint_note": checkpoint_note,
    }


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Independently verify an EcoSphere AI Feature 08 exported evidence package."
    )
    parser.add_argument("package_path", help="Path to exported JSON evidence package")
    parser.add_argument("--json", action="store_true", help="Print machine-readable JSON output")
    args = parser.parse_args(argv)

    try:
        with open(args.package_path, "r", encoding="utf-8") as fh:
            pkg = json.load(fh)
    except Exception as exc:
        out = {"status": "INVALID_FILE", "valid": False, "error": str(exc)}
        print(json.dumps(out, indent=2) if args.json else f"ERROR: {exc}")
        return 2

    result = verify_package(pkg)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(f"EcoSphere Evidence Package Verification: {result['status']}")
        print(f"Scope: {'COMPLETE LEDGER' if result.get('is_complete_ledger') else 'PARTIAL SUBSET'}")
        print(f"Examined: {result.get('total_examined', 0)} | Valid: {result.get('valid_count', 0)} | Invalid: {result.get('invalid_count', 0)} | Unsupported: {result.get('unsupported_count', 0)}")
        print(f"Checkpoint: {result.get('checkpoint_note', 'N/A')}")
        if result.get("first_failure"):
            ff = result["first_failure"]
            print(f"Earliest failure: seq=#{ff['sequence_number']} id={ff['event_id']} category={ff['failure_category']} — {ff['message']}")
    return 0 if result["valid"] else 1


if __name__ == "__main__":
    sys.exit(main())
