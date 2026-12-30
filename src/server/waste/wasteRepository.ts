import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  WasteCategory,
  CollectionStatus,
  WasteGuidanceRecord,
  WasteCollectionRequestRecord,
  WasteReductionLogRecord,
  WasteInsightsSummary,
} from './wasteTypes';
import { ALL_WASTE_CATEGORIES } from './wasteEngine';

const DEFAULT_GUIDANCE_SEEDS: Array<Omit<WasteGuidanceRecord, 'id' | 'updatedAt'>> = [
  {
    category: 'Organic',
    title: 'Compostable & Food Scraps',
    handlingSteps: [
      'Separate from non-biodegradable packaging and plastic wrap.',
      'Keep free of produce stickers, plastic bags, and metallic twist ties.',
      'Deposit in municipal green organic bin or home aerated compost pile.',
      'Avoid mixing with large animal carcasses or excessive fats if municipal rules restrict oils.',
    ],
    doNotTouchWarning: false,
    warningText: null,
    localRulesText: 'Local organic collection schedules vary by district. Brown kraft paper liners are permitted in most green bin programs.',
    sourceReference: 'Municipal Solid Waste Composting Standard & EPA Food Recovery Protocol',
  },
  {
    category: 'Paper and cardboard',
    title: 'Clean Paper & Cardboard Packaging',
    handlingSteps: [
      'Flatten all cardboard boxes to conserve space in collection bins.',
      'Remove plastic tape, bubble mailer packaging, and styrofoam inserts.',
      'Ensure paper is clean and dry — food-greased pizza boxes belong in compost or municipal general waste.',
      'Keep shredded paper contained in a sealed paper grocery bag before recycling.',
    ],
    doNotTouchWarning: false,
    warningText: null,
    localRulesText: 'Wax-coated beverage cartons require specialized municipal hydropulping facilities. Verify local curbside acceptance.',
    sourceReference: 'Recycled Materials Standard (RMS) — Recovered Fiber Protocols',
  },
  {
    category: 'Plastic',
    title: 'Rigid & Film Plastics',
    handlingSteps: [
      'Check resin identification code (Code 1 PET and Code 2 HDPE are universally accepted).',
      'Empty all liquid contents and give containers a light water rinse.',
      'Re-attach caps securely onto empty plastic bottles before bin placement.',
      'Return flexible stretch film and retail grocery bags to grocery drop-off bins rather than curbside sorting systems.',
    ],
    doNotTouchWarning: false,
    warningText: null,
    localRulesText: 'Black plastic food trays and expanded polystyrene foam are excluded from standard mechanical sorting lines.',
    sourceReference: 'Association of Plastic Recyclers (APR) Design Guidelines',
  },
  {
    category: 'Glass',
    title: 'Container Glass Bottles & Jars',
    handlingSteps: [
      'Empty and rinse container clean of residual food or liquid residue.',
      'Remove metal screw lids and recycle metal lids in the metal recycling stream.',
      'Do NOT mix flat window panes, mirrors, ceramics, crystal, or Pyrex cookware with container glass.',
      'Carefully place in designated glass curbside bin or neighborhood bottle bank depot.',
    ],
    doNotTouchWarning: false,
    warningText: null,
    localRulesText: 'Broken glass must be safely wrapped in heavy paper or boxed before disposal to prevent laceration injuries to collection workers.',
    sourceReference: 'Container Glass Recycling Standard ISO 14021',
  },
  {
    category: 'Metal',
    title: 'Aluminum, Steel & Tin Containers',
    handlingSteps: [
      'Rinse food and beverage cans to eliminate food residues and odors.',
      'Push metal pull-tab lids inside cans or crimp rim slightly to trap lid safely.',
      'Aerosol cans must be fully emptied of pressurized propellant before bin placement.',
      'Clean aluminum foil can be balled together into a 5cm or larger sphere before binning.',
    ],
    doNotTouchWarning: false,
    warningText: null,
    localRulesText: 'Large scrap metal, pipes, and home appliances must be delivered to a civic transfer station or certified scrap merchant.',
    sourceReference: 'Institute of Scrap Recycling Industries (ISRI) Specifications',
  },
  {
    category: 'E-waste',
    title: 'Electronic Equipment & Consumer Electronics',
    handlingSteps: [
      'NEVER place electronic devices in standard household trash or single-stream recycling.',
      'Remove rechargeable lithium-ion or nickel batteries and recycle batteries at specialized battery kiosks.',
      'Perform factory data wipes or secure physical memory removal on computers and smartphones prior to surrender.',
      'Deliver equipment to an authorized e-waste drop-off depot, certified electronic recycler, or municipal collection event.',
    ],
    doNotTouchWarning: false,
    warningText: null,
    localRulesText: 'Landfill disposal bans for electronic hardware apply under state environmental safety regulations.',
    sourceReference: 'WEEE Directive & R2 Certified Electronics Recycling Standards',
  },
  {
    category: 'Hazardous',
    title: 'Hazardous Chemicals, Solvents & Toxic Waste',
    handlingSteps: [
      'DO NOT TOUCH with bare skin and do not inhale vapors from open containers.',
      'Keep substances in original labeled containers with secure, tight closures.',
      'Never mix unknown chemicals together or attempt chemical neutralization.',
      'Store in a well-ventilated, secure staging area away from heat, flames, and watercourses.',
      'Schedule drop-off at an authorized Household Hazardous Waste (HHW) transfer depot.',
    ],
    doNotTouchWarning: true,
    warningText: 'DANGER / DO NOT TOUCH OR INHALE: Corrosive, flammable, or toxic chemicals present severe health and environmental hazards. Keep children and pets away. Never pour into storm drains, sinks, or landfills. Alert municipal HazMat response if leakage is observed in public.',
    localRulesText: 'Unlawful disposal of hazardous chemicals into stormwater runoff systems carries severe environmental protection penalties.',
    sourceReference: 'EPA Resource Conservation and Recovery Act (RCRA) HazMat Standards',
  },
  {
    category: 'Medical or sharps',
    title: 'Biohazard, Needles & Medical Sharps',
    handlingSteps: [
      'NEVER touch abandoned needles, syringes, or sharps with bare hands or attempt to recap them.',
      'If authorized and equipped with puncture-resistant safety gloves and mechanical tongs: grasp needle body and place point-down into a rigid puncture-proof sharps container.',
      'Never place loose needles or syringes into curbside recycling or plastic trash bags.',
      'Seal puncture-proof container securely with heavy-duty tape once filled to the 3/4 fill line.',
      'Transfer directly to an authorized hospital sharps surrender kiosk or pharmacy return point.',
    ],
    doNotTouchWarning: true,
    warningText: 'CRITICAL BIOHAZARD / DO NOT TOUCH: Immediate risk of needle-stick injury, bloodborne pathogen infection, and viral transmission. If found in a public park, street, or school zone, notify municipal public health or emergency sanitation units immediately.',
    localRulesText: 'Disposal of exposed needles in general curbside bags is prohibited by law due to acute safety hazards to waste collection staff.',
    sourceReference: 'CDC & OSHA Bloodborne Pathogen Regulations (29 CFR 1910.1030)',
  },
  {
    category: 'Construction',
    title: 'Construction & Demolition Debris',
    handlingSteps: [
      'Segregate clean timber, masonry, and metals from mixed demolition debris at the job site.',
      'Inspect older painted surfaces and insulating materials for asbestos or lead before disturbance.',
      'Schedule a dedicated roll-off debris skip or haul directly to a licensed C&D recovery facility.',
      'Keep inert concrete/brick separate from drywall gypsum to facilitate crushed aggregate recycling.',
    ],
    doNotTouchWarning: false,
    warningText: null,
    localRulesText: 'Demolition projects exceeding statutory thresholds require municipal waste management diversion plans and disposal manifests.',
    sourceReference: 'Construction & Demolition Recycling Association (CDRA) Guidelines',
  },
  {
    category: 'Mixed or unknown',
    title: 'Unclassified & Mixed Waste Stream',
    handlingSteps: [
      'Visually inspect waste piles from a safe distance before attempting separation.',
      'If pungent chemical odors, battery swelling, or medical packaging are detected, isolate and treat as Hazardous.',
      'Sort identifiable clean recyclables (cardboard, clean rigid plastics, tin cans) into respective streams.',
      'Place remaining unsorted debris securely in heavy-duty garbage bags for municipal landfill collection.',
    ],
    doNotTouchWarning: false,
    warningText: 'Caution: Unmarked chemical containers, swollen batteries, or pressurized canisters must not be opened or compressed.',
    localRulesText: 'Excessive non-recyclable contamination in curbside recycling bins may result in rejection or contamination charges.',
    sourceReference: 'Solid Waste Association of North America (SWANA) Technical Policy',
  },
];

