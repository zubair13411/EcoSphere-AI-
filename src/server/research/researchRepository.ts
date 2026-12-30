import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ResearchItemRecordServer,
  ResearcherProfileRecordServer,
  ResearchSubmissionInput,
  UserSavedItemRecord,
  UserSavedSearchRecord,
  ResearchFacetsSummary,
  SubmissionStatus,
} from './researchTypes';
import { DEMO_RESEARCH_ITEMS, DEMO_RESEARCHERS } from '../../data/demo/demoFixtures';

export class ResearchRepository {
  constructor(private readonly db: DatabaseSync) {
    this.seedCanonicalRecordsIfEmpty();
  }

  seedCanonicalRecordsIfEmpty(): void {
    const existingCount = this.db.prepare('SELECT COUNT(*) as cnt FROM research_items').get() as { cnt: number };
    if (existingCount && existingCount.cnt > 0) {
      return;
    }

    const now = new Date().toISOString();

    const insertItem = this.db.prepare(`
      INSERT INTO research_items (
        id, type, title, authors_json, published_on, peer_review_status,
        licence, abstract, research_category, region, year, availability,
        source_url, has_broken_source_link, doi, collection_method,
        update_frequency, last_updated, limitations, payload_json,
        is_demo, status, submitter_uid, reviewer_notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PUBLISHED', 'system', NULL, ?, ?)
    `);

    for (const item of DEMO_RESEARCH_ITEMS) {
      const payload = {
        variables: item.variables,
        coverage: item.coverage,
        variableDictionary: item.variableDictionary,
        previewRows: item.previewRows,
        files: item.files,
        bodySections: item.bodySections,
        figures: item.figures,
        references: item.references,
        relatedDatasetIds: item.relatedDatasetIds,
        relatedInterventionIds: item.relatedInterventionIds,
        researcherIds: item.researcherIds,
        projectAim: item.projectAim,
        projectStatus: item.projectStatus,
        projectTeam: item.projectTeam,
        projectMilestones: item.projectMilestones,
        projectOutputs: item.projectOutputs,
        versions: item.versions,
        origin: item.origin,
        sourceName: item.sourceName,
        observedAt: item.observedAt,
        isSimulated: item.isSimulated,
        quality: item.quality,
      };

      insertItem.run(
        item.id,
        item.type,
        item.title,
        JSON.stringify(item.authors || []),
        item.publishedOn || null,
        item.peerReviewStatus,
        item.licence,
        item.abstract,
        item.researchCategory || null,
        item.region || null,
        item.year || null,
        item.availability || 'Metadata only',
        item.sourceUrl || null,
        item.hasBrokenSourceLink ? 1 : 0,
        item.doi || null,
        item.collectionMethod || null,
        item.updateFrequency || null,
        item.lastUpdated || null,
        item.limitations || null,
        JSON.stringify(payload),
        item.isDemo ? 1 : 0,
        now,
        now,
      );
    }

    const insertResearcher = this.db.prepare(`
      INSERT INTO researcher_profiles (
        id, user_uid, name, self_declared_affiliation,
        expertise_json, bio, region_focus, authored_item_ids_json,
        is_demo, note, created_at, updated_at
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const r of DEMO_RESEARCHERS) {
      insertResearcher.run(
        r.id,
        r.name,
        r.selfDeclaredAffiliation,
        JSON.stringify(r.expertise || []),
        r.bio,
        r.regionFocus,
        JSON.stringify(r.authoredItemIds || []),
        r.isDemo ? 1 : 0,
        r.note || null,
        now,
        now,
      );
    }
  }

  private mapRowToRecord(r: any): ResearchItemRecordServer {
    const payload = JSON.parse(r.payload_json || '{}');
    return {
      id: r.id,
      type: r.type,
      title: r.title,
      authors: JSON.parse(r.authors_json || '[]'),
      publishedOn: r.published_on || undefined,
      peerReviewStatus: r.peer_review_status,
      licence: r.licence,
      abstract: r.abstract,
      researchCategory: r.research_category || undefined,
      region: r.region || undefined,
      year: r.year || undefined,
      availability: r.availability || undefined,
      sourceUrl: r.source_url,
      hasBrokenSourceLink: Boolean(r.has_broken_source_link),
      doi: r.doi,
      collectionMethod: r.collection_method || undefined,
      updateFrequency: r.update_frequency || undefined,
      lastUpdated: r.last_updated || undefined,
      limitations: r.limitations || undefined,
      variableDictionary: payload.variableDictionary,
      previewRows: payload.previewRows,
      files: payload.files,
      bodySections: payload.bodySections,
      figures: payload.figures,
      references: payload.references,
      relatedDatasetIds: payload.relatedDatasetIds,
      relatedInterventionIds: payload.relatedInterventionIds,
      researcherIds: payload.researcherIds,
      projectAim: payload.projectAim,
      projectStatus: payload.projectStatus,
      projectTeam: payload.projectTeam,
      projectMilestones: payload.projectMilestones,
      projectOutputs: payload.projectOutputs,
      versions: payload.versions,
      variables: payload.variables,
      coverage: payload.coverage,
      origin: payload.origin || (r.is_demo ? 'INFERRED' : 'IMPORTED'),
      sourceName: payload.sourceName ?? (r.is_demo ? 'Platform sample' : 'Researcher submission'),
      observedAt: payload.observedAt || r.created_at,
      isSimulated: Boolean(payload.isSimulated),
      quality: payload.quality || 'NOT_ASSESSED',
      isDemo: Boolean(r.is_demo),
      status: r.status,
      submitterUid: r.submitter_uid,
      reviewerNotes: r.reviewer_notes,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  getPublishedItems(options?: {
    q?: string;
    type?: string;
    category?: string;
    region?: string;
    year?: number;
    licence?: string;
    availability?: string;
    peerReviewStatus?: string;
    sort?: 'relevance' | 'newest';
    page?: number;
    limit?: number;
  }): { items: ResearchItemRecordServer[]; total: number; page: number; totalPages: number } {
    const conditions: string[] = ["status = 'PUBLISHED'"];
    const params: Array<string | number | null> = [];

    if (options?.type && options.type !== 'all') {
      conditions.push('type = ?');
      params.push(options.type);
    }
    if (options?.category) {
      conditions.push('research_category = ?');
      params.push(options.category);
    }
    if (options?.region) {
      conditions.push('region = ?');
      params.push(options.region);
    }
    if (options?.year) {
      conditions.push('year = ?');
      params.push(options.year);
    }
    if (options?.licence) {
      conditions.push('licence LIKE ?');
      params.push(`%${options.licence}%`);
    }
    if (options?.availability) {
      conditions.push('availability = ?');
      params.push(options.availability);
    }
    if (options?.peerReviewStatus) {
      conditions.push('peer_review_status = ?');
      params.push(options.peerReviewStatus);
    }
    if (options?.q && options.q.trim()) {
      const term = `%${options.q.trim().toLowerCase()}%`;
      conditions.push('(LOWER(title) LIKE ? OR LOWER(abstract) LIKE ? OR LOWER(authors_json) LIKE ?)');
      params.push(term, term, term);
    }

    const whereClause = `WHERE ${conditions.join(' AND ')}`;
    const countRow = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM research_items ${whereClause}`)
      .get(...params) as { cnt: number };
    const total = countRow?.cnt || 0;

    const page = Math.max(1, options?.page || 1);
    const limit = Math.max(1, Math.min(100, options?.limit || 10));
    const offset = (page - 1) * limit;

    const orderBy = options?.sort === 'newest' ? 'ORDER BY created_at DESC, year DESC' : 'ORDER BY is_demo ASC, created_at DESC';
    const query = `SELECT * FROM research_items ${whereClause} ${orderBy} LIMIT ? OFFSET ?`;

    const rows = this.db.prepare(query).all(...params, limit, offset) as any[];
    const items = rows.map((r) => this.mapRowToRecord(r));

    return {
      items,
      total,
      page,
      totalPages: Math.ceil(total / limit) || 1,
    };
  }

