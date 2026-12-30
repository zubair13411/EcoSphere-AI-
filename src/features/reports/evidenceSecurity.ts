/**
 * Evidence Upload Validation, Magic-Byte Signature Verification, Path-Safe Naming,
 * SHA-256 Hashing & EXIF Metadata Stripping.
 *
 * Security design:
 * - Never trusts file extension or MIME string alone; checks binary magic bytes.
 * - Explicitly blocks SVG, HTML, scripts, executables, archives, and mismatched headers.
 * - Strips JPEG EXIF APP1..APPn/COM segments & PNG text/eXIf metadata deterministically in pure JS,
 *   plus canvas re-encoding when running in a browser DOM for raster images.
 * - Generates SHA-256 digests solely as integrity/duplicate identifiers (NOT authenticity proof).
 */

export const MAX_EVIDENCE_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per file
export const MAX_REPORT_EVIDENCE_TOTAL_BYTES = 15 * 1024 * 1024; // 15 MB per report
export const MAX_REPORT_EVIDENCE_COUNT = 6;

export type ValidatedEvidenceKind = 'jpeg' | 'png' | 'webp' | 'pdf';

export interface EvidenceValidationResult {
  valid: boolean;
  kind?: ValidatedEvidenceKind;
  canonicalMimeType?: string;
  extension?: string;
  error?: string;
}

const ALLOWED_EXTENSION_MAP: Record<string, ValidatedEvidenceKind> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  png: 'png',
  webp: 'webp',
  pdf: 'pdf',
};

const ALLOWED_MIME_MAP: Record<string, ValidatedEvidenceKind> = {
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const CANONICAL_MIME_BY_KIND: Record<ValidatedEvidenceKind, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  pdf: 'application/pdf',
};

const CANONICAL_EXT_BY_KIND: Record<ValidatedEvidenceKind, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  pdf: 'pdf',
};

/**
 * Checks leading bytes against strict magic-byte signatures.
 * Also actively inspects leading ASCII for dangerous text payloads (HTML/SVG/script/shebang).
 */
export function detectMagicBytesKind(bytes: Uint8Array): ValidatedEvidenceKind | null {
  if (bytes.length < 4) return null;

  // Reject executable & text-script headers first
  // MZ (PE/EXE), \x7fELF (ELF binary), #! (shebang script), PK\x03\x04 (ZIP/office/jar)
  if (
    (bytes[0] === 0x4d && bytes[1] === 0x5a) ||
    (bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) ||
    (bytes[0] === 0x23 && bytes[1] === 0x21) ||
    (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04)
  ) {
    return null;
  }

  const headText = new TextDecoder('utf-8', { fatal: false })
    .decode(bytes.subarray(0, Math.min(bytes.length, 256)))
    .trimStart()
    .toLowerCase();
  if (
    headText.startsWith('<svg') ||
    headText.startsWith('<?xml') ||
    headText.startsWith('<!doctype') ||
    headText.startsWith('<html') ||
    headText.startsWith('<script')
  ) {
    return null;
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'png';
  }

  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }

  // PDF: %PDF- within first 1024 bytes (or exact start)
  const pdfWindow = bytes.subarray(0, Math.min(bytes.length, 1024));
  for (let i = 0; i <= pdfWindow.length - 5; i += 1) {
    if (
      pdfWindow[i] === 0x25 && // %
      pdfWindow[i + 1] === 0x50 && // P
      pdfWindow[i + 2] === 0x44 && // D
      pdfWindow[i + 3] === 0x46 && // F
      pdfWindow[i + 4] === 0x2d // -
    ) {
      return 'pdf';
    }
  }

  return null;
}

export function extractSanitizedFileName(rawName: string): string {
  // Strip any path segments, traversal attempts, control characters, and angle brackets
  const base = rawName.split(/[\\/]/).pop() ?? 'evidence-file';
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '')
    .trim();
  return cleaned.slice(0, 120) || 'evidence-file';
}

export function generateSafeStorageFileName(
  evidenceId: string,
  kind: ValidatedEvidenceKind,
): string {
  const safeId = evidenceId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `ev-${Date.now()}`;
  return `ev_${safeId}.${CANONICAL_EXT_BY_KIND[kind]}`;
}

