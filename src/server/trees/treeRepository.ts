import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  TreeRecordServer,
  TreeObservationRecord,
  TreeMaintenanceRecord,
  TreeSummaryStats,
  TreeCondition,
  IdentificationConfidence,
  TreeProvenance,
  MaintenanceActivity,
} from './treeTypes';

export function haversineDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371e3; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export class TreeRepository {
  constructor(private readonly db: DatabaseSync) {}

  getAllTrees(filters?: {
    species?: string;
    campaign?: string;
    condition?: TreeCondition;
    planter?: string;
    search?: string;
  }): TreeRecordServer[] {
    let query = 'SELECT * FROM tree_records WHERE 1=1';
    const params: any[] = [];

    if (filters?.species) {
      query += ' AND (scientific_name LIKE ? OR common_name LIKE ?)';
      params.push(`%${filters.species}%`, `%${filters.species}%`);
    }
    if (filters?.campaign) {
      query += ' AND planting_campaign = ?';
      params.push(filters.campaign);
    }
    if (filters?.condition) {
      query += ' AND condition = ?';
      params.push(filters.condition);
    }
    if (filters?.planter) {
      query += ' AND planter_display LIKE ?';
      params.push(`%${filters.planter}%`);
    }
    if (filters?.search) {
      query += ' AND (system_id LIKE ? OR common_name LIKE ? OR scientific_name LIKE ? OR physical_tag LIKE ?)';
      const s = `%${filters.search}%`;
      params.push(s, s, s, s);
    }

    query += ' ORDER BY created_at DESC';
    const rows = this.db.prepare(query).all(...params) as any[];
    return rows.map(this.mapTreeRow);
  }

  getTreeById(id: string): {
    tree: TreeRecordServer;
    observations: TreeObservationRecord[];
    maintenance: TreeMaintenanceRecord[];
  } | null {
    const treeRow = this.db.prepare('SELECT * FROM tree_records WHERE id = ?').get(id) as any;
    if (!treeRow) return null;

    const obsRows = this.db
      .prepare('SELECT * FROM tree_observations WHERE tree_id = ? ORDER BY observation_date DESC')
      .all(id) as any[];
    const maintRows = this.db
      .prepare('SELECT * FROM tree_maintenance WHERE tree_id = ? ORDER BY maintenance_date DESC')
      .all(id) as any[];

    return {
      tree: this.mapTreeRow(treeRow),
      observations: obsRows.map(this.mapObsRow),
      maintenance: maintRows.map(this.mapMaintRow),
    };
  }

  findNearbyTrees(lat: number, lon: number, maxMeters = 15): TreeRecordServer[] {
    const all = this.getAllTrees();
    return all.filter((t) => haversineDistanceMeters(lat, lon, t.latitude, t.longitude) <= maxMeters);
  }

  createTree(input: {
    commonName: string;
    scientificName: string;
    identificationConfidence: IdentificationConfidence;
    physicalTag?: string | null;
    plantingDate: string;
    plantingCampaign?: string | null;
    planterDisplay: string;
    ownerUid: string;
    latitude: number;
    longitude: number;
    siteNote: string;
    condition: TreeCondition;
    provenance: TreeProvenance;
    photoUrl?: string | null;
  }): TreeRecordServer {
    const id = `tree-${crypto.randomUUID()}`;
    const countRow = this.db.prepare('SELECT COUNT(*) as cnt FROM tree_records').get() as { cnt: number };
    const systemId = `TR-${String(countRow.cnt + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO tree_records (
          id, system_id, common_name, scientific_name, identification_confidence,
          physical_tag, planting_date, planting_campaign, planter_display, owner_uid,
          latitude, longitude, site_note, condition, provenance, photo_url, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        systemId,
        input.commonName,
        input.scientificName,
        input.identificationConfidence,
        input.physicalTag || null,
        input.plantingDate,
        input.plantingCampaign || null,
        input.planterDisplay,
        input.ownerUid,
        input.latitude,
        input.longitude,
        input.siteNote,
        input.condition,
        input.provenance,
        input.photoUrl || null,
        now,
        now,
      );

    this.logAudit({
      treeId: id,
      actorUid: input.ownerUid,
      action: 'REGISTER_TREE',
      details: { systemId, commonName: input.commonName },
    });

    return this.getTreeById(id)!.tree;
  }

  addObservation(
    treeId: string,
    observerUid: string,
    input: {
      observationDate: string;
      condition: TreeCondition;
      heightM?: number | null;
      stemDiameterCm?: number | null;
      notes: string;
      photoUrl?: string | null;
    },
  ): TreeObservationRecord {
    const id = `obs-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO tree_observations (
          id, tree_id, observer_uid, observation_date, condition,
          height_m, stem_diameter_cm, notes, photo_url, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        treeId,
        observerUid,
        input.observationDate,
        input.condition,
        input.heightM ?? null,
        input.stemDiameterCm ?? null,
        input.notes,
        input.photoUrl || null,
        now,
      );

    // Update main tree condition and updated_at
    this.db
      .prepare('UPDATE tree_records SET condition = ?, updated_at = ? WHERE id = ?')
      .run(input.condition, now, treeId);

    this.logAudit({
      treeId,
      actorUid: observerUid,
      action: 'ADD_OBSERVATION',
      details: { condition: input.condition, heightM: input.heightM },
    });

    const row = this.db.prepare('SELECT * FROM tree_observations WHERE id = ?').get(id) as any;
    return this.mapObsRow(row);
  }

  addMaintenance(
    treeId: string,
    maintainerUid: string,
    input: {
      maintenanceDate: string;
      activity: MaintenanceActivity;
      notes: string;
    },
  ): TreeMaintenanceRecord {
    const id = `maint-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    this.db
      .prepare(
        `INSERT INTO tree_maintenance (
          id, tree_id, maintainer_uid, maintenance_date, activity, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, treeId, maintainerUid, input.maintenanceDate, input.activity, input.notes, now);

    this.db.prepare('UPDATE tree_records SET updated_at = ? WHERE id = ?').run(now, treeId);

    this.logAudit({
      treeId,
      actorUid: maintainerUid,
      action: 'ADD_MAINTENANCE',
      details: { activity: input.activity },
    });

    const row = this.db.prepare('SELECT * FROM tree_maintenance WHERE id = ?').get(id) as any;
    return this.mapMaintRow(row);
  }

  getSummaryStats(): TreeSummaryStats {
    const trees = this.getAllTrees();
    const registeredCount = trees.length;

    const nowMs = Date.now();
    const ninetyDaysMs = 90 * 24 * 60 * 60 * 1000;

    let dueForCheckCount = 0;
    let aliveCount = 0;
    let notFoundCount = 0;
    let checkedCount = 0;

    for (const tree of trees) {
      // check latest observation or created_at
      const latestObs = this.db
        .prepare('SELECT * FROM tree_observations WHERE tree_id = ? ORDER BY observation_date DESC LIMIT 1')
        .get(tree.id) as any;

      const lastDateStr = latestObs ? latestObs.observation_date : tree.createdAt;
      const lastTimeMs = new Date(lastDateStr).getTime();

      if (nowMs - lastTimeMs > ninetyDaysMs) {
        dueForCheckCount++;
      }

      if (latestObs || tree.createdAt) {
        checkedCount++;
        const cond = latestObs ? latestObs.condition : tree.condition;
        if (cond === 'Healthy-looking' || cond === 'Stressed' || cond === 'Damaged') {
          aliveCount++;
        } else if (cond === 'Not found' || cond === 'Dead') {
          notFoundCount++;
        }
      }
    }

    let survivalSentence = '';
    if (checkedCount < 10) {
      survivalSentence = `${aliveCount} of ${checkedCount} trees checked were recorded alive (${checkedCount} checked, minimum 10 required for percentage).`;
    } else {
      const pct = Math.round((aliveCount / checkedCount) * 100);
      survivalSentence = `${aliveCount} of ${checkedCount} trees checked were recorded alive (${pct}% survival). ${registeredCount - checkedCount} not checked.`;
    }

    return {
      registeredCount,
      dueForCheckCount,
      aliveCount,
      notFoundCount,
      checkedCount,
      survivalSentence,
    };
  }

  mergeOrArchiveDuplicate(
    primaryTreeId: string,
    duplicateTreeId: string,
    actorUid: string,
  ): boolean {
    const primary = this.getTreeById(primaryTreeId);
    const duplicate = this.getTreeById(duplicateTreeId);
    if (!primary || !duplicate) return false;

    // Move observations and maintenance from duplicate to primary
    this.db.prepare('UPDATE tree_observations SET tree_id = ? WHERE tree_id = ?').run(primaryTreeId, duplicateTreeId);
    this.db.prepare('UPDATE tree_maintenance SET tree_id = ? WHERE tree_id = ?').run(primaryTreeId, duplicateTreeId);

    // Delete duplicate tree record
    this.db.prepare('DELETE FROM tree_records WHERE id = ?').run(duplicateTreeId);

    this.logAudit({
      treeId: primaryTreeId,
      actorUid,
      action: 'MERGE_DUPLICATE_TREE',
      details: { mergedDuplicateId: duplicateTreeId },
    });

    return true;
  }

  private logAudit(entry: { treeId?: string; actorUid: string; action: string; details: any }): void {
    const id = `audit-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO tree_audit_events (id, tree_id, actor_uid, action, details_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, entry.treeId || null, entry.actorUid, entry.action, JSON.stringify(entry.details), now);
  }

  private mapTreeRow(r: any): TreeRecordServer {
    return {
      id: r.id,
      systemId: r.system_id,
      commonName: r.common_name,
      scientificName: r.scientific_name,
      identificationConfidence: r.identification_confidence,
      physicalTag: r.physical_tag,
      plantingDate: r.planting_date,
      plantingCampaign: r.planting_campaign,
      planterDisplay: r.planter_display,
      ownerUid: r.owner_uid,
      latitude: r.latitude,
      longitude: r.longitude,
      siteNote: r.site_note,
      condition: r.condition,
      provenance: r.provenance,
      photoUrl: r.photo_url,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  private mapObsRow(r: any): TreeObservationRecord {
    return {
      id: r.id,
      treeId: r.tree_id,
      observerUid: r.observer_uid,
      observationDate: r.observation_date,
      condition: r.condition,
      heightM: r.height_m,
      stemDiameterCm: r.stem_diameter_cm,
      notes: r.notes,
      photoUrl: r.photo_url,
      createdAt: r.created_at,
    };
  }

  private mapMaintRow(r: any): TreeMaintenanceRecord {
    return {
      id: r.id,
      treeId: r.tree_id,
      maintainerUid: r.maintainer_uid,
      maintenanceDate: r.maintenance_date,
      activity: r.activity,
      notes: r.notes,
      createdAt: r.created_at,
    };
  }
}