  getItemById(id: string): ResearchItemRecordServer | null {
    const row = this.db.prepare('SELECT * FROM research_items WHERE id = ?').get(id) as any;
    if (!row) return null;
    return this.mapRowToRecord(row);
  }

  getFacetsSummary(): ResearchFacetsSummary {
    const typesRows = this.db
      .prepare("SELECT type, COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED' GROUP BY type")
      .all() as Array<{ type: string; cnt: number }>;

    const catRows = this.db
      .prepare("SELECT research_category as cat, COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED' AND research_category IS NOT NULL GROUP BY research_category")
      .all() as Array<{ cat: string; cnt: number }>;

    const regRows = this.db
      .prepare("SELECT region, COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED' AND region IS NOT NULL GROUP BY region")
      .all() as Array<{ region: string; cnt: number }>;

    const yrRows = this.db
      .prepare("SELECT year, COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED' AND year IS NOT NULL GROUP BY year")
      .all() as Array<{ year: number; cnt: number }>;

    const licRows = this.db
      .prepare("SELECT licence, COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED' GROUP BY licence")
      .all() as Array<{ licence: string; cnt: number }>;

    const avRows = this.db
      .prepare("SELECT availability, COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED' AND availability IS NOT NULL GROUP BY availability")
      .all() as Array<{ availability: string; cnt: number }>;

    const prRows = this.db
      .prepare("SELECT peer_review_status as pr, COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED' GROUP BY peer_review_status")
      .all() as Array<{ pr: string; cnt: number }>;

    const totalRow = this.db.prepare("SELECT COUNT(*) as cnt FROM research_items WHERE status = 'PUBLISHED'").get() as { cnt: number };

    const toMap = (arr: Array<{ [key: string]: any }>, keyCol: string) => {
      const res: Record<string, number> = {};
      for (const item of arr) {
        if (item[keyCol] !== undefined && item[keyCol] !== null) {
          res[String(item[keyCol])] = item.cnt;
        }
      }
      return res;
    };

    return {
      types: toMap(typesRows, 'type'),
      categories: toMap(catRows, 'cat'),
      regions: toMap(regRows, 'region'),
      years: toMap(yrRows, 'year'),
      licences: toMap(licRows, 'licence'),
      availabilities: toMap(avRows, 'availability'),
      peerReviewStatuses: toMap(prRows, 'pr'),
      totalPublished: totalRow?.cnt || 0,
    };
  }