export function validateEvidenceCandidate(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  bytes: Uint8Array;
  existingTotalBytes?: number;
  existingCount?: number;
}): EvidenceValidationResult {
  const {
    fileName,
    mimeType,
    sizeBytes,
    bytes,
    existingTotalBytes = 0,
    existingCount = 0,
  } = params;

  if (existingCount >= MAX_REPORT_EVIDENCE_COUNT) {
    return {
      valid: false,
      error: `Maximum ${MAX_REPORT_EVIDENCE_COUNT} evidence files per report reached.`,
    };
  }

  if (sizeBytes <= 0 || bytes.length === 0) {
    return {
      valid: false,
      error: 'The selected file is empty (0 bytes) and cannot be attached.',
    };
  }

  if (sizeBytes > MAX_EVIDENCE_FILE_BYTES) {
    return {
      valid: false,
      error: `File exceeds the ${(MAX_EVIDENCE_FILE_BYTES / (1024 * 1024)).toFixed(0)} MB per-file limit.`,
    };
  }

  if (existingTotalBytes + sizeBytes > MAX_REPORT_EVIDENCE_TOTAL_BYTES) {
    return {
      valid: false,
      error: `Total evidence size per report cannot exceed ${(MAX_REPORT_EVIDENCE_TOTAL_BYTES / (1024 * 1024)).toFixed(0)} MB.`,
    };
  }

  const safeName = extractSanitizedFileName(fileName);
  const extMatch = safeName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch?.[1] ?? '';
  const extKind = ALLOWED_EXTENSION_MAP[ext];
  if (!extKind) {
    return {
      valid: false,
      error: 'Unsupported file type. Only JPEG, PNG, WebP images and PDF documents are accepted.',
    };
  }

  const normalizedMime = mimeType.trim().toLowerCase();
  const mimeKind = ALLOWED_MIME_MAP[normalizedMime];
  if (normalizedMime && !mimeKind) {
    return {
      valid: false,
      error: `Rejected unsupported MIME type (${normalizedMime}). Allowed: JPEG, PNG, WebP, PDF.`,
    };
  }

  const detectedMagicKind = detectMagicBytesKind(bytes);
  if (!detectedMagicKind) {
    return {
      valid: false,
      error:
        'File signature check failed: the file contents do not match a valid JPEG, PNG, WebP, or PDF binary header.',
    };
  }

  if (detectedMagicKind !== extKind || (mimeKind && mimeKind !== detectedMagicKind)) {
    return {
      valid: false,
      error: `File header (${detectedMagicKind.toUpperCase()}) does not match the file extension or declared MIME type.`,
    };
  }

  return {
    valid: true,
    kind: detectedMagicKind,
    canonicalMimeType: CANONICAL_MIME_BY_KIND[detectedMagicKind],
    extension: CANONICAL_EXT_BY_KIND[detectedMagicKind],
  };
}

export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto subtle.digest is unavailable in this environment.');
  }
  const digest = await subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Deterministically strips JPEG EXIF / XMP / ICC / Comment segments (APP1..APP15, COM)
 * from raw JPEG bytes without requiring DOM APIs.
 */
export function stripJpegMetadataSegments(bytes: Uint8Array): {
  bytes: Uint8Array;
  strippedSegments: number;
} {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { bytes, strippedSegments: 0 };
  }

  const chunks: Uint8Array[] = [bytes.subarray(0, 2)];
  let pos = 2;
  let strippedSegments = 0;

  while (pos < bytes.length - 1) {
    if (bytes[pos] !== 0xff) {
      chunks.push(bytes.subarray(pos));
      break;
    }
    const marker = bytes[pos + 1];
    // Standalone markers (TEM, RST0..RST7, SOI, EOI)
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      chunks.push(bytes.subarray(pos, pos + 2));
      pos += 2;
      if (marker === 0xd9) break;
      continue;
    }
    // Start of Scan (SOS): copy rest of entropy-coded bitstream untouched
    if (marker === 0xda) {
      chunks.push(bytes.subarray(pos));
      break;
    }
    if (pos + 4 > bytes.length) {
      chunks.push(bytes.subarray(pos));
      break;
    }
    const segLen = (bytes[pos + 2] << 8) | bytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > bytes.length) {
      chunks.push(bytes.subarray(pos));
      break;
    }

    // Keep APP0 (JFIF header), strip APP1 (EXIF/XMP), APP2..APP15, COM (0xFE)
    const isMetadataSegment = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (isMetadataSegment) {
      strippedSegments += 1;
    } else {
      chunks.push(bytes.subarray(pos, pos + 2 + segLen));
    }
    pos += 2 + segLen;
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return { bytes: out, strippedSegments };
}

/**
 * Deterministically removes non-critical PNG metadata chunks (eXIf, tEXt, zTXt, iTXt, tIME)
 * while preserving image chunks (IHDR, PLTE, IDAT, IEND, etc.).
 */
