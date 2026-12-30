import type { DatabaseSync } from 'node:sqlite';
import type { AuthenticatedPrincipal } from '../types';

export interface EcoSphereModuleRecord {
  sourceModule: string;
  sourceRecordId: string;
  sourceRecordType: string;
  title: string;
  observedAt: string | null;
  updatedAt: string | null;
  qualityStatus: string;
  availability: 'AVAILABLE' | 'UNAVAILABLE';
  summary: string;
}

export interface EcoSphereIntegrationStatus {
  moduleId: string;
  label: string;
  table: string;
  available: boolean;
  accessibleCount: number;
  note: string;
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { name?: string } | undefined;
  return Boolean(row?.name);
}

function isPrivileged(principal: AuthenticatedPrincipal): boolean {
  return principal.roles.includes('admin') || principal.roles.includes('reviewer');
}

function safeJsonParse(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function getEcoSphereIntegrationSnapshot(
  db: DatabaseSync,
  principal: AuthenticatedPrincipal,
): {
  modules: EcoSphereIntegrationStatus[];
  unavailableModules: string[];
} {
  const privileged = isPrivileged(principal);
  const specs: Array<{ moduleId: string; label: string; table: string; ownerCol?: string; publicWhere?: string }> = [
    { moduleId: 'F01_REPORTS', label: 'Community Reports', table: 'reports', ownerCol: 'owner_uid', publicWhere: "status IN ('VERIFIED', 'PUBLISHED')" },
    { moduleId: 'F03_SATELLITE', label: 'Satellite Remote Sensing', table: 'satellite_analysis_runs', ownerCol: 'owner_uid', publicWhere: 'is_restricted = 0' },
    { moduleId: 'F04_HYDROLOGY', label: 'Watershed & Hydrology', table: 'hydrology_analysis_runs', ownerCol: 'owner_uid' },
    { moduleId: 'F05_MONITORING', label: 'Environmental Telemetry', table: 'environmental_measurements', ownerCol: 'owner_uid' },
    { moduleId: 'F07_IMPACT', label: 'Impact Evaluations (BACI)', table: 'impact_evaluations', ownerCol: 'owner_uid' },
    { moduleId: 'F08_LEDGER', label: 'Evidence Ledger', table: 'evidence_ledger' },
    { moduleId: 'F09_SOIL', label: 'Soil Health Sites', table: 'soil_sites', ownerCol: 'owner_uid', publicWhere: "privacy_mode = 'public_approximate'" },
    { moduleId: 'F11_COMPARISON', label: 'Comparison Groups', table: 'comparison_groups', ownerCol: 'owner_uid' },
    { moduleId: 'F15_RESEARCH', label: 'Open Research Hub', table: 'research_items', publicWhere: "status = 'PUBLISHED'" },
    { moduleId: 'INTERVENTIONS', label: 'Interventions Registry', table: 'interventions', ownerCol: 'owner_uid' },
  ];

  const modules: EcoSphereIntegrationStatus[] = [];
  const unavailableModules: string[] = [];

  for (const s of specs) {
    if (!tableExists(db, s.table)) {
      modules.push({
        moduleId: s.moduleId,
        label: s.label,
        table: s.table,
        available: false,
        accessibleCount: 0,
        note: `Table ${s.table} not present in current database.`,
      });
      unavailableModules.push(s.moduleId);
      continue;
    }

    let count = 0;
    try {
      if (privileged || (!s.ownerCol && !s.publicWhere)) {
        const row = db.prepare(`SELECT COUNT(*) AS c FROM ${s.table}`).get() as { c: number };
        count = Number(row?.c || 0);
      } else if (s.ownerCol && s.publicWhere) {
        const row = db
          .prepare(`SELECT COUNT(*) AS c FROM ${s.table} WHERE ${s.ownerCol} = ? OR (${s.publicWhere})`)
          .get(principal.uid) as { c: number };
        count = Number(row?.c || 0);
      } else if (s.ownerCol) {
        const row = db
          .prepare(`SELECT COUNT(*) AS c FROM ${s.table} WHERE ${s.ownerCol} = ?`)
          .get(principal.uid) as { c: number };
        count = Number(row?.c || 0);
      } else if (s.publicWhere) {
        const row = db
          .prepare(`SELECT COUNT(*) AS c FROM ${s.table} WHERE ${s.publicWhere}`)
          .get() as { c: number };
        count = Number(row?.c || 0);
      }
    } catch {
      unavailableModules.push(s.moduleId);
    }

    modules.push({
      moduleId: s.moduleId,
      label: s.label,
      table: s.table,
      available: true,
      accessibleCount: count,
      note: count > 0 ? `${count} authorized record(s) readable read-only.` : 'No records available yet.',
    });
  }

  return { modules, unavailableModules };
}

export function listEcoSphereRecords(
  db: DatabaseSync,
  principal: AuthenticatedPrincipal,
  limitPerModule = 12,
): EcoSphereModuleRecord[] {
  const privileged = isPrivileged(principal);
  const out: EcoSphereModuleRecord[] = [];
  const lim = Math.min(Math.max(1, limitPerModule), 30);

  if (tableExists(db, 'reports')) {
    const rows = privileged
      ? db.prepare('SELECT id, title, category, status, created_at, updated_at FROM reports ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare("SELECT id, title, category, status, created_at, updated_at FROM reports WHERE owner_uid = ? OR status IN ('VERIFIED','PUBLISHED') ORDER BY updated_at DESC LIMIT ?")
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F01_REPORTS',
        sourceRecordId: String(r.id),
        sourceRecordType: `report:${String(r.category || 'general')}`,
        title: String(r.title || r.id),
        observedAt: r.created_at ? String(r.created_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: r.status === 'VERIFIED' ? 'VERIFIED' : 'UNVERIFIED',
        availability: 'AVAILABLE',
        summary: `Community report (${String(r.category || 'general')}) — status ${String(r.status || 'UNKNOWN')}`,
      });
    }
  }

  if (tableExists(db, 'environmental_measurements')) {
    const rows = privileged
      ? db.prepare('SELECT id, device_id, measurement_type, measured_at, validation_status, data_origin, payload_json FROM environmental_measurements ORDER BY measured_at DESC LIMIT ?').all(lim)
      : db
          .prepare('SELECT id, device_id, measurement_type, measured_at, validation_status, data_origin, payload_json FROM environmental_measurements WHERE owner_uid = ? ORDER BY measured_at DESC LIMIT ?')
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      const payload = safeJsonParse(r.payload_json);
      const val = payload.value !== undefined ? `${payload.value} ${payload.unit || ''}`.trim() : 'value in record';
      out.push({
        sourceModule: 'F05_MONITORING',
        sourceRecordId: String(r.id),
        sourceRecordType: `telemetry:${String(r.measurement_type || 'reading')}`,
        title: `${String(r.measurement_type || 'Measurement')} (${String(r.device_id || 'device')})`,
        observedAt: r.measured_at ? String(r.measured_at) : null,
        updatedAt: r.measured_at ? String(r.measured_at) : null,
        qualityStatus: r.validation_status === 'VALIDATED' ? 'VERIFIED' : String(r.validation_status || 'UNVERIFIED'),
        availability: 'AVAILABLE',
        summary: `${val} · origin ${String(r.data_origin || 'UNKNOWN')}`,
      });
    }
  }

  if (tableExists(db, 'satellite_analysis_runs')) {
    const rows = privileged
      ? db.prepare('SELECT id, title, aoi_label, area_km2, status, availability_status, created_at, updated_at FROM satellite_analysis_runs ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare('SELECT id, title, aoi_label, area_km2, status, availability_status, created_at, updated_at FROM satellite_analysis_runs WHERE owner_uid = ? OR is_restricted = 0 ORDER BY updated_at DESC LIMIT ?')
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F03_SATELLITE',
        sourceRecordId: String(r.id),
        sourceRecordType: 'satellite_analysis_run',
        title: String(r.title || r.aoi_label || r.id),
        observedAt: r.created_at ? String(r.created_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: r.status === 'COMPLETED' ? 'ACCEPTABLE' : 'UNVERIFIED',
        availability: 'AVAILABLE',
        summary: `AOI ${String(r.aoi_label || 'unspecified')} (${Number(r.area_km2 || 0).toFixed(2)} km²) — ${String(r.availability_status || r.status || '')}`,
      });
    }
  }

  if (tableExists(db, 'hydrology_analysis_runs')) {
    const rows = privileged
      ? db.prepare('SELECT id, title, aoi_label, area_km2, confidence_category, status, created_at, updated_at FROM hydrology_analysis_runs ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare('SELECT id, title, aoi_label, area_km2, confidence_category, status, created_at, updated_at FROM hydrology_analysis_runs WHERE owner_uid = ? ORDER BY updated_at DESC LIMIT ?')
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F04_HYDROLOGY',
        sourceRecordId: String(r.id),
        sourceRecordType: 'hydrology_analysis_run',
        title: String(r.title || r.aoi_label || r.id),
        observedAt: r.created_at ? String(r.created_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: String(r.confidence_category || 'UNVERIFIED'),
        availability: 'AVAILABLE',
        summary: `Watershed run ${String(r.aoi_label || '')} (${Number(r.area_km2 || 0).toFixed(2)} km²) — ${String(r.status || '')}`,
      });
    }
  }

  if (tableExists(db, 'impact_evaluations')) {
    const rows = privileged
      ? db.prepare('SELECT id, title, parameter_code, canonical_unit, status, created_at, updated_at FROM impact_evaluations ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare('SELECT id, title, parameter_code, canonical_unit, status, created_at, updated_at FROM impact_evaluations WHERE owner_uid = ? ORDER BY updated_at DESC LIMIT ?')
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F07_IMPACT',
        sourceRecordId: String(r.id),
        sourceRecordType: 'impact_evaluation',
        title: String(r.title || r.id),
        observedAt: r.created_at ? String(r.created_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: r.status === 'FINALIZED' ? 'VERIFIED' : 'LIMITED',
        availability: 'AVAILABLE',
        summary: `BACI evaluation for ${String(r.parameter_code || 'param')} (${String(r.canonical_unit || '')}) — ${String(r.status || '')}`,
      });
    }
  }

  if (tableExists(db, 'soil_sites')) {
    const rows = privileged
      ? db.prepare('SELECT id, name, region, land_use, soil_texture, created_at, updated_at FROM soil_sites WHERE is_active = 1 ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare("SELECT id, name, region, land_use, soil_texture, created_at, updated_at FROM soil_sites WHERE is_active = 1 AND (owner_uid = ? OR privacy_mode = 'public_approximate') ORDER BY updated_at DESC LIMIT ?")
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F09_SOIL',
        sourceRecordId: String(r.id),
        sourceRecordType: 'soil_site',
        title: String(r.name || r.id),
        observedAt: r.created_at ? String(r.created_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: 'ACCEPTABLE',
        availability: 'AVAILABLE',
        summary: `Soil site in ${String(r.region || 'unspecified')} — ${String(r.land_use || 'land use unspecified')} (${String(r.soil_texture || 'texture unspecified')})`,
      });
    }
  }

  if (tableExists(db, 'comparison_groups')) {
    const rows = privileged
      ? db.prepare('SELECT id, name, parameter_code, status, created_at, updated_at FROM comparison_groups ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare('SELECT id, name, parameter_code, status, created_at, updated_at FROM comparison_groups WHERE owner_uid = ? ORDER BY updated_at DESC LIMIT ?')
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F11_COMPARISON',
        sourceRecordId: String(r.id),
        sourceRecordType: 'comparison_group',
        title: String(r.name || r.id),
        observedAt: r.created_at ? String(r.created_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: r.status === 'APPROVED' ? 'VERIFIED' : 'UNVERIFIED',
        availability: 'AVAILABLE',
        summary: `Comparison group for ${String(r.parameter_code || 'param')} — ${String(r.status || '')}`,
      });
    }
  }

  if (tableExists(db, 'interventions')) {
    const rows = privileged
      ? db.prepare('SELECT id, title, intervention_type, status, location_label, created_at, updated_at FROM interventions WHERE is_archived = 0 ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare('SELECT id, title, intervention_type, status, location_label, created_at, updated_at FROM interventions WHERE is_archived = 0 AND owner_uid = ? ORDER BY updated_at DESC LIMIT ?')
          .all(principal.uid, lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'INTERVENTIONS',
        sourceRecordId: String(r.id),
        sourceRecordType: `intervention:${String(r.intervention_type || 'general')}`,
        title: String(r.title || r.id),
        observedAt: r.created_at ? String(r.created_at) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: r.status === 'ACTIVE' ? 'ACCEPTABLE' : 'UNVERIFIED',
        availability: 'AVAILABLE',
        summary: `${String(r.intervention_type || '')} at ${String(r.location_label || 'unspecified')} — ${String(r.status || '')}`,
      });
    }
  }

  if (tableExists(db, 'research_items')) {
    const rows = privileged
      ? db.prepare('SELECT id, title, type, published_on, peer_review_status, updated_at FROM research_items ORDER BY updated_at DESC LIMIT ?').all(lim)
      : db
          .prepare("SELECT id, title, type, published_on, peer_review_status, updated_at FROM research_items WHERE status = 'PUBLISHED' ORDER BY updated_at DESC LIMIT ?")
          .all(lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F15_RESEARCH',
        sourceRecordId: String(r.id),
        sourceRecordType: String(r.type || 'research_item'),
        title: String(r.title || r.id),
        observedAt: r.published_on ? String(r.published_on) : null,
        updatedAt: r.updated_at ? String(r.updated_at) : null,
        qualityStatus: String(r.peer_review_status || 'UNVERIFIED'),
        availability: 'AVAILABLE',
        summary: `Research item (${String(r.type || 'entry')}) — ${String(r.peer_review_status || '')}`,
      });
    }
  }

  if (tableExists(db, 'evidence_ledger')) {
    const rows = db
      .prepare('SELECT id, event_type, source_type, source_record_id, recorded_at, current_hash FROM evidence_ledger ORDER BY sequence_number DESC LIMIT ?')
      .all(lim);
    for (const r of rows as Array<Record<string, unknown>>) {
      out.push({
        sourceModule: 'F08_LEDGER',
        sourceRecordId: String(r.id),
        sourceRecordType: String(r.event_type || 'ledger_event'),
        title: `${String(r.event_type || 'Event')} → ${String(r.source_record_id || '')}`,
        observedAt: r.recorded_at ? String(r.recorded_at) : null,
        updatedAt: r.recorded_at ? String(r.recorded_at) : null,
        qualityStatus: 'VERIFIED',
        availability: 'AVAILABLE',
        summary: `Hash-chained ledger record (${String(r.current_hash || '').slice(0, 12)}…)`,
      });
    }
  }

  return out;
}