  getResearcherProfiles(): ResearcherProfileRecordServer[] {
    const rows = this.db.prepare('SELECT * FROM researcher_profiles ORDER BY name ASC').all() as any[];
    return rows.map((r) => ({
      id: r.id,
      userUid: r.user_uid || undefined,
      name: r.name,
      selfDeclaredAffiliation: r.self_declared_affiliation,
      expertise: JSON.parse(r.expertise_json || '[]'),
      bio: r.bio,
      regionFocus: r.region_focus,
      authoredItemIds: JSON.parse(r.authored_item_ids_json || '[]'),
      isDemo: Boolean(r.is_demo),
      note: r.note || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
  }

  getResearcherProfileById(id: string): ResearcherProfileRecordServer | null {
    const r = this.db.prepare('SELECT * FROM researcher_profiles WHERE id = ?').get(id) as any;
    if (!r) return null;
    return {
      id: r.id,
      userUid: r.user_uid || undefined,
      name: r.name,
      selfDeclaredAffiliation: r.self_declared_affiliation,
      expertise: JSON.parse(r.expertise_json || '[]'),
      bio: r.bio,
      regionFocus: r.region_focus,
      authoredItemIds: JSON.parse(r.authored_item_ids_json || '[]'),
      isDemo: Boolean(r.is_demo),
      note: r.note || undefined,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  }

  createSubmission(input: ResearchSubmissionInput, submitterUid: string): ResearchItemRecordServer {
    if (!input.rightsConfirmed) {
      throw new Error('You must confirm rights and open-access licensing before submitting.');
    }
    if (!input.title || !input.abstract || !input.licence) {
      throw new Error('Title, abstract, and licence are mandatory fields.');
    }

    const id = `res-${crypto.randomUUID()}`;
    const now = new Date().toISOString();

    const payload = {
      coverage: input.coverage,
      variableDictionary: input.variableDictionary,
      previewRows: input.previewRows,
      files: input.files,
      origin: 'IMPORTED',
      sourceName: 'Researcher submission',
      observedAt: now,
      isSimulated: false,
      quality: 'NOT_ASSESSED',
    };

    this.db
      .prepare(`
        INSERT INTO research_items (
          id, type, title, authors_json, published_on, peer_review_status,
          licence, abstract, research_category, region, year, availability,
          source_url, has_broken_source_link, doi, collection_method,
          update_frequency, last_updated, limitations, payload_json,
          is_demo, status, submitter_uid, reviewer_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 0, 'SUBMITTED', ?, NULL, ?, ?)
      `)
      .run(
        id,
        input.type,
        input.title,
        JSON.stringify(input.authors || []),
        now.slice(0, 10),
        'Preprint',
        input.licence,
        input.abstract,
        input.researchCategory || null,
        input.region || null,
        input.year || new Date().getFullYear(),
        input.availability || 'Metadata only',
        input.sourceUrl || null,
        input.doi || null,
        input.collectionMethod || null,
        input.updateFrequency || null,
        now,
        input.limitations || null,
        JSON.stringify(payload),
        submitterUid,
        now,
        now,
      );

    const created = this.getItemById(id);
    if (!created) throw new Error('Failed to retrieve newly created submission');
    return created;
  }

  listSubmissionsForUser(userUid: string): ResearchItemRecordServer[] {
    const rows = this.db
      .prepare('SELECT * FROM research_items WHERE submitter_uid = ? ORDER BY created_at DESC')
      .all(userUid) as any[];
    return rows.map((r) => this.mapRowToRecord(r));
  }

  listAllSubmissions(statusFilter?: SubmissionStatus): ResearchItemRecordServer[] {
    let query = 'SELECT * FROM research_items';
    const params: Array<string | number | null> = [];
    if (statusFilter) {
      query += ' WHERE status = ?';
      params.push(statusFilter);
    } else {
      query += " WHERE status IN ('SUBMITTED', 'REJECTED', 'PUBLISHED')";
    }
    query += " ORDER BY CASE WHEN status = 'SUBMITTED' THEN 0 ELSE 1 END, created_at DESC";

    const rows = this.db.prepare(query).all(...params) as any[];
    return rows.map((r) => this.mapRowToRecord(r));
  }

  reviewSubmission(
    id: string,
    decision: 'PUBLISHED' | 'REJECTED',
    reviewerNotes: string,
  ): ResearchItemRecordServer {
    const item = this.getItemById(id);
    if (!item) {
      throw new Error(`Research item not found: ${id}`);
    }

    const now = new Date().toISOString();
    const publishedOn = decision === 'PUBLISHED' ? now.slice(0, 10) : item.publishedOn || null;
    this.db
      .prepare(`
        UPDATE research_items
        SET status = ?, reviewer_notes = ?, published_on = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(decision, reviewerNotes, publishedOn, now, id);

    const updated = this.getItemById(id);
    if (!updated) throw new Error('Failed to retrieve reviewed item');
    return updated;
  }

  saveItem(userUid: string, itemId: string): void {
    const item = this.getItemById(itemId);
    if (!item) throw new Error(`Research item not found: ${itemId}`);

    const id = `save-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO user_saved_research_items (id, user_uid, item_id, created_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(user_uid, item_id) DO NOTHING
      `)
      .run(id, userUid, itemId, now);
  }

  unsaveItem(userUid: string, itemId: string): void {
    this.db.prepare('DELETE FROM user_saved_research_items WHERE user_uid = ? AND item_id = ?').run(userUid, itemId);
  }

  getSavedItems(userUid: string): UserSavedItemRecord[] {
    const rows = this.db
      .prepare(`
        SELECT s.id AS save_id, s.user_uid, s.item_id, s.created_at AS saved_at, r.*
        FROM user_saved_research_items s
        JOIN research_items r ON s.item_id = r.id
        WHERE s.user_uid = ?
        ORDER BY s.created_at DESC
      `)
      .all(userUid) as any[];

    return rows.map((r) => ({
      id: r.save_id,
      userUid: r.user_uid,
      itemId: r.item_id,
      createdAt: r.saved_at,
      item: this.mapRowToRecord(r),
    }));
  }

  isItemSaved(userUid: string, itemId: string): boolean {
    const r = this.db
      .prepare('SELECT 1 FROM user_saved_research_items WHERE user_uid = ? AND item_id = ?')
      .get(userUid, itemId);
    return Boolean(r);
  }

  saveSearch(userUid: string, title: string, query: Record<string, any>): UserSavedSearchRecord {
    const id = `srch-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO user_saved_research_searches (id, user_uid, title, query_json, created_at)
        VALUES (?, ?, ?, ?, ?)
      `)
      .run(id, userUid, title, JSON.stringify(query), now);

    return {
      id,
      userUid,
      title,
      query,
      createdAt: now,
    };
  }

  deleteSavedSearch(id: string, userUid: string): void {
    this.db.prepare('DELETE FROM user_saved_research_searches WHERE id = ? AND user_uid = ?').run(id, userUid);
  }

  getSavedSearches(userUid: string): UserSavedSearchRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM user_saved_research_searches WHERE user_uid = ? ORDER BY created_at DESC')
      .all(userUid) as any[];

    return rows.map((r) => ({
      id: r.id,
      userUid: r.user_uid,
      title: r.title,
      query: JSON.parse(r.query_json || '{}'),
      createdAt: r.created_at,
    }));
  }

  reportBrokenLink(itemId: string, reporterUid?: string, notes?: string): void {
    const id = `blk-${crypto.randomUUID()}`;
    const now = new Date().toISOString();
    this.db
      .prepare(`
        INSERT INTO research_broken_link_reports (id, item_id, reporter_uid, notes, status, created_at)
        VALUES (?, ?, ?, ?, 'OPEN', ?)
      `)
      .run(id, itemId, reporterUid || null, notes || '', now);

    this.db.prepare('UPDATE research_items SET has_broken_source_link = 1 WHERE id = ?').run(itemId);
  }
}