export function stripPngMetadataChunks(bytes: Uint8Array): {
  bytes: Uint8Array;
  strippedChunks: number;
} {
  if (bytes.length < 16 || bytes[0] !== 0x89 || bytes[1] !== 0x50) {
    return { bytes, strippedChunks: 0 };
  }

  const STRIPPABLE = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);
  const chunks: Uint8Array[] = [bytes.subarray(0, 8)];
  let pos = 8;
  let strippedChunks = 0;

  while (pos + 12 <= bytes.length) {
    const length =
      ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
    const totalChunkLen = 12 + length;
    if (pos + totalChunkLen > bytes.length) {
      chunks.push(bytes.subarray(pos));
      break;
    }
    const type = String.fromCharCode(
      bytes[pos + 4],
      bytes[pos + 5],
      bytes[pos + 6],
      bytes[pos + 7],
    );
    if (STRIPPABLE.has(type)) {
      strippedChunks += 1;
    } else {
      chunks.push(bytes.subarray(pos, pos + totalChunkLen));
    }
    pos += totalChunkLen;
    if (type === 'IEND') break;
  }

  const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return { bytes: out, strippedChunks };
}

export interface ExifSanitizationResult {
  publicBytes: Uint8Array;
  publicMimeType: string;
  exifStripped: boolean;
  notice: string;
}

/**
 * Strips EXIF / camera / GPS metadata for public derivatives:
 * 1. For JPEG & PNG: runs deterministic binary segment/chunk stripping first (works everywhere).
 * 2. When browser DOM canvas is available for JPEG/PNG/WebP: re-encodes pixels through <canvas>
 *    when image decodes cleanly, erasing all embedded headers/ICC/XMP/EXIF tags.
 * 3. For PDF: leaves bytes intact and records explicit metadata-review notice.
 */
export async function sanitizeEvidenceForPublicDerivative(params: {
  bytes: Uint8Array;
  kind: ValidatedEvidenceKind;
  mimeType: string;
}): Promise<ExifSanitizationResult> {
  const { bytes, kind, mimeType } = params;

  if (kind === 'pdf') {
    return {
      publicBytes: bytes,
      publicMimeType: 'application/pdf',
      exifStripped: false,
      notice: 'PDF documents retain embedded document properties; reviewers verify sensitivity before external sharing.',
    };
  }

  let strippedBytes = bytes;
  let binaryStrippedCount = 0;

  if (kind === 'jpeg') {
    const res = stripJpegMetadataSegments(bytes);
    strippedBytes = res.bytes;
    binaryStrippedCount = res.strippedSegments;
  } else if (kind === 'png') {
    const res = stripPngMetadataChunks(bytes);
    strippedBytes = res.bytes;
    binaryStrippedCount = res.strippedChunks;
  }

  // Attempt browser canvas re-encode to guarantee clean pixel derivative when in browser DOM
  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof Image !== 'undefined') {
    try {
      const cleanCopy = new Uint8Array(strippedBytes.byteLength);
      cleanCopy.set(strippedBytes);
      const blob = new Blob([cleanCopy.buffer], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('Image decode unavailable'));
          el.src = objectUrl;
        });
        const width = Math.max(1, img.naturalWidth || img.width);
        const height = Math.max(1, img.naturalHeight || img.height);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          const reencodedBlob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob((b) => resolve(b), mimeType, 0.9),
          );
          if (reencodedBlob) {
            const arrBuf = await reencodedBlob.arrayBuffer();
            return {
              publicBytes: new Uint8Array(arrBuf),
              publicMimeType: mimeType,
              exifStripped: true,
              notice: 'EXIF, GPS, and camera metadata stripped locally via pixel re-encoding for public view.',
            };
          }
        }
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } catch {
      // Fall back to deterministic segment/chunk stripping result
    }
  }

  if (kind === 'jpeg' || kind === 'png') {
    return {
      publicBytes: strippedBytes,
      publicMimeType: mimeType,
      exifStripped: true,
      notice:
        binaryStrippedCount > 0
          ? `Removed ${binaryStrippedCount} embedded metadata ${kind === 'jpeg' ? 'segment(s)' : 'chunk(s)'} for public derivative.`
          : 'Binary metadata segments verified clear for public derivative.',
    };
  }

  return {
    publicBytes: strippedBytes,
    publicMimeType: mimeType,
    exifStripped: false,
    notice: 'WebP re-encoding unavailable in current runtime; original metadata boundary preserved internally.',
  };
}