export class WasteRepository {
  constructor(private readonly db: DatabaseSync) {
    this.seedGuidanceRulesIfEmpty();
  }

  seedGuidanceRulesIfEmpty(): void {
    const existingCount = this.db.prepare('SELECT COUNT(*) as cnt FROM waste_guidance_rules').get() as { cnt: number };
    if (existingCount && existingCount.cnt >= ALL_WASTE_CATEGORIES.length) {
      return;
    }

    const now = new Date().toISOString();
    const insert = this.db.prepare(`
      INSERT INTO waste_guidance_rules (
        id, category, title, handling_steps_json, do_not_touch_warning,
        warning_text, local_rules_text, source_reference, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(category) DO UPDATE SET
        title = excluded.title,
        handling_steps_json = excluded.handling_steps_json,
        do_not_touch_warning = excluded.do_not_touch_warning,
        warning_text = excluded.warning_text,
        local_rules_text = excluded.local_rules_text,
        source_reference = excluded.source_reference,
        updated_at = excluded.updated_at
    `);

    for (const seed of DEFAULT_GUIDANCE_SEEDS) {
      const id = `wgr-${crypto.randomUUID()}`;
      insert.run(
        id,
        seed.category,
        seed.title,
        JSON.stringify(seed.handlingSteps),
        seed.doNotTouchWarning ? 1 : 0,
        seed.warningText,
        seed.localRulesText,
        seed.sourceReference,
        now,
      );
    }
  }

