/**
 * Authoritative Citizen Reporting & Evidence Management Service.
 * Enforces lifecycle transitions, ownership & role authorization, privacy masking,
 * SHA-256 & EXIF evidence sanitization, duplicate suggestions, and deduplicated notifications.
 */

import type { UserSettings } from '../../app/auth/authLogic';
import type { PersonaKey } from '../../app/roles';
import { DEMO_REPORTS } from '../../data/demo/demoFixtures';
import type {
  CommunityReportRecord,
  EvidenceItem,
  NotificationRecord,
  PotentialDuplicateCandidate,
  ReportHistoryEntry,
  ReportReviewRecord,
  ReportStatus,
  VerificationChecklistItem,
} from '../../data/types';
import { applyGeographicPrivacyMask } from '../dashboard/dashboardLogic';
import {
  computeSha256Hex,
  generateSafeStorageFileName,
  sanitizeEvidenceForPublicDerivative,
  validateEvidenceCandidate,
} from './evidenceSecurity';
import {
  type EvidenceStorageProvider,
  IndexedDbEvidenceStorageAdapter,
  MemoryEvidenceStorageAdapter,
  resolveAuthorizedEvidenceAccess,
} from './evidenceStorage';
import {
  type ReportDraftInput,
  type ReportExplorerQuery,
  type ReportViewerContext,
  authorizeReportAction,
  canTransitionReportStatus,
  detectPotentialDuplicates,
  filterAndSortReports,
  getReportStatusDisplay,
  isDraftStatus,
  isReportOwner,
  isReviewerOrAdmin,
  mapStatusToReviewState,
  normalizeReportStatus,
  paginateReports,
  projectReportForViewer,
  validateFullReportForSubmission,
} from './reportLifecycle';
import {
  type OutboundEmailProvider,
  UnconfiguredEmailNotificationProvider,
} from './reportProviders';

export const PHASE7_REPORTS_STORAGE_KEY = 'ecosphere_phase7_reports_v1';
export const PHASE7_NOTIFICATIONS_STORAGE_KEY = 'ecosphere_phase7_notifications_v1';
export const LEGACY_USER_REPORTS_COUNT_KEY = 'ecosphere_user_reports_v1';

export interface ReportServiceError {
  code: 'VALIDATION' | 'FORBIDDEN' | 'NOT_FOUND' | 'INVALID_TRANSITION' | 'STORAGE_ERROR';
  message: string;
}

export type ReportServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ReportServiceError };

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export class MemoryKeyValueStore implements KeyValueStore {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

export class BrowserLocalKeyValueStore implements KeyValueStore {
  private readonly fallbackMemory = new MemoryKeyValueStore();

  getItem(key: string): string | null {
    if (typeof window === 'undefined' || !window.localStorage) {
      return this.fallbackMemory.getItem(key);
    }
    try {
      return window.localStorage.getItem(key);
    } catch {
      return this.fallbackMemory.getItem(key);
    }
  }
  setItem(key: string, value: string): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      this.fallbackMemory.setItem(key, value);
      return;
    }
    try {
      window.localStorage.setItem(key, value);
    } catch {
      this.fallbackMemory.setItem(key, value);
    }
  }
  removeItem(key: string): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      this.fallbackMemory.removeItem(key);
      return;
    }
    try {
      window.localStorage.removeItem(key);
    } catch {
      this.fallbackMemory.removeItem(key);
    }
  }
}

