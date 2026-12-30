/**
 * Binary Evidence Blob Storage Provider & Access Boundary.
 * Stores binary image/PDF payloads in IndexedDB (never inside localStorage),
 * with a clean in-memory Map fallback for headless Node tests or restricted iframes.
 */

import type { CommunityReportRecord, EvidenceItem } from '../../data/types';
import { authorizeReportAction, type ReportViewerContext } from './reportLifecycle';

export interface StoredEvidenceBlob {
  key: string;
  mimeType: string;
  bytes: Uint8Array;
  createdAt: string;
  isPublicDerivative: boolean;
}

export interface EvidenceStorageProvider {
  readonly kind: 'indexeddb' | 'memory';
  saveBlob(blob: StoredEvidenceBlob): Promise<void>;
  getBlob(key: string): Promise<StoredEvidenceBlob | null>;
  deleteBlob(key: string): Promise<void>;
  clearAll(): Promise<void>;
}

const IDB_NAME = 'ecosphere_evidence_blobs_v1';
const IDB_STORE = 'blobs';
const IDB_VERSION = 1;

export class MemoryEvidenceStorageAdapter implements EvidenceStorageProvider {
  readonly kind = 'memory' as const;
  private readonly store = new Map<string, StoredEvidenceBlob>();

  async saveBlob(blob: StoredEvidenceBlob): Promise<void> {
    this.store.set(blob.key, {
      ...blob,
      bytes: new Uint8Array(blob.bytes),
    });
  }

  async getBlob(key: string): Promise<StoredEvidenceBlob | null> {
    const found = this.store.get(key);
    if (!found) return null;
    return {
      ...found,
      bytes: new Uint8Array(found.bytes),
    };
  }

  async deleteBlob(key: string): Promise<void> {
    this.store.delete(key);
  }

  async clearAll(): Promise<void> {
    this.store.clear();
  }
}

export class IndexedDbEvidenceStorageAdapter implements EvidenceStorageProvider {
  readonly kind = 'indexeddb' as const;
  private readonly fallback = new MemoryEvidenceStorageAdapter();

  private hasIndexedDb(): boolean {
    return typeof globalThis.indexedDB !== 'undefined';
  }

  private openDb(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const req = globalThis.indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB evidence store'));
    });
  }

  async saveBlob(blob: StoredEvidenceBlob): Promise<void> {
    // Always mirror in fallback map within current tab session for resilient reads
    await this.fallback.saveBlob(blob);
    if (!this.hasIndexedDb()) return;
    try {
      const db = await this.openDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).put({
            ...blob,
            bytes: Array.from(blob.bytes),
          });
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write error'));
        });
      } finally {
        db.close();
      }
    } catch {
      // Non-fatal: in-memory tab cache remains intact
    }
  }

  async getBlob(key: string): Promise<StoredEvidenceBlob | null> {
    const inMem = await this.fallback.getBlob(key);
    if (inMem) return inMem;
    if (!this.hasIndexedDb()) return null;
    try {
      const db = await this.openDb();
      type IdbStoredBlobRecord = {
        key: string;
        mimeType: string;
        bytes: number[];
        createdAt: string;
        isPublicDerivative: boolean;
      };
      let rec: IdbStoredBlobRecord | null = null;
      try {
        rec = await new Promise<IdbStoredBlobRecord | null>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const req = tx.objectStore(IDB_STORE).get(key);
          req.onsuccess = () => resolve((req.result as IdbStoredBlobRecord | undefined) ?? null);
          req.onerror = () => reject(req.error ?? new Error('IndexedDB read error'));
        });
      } finally {
        db.close();
      }
      if (!rec) return null;
      return {
        key: rec.key,
        mimeType: rec.mimeType,
        bytes: new Uint8Array(rec.bytes),
        createdAt: rec.createdAt,
        isPublicDerivative: Boolean(rec.isPublicDerivative),
      };
    } catch {
      return null;
    }
  }

  async deleteBlob(key: string): Promise<void> {
    await this.fallback.deleteBlob(key);
    if (!this.hasIndexedDb()) return;
    try {
      const db = await this.openDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).delete(key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete error'));
        });
      } finally {
        db.close();
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  async clearAll(): Promise<void> {
    await this.fallback.clearAll();
    if (!this.hasIndexedDb()) return;
    try {
      const db = await this.openDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(IDB_STORE, 'readwrite');
          tx.objectStore(IDB_STORE).clear();
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB clear error'));
        });
      } finally {
        db.close();
      }
    } catch {
      // Ignore cleanup errors
    }
  }
}

export function resolveAuthorizedEvidenceAccess(params: {
  report: CommunityReportRecord;
  evidence: EvidenceItem;
  variant: 'public' | 'original';
  viewer: ReportViewerContext;
}): { allowed: boolean; blobKey?: string; error?: string } {
  const { report, evidence, variant, viewer } = params;
  const viewAuth = authorizeReportAction('view_report', report, viewer);
  if (!viewAuth.allowed) {
    return { allowed: false, error: viewAuth.reason };
  }

  if (variant === 'original') {
    const origAuth = authorizeReportAction('view_original_evidence', report, viewer);
    if (!origAuth.allowed) {
      return { allowed: false, error: origAuth.reason };
    }
    if (!evidence.originalBlobKey) {
      return {
        allowed: false,
        error: 'Original unstripped binary file is unavailable for this placeholder record.',
      };
    }
    return { allowed: true, blobKey: evidence.originalBlobKey };
  }

  const key = evidence.publicBlobKey ?? evidence.originalBlobKey;
  if (!key) {
    return {
      allowed: false,
      error: 'Binary preview is unavailable for this fixture placeholder.',
    };
  }
  return { allowed: true, blobKey: key };
}