  getGuidanceRules(): WasteGuidanceRecord[] {
    const rows = this.db.prepare('SELECT * FROM waste_guidance_rules ORDER BY category ASC').all() as Array<{
      id: string;
      category: WasteCategory;
      title: string;
      handling_steps_json: string;
      do_not_touch_warning: number;
      warning_text: string | null;
      local_rules_text: string | null;
      source_reference: string | null;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      category: r.category,
      title: r.title,
      handlingSteps: JSON.parse(r.handling_steps_json || '[]'),
      doNotTouchWarning: Boolean(r.do_not_touch_warning),
      warningText: r.warning_text,
      localRulesText: r.local_rules_text,
      sourceReference: r.source_reference,
      updatedAt: r.updated_at,
    }));
  }

  getGuidanceRuleByCategory(category: WasteCategory): WasteGuidanceRecord | null {
    const r = this.db.prepare('SELECT * FROM waste_guidance_rules WHERE category = ?').get(category) as
      | {
          id: string;
          category: WasteCategory;
          title: string;
          handling_steps_json: string;
          do_not_touch_warning: number;
          warning_text: string | null;
          local_rules_text: string | null;
          source_reference: string | null;
          updated_at: string;
        }
      | undefined;

    if (!r) return null;
    return {
      id: r.id,
      category: r.category,
      title: r.title,
      handlingSteps: JSON.parse(r.handling_steps_json || '[]'),
      doNotTouchWarning: Boolean(r.do_not_touch_warning),
      warningText: r.warning_text,
      localRulesText: r.local_rules_text,
      sourceReference: r.source_reference,
      updatedAt: r.updated_at,
    };
  }

  createCollectionRequest(input: {
    reporterUid: string;
    reporterDisplay?: string;
    reportId?: string | null;
    category: WasteCategory;
    estimatedSize: string;
    locationName: string;
    latitude?: number | null;
    longitude?: number | null;
    notes?: string;
  }): WasteCollectionRequestRecord {
    const id = `col-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    this.db
      .prepare(`
        INSERT INTO waste_collection_requests (
          id, report_id, reporter_uid, category, estimated_size,
          location_name, latitude, longitude, status,
          assigned_collector, scheduled_date, collected_at, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Reported', NULL, NULL, NULL, ?, ?, ?)
      `)
      .run(
        id,
        input.reportId || null,
        input.reporterUid,
        input.category,
        input.estimatedSize || 'Medium / Bin',
        input.locationName || 'Unspecified Community Location',
        input.latitude ?? null,
        input.longitude ?? null,
        input.notes || '',
        now,
        now,
      );

    return {
      id,
      reportId: input.reportId || null,
      reporterUid: input.reporterUid,
      reporterDisplay: input.reporterDisplay || input.reporterUid,
      category: input.category,
      estimatedSize: input.estimatedSize || 'Medium / Bin',
      locationName: input.locationName || 'Unspecified Community Location',
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      status: 'Reported',
      assignedCollector: null,
      scheduledDate: null,
      collectedAt: null,
      notes: input.notes || '',
      createdAt: now,
      updatedAt: now,
    };
  }

  getCollectionRequests(filters?: {
    reporterUid?: string;
    status?: CollectionStatus;
    category?: WasteCategory;
  }): WasteCollectionRequestRecord[] {
    const conditions: string[] = [];
    const params: Array<string | number | null> = [];

    if (filters?.reporterUid) {
      conditions.push('reporter_uid = ?');
      params.push(filters.reporterUid);
    }
    if (filters?.status) {
      conditions.push('status = ?');
      params.push(filters.status);
    }
    if (filters?.category) {
      conditions.push('category = ?');
      params.push(filters.category);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const query = `SELECT * FROM waste_collection_requests ${whereClause} ORDER BY created_at DESC`;

    const rows = this.db.prepare(query).all(...params) as Array<{
      id: string;
      report_id: string | null;
      reporter_uid: string;
      category: WasteCategory;
      estimated_size: string;
      location_name: string;
      latitude: number | null;
      longitude: number | null;
      status: CollectionStatus;
      assigned_collector: string | null;
      scheduled_date: string | null;
      collected_at: string | null;
      notes: string;
      created_at: string;
      updated_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      reportId: r.report_id,
      reporterUid: r.reporter_uid,
      category: r.category,
      estimatedSize: r.estimated_size,
      locationName: r.location_name,
      latitude: r.latitude,
      longitude: r.longitude,
      status: r.status,
      assignedCollector: r.assigned_collector,
      scheduledDate: r.scheduled_date,
      collectedAt: r.collected_at,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  getCollectionRequestById(id: string): WasteCollectionRequestRecord | null {
    const r = this.db.prepare('SELECT * FROM waste_collection_requests WHERE id = ?').get(id) as
      | {
          id: string;
          report_id: string | null;
          reporter_uid: string;
          category: WasteCategory;
          estimated_size: string;
          location_name: string;
          latitude: number | null;
          longitude: number | null;
          status: CollectionStatus;
          assigned_collector: string | null;
          scheduled_date: string | null;
          collected_at: string | null;
          notes: string;
          created_at: string;
          updated_at: string;
        }
      | undefined;

    if (!r) return null;

    return {
      id: r.id,
      reportId: r.report_id,
      reporterUid: r.reporter_uid,
      category: r.category,
      estimatedSize: r.estimated_size,
      locationName: r.location_name,
      latitude: r.latitude,
      longitude: r.longitude,
      status: r.status,
      assignedCollector: r.assigned_collector,
      scheduledDate: r.scheduled_date,
      collectedAt: r.collected_at,
      notes: r.notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  updateCollectionStatus(
    id: string,
    newStatus: CollectionStatus,
    opts?: {
      assignedCollector?: string;
      scheduledDate?: string;
      notes?: string;
    },
  ): WasteCollectionRequestRecord {
    const current = this.getCollectionRequestById(id);
    if (!current) {
      throw new Error(`Collection request not found: ${id}`);
    }

    // Validate lifecycle transitions:
    // Reported -> Acknowledged, Closed
    // Acknowledged -> Scheduled, Closed
    // Scheduled -> Collected, Closed
    // Collected -> Closed
    // Closed -> (terminal)
    const validTransitions: Record<CollectionStatus, CollectionStatus[]> = {
      Reported: ['Acknowledged', 'Closed'],
      Acknowledged: ['Scheduled', 'Closed'],
      Scheduled: ['Collected', 'Closed'],
      Collected: ['Closed'],
      Closed: [],
    };

    if (current.status !== newStatus && !validTransitions[current.status].includes(newStatus)) {
      throw new Error(`Invalid status transition from ${current.status} to ${newStatus}`);
    }

    const now = new Date().toISOString();
    const collectedAt = newStatus === 'Collected' ? now : current.collectedAt;
    const assignedCollector = opts?.assignedCollector !== undefined ? opts.assignedCollector : current.assignedCollector;
    const scheduledDate = opts?.scheduledDate !== undefined ? opts.scheduledDate : current.scheduledDate;
    const updatedNotes = opts?.notes !== undefined ? opts.notes : current.notes;

    this.db
      .prepare(`
        UPDATE waste_collection_requests
        SET status = ?, assigned_collector = ?, scheduled_date = ?, collected_at = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(newStatus, assignedCollector, scheduledDate, collectedAt, updatedNotes, now, id);

    return {
      ...current,
      status: newStatus,
      assignedCollector,
      scheduledDate,
      collectedAt,
      notes: updatedNotes,
      updatedAt: now,
    };
  }

  createReductionLog(input: {
    userUid: string;
    interventionId?: string | null;
    category: WasteCategory;
    weightKg: number;
    activityType: string;
    loggedDate: string;
    notes?: string;
  }): WasteReductionLogRecord {
    const id = `wred-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    this.db
      .prepare(`
        INSERT INTO waste_reduction_logs (
          id, user_uid, intervention_id, category, weight_kg,
          activity_type, logged_date, provenance, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'SELF_REPORTED', ?, ?)
      `)
      .run(
        id,
        input.userUid,
        input.interventionId || null,
        input.category,
        Number(input.weightKg) || 0,
        input.activityType || 'Community Clean-up',
        input.loggedDate || now.slice(0, 10),
        input.notes || '',
        now,
      );

    return {
      id,
      userUid: input.userUid,
      interventionId: input.interventionId || null,
      category: input.category,
      weightKg: Number(input.weightKg) || 0,
      activityType: input.activityType || 'Community Clean-up',
      loggedDate: input.loggedDate || now.slice(0, 10),
      provenance: 'SELF_REPORTED',
      notes: input.notes || '',
      createdAt: now,
    };
  }

  getReductionLogs(filters?: {
    userUid?: string;
    category?: WasteCategory;
    interventionId?: string;
  }): WasteReductionLogRecord[] {
    const conditions: string[] = [];
    const params: Array<string | number | null> = [];

    if (filters?.userUid) {
      conditions.push('user_uid = ?');
      params.push(filters.userUid);
    }
    if (filters?.category) {
      conditions.push('category = ?');
      params.push(filters.category);
    }
    if (filters?.interventionId) {
      conditions.push('intervention_id = ?');
      params.push(filters.interventionId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const query = `SELECT * FROM waste_reduction_logs ${whereClause} ORDER BY logged_date DESC, created_at DESC`;

    const rows = this.db.prepare(query).all(...params) as Array<{
      id: string;
      user_uid: string;
      intervention_id: string | null;
      category: WasteCategory;
      weight_kg: number;
      activity_type: string;
      logged_date: string;
      notes: string;
      created_at: string;
    }>;

    return rows.map((r) => ({
      id: r.id,
      userUid: r.user_uid,
      interventionId: r.intervention_id,
      category: r.category,
      weightKg: r.weight_kg,
      activityType: r.activity_type,
      loggedDate: r.logged_date,
      provenance: 'SELF_REPORTED',
      notes: r.notes,
      createdAt: r.created_at,
    }));
  }

  getInsightsSummary(): WasteInsightsSummary {
    const totalReportsRow = this.db.prepare('SELECT COUNT(*) as cnt FROM waste_collection_requests').get() as { cnt: number };
    const totalCollectedRow = this.db.prepare("SELECT COUNT(*) as cnt FROM waste_collection_requests WHERE status = 'Collected'").get() as { cnt: number };
    const totalWeightRow = this.db.prepare('SELECT COALESCE(SUM(weight_kg), 0) as total FROM waste_reduction_logs').get() as { total: number };

    // Unique participants across both collections and reduction logs
    const participantsRow = this.db
      .prepare(`
        SELECT COUNT(DISTINCT uid) as cnt FROM (
          SELECT reporter_uid as uid FROM waste_collection_requests
          UNION
          SELECT user_uid as uid FROM waste_reduction_logs
        )
      `)
      .get() as { cnt: number };

    // Breakdown of reports by category
    const catRows = this.db
      .prepare('SELECT category, COUNT(*) as cnt FROM waste_collection_requests GROUP BY category')
      .all() as Array<{ category: WasteCategory; cnt: number }>;

    const reportsByCategory: Record<WasteCategory, number> = {
      Organic: 0,
      'Paper and cardboard': 0,
      Plastic: 0,
      Glass: 0,
      Metal: 0,
      'E-waste': 0,
      Hazardous: 0,
      'Medical or sharps': 0,
      Construction: 0,
      'Mixed or unknown': 0,
    };

    for (const r of catRows) {
      if (reportsByCategory[r.category] !== undefined) {
        reportsByCategory[r.category] = r.cnt;
      }
    }

    // Breakdown of reduction weight by activity type
    const actRows = this.db
      .prepare('SELECT activity_type, COALESCE(SUM(weight_kg), 0) as total FROM waste_reduction_logs GROUP BY activity_type')
      .all() as Array<{ activity_type: string; total: number }>;

    const reductionByActivity: Record<string, number> = {};
    for (const a of actRows) {
      reductionByActivity[a.activity_type] = Number(a.total.toFixed(1));
    }

    return {
      totalReportsCount: totalReportsRow?.cnt || 0,
      totalCollectedCount: totalCollectedRow?.cnt || 0,
      totalWeightDivertedKg: Number((totalWeightRow?.total || 0).toFixed(1)),
      participationCount: participantsRow?.cnt || 0,
      reportsByCategory,
      reductionByActivity,
      asOfDate: new Date().toISOString(),
    };
  }
}
