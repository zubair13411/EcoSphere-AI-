/**
 * Deterministic Canonical JSON Serialization Engine (ecosphere-jcs-v1)
 * Inspired by RFC 8785 (JSON Canonicalization Scheme):
 * - UTF-8 text, Unicode NFC normalization on all strings
 * - Recursive lexicographical key sorting (standard Unicode code-point / UTF-16 order for BMP)
 * - Zero insignificant whitespace
 * - Explicit null preservation; undefined properties omitted from objects; undefined rejected in arrays
 * - Finite JSON numbers only (-0 normalized to 0; rejects NaN, Infinity, -Infinity, BigInt, functions, symbols)
 * - Rejects circular references
 */

const SECRET_KEY_PATTERNS = [
  /^password$/i,
  /^passwd$/i,
  /^secret$/i,
  /^api[_-]?key$/i,
  /^access[_-]?token$/i,
  /^refresh[_-]?token$/i,
  /^id[_-]?token$/i,
  /^auth[_-]?token$/i,
  /^bearer[_-]?token$/i,
  /^private[_-]?key$/i,
  /^client[_-]?secret$/i,
  /^signing[_-]?key$/i,
  /^credential$/i,
];

/**
 * Normalizes a timestamp input to canonical UTC ISO-8601 (`YYYY-MM-DDTHH:mm:ss.sssZ`).
 * Rejects unparseable timestamp strings.
 */
export function normalizeCanonicalTimestamp(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new Error('Timestamp must be an ISO-8601 string or null.');
  }
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Invalid timestamp value: "${trimmed}"`);
  }
  return new Date(parsed).toISOString();
}

/**
 * Ensures no secret-bearing keys or token patterns appear inside evidence payloads/metadata.
 */
export function assertNoSecretsInObject(value: unknown, path = 'root'): void {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'string') {
      if (/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/i.test(value)) {
        throw new Error(`Disallowed private key material detected at ${path}.`);
      }
      if (/eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/.test(value)) {
        throw new Error(`Disallowed JWT bearer token detected at ${path}.`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => assertNoSecretsInObject(item, `${path}[${idx}]`));
    return;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (SECRET_KEY_PATTERNS.some((re) => re.test(key))) {
      throw new Error(`Disallowed sensitive key "${key}" detected at ${path}.${key}.`);
    }
    assertNoSecretsInObject(obj[key], `${path}.${key}`);
  }
}

function serializeValue(value: unknown, seen: WeakSet<object>, path: string): string {
  if (value === null) {
    return 'null';
  }
  const t = typeof value;
  if (t === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (t === 'number') {
    const n = value as number;
    if (!Number.isFinite(n)) {
      throw new Error(`Unsupported non-finite number (${String(n)}) at ${path}.`);
    }
    return Object.is(n, -0) ? '0' : JSON.stringify(n);
  }
  if (t === 'string') {
    const normalized = (value as string).normalize('NFC');
    return JSON.stringify(normalized);
  }
  if (t === 'bigint' || t === 'function' || t === 'symbol' || t === 'undefined') {
    throw new Error(`Unsupported value type "${t}" at ${path}.`);
  }

  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) {
      throw new Error(`Invalid Date value at ${path}.`);
    }
    return JSON.stringify(value.toISOString());
  }

  if (typeof value === 'object') {
    const objRef = value as object;
    if (seen.has(objRef)) {
      throw new Error(`Circular reference detected at ${path}.`);
    }
    seen.add(objRef);
    try {
      if (Array.isArray(objRef)) {
        const items = objRef.map((el, i) => {
          if (el === undefined) {
            throw new Error(`Unsupported undefined element in array at ${path}[${i}].`);
          }
          return serializeValue(el, seen, `${path}[${i}]`);
        });
        return `[${items.join(',')}]`;
      }

      const proto = Object.getPrototypeOf(objRef);
      if (proto !== Object.prototype && proto !== null) {
        throw new Error(`Unsupported non-plain object instance at ${path}.`);
      }

      const record = objRef as Record<string, unknown>;
      // NFC-normalize keys and detect collisions after normalization
      const entries: Array<[string, unknown]> = [];
      const seenKeys = new Set<string>();
      for (const rawKey of Object.keys(record)) {
        const val = record[rawKey];
        if (val === undefined) continue;
        const normKey = rawKey.normalize('NFC');
        if (seenKeys.has(normKey)) {
          throw new Error(`Duplicate object key "${normKey}" after Unicode NFC normalization at ${path}.`);
        }
        seenKeys.add(normKey);
        entries.push([normKey, val]);
      }

      // RFC 8785 / standard UTF-16 code unit ordering
      entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

      const props = entries.map(
        ([k, v]) => `${JSON.stringify(k)}:${serializeValue(v, seen, `${path}.${k}`)}`,
      );
      return `{${props.join(',')}}`;
    } finally {
      seen.delete(objRef);
    }
  }

  throw new Error(`Unsupported value at ${path}.`);
}

/**
 * Serializes any supported JSON value into deterministic canonical UTF-8 JSON (ecosphere-jcs-v1).
 */
export function canonicalizeJson(value: unknown, options?: { rejectSecrets?: boolean }): string {
  if (options?.rejectSecrets !== false) {
    assertNoSecretsInObject(value);
  }
  return serializeValue(value, new WeakSet<object>(), 'root');
}

/**
 * Parses and re-canonicalizes a stored canonical JSON string to verify structural integrity.
 */
export function verifyCanonicalJsonString(raw: string): { valid: boolean; recanonicalized?: string; error?: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    const recanonicalized = canonicalizeJson(parsed, { rejectSecrets: false });
    if (recanonicalized !== raw) {
      return { valid: false, error: 'Stored canonical_payload does not match strict ecosphere-jcs-v1 canonicalization.' };
    }
    return { valid: true, recanonicalized };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Failed to parse canonical JSON payload.',
    };
  }
}
