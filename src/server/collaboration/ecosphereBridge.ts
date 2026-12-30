import type { BackendDatabase } from '../db';
import type {
  CollabPrincipal,
  EcoSphereSourceCandidate,
  EcoSphereSourceSummary,
} from './collaborationTypes';

export interface EcoSphereBridgeModuleSpec {
  moduleId: string;
  moduleName: string;
  tableName: string;
  recordType: string;
  routePrefix: string;
}

const MODULES: EcoSphereBridgeModuleSpec[] = [
  {
    moduleId: 'reports',
    moduleName: 'Citizen Environmental Reports',
    tableName: 'reports',
    recordType: 'citizen_report',
    routePrefix: '/app/reports',
  },
  {
    moduleId: 'measurements',
    moduleName: 'Water QA/QC Measurements',
    tableName: 'environmental_measurements',
    recordType: 'environmental_measurement',
    routePrefix: '/app/science/measurements',
  },
  {
    moduleId: 'hydrology',
    moduleName: 'Hydrological Analysis (F04)',
    tableName: 'hydrology_analysis_runs',
    recordType: 'hydrology_run',
    routePrefix: '/app/monitoring/hydrology',
  },
  {
    moduleId: 'baci',
    moduleName: 'BACI Impact Evaluation (F07)',
    tableName: 'impact_evaluations',
    recordType: 'baci_evaluation',
    routePrefix: '/app/impact/baci',
  },
  {
    moduleId: 'comparison',
    moduleName: 'Comparison & Reference Sites (F11)',
    tableName: 'comparison_groups',
    recordType: 'comparison_group',
    routePrefix: '/app/impact/comparison',
  },
  {
    moduleId: 'ledger',
    moduleName: 'Evidence Integrity Ledger (F08)',
    tableName: 'evidence_ledger',
    recordType: 'ledger_entry',
    routePrefix: '/app/evidence/ledger',
  },
  {
    moduleId: 'research',
    moduleName: 'Open Research Hub (F15)',
    tableName: 'research_items',
    recordType: 'research_item',
    routePrefix: '/research',
  },
  {
    moduleId: 'interventions',
    moduleName: 'Environmental Interventions (F16)',
    tableName: 'interventions',
    recordType: 'intervention',
    routePrefix: '/app/interventions',
  },
];