function createId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${rand}`;
}

export class ReportService {
  private readonly kv: KeyValueStore;
  readonly evidenceStorage: EvidenceStorageProvider;
  private readonly emailProvider: OutboundEmailProvider;
  private readonly listeners = new Set<() => void>();

  constructor(options?: {
    kv?: KeyValueStore;
    evidenceStorage?: EvidenceStorageProvider;
    emailProvider?: OutboundEmailProvider;
  }) {
    this.kv = options?.kv ?? new BrowserLocalKeyValueStore();
    this.evidenceStorage = options?.evidenceStorage ?? new IndexedDbEvidenceStorageAdapter();
    this.emailProvider = options?.emailProvider ?? new UnconfiguredEmailNotificationProvider();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitChange(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  private readStoredReports(): CommunityReportRecord[] {
    try {
      const raw = this.kv.getItem(PHASE7_REPORTS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as CommunityReportRecord[]) : [];
    } catch {
      return [];
    }
  }

  private writeStoredReports(reports: CommunityReportRecord[]): boolean {
    try {
      this.kv.setItem(PHASE7_REPORTS_STORAGE_KEY, JSON.stringify(reports));
      this.syncLegacyReportIndex(reports);
      this.emitChange();
      return true;
    } catch {
      return false;
    }
  }

  private syncLegacyReportIndex(storedReports: readonly CommunityReportRecord[]): void {
    try {
      const byPersona: Partial<Record<PersonaKey, Array<{ id: string; status: ReportStatus }>>> = {};
      for (const rep of storedReports) {
        if (!rep.ownerPersonaKey || isDraftStatus(rep.status)) continue;
        const arr = byPersona[rep.ownerPersonaKey] ?? [];
        arr.push({ id: rep.id, status: rep.status });
        byPersona[rep.ownerPersonaKey] = arr;
      }
      this.kv.setItem(LEGACY_USER_REPORTS_COUNT_KEY, JSON.stringify(byPersona));
    } catch {
      // Non-critical sync
    }
  }

  private readStoredNotifications(): NotificationRecord[] {
    try {
      const raw = this.kv.getItem(PHASE7_NOTIFICATIONS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as NotificationRecord[]) : [];
    } catch {
      return [];
    }
  }

  private writeStoredNotifications(notifications: NotificationRecord[]): boolean {
    try {
      this.kv.setItem(PHASE7_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(notifications.slice(0, 80)));
      this.emitChange();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Returns merged repository reports (DEMO baseline + locally saved/reviewed overrides).
   * Raw internal helper; callers must project via projectReportForViewer before returning to UI.
   */
  private getAllRawReports(): CommunityReportRecord[] {
    const stored = this.readStoredReports();
    const byId = new Map<string, CommunityReportRecord>();
    for (const demo of DEMO_REPORTS) {
      byId.set(demo.id, {
        ...demo,
        ownerPersonaKey: demo.ownerPersonaKey ?? 'member',
        publicLocationPrecision: demo.publicLocationPrecision ?? 'approximate_500m',
      });
    }
    for (const rec of stored) {
      byId.set(rec.id, rec);
    }
    return Array.from(byId.values());
  }

  private upsertRawReport(report: CommunityReportRecord): boolean {
    const stored = this.readStoredReports();
    const idx = stored.findIndex((r) => r.id === report.id);
    const next = idx >= 0 ? stored.map((r, i) => (i === idx ? report : r)) : [report, ...stored];
    return this.writeStoredReports(next);
  }

  private async emitReportNotification(params: {
    eventKey: string;
    recipientPersonaKey: PersonaKey;
    reportId: string;
    title: string;
    summary: string;
    link: string;
    settings?: UserSettings;
    userEmail?: string | null;
  }): Promise<void> {
    const existing = this.readStoredNotifications();
    if (existing.some((n) => n.eventKey === params.eventKey)) {
      return; // Idempotent: never emit duplicate alert for same eventKey
    }

    const inAppEnabled = params.settings?.notifications.reportStatus.inApp ?? true;
    if (!inAppEnabled) return;

    const emailEnabled = params.settings?.notifications.reportStatus.email ?? false;
    const emailResult = await this.emailProvider.dispatchReportNotificationEmail({
      toEmail: params.userEmail ?? null,
      enabledInSettings: emailEnabled,
      subject: params.title,
    });

    const record: NotificationRecord = {
      id: createId('NOTIF'),
      eventKey: params.eventKey,
      type: 'report',
      title: params.title,
      summary: params.summary,
      link: params.link,
      createdAt: new Date().toISOString(),
      isDemo: true,
      recipientPersonaKey: params.recipientPersonaKey,
      reportId: params.reportId,
      emailDeliveryStatus: emailResult.status,
    };
    this.writeStoredNotifications([record, ...existing]);
  }

  createCustomNotification(params: {
    eventKey?: string;
    type?: 'report' | 'verification' | 'station' | 'intervention' | 'system';
    title: string;
    summary: string;
    link: string;
    recipientPersonaKey?: PersonaKey;
    reportId?: string;
  }): NotificationRecord {
    const existing = this.readStoredNotifications();
    const eventKey =
      params.eventKey ?? `notif:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
    if (existing.some((n) => n.eventKey === eventKey)) {
      return existing.find((n) => n.eventKey === eventKey)!;
    }
    const record: NotificationRecord = {
      id: createId('NOTIF'),
      eventKey,
      type: params.type ?? 'verification',
      title: params.title,
      summary: params.summary,
      link: params.link,
      createdAt: new Date().toISOString(),
      isDemo: true,
      recipientPersonaKey: params.recipientPersonaKey,
      reportId: params.reportId,
      emailDeliveryStatus: 'NOT_SENT_PREFERENCE_OFF',
    };
    this.writeStoredNotifications([record, ...existing]);
    return record;
  }

  /* ========================================================================
     Public Query APIs (with Privacy Sanitization & Ownership Protection)
     ======================================================================== */

  listRawUserStoredReportsOnly(): CommunityReportRecord[] {
    return this.readStoredReports();
  }

  listReportsForDashboardOverlay(viewer?: ReportViewerContext): CommunityReportRecord[] {
    const fallbackViewer: ReportViewerContext = viewer ?? {
      isAuthenticated: true,
      personaKey: 'member',
      roles: ['member'],
      displayName: 'Community Viewer',
    };
    return this.getAllRawReports()
      .filter((r) => !isDraftStatus(r.status))
      .map((r) => projectReportForViewer(r, fallbackViewer));
  }

  listReports(
    viewer: ReportViewerContext,
    query?: ReportExplorerQuery,
  ): {
    items: CommunityReportRecord[];
    totalCount: number;
    page: number;
    totalPages: number;
    draftsCount: number;
    needsInfoCount: number;
    myReportsCount: number;
  } {
    const raw = this.getAllRawReports();
    const draftsCount = raw.filter(
      (r) => isReportOwner(r, viewer) && isDraftStatus(r.status),
    ).length;
    const needsInfoCount = raw.filter(
      (r) =>
        isReportOwner(r, viewer) &&
        normalizeReportStatus(r.status) === 'ADDITIONAL_INFORMATION_REQUESTED',
    ).length;
    const myReportsCount = raw.filter(
      (r) => isReportOwner(r, viewer) && !isDraftStatus(r.status),
    ).length;

    const filtered = query
      ? filterAndSortReports(raw, query, viewer)
      : raw.filter((r) => authorizeReportAction('view_report', r, viewer).allowed);

    const sanitized = filtered.map((r) => projectReportForViewer(r, viewer));
    if (!query) {
      return {
        items: sanitized,
        totalCount: sanitized.length,
        page: 1,
        totalPages: 1,
        draftsCount,
        needsInfoCount,
        myReportsCount,
      };
    }

    const paged = paginateReports(sanitized, query.page, query.pageSize);
    return {
      ...paged,
      draftsCount,
      needsInfoCount,
      myReportsCount,
    };
  }

  listReviewerQueueReports(viewer: ReportViewerContext): ReportServiceResult<CommunityReportRecord[]> {
    if (!viewer.isAuthenticated || !isReviewerOrAdmin(viewer.roles)) {
      return {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Reviewer or administrator access is required to inspect the review queue.',
        },
      };
    }
    const items = this.getAllRawReports()
      .filter((r) => !isDraftStatus(r.status))
      .map((r) => projectReportForViewer(r, viewer))
      .sort((a, b) => {
        const scoreOrder = (s: ReportStatus) => {
          const n = normalizeReportStatus(s);
          if (n === 'SUBMITTED' || n === 'RESUBMITTED') return 0;
          if (n === 'UNDER_REVIEW') return 1;
          if (n === 'ADDITIONAL_INFORMATION_REQUESTED') return 2;
          return 3;
        };
        const diff = scoreOrder(a.status) - scoreOrder(b.status);
        if (diff !== 0) return diff;
        return new Date(b.updatedAt ?? b.observedAt).getTime() - new Date(a.updatedAt ?? a.observedAt).getTime();
      });
    return { ok: true, data: items };
  }

  getReportById(
    reportId: string,
    viewer: ReportViewerContext,
  ): ReportServiceResult<CommunityReportRecord> {
    const found = this.getAllRawReports().find((r) => r.id === reportId);
    if (!found) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: `Report "${reportId}" was not found.` },
      };
    }
    const auth = authorizeReportAction('view_report', found, viewer);
    if (!auth.allowed) {
      return {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: auth.reason ?? 'You do not have permission to view this report.',
        },
      };
    }
    return { ok: true, data: projectReportForViewer(found, viewer) };
  }

  /* ========================================================================
     Evidence Attachment & Secure Blob Reads
     ======================================================================== */

  async attachValidatedEvidenceFile(params: {
    fileName: string;
    mimeType: string;
    bytes: Uint8Array;
    altText?: string;
    existingEvidence: readonly EvidenceItem[];
    viewer: ReportViewerContext;
  }): Promise<ReportServiceResult<EvidenceItem>> {
    if (!params.viewer.isAuthenticated) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Sign in required before attaching evidence.' },
      };
    }

    const existingTotalBytes = params.existingEvidence.reduce((sum, e) => sum + e.sizeBytes, 0);
    const check = validateEvidenceCandidate({
      fileName: params.fileName,
      mimeType: params.mimeType,
      sizeBytes: params.bytes.length,
      bytes: params.bytes,
      existingTotalBytes,
      existingCount: params.existingEvidence.length,
    });

    if (!check.valid || !check.kind || !check.canonicalMimeType) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: check.error ?? 'Selected evidence file failed security validation.',
        },
      };
    }

    const evidenceId = createId('EV');
    const safeStorageName = generateSafeStorageFileName(evidenceId, check.kind);
    const sha256 = await computeSha256Hex(params.bytes);
    const sanitized = await sanitizeEvidenceForPublicDerivative({
      bytes: params.bytes,
      kind: check.kind,
      mimeType: check.canonicalMimeType,
    });

    const originalBlobKey = `${evidenceId}-orig`;
    const publicBlobKey = `${evidenceId}-pub`;
    const nowIso = new Date().toISOString();

    await this.evidenceStorage.saveBlob({
      key: originalBlobKey,
      mimeType: check.canonicalMimeType,
      bytes: params.bytes,
      createdAt: nowIso,
      isPublicDerivative: false,
    });
    await this.evidenceStorage.saveBlob({
      key: publicBlobKey,
      mimeType: sanitized.publicMimeType,
      bytes: sanitized.publicBytes,
      createdAt: nowIso,
      isPublicDerivative: true,
    });

    return {
      ok: true,
      data: {
        id: evidenceId,
        fileName: params.fileName.split(/[\\/]/).pop()?.slice(0, 120) || safeStorageName,
        safeStorageName,
        mimeType: check.canonicalMimeType,
        sizeBytes: params.bytes.length,
        altText: params.altText?.trim() || undefined,
        capturedAt: nowIso,
        uploadState: 'LOCAL_DEMO_ONLY',
        sha256,
        validatedKind: check.kind,
        exifStripped: sanitized.exifStripped,
        exifNotice: sanitized.notice,
        originalBlobKey,
        publicBlobKey,
        uploadedByPersona: params.viewer.personaKey,
      },
    };
  }

  async readAuthorizedEvidenceBlob(params: {
    reportId: string;
    evidenceId: string;
    variant: 'public' | 'original';
    viewer: ReportViewerContext;
  }): Promise<ReportServiceResult<{ bytes: Uint8Array; mimeType: string; fileName: string }>> {
    const found = this.getAllRawReports().find((r) => r.id === params.reportId);
    if (!found) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Report record not found.' },
      };
    }
    const ev = found.evidence.find((e) => e.id === params.evidenceId);
    if (!ev) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Evidence attachment not found.' },
      };
    }

    const access = resolveAuthorizedEvidenceAccess({
      report: found,
      evidence: ev,
      variant: params.variant,
      viewer: params.viewer,
    });
    if (!access.allowed || !access.blobKey) {
      return {
        ok: false,
        error: {
          code: 'FORBIDDEN',
          message: access.error ?? 'Not authorized to access this evidence variant.',
        },
      };
    }

    const blob = await this.evidenceStorage.getBlob(access.blobKey);
    if (!blob) {
      return {
        ok: false,
        error: {
          code: 'NOT_FOUND',
          message: 'Binary attachment payload is not available in this browser session.',
        },
      };
    }

    return {
      ok: true,
      data: {
        bytes: blob.bytes,
        mimeType: blob.mimeType,
        fileName: ev.safeStorageName ?? ev.fileName,
      },
    };
  }

  /* ========================================================================
     Draft Autosave, Explicit Save, Discard & Submission
     ======================================================================== */

  saveDraft(params: {
    input: ReportDraftInput;
    evidence?: EvidenceItem[];
    viewer: ReportViewerContext;
    isAutosave?: boolean;
  }): ReportServiceResult<CommunityReportRecord> {
    if (!params.viewer.isAuthenticated) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Sign in required to save drafts.' },
      };
    }

    const nowIso = new Date().toISOString();
    const existing = params.input.id
      ? this.getAllRawReports().find((r) => r.id === params.input.id)
      : undefined;

    if (existing) {
      const editAuth = authorizeReportAction('edit_draft', existing, params.viewer);
      if (!editAuth.allowed) {
        return {
          ok: false,
          error: {
            code: 'FORBIDDEN',
            message: editAuth.reason ?? 'Cannot overwrite another contributor’s draft or submitted report.',
          },
        };
      }
    }

    const reportId = existing?.id ?? params.input.id ?? createId('RPT-LOCAL');
    const rawCoords = {
      lat: params.input.lat,
      lng: params.input.lng,
      precisionM: 25,
      label: params.input.locationLabel,
      areaCode: params.input.areaCode,
      isApproximate: params.input.locationMethod === 'manual_area' || params.input.locationMethod === 'profile_area',
    };
    const publicLocation = applyGeographicPrivacyMask(
      rawCoords,
      params.input.publicLocationPrecision,
      { isPublicStation: false },
    );

    const observedIso = params.input.observationDate
      ? `${params.input.observationDate}T${params.input.approximateTime || '12:00'}:00Z`
      : nowIso;

    const history: ReportHistoryEntry[] = existing?.history?.length
      ? existing.history
      : [
          {
            id: createId('HIST'),
            at: nowIso,
            actorRole: params.viewer.roles[0] ?? 'member',
            actorDisplay: params.viewer.displayName,
            action: 'Created local draft',
            toStatus: 'DRAFT',
          },
        ];

    const draftRecord: CommunityReportRecord = {
      id: reportId,
      title: params.input.title?.trim() || 'Untitled observation draft',
      category: params.input.category,
      subcategory: params.input.subcategory || '',
      description: params.input.description?.trim() || '',
      observationDate: params.input.observationDate || '',
      approximateTime: params.input.approximateTime || '',
      frequency: params.input.frequency || 'ONE_OFF',
      observedImpact: params.input.observedImpact?.trim() || undefined,
      contextNotes: params.input.contextNotes?.trim() || undefined,
      measurements: params.input.measurements ?? [],
      evidence: [...(params.evidence ?? [])],
      status: 'DRAFT',
      ownerDisplay: params.viewer.displayName,
      ownerPersonaKey: params.viewer.personaKey,
      publicPrecisionM: publicLocation.precisionM,
      publicLocationPrecision: params.input.publicLocationPrecision || 'approximate_500m',
      locationMethod: params.input.locationMethod,
      privateCoordinates: rawCoords,
      location: publicLocation,
      history,
      origin: 'COMMUNITY_REPORTED',
      sourceName: 'Citizen Submission (Local)',
      observedAt: observedIso,
      isDemo: true,
      isSimulated: false,
      reviewState: 'NOT_REVIEWED',
      quality: 'NOT_ASSESSED',
      updatedAt: nowIso,
      lastAutosavedAt: nowIso,
    };

    if (!this.upsertRawReport(draftRecord)) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_ERROR',
          message: 'Failed to save draft in local browser storage.',
        },
      };
    }

    return { ok: true, data: projectReportForViewer(draftRecord, params.viewer) };
  }

  async discardDraft(
    reportId: string,
    viewer: ReportViewerContext,
  ): Promise<ReportServiceResult<void>> {
    const existing = this.readStoredReports().find((r) => r.id === reportId);
    if (!existing) {
      return {
        ok: false,
        error: { code: 'NOT_FOUND', message: 'Draft was not found.' },
      };
    }
    const auth = authorizeReportAction('edit_draft', existing, viewer);
    if (!auth.allowed) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: auth.reason ?? 'Cannot discard this draft.' },
      };
    }

    for (const ev of existing.evidence) {
      if (ev.originalBlobKey) await this.evidenceStorage.deleteBlob(ev.originalBlobKey);
      if (ev.publicBlobKey) await this.evidenceStorage.deleteBlob(ev.publicBlobKey);
    }

    const next = this.readStoredReports().filter((r) => r.id !== reportId);
    this.writeStoredReports(next);
    return { ok: true, data: undefined };
  }

  previewDuplicatesForInput(
    input: ReportDraftInput,
    evidence: readonly EvidenceItem[],
  ): PotentialDuplicateCandidate[] {
    const observedIso = input.observationDate
      ? `${input.observationDate}T${input.approximateTime || '12:00'}:00Z`
      : new Date().toISOString();
    return detectPotentialDuplicates(
      {
        id: input.id,
        category: input.category,
        title: input.title,
        description: input.description,
        observedAt: observedIso,
        location: {
          lat: input.lat,
          lng: input.lng,
          precisionM: 250,
          label: input.locationLabel,
          areaCode: input.areaCode,
        },
        evidenceHashes: evidence.map((e) => e.sha256).filter((h): h is string => Boolean(h)),
      },
      this.getAllRawReports(),
    );
  }

  async submitReport(params: {
    input: ReportDraftInput;
    evidence?: EvidenceItem[];
    viewer: ReportViewerContext;
    settings?: UserSettings;
    userEmail?: string | null;
  }): Promise<ReportServiceResult<CommunityReportRecord>> {
    if (!params.viewer.isAuthenticated) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: 'Authentication required to submit a report.' },
      };
    }

    const safeEvidence: EvidenceItem[] = params.evidence ?? (params.input.evidence as any) ?? [];

    const issues = validateFullReportForSubmission(params.input);
    if (issues.length > 0) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: issues[0].message,
        },
      };
    }

    const existing = params.input.id
      ? this.getAllRawReports().find((r) => r.id === params.input.id)
      : undefined;

    if (existing) {
      const submitAuth = authorizeReportAction('submit_draft', existing, params.viewer);
      if (!submitAuth.allowed) {
        return {
          ok: false,
          error: {
            code: existing.status !== 'DRAFT' ? 'INVALID_TRANSITION' : 'FORBIDDEN',
            message: submitAuth.reason ?? 'Report cannot be submitted.',
          },
        };
      }
    }

    const nowIso = new Date().toISOString();
    const reportId = existing?.id ?? params.input.id ?? createId('RPT-LOCAL');
    const observedIso = `${params.input.observationDate}T${params.input.approximateTime || '12:00'}:00Z`;
    const effectivePrecision =
      params.input.publicLocationPrecision ??
      params.settings?.privacy.publicLocationPrecision ??
      'approximate_500m';

    const rawCoords = {
      lat: params.input.lat,
      lng: params.input.lng,
      precisionM: 25,
      label: params.input.locationLabel,
      areaCode: params.input.areaCode,
      isApproximate: params.input.locationMethod === 'manual_area' || params.input.locationMethod === 'profile_area',
    };
    const publicLocation = applyGeographicPrivacyMask(rawCoords, effectivePrecision, {
      isPublicStation: false,
    });

    const potentialDuplicates = detectPotentialDuplicates(
      {
        id: reportId,
        category: params.input.category,
        title: params.input.title,
        description: params.input.description,
        observedAt: observedIso,
        location: rawCoords,
        evidenceHashes: safeEvidence.map((e) => e.sha256).filter((h): h is string => Boolean(h)),
      },
      this.getAllRawReports(),
    );

    const priorHistory = existing?.history ?? [];
    const submittedRecord: CommunityReportRecord = {
      id: reportId,
      title: params.input.title?.trim() || '',
      category: params.input.category,
      subcategory: params.input.subcategory || '',
      description: params.input.description?.trim() || '',
      observationDate: params.input.observationDate || '',
      approximateTime: params.input.approximateTime || '',
      frequency: params.input.frequency || 'ONE_OFF',
      observedImpact: params.input.observedImpact?.trim() || undefined,
      contextNotes: params.input.contextNotes?.trim() || undefined,
      measurements: params.input.measurements ?? [],
      evidence: [...safeEvidence],
      status: 'SUBMITTED',
      ownerDisplay: params.viewer.displayName,
      ownerPersonaKey: params.viewer.personaKey,
      publicPrecisionM: publicLocation.precisionM,
      publicLocationPrecision: effectivePrecision,
      locationMethod: params.input.locationMethod,
      privateCoordinates: rawCoords,
      location: publicLocation,
      potentialDuplicates,
      history: [
        ...priorHistory,
        {
          id: createId('HIST'),
          at: nowIso,
          actorRole: params.viewer.roles[0] ?? 'member',
          actorDisplay: params.viewer.displayName,
          action: 'Submitted observation report',
          fromStatus: existing?.status ?? 'DRAFT',
          toStatus: 'SUBMITTED',
          note:
            potentialDuplicates.length > 0
              ? `Flagged ${potentialDuplicates.length} potential duplicate candidate(s) for human review.`
              : undefined,
        },
      ],
      origin: 'COMMUNITY_REPORTED',
      sourceName: 'Citizen Submission (Local)',
      observedAt: observedIso,
      receivedAt: nowIso,
      submittedAt: nowIso,
      updatedAt: nowIso,
      isDemo: true,
      isSimulated: false,
      reviewState: 'NOT_REVIEWED',
      quality: 'NOT_ASSESSED',
    };

    if (!this.upsertRawReport(submittedRecord)) {
      return {
        ok: false,
        error: {
          code: 'STORAGE_ERROR',
          message: 'Could not persist submitted report in browser storage.',
        },
      };
    }

    await this.emitReportNotification({
      eventKey: `report:${reportId}:submitted:${nowIso}`,
      recipientPersonaKey: params.viewer.personaKey,
      reportId,
      title: `Report submitted: ${submittedRecord.title}`,
      summary: `Your ${submittedRecord.category} observation is queued for community review.`,
      link: `/app/reports/${reportId}`,
      settings: params.settings,
      userEmail: params.userEmail,
    });

    await this.emitReportNotification({
      eventKey: `queue:${reportId}:submitted:${nowIso}`,
      recipientPersonaKey: 'reviewer',
      reportId,
      title: `New report awaiting review: ${submittedRecord.title}`,
      summary: `Submitted in ${publicLocation.label}. Review evidence and checklist.`,
      link: `/app/reports/review/${reportId}`,
      settings: params.settings,
      userEmail: null,
    });

    return { ok: true, data: projectReportForViewer(submittedRecord, params.viewer) };
  }

  /* ========================================================================
     Resubmission & Withdrawal (Contributor Actions)
     ======================================================================== */

  async resubmitReport(params: {
    reportId: string;
    input: ReportDraftInput;
    evidence: EvidenceItem[];
    contributorResponseNote: string;
    viewer: ReportViewerContext;
    settings?: UserSettings;
    userEmail?: string | null;
  }): Promise<ReportServiceResult<CommunityReportRecord>> {
    const existing = this.getAllRawReports().find((r) => r.id === params.reportId);
    if (!existing) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } };
    }

    const auth = authorizeReportAction('resubmit_report', existing, params.viewer);
    if (!auth.allowed) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: auth.reason ?? 'Cannot resubmit this report.' },
      };
    }

    const issues = validateFullReportForSubmission(params.input);
    if (issues.length > 0) {
      return { ok: false, error: { code: 'VALIDATION', message: issues[0].message } };
    }
    if (params.contributorResponseNote.trim().length < 5) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: 'Add a short note explaining the updated evidence or details.',
        },
      };
    }

    const nowIso = new Date().toISOString();
    const observedIso = `${params.input.observationDate}T${params.input.approximateTime || '12:00'}:00Z`;
    const rawCoords = {
      lat: params.input.lat,
      lng: params.input.lng,
      precisionM: 25,
      label: params.input.locationLabel,
      areaCode: params.input.areaCode,
      isApproximate: params.input.locationMethod === 'manual_area' || params.input.locationMethod === 'profile_area',
    };
    const publicLocation = applyGeographicPrivacyMask(
      rawCoords,
      params.input.publicLocationPrecision,
      { isPublicStation: false },
    );

    const updated: CommunityReportRecord = {
      ...existing,
      title: params.input.title.trim(),
      category: params.input.category,
      subcategory: params.input.subcategory,
      description: params.input.description.trim(),
      observationDate: params.input.observationDate,
      approximateTime: params.input.approximateTime,
      frequency: params.input.frequency,
      observedImpact: params.input.observedImpact.trim() || undefined,
      contextNotes: params.input.contextNotes.trim() || undefined,
      measurements: params.input.measurements,
      evidence: [...params.evidence],
      status: 'RESUBMITTED',
      reviewState: 'RESUBMITTED',
      publicPrecisionM: publicLocation.precisionM,
      publicLocationPrecision: params.input.publicLocationPrecision,
      locationMethod: params.input.locationMethod,
      privateCoordinates: rawCoords,
      location: publicLocation,
      observedAt: observedIso,
      resubmittedAt: nowIso,
      updatedAt: nowIso,
      potentialDuplicates: detectPotentialDuplicates(
        {
          id: existing.id,
          category: params.input.category,
          title: params.input.title,
          description: params.input.description,
          observedAt: observedIso,
          location: rawCoords,
          evidenceHashes: params.evidence.map((e) => e.sha256).filter((h): h is string => Boolean(h)),
        },
        this.getAllRawReports(),
      ),
      history: [
        ...existing.history,
        {
          id: createId('HIST'),
          at: nowIso,
          actorRole: params.viewer.roles[0] ?? 'member',
          actorDisplay: params.viewer.displayName,
          action: 'Resubmitted with additional details',
          fromStatus: existing.status,
          toStatus: 'RESUBMITTED',
          note: params.contributorResponseNote.trim(),
        },
      ],
    };

    if (!this.upsertRawReport(updated)) {
      return {
        ok: false,
        error: { code: 'STORAGE_ERROR', message: 'Could not save resubmission locally.' },
      };
    }

    await this.emitReportNotification({
      eventKey: `report:${existing.id}:resubmitted:${nowIso}`,
      recipientPersonaKey: existing.ownerPersonaKey ?? params.viewer.personaKey,
      reportId: existing.id,
      title: `Report resubmitted: ${updated.title}`,
      summary: 'Your updated observation has been returned to the reviewer queue.',
      link: `/app/reports/${existing.id}`,
      settings: params.settings,
      userEmail: params.userEmail,
    });

    await this.emitReportNotification({
      eventKey: `queue:${existing.id}:resubmitted:${nowIso}`,
      recipientPersonaKey: 'reviewer',
      reportId: existing.id,
      title: `Resubmitted report ready: ${updated.title}`,
      summary: `Contributor responded: "${params.contributorResponseNote.trim().slice(0, 90)}"`,
      link: `/app/reports/review/${existing.id}`,
      settings: params.settings,
    });

    return { ok: true, data: projectReportForViewer(updated, params.viewer) };
  }

  async withdrawReport(params: {
    reportId: string;
    reason: string;
    viewer: ReportViewerContext;
    settings?: UserSettings;
    userEmail?: string | null;
  }): Promise<ReportServiceResult<CommunityReportRecord>> {
    const existing = this.getAllRawReports().find((r) => r.id === params.reportId);
    if (!existing) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } };
    }

    const auth = authorizeReportAction('withdraw_report', existing, params.viewer, 'WITHDRAWN');
    if (!auth.allowed) {
      return {
        ok: false,
        error: { code: 'FORBIDDEN', message: auth.reason ?? 'Cannot withdraw this report.' },
      };
    }

    const nowIso = new Date().toISOString();
    const cleanReason = params.reason.trim() || 'Withdrawn by contributor.';

    const updated: CommunityReportRecord = {
      ...existing,
      status: 'WITHDRAWN',
      reviewState: 'WITHDRAWN',
      withdrawalReason: cleanReason,
      withdrawnAt: nowIso,
      updatedAt: nowIso,
      history: [
        ...existing.history,
        {
          id: createId('HIST'),
          at: nowIso,
          actorRole: params.viewer.roles[0] ?? 'member',
          actorDisplay: params.viewer.displayName,
          action: 'Withdrawn by contributor',
          fromStatus: existing.status,
          toStatus: 'WITHDRAWN',
          note: cleanReason,
        },
      ],
    };

    if (!this.upsertRawReport(updated)) {
      return {
        ok: false,
        error: { code: 'STORAGE_ERROR', message: 'Failed to withdraw report in local storage.' },
      };
    }

    await this.emitReportNotification({
      eventKey: `report:${existing.id}:withdrawn:${nowIso}`,
      recipientPersonaKey: existing.ownerPersonaKey ?? params.viewer.personaKey,
      reportId: existing.id,
      title: `Report withdrawn: ${existing.title}`,
      summary: `Status set to Withdrawn (${cleanReason}).`,
      link: `/app/reports/${existing.id}`,
      settings: params.settings,
      userEmail: params.userEmail,
    });

    return { ok: true, data: projectReportForViewer(updated, params.viewer) };
  }

  /* ========================================================================
     Reviewer Decision Workflow (Authoritative Transition & Separation of Duties)
     ======================================================================== */

  async applyReviewDecision(params: {
    reportId: string;
    nextStatus:
      | 'UNDER_REVIEW'
      | 'ADDITIONAL_INFORMATION_REQUESTED'
      | 'VERIFIED'
      | 'REJECTED'
      | 'DUPLICATE';
    publicFeedback: string;
    internalNotes?: string;
    checklist: VerificationChecklistItem[];
    duplicateOf?: string;
    viewer: ReportViewerContext;
    settings?: UserSettings;
  }): Promise<ReportServiceResult<CommunityReportRecord>> {
    const existing = this.getAllRawReports().find((r) => r.id === params.reportId);
    if (!existing) {
      return { ok: false, error: { code: 'NOT_FOUND', message: 'Report not found.' } };
    }

    const auth = authorizeReportAction('review_transition', existing, params.viewer, params.nextStatus);
    if (!auth.allowed) {
      const code = !canTransitionReportStatus(existing.status, params.nextStatus)
        ? 'INVALID_TRANSITION'
        : 'FORBIDDEN';
      return {
        ok: false,
        error: { code, message: auth.reason ?? 'Review transition denied.' },
      };
    }

    const publicText = params.publicFeedback.trim();
    const internalText = params.internalNotes?.trim() || undefined;

    if (
      (params.nextStatus === 'REJECTED' ||
        params.nextStatus === 'ADDITIONAL_INFORMATION_REQUESTED' ||
        params.nextStatus === 'DUPLICATE') &&
      publicText.length < 10
    ) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message:
            'Provide at least 10 characters of clear explanation so the contributor understands this decision.',
        },
      };
    }

    if (params.nextStatus === 'DUPLICATE' && !params.duplicateOf?.trim()) {
      return {
        ok: false,
        error: {
          code: 'VALIDATION',
          message: 'Select or enter the canonical report ID when linking a duplicate.',
        },
      };
    }

    const nowIso = new Date().toISOString();
    const reviewRecord: ReportReviewRecord = {
      id: createId('REV'),
      reportId: existing.id,
      reviewerPersonaKey: params.viewer.personaKey,
      reviewerDisplay: params.viewer.displayName,
      decision: params.nextStatus,
      publicFeedback: publicText || undefined,
      internalNotes: internalText,
      checklist: params.checklist.map((item) => ({ ...item })),
      decidedAt: nowIso,
    };

    const actionLabels: Record<typeof params.nextStatus, string> = {
      UNDER_REVIEW: 'Moved to Under review',
      ADDITIONAL_INFORMATION_REQUESTED: 'Requested additional information',
      VERIFIED: 'Marked as Community-verified',
      REJECTED: 'Rejected with explanation',
      DUPLICATE: `Marked duplicate of ${params.duplicateOf}`,
    };

    const newHistoryEntries: ReportHistoryEntry[] = [
      {
        id: createId('HIST'),
        at: nowIso,
        actorRole: params.viewer.roles.includes('admin') ? 'admin' : 'reviewer',
        actorDisplay: params.viewer.displayName,
        action: actionLabels[params.nextStatus],
        fromStatus: existing.status,
        toStatus: params.nextStatus,
        note: publicText || undefined,
      },
    ];

    if (internalText) {
      newHistoryEntries.push({
        id: createId('HIST-INT'),
        at: nowIso,
        actorRole: params.viewer.roles.includes('admin') ? 'admin' : 'reviewer',
        actorDisplay: params.viewer.displayName,
        action: 'Recorded internal reviewer note',
        note: internalText,
        internalOnly: true,
      });
    }

    const updated: CommunityReportRecord = {
      ...existing,
      status: params.nextStatus,
      reviewState: mapStatusToReviewState(params.nextStatus),
      quality:
        params.nextStatus === 'VERIFIED'
          ? 'GOOD'
          : params.nextStatus === 'REJECTED'
            ? 'POOR'
            : existing.quality,
      publicFeedback: publicText || existing.publicFeedback,
      internalReviewerNotes: internalText ?? existing.internalReviewerNotes,
      rejectionReason: params.nextStatus === 'REJECTED' ? publicText : existing.rejectionReason,
      duplicateOf: params.nextStatus === 'DUPLICATE' ? params.duplicateOf?.trim() : existing.duplicateOf,
      reviews: [...(existing.reviews ?? []), reviewRecord],
      history: [...existing.history, ...newHistoryEntries],
      verifiedAt: params.nextStatus === 'VERIFIED' ? nowIso : existing.verifiedAt,
      rejectedAt: params.nextStatus === 'REJECTED' ? nowIso : existing.rejectedAt,
      updatedAt: nowIso,
    };

    if (!this.upsertRawReport(updated)) {
      return {
        ok: false,
        error: { code: 'STORAGE_ERROR', message: 'Could not save review decision locally.' },
      };
    }

    const ownerKey = existing.ownerPersonaKey ?? 'member';
    const statusLabel = getReportStatusDisplay(params.nextStatus).label;
    await this.emitReportNotification({
      eventKey: `report:${existing.id}:review:${params.nextStatus}:${nowIso}`,
      recipientPersonaKey: ownerKey,
      reportId: existing.id,
      title: `Report ${statusLabel.toLowerCase()}: ${existing.title}`,
      summary:
        publicText ||
        `Reviewer ${params.viewer.displayName} updated status to ${statusLabel}.`,
      link: `/app/reports/${existing.id}`,
      settings: params.settings,
    });

    return { ok: true, data: projectReportForViewer(updated, params.viewer) };
  }

  /* ========================================================================
     In-App Notifications API
     ======================================================================== */

  listNotificationsForViewer(viewer: ReportViewerContext): Array<NotificationRecord & { isRead: boolean }> {
    if (!viewer.isAuthenticated) return [];
    const all = this.readStoredNotifications();
    const reviewer = isReviewerOrAdmin(viewer.roles);
    return all
      .filter((n) => {
        if (!n.recipientPersonaKey) return true;
        if (n.recipientPersonaKey === viewer.personaKey) return true;
        if (reviewer && n.recipientPersonaKey === 'reviewer') return true;
        return false;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map((n) => ({
        ...n,
        isRead: Boolean(n.readAt),
      }));
  }

  markNotificationRead(notificationId: string): void {
    const all = this.readStoredNotifications();
    const nowIso = new Date().toISOString();
    const next = all.map((n) =>
      n.id === notificationId && !n.readAt ? { ...n, readAt: nowIso } : n,
    );
    this.writeStoredNotifications(next);
  }

  markAllNotificationsRead(viewer: ReportViewerContext): void {
    const visibleIds = new Set(this.listNotificationsForViewer(viewer).map((n) => n.id));
    const all = this.readStoredNotifications();
    const nowIso = new Date().toISOString();
    const next = all.map((n) =>
      visibleIds.has(n.id) && !n.readAt ? { ...n, readAt: nowIso } : n,
    );
    this.writeStoredNotifications(next);
  }

  async clearAllLocalDemoData(): Promise<void> {
    this.kv.removeItem(PHASE7_REPORTS_STORAGE_KEY);
    this.kv.removeItem(PHASE7_NOTIFICATIONS_STORAGE_KEY);
    this.kv.removeItem(LEGACY_USER_REPORTS_COUNT_KEY);
    await this.evidenceStorage.clearAll();
    this.emitChange();
  }
}

export const defaultReportService = new ReportService();

export function createTestReportService(): ReportService {
  return new ReportService({
    kv: new MemoryKeyValueStore(),
    evidenceStorage: new MemoryEvidenceStorageAdapter(),
    emailProvider: new UnconfiguredEmailNotificationProvider(),
  });
}
