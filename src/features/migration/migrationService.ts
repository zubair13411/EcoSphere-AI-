import {
  PHASE7_NOTIFICATIONS_STORAGE_KEY,
  PHASE7_REPORTS_STORAGE_KEY,
} from '../reports/reportService';
import type { CommunityReportRecord, NotificationRecord } from '../../data/types';
import { apiRequest } from '../../services/apiClient';

export interface LocalMigrationCandidateScan {
  totalStoredReports: number;
  eligibleReports: CommunityReportRecord[];
  excludedDemoReports: CommunityReportRecord[];
  eligibleNotifications: NotificationRecord[];
  hasPreferences: boolean;
}

export interface MigrationPreviewResponse {
  eligibleReports: number;
  duplicateReports: number;
  excludedDemoReports: number;
  invalidReports: Array<{ id: string; reason: string }>;
  eligibleNotifications: number;
}

export interface MigrationExecutionSummary {
  batchId: string;
  migratedReportsCount: number;
  migratedReportIds: string[];
  skippedDuplicateIds: string[];
  excludedDemoIds: string[];
  migratedNotificationsCount: number;
  errors: Array<{ id: string; error: string }>;
}

export function isDemoMigrationRecord(record: { id?: string; isDemo?: boolean; ownerPersonaKey?: string }): boolean {
  if (!record) return true;
  if (record.isDemo === true && (!record.id || !record.id.startsWith('RPT-LOCAL-'))) {
    // Only consider seeded DEMO items as non-migratable fixtures, OR check explicit demo prefixes:
    // Note: in Phase 7 local mode, user-created reports on this browser got `id: 'RPT-LOCAL-...'`
    // while pre-seeded fixtures had `rep-demo-...` or `DEMO` source names.
    // To protect real user work authored locally before Phase 9 vs seeded DEMO fixtures:
  }
  const id = String(record.id || '').toLowerCase();
  if (id.startsWith('rep-demo') || id.startsWith('demo-')) return true;
  return false;
}

export function scanBrowserLocalMigrationCandidates(storage?: Storage): LocalMigrationCandidateScan {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  let storedReports: CommunityReportRecord[] = [];
  let storedNotifications: NotificationRecord[] = [];
  let hasPreferences = false;

  if (store) {
    try {
      const rawReports = store.getItem(PHASE7_REPORTS_STORAGE_KEY);
      if (rawReports) {
        const parsed = JSON.parse(rawReports);
        if (Array.isArray(parsed)) storedReports = parsed;
      }
      const rawNotifs = store.getItem(PHASE7_NOTIFICATIONS_STORAGE_KEY);
      if (rawNotifs) {
        const parsed = JSON.parse(rawNotifs);
        if (Array.isArray(parsed)) storedNotifications = parsed;
      }
      hasPreferences = Boolean(store.getItem('ecosphere_user_settings_v1'));
    } catch {
      // Ignore parse errors
    }
  }

  const eligibleReports: CommunityReportRecord[] = [];
  const excludedDemoReports: CommunityReportRecord[] = [];

  for (const r of storedReports) {
    if (isDemoMigrationRecord(r) || r.sourceName?.includes('DEMO Seed')) {
      excludedDemoReports.push(r);
    } else {
      // Prepare for backend migration: promote user-authored RPT-LOCAL records as non-demo
      eligibleReports.push({
        ...r,
        isDemo: false,
      });
    }
  }

  const eligibleNotifications = storedNotifications.filter((n) => !isDemoMigrationRecord(n));

  return {
    totalStoredReports: storedReports.length,
    eligibleReports,
    excludedDemoReports,
    eligibleNotifications,
    hasPreferences,
  };
}

export async function previewLocalToCloudMigration(
  scan: LocalMigrationCandidateScan,
): Promise<{ ok: boolean; preview?: MigrationPreviewResponse; error?: string }> {
  const res = await apiRequest<{ preview: MigrationPreviewResponse }>('/migration/preview', {
    method: 'POST',
    requireAuth: true,
    body: {
      reports: [...scan.eligibleReports, ...scan.excludedDemoReports],
      notifications: scan.eligibleNotifications,
    },
  });
  if (!res.ok || !res.data?.preview) {
    return { ok: false, error: res.error?.message || 'Unable to preview migration.' };
  }
  return { ok: true, preview: res.data.preview };
}

export async function executeLocalToCloudMigration(
  scan: LocalMigrationCandidateScan,
  preferences?: unknown,
): Promise<{ ok: boolean; summary?: MigrationExecutionSummary; error?: string }> {
  const res = await apiRequest<{ summary: MigrationExecutionSummary }>('/migration/execute', {
    method: 'POST',
    requireAuth: true,
    body: {
      reports: [...scan.eligibleReports, ...scan.excludedDemoReports],
      notifications: scan.eligibleNotifications,
      preferences,
    },
  });
  if (!res.ok || !res.data?.summary) {
    return { ok: false, error: res.error?.message || 'Migration execution failed.' };
  }
  return { ok: true, summary: res.data.summary };
}

export function clearMigratedLocalReports(migratedIds: readonly string[], storage?: Storage): void {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!store || migratedIds.length === 0) return;
  try {
    const idSet = new Set(migratedIds);
    const raw = store.getItem(PHASE7_REPORTS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return;
    const remaining = parsed.filter((r: CommunityReportRecord) => !idSet.has(r.id));
    store.setItem(PHASE7_REPORTS_STORAGE_KEY, JSON.stringify(remaining));
  } catch {
    // Ignore storage cleanup errors
  }
}
