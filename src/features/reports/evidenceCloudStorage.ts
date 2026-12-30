import { ref, uploadBytes } from 'firebase/storage';
import { getFirebaseAuth, getFirebaseStorage } from '../../firebase';
import { apiRequest } from '../../services/apiClient';
import type { EvidenceItem } from '../../data/types';
import {
  computeSha256Hex,
  generateSafeStorageFileName,
  sanitizeEvidenceForPublicDerivative,
  validateEvidenceCandidate,
} from './evidenceSecurity';

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function uploadEvidenceToCloudAndBackend(params: {
  reportId: string;
  file: File;
  altText?: string;
  onProgress?: (pct: number) => void;
}): Promise<{ ok: boolean; item?: EvidenceItem; error?: string }> {
  const { reportId, file, altText, onProgress } = params;
  onProgress?.(10);

  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const validation = validateEvidenceCandidate({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: rawBytes.byteLength,
    bytes: rawBytes,
  });

  if (!validation.valid || !validation.kind || !validation.canonicalMimeType) {
    return { ok: false, error: validation.error || 'File failed security validation.' };
  }

  onProgress?.(30);
  const sha256 = await computeSha256Hex(rawBytes);
  const sanitized = await sanitizeEvidenceForPublicDerivative({
    bytes: rawBytes,
    kind: validation.kind,
    mimeType: validation.canonicalMimeType,
  });
  onProgress?.(55);

  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    return {
      ok: false,
      error: 'Cloud evidence upload requires an authenticated Firebase session.',
    };
  }

  // Upload to backend API (/api/v1/evidence/upload) for SQLite metadata + local isolation
  const apiRes = await apiRequest<{
    evidence: {
      id: string;
      safeStorageName: string;
      exifStripped: boolean;
      exifNotice: string;
      publicUrl: string;
      originalUrl: string;
    };
  }>('/evidence/upload', {
    method: 'POST',
    requireAuth: true,
    body: {
      reportId,
      fileName: file.name,
      mimeType: validation.canonicalMimeType,
      base64Data: uint8ToBase64(rawBytes),
    },
  });

  if (!apiRes.ok || !apiRes.data?.evidence) {
    return {
      ok: false,
      error: apiRes.error?.message || 'Backend evidence upload failed.',
    };
  }

  onProgress?.(80);
  const evId = apiRes.data.evidence.id;
  const safeName = apiRes.data.evidence.safeStorageName || generateSafeStorageFileName(evId, validation.kind);

  // Also upload original + stripped public derivative to Firebase Storage under strict isolation paths
  try {
    const storage = getFirebaseStorage();
    const origRef = ref(storage, `evidence-originals/${user.uid}/${reportId}/${safeName}`);
    await uploadBytes(origRef, rawBytes, {
      contentType: validation.canonicalMimeType,
      customMetadata: { sha256, reportId, ownerUid: user.uid },
    });

    if (sanitized.exifStripped || validation.kind === 'pdf') {
      const pubRef = ref(storage, `evidence-public/${reportId}/${safeName}`);
      await uploadBytes(pubRef, sanitized.publicBytes, {
        contentType: sanitized.publicMimeType,
        customMetadata: { sha256, reportId, exifStripped: String(sanitized.exifStripped) },
      });
    }
  } catch (storageErr) {
    // Backend copy succeeded; warn softly if Firebase Storage bucket rules/permissions aren't yet deployed
    console.warn('Firebase Storage mirror notice:', storageErr);
  }

  onProgress?.(100);

  return {
    ok: true,
    item: {
      id: evId,
      fileName: file.name,
      safeStorageName: safeName,
      mimeType: validation.canonicalMimeType,
      sizeBytes: rawBytes.byteLength,
      altText: altText || file.name,
      capturedAt: new Date().toISOString(),
      uploadState: 'COMPLETE',
      sha256,
      validatedKind: validation.kind,
      exifStripped: apiRes.data.evidence.exifStripped,
      exifNotice: apiRes.data.evidence.exifNotice,
      originalBlobKey: apiRes.data.evidence.originalUrl,
      publicBlobKey: apiRes.data.evidence.publicUrl,
    },
  };
}