function hasTable(db: BackendDatabase, tableName: string): boolean {
  try {
    const row = db.db
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`)
      .get(tableName) as { name?: string } | undefined;
    return Boolean(row?.name);
  } catch {
    return false;
  }
}

function canReadPrivateSource(principal: CollabPrincipal, ownerUid: string | null | undefined): boolean {
  if (!ownerUid) return true;
  if (principal.firebaseUid && principal.firebaseUid === ownerUid) return true;
  if (principal.platformRoles.includes('admin') || principal.platformRoles.includes('reviewer')) {
    return true;
  }
  return false;
}

/**
 * Read-only adapter linking F19 collaboration projects/evidence to EcoSphere's canonical SQLite records.
 * Never duplicates source records and enforces owner/role checks so F19 links cannot bypass source module privacy.
 */
export class EcoSphereBridge {
  constructor(private readonly sqliteDb: BackendDatabase) {}

  public listModuleSummaries(): EcoSphereSourceSummary[] {
    return MODULES.map((mod) => {
      if (!hasTable(this.sqliteDb, mod.tableName)) {
        return {
          moduleId: mod.moduleId,
          moduleName: mod.moduleName,
          status: 'UNAVAILABLE',
          recordCount: 0,
          note: `Table "${mod.tableName}" is not present in the canonical environmental store.`,
        };
      }
      try {
        const row = this.sqliteDb.db
          .prepare(`SELECT COUNT(*) AS cnt FROM ${mod.tableName}`)
          .get() as { cnt?: number };
        return {
          moduleId: mod.moduleId,
          moduleName: mod.moduleName,
          status: 'AVAILABLE',
          recordCount: Number(row?.cnt ?? 0),
        };
      } catch {
        return {
          moduleId: mod.moduleId,
          moduleName: mod.moduleName,
          status: 'UNAVAILABLE',
          recordCount: 0,
          note: 'Module table could not be queried.',
        };
      }
    });
  }

  public listAuthorizedCandidates(
    principal: CollabPrincipal,
    moduleId: string,
    searchQuery = '',
    limit = 25,
  ): { status: 'AVAILABLE' | 'UNAVAILABLE'; items: EcoSphereSourceCandidate[]; message?: string } {
    const mod = MODULES.find((m) => m.moduleId === moduleId);
    if (!mod) {
      return { status: 'UNAVAILABLE', items: [], message: `Unknown EcoSphere source module "${moduleId}".` };
    }
    if (!hasTable(this.sqliteDb, mod.tableName)) {
      return { status: 'UNAVAILABLE', items: [], message: `Module "${mod.moduleName}" is not available.` };
    }

    const q = searchQuery.trim().toLowerCase();
    const safeLimit = Math.min(50, Math.max(1, limit));

    try {
      if (moduleId === 'reports') {
        const rows = this.sqliteDb.db
          .prepare(`SELECT id, owner_uid, status, category, title, updated_at FROM reports ORDER BY updated_at DESC LIMIT 100`)
          .all() as Array<{ id: string; owner_uid: string; status: string; category: string; title: string; updated_at: string }>;
        const items = rows
          .filter((r) => r.status !== 'DRAFT' || canReadPrivateSource(principal, r.owner_uid))
          .filter((r) => !q || r.title.toLowerCase().includes(q) || r.id.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'reports',
            sourceRecordType: 'citizen_report',
            sourceRecordId: r.id,
            title: r.title,
            summary: `Category: ${r.category} • Status: ${r.status}`,
            status: r.status,
            updatedAt: r.updated_at,
            routePath: `/app/reports/${r.id}`,
          }));
        return { status: 'AVAILABLE', items };
      }

      if (moduleId === 'measurements') {
        const rows = this.sqliteDb.db
          .prepare(
            `SELECT id, device_id, owner_uid, measurement_type, measured_at, validation_status, data_origin
             FROM environmental_measurements ORDER BY measured_at DESC LIMIT 100`,
          )
          .all() as Array<{
          id: string;
          device_id: string;
          owner_uid: string;
          measurement_type: string;
          measured_at: string;
          validation_status: string;
          data_origin: string;
        }>;
        const items = rows
          .filter((r) => !q || r.measurement_type.toLowerCase().includes(q) || r.device_id.toLowerCase().includes(q) || r.id.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'measurements',
            sourceRecordType: 'environmental_measurement',
            sourceRecordId: r.id,
            title: `${r.measurement_type} (${r.device_id})`,
            summary: `Origin: ${r.data_origin} • Validation: ${r.validation_status}`,
            status: r.validation_status,
            updatedAt: r.measured_at,
            routePath: '/app/science/measurements',
          }));
        return { status: 'AVAILABLE', items };
      }

      if (moduleId === 'hydrology') {
        const rows = this.sqliteDb.db
          .prepare(`SELECT id, owner_uid, title, aoi_label, area_km2 FROM hydrology_analysis_runs ORDER BY rowid DESC LIMIT 100`)
          .all() as Array<{ id: string; owner_uid: string; title: string; aoi_label: string; area_km2: number }>;
        const items = rows
          .filter((r) => canReadPrivateSource(principal, r.owner_uid))
          .filter((r) => !q || r.title.toLowerCase().includes(q) || r.aoi_label.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'hydrology',
            sourceRecordType: 'hydrology_run',
            sourceRecordId: r.id,
            title: r.title,
            summary: `AOI: ${r.aoi_label} • ${Number(r.area_km2 || 0).toFixed(2)} km²`,
            status: 'RECORDED',
            updatedAt: new Date().toISOString(),
            routePath: '/app/monitoring/hydrology',
          }));
        return { status: 'AVAILABLE', items };
      }

      if (moduleId === 'baci') {
        const rows = this.sqliteDb.db
          .prepare(
            `SELECT id, owner_uid, title, parameter_code, canonical_unit, status
             FROM impact_evaluations ORDER BY rowid DESC LIMIT 100`,
          )
          .all() as Array<{ id: string; owner_uid: string; title: string; parameter_code: string; canonical_unit: string; status: string }>;
        const items = rows
          .filter((r) => canReadPrivateSource(principal, r.owner_uid))
          .filter((r) => !q || r.title.toLowerCase().includes(q) || r.parameter_code.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'baci',
            sourceRecordType: 'baci_evaluation',
            sourceRecordId: r.id,
            title: r.title,
            summary: `Parameter: ${r.parameter_code} (${r.canonical_unit}) • ${r.status}`,
            status: r.status,
            updatedAt: new Date().toISOString(),
            routePath: '/app/impact/baci',
          }));
        return { status: 'AVAILABLE', items };
      }

      if (moduleId === 'comparison') {
        const rows = this.sqliteDb.db
          .prepare(`SELECT id, owner_uid, name, parameter_code, description FROM comparison_groups ORDER BY rowid DESC LIMIT 100`)
          .all() as Array<{ id: string; owner_uid: string; name: string; parameter_code: string; description: string }>;
        const items = rows
          .filter((r) => canReadPrivateSource(principal, r.owner_uid))
          .filter((r) => !q || r.name.toLowerCase().includes(q) || r.parameter_code.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'comparison',
            sourceRecordType: 'comparison_group',
            sourceRecordId: r.id,
            title: r.name,
            summary: `Parameter: ${r.parameter_code} • ${r.description.slice(0, 80)}`,
            status: 'RECORDED',
            updatedAt: new Date().toISOString(),
            routePath: '/app/impact/comparison',
          }));
        return { status: 'AVAILABLE', items };
      }

      if (moduleId === 'ledger') {
        const rows = this.sqliteDb.db
          .prepare(
            `SELECT id, sequence_number, event_type, source_type, source_record_id, recorded_at
             FROM evidence_ledger ORDER BY sequence_number DESC LIMIT 100`,
          )
          .all() as Array<{
          id: string;
          sequence_number: number;
          event_type: string;
          source_type: string;
          source_record_id: string;
          recorded_at: string;
        }>;
        const items = rows
          .filter((r) => !q || r.event_type.toLowerCase().includes(q) || r.source_record_id.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'ledger',
            sourceRecordType: 'ledger_entry',
            sourceRecordId: r.id,
            title: `#${r.sequence_number} ${r.event_type}`,
            summary: `Source: ${r.source_type} (${r.source_record_id})`,
            status: 'APPENDED',
            updatedAt: r.recorded_at,
            routePath: '/app/evidence/ledger',
          }));
        return { status: 'AVAILABLE', items };
      }

      if (moduleId === 'research') {
        const rows = this.sqliteDb.db
          .prepare(`SELECT id, type, title, region, published_on FROM research_items ORDER BY rowid DESC LIMIT 100`)
          .all() as Array<{ id: string; type: string; title: string; region: string | null; published_on: string | null }>;
        const items = rows
          .filter((r) => !q || r.title.toLowerCase().includes(q) || r.type.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'research',
            sourceRecordType: 'research_item',
            sourceRecordId: r.id,
            title: r.title,
            summary: `Type: ${r.type}${r.region ? ` • ${r.region}` : ''}`,
            status: 'CATALOGED',
            updatedAt: r.published_on || new Date().toISOString(),
            routePath: '/research',
          }));
        return { status: 'AVAILABLE', items };
      }

      if (moduleId === 'interventions') {
        const rows = this.sqliteDb.db
          .prepare(`SELECT id, owner_uid, title, intervention_type, status FROM interventions ORDER BY rowid DESC LIMIT 100`)
          .all() as Array<{ id: string; owner_uid: string; title: string; intervention_type: string; status: string }>;
        const items = rows
          .filter((r) => r.status !== 'DRAFT' || canReadPrivateSource(principal, r.owner_uid))
          .filter((r) => !q || r.title.toLowerCase().includes(q) || r.intervention_type.toLowerCase().includes(q))
          .slice(0, safeLimit)
          .map((r) => ({
            sourceModule: 'interventions',
            sourceRecordType: 'intervention',
            sourceRecordId: r.id,
            title: r.title,
            summary: `Type: ${r.intervention_type} • Status: ${r.status}`,
            status: r.status,
            updatedAt: new Date().toISOString(),
            routePath: `/app/interventions/${r.id}`,
          }));
        return { status: 'AVAILABLE', items };
      }

      return { status: 'UNAVAILABLE', items: [] };
    } catch {
      return { status: 'UNAVAILABLE', items: [], message: `Unable to read records from ${mod.moduleName}.` };
    }
  }

  public resolveRecordForLink(
    principal: CollabPrincipal,
    sourceModule: string,
    sourceRecordId: string,
  ): { found: boolean; authorized: boolean; candidate?: EcoSphereSourceCandidate } {
    const mod = MODULES.find((m) => m.moduleId === sourceModule);
    if (!mod || !hasTable(this.sqliteDb, mod.tableName)) {
      return { found: false, authorized: false };
    }
    try {
      const candidates = this.listAuthorizedCandidates(principal, sourceModule, sourceRecordId, 50);
      const exact = candidates.items.find((i) => i.sourceRecordId === sourceRecordId);
      if (exact) {
        return { found: true, authorized: true, candidate: exact };
      }
      const existsRow = this.sqliteDb.db
        .prepare(`SELECT id FROM ${mod.tableName} WHERE id = ?`)
        .get(sourceRecordId) as { id?: string } | undefined;
      if (existsRow?.id) {
        return { found: true, authorized: false };
      }
      return { found: false, authorized: false };
    } catch {
      return { found: false, authorized: false };
    }
  }
}
