import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearMigratedLocalReports,
  isDemoMigrationRecord,
  scanBrowserLocalMigrationCandidates,
} from './migrationService';
import {
  PHASE7_NOTIFICATIONS_STORAGE_KEY,
  PHASE7_REPORTS_STORAGE_KEY,
} from '../reports/reportService';

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test('isDemoMigrationRecord excludes seeded DEMO prefixes and retains RPT-LOCAL records', () => {
  assert.equal(isDemoMigrationRecord({ id: 'rep-demo-water-01', isDemo: true }), true);
  assert.equal(isDemoMigrationRecord({ id: 'demo-report-1', isDemo: true }), true);
  assert.equal(isDemoMigrationRecord({ id: 'RPT-LOCAL-1700000', isDemo: true }), false);
});

test('scanBrowserLocalMigrationCandidates separates user-authored RPT-LOCAL reports from DEMO fixtures', () => {
  const storage = createMemoryStorage({
    [PHASE7_REPORTS_STORAGE_KEY]: JSON.stringify([
      {
        id: 'rep-demo-river',
        isDemo: true,
        sourceName: 'Community Observer',
        category: 'water',
        title: 'Seeded fixture',
        description: 'Seeded demo report',
        status: 'SUBMITTED',
      },
      {
        id: 'custom-seed-2',
        isDemo: false,
        sourceName: 'DEMO Seed Baseline',
        category: 'air',
        title: 'Seeded baseline',
        description: 'Seeded fixture via sourceName',
        status: 'SUBMITTED',
      },
      {
        id: 'RPT-LOCAL-9001',
        isDemo: true,
        sourceName: 'Local Observer',
        category: 'water',
        title: 'Real user field observation',
        description: 'Recorded on field tablet prior to Firebase login',
        status: 'SUBMITTED',
        observedAt: '2026-10-01T10:15:00Z',
      },
    ]),
    [PHASE7_NOTIFICATIONS_STORAGE_KEY]: JSON.stringify([
      { id: 'demo-notif-1', isDemo: true, title: 'Demo notice' },
      { id: 'notif-local-7', isDemo: false, title: 'Report saved' },
    ]),
    ecosphere_user_settings_v1: JSON.stringify({ preferences: { theme: 'light' } }),
  });

  const scan = scanBrowserLocalMigrationCandidates(storage);
  assert.equal(scan.totalStoredReports, 3);
  assert.equal(scan.excludedDemoReports.length, 2);
  assert.equal(scan.eligibleReports.length, 1);
  assert.equal(scan.eligibleReports[0].id, 'RPT-LOCAL-9001');
  assert.equal(scan.eligibleReports[0].isDemo, false);
  assert.equal(scan.eligibleNotifications.length, 1);
  assert.equal(scan.hasPreferences, true);

  clearMigratedLocalReports(['RPT-LOCAL-9001'], storage);
  const rescan = scanBrowserLocalMigrationCandidates(storage);
  assert.equal(rescan.eligibleReports.length, 0);
  assert.equal(rescan.excludedDemoReports.length, 2);
});
