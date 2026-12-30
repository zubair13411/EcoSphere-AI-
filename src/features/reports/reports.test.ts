import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSettings } from '../../app/auth/authLogic';
import { DEFAULT_REVIEWER_CHECKLIST } from './reportCatalog';
import {
  MAX_EVIDENCE_FILE_BYTES,
  computeSha256Hex,
  detectMagicBytesKind,
  extractSanitizedFileName,
  generateSafeStorageFileName,
  stripJpegMetadataSegments,
  stripPngMetadataChunks,
  validateEvidenceCandidate,
} from './evidenceSecurity';
import {
  DEFAULT_REPORT_EXPLORER_QUERY,
  type ReportDraftInput,
  type ReportViewerContext,
  authorizeReportAction,
  canTransitionReportStatus,
  detectPotentialDuplicates,
  filterAndSortReports,
  paginateReports,
  projectReportForViewer,
  validateFullReportForSubmission,
} from './reportLifecycle';
import {
  BrowserLocalKeyValueStore,
  MemoryKeyValueStore,
  ReportService,
  createTestReportService,
} from './reportService';
import {
  IndexedDbEvidenceStorageAdapter,
  MemoryEvidenceStorageAdapter,
} from './evidenceStorage';
import { UnconfiguredEmailNotificationProvider } from './reportProviders';

const MEMBER_VIEWER: ReportViewerContext = {
  isAuthenticated: true,
  personaKey: 'member',
  roles: ['member'],
  displayName: 'DEMO Community Member',
};

const RESEARCHER_VIEWER: ReportViewerContext = {
  isAuthenticated: true,
  personaKey: 'researcher',
  roles: ['researcher'],
  displayName: 'DEMO Researcher',
};

const REVIEWER_VIEWER: ReportViewerContext = {
  isAuthenticated: true,
  personaKey: 'reviewer',
  roles: ['reviewer'],
  displayName: 'DEMO Data Reviewer',
};

function createSampleDraftInput(overrides?: Partial<ReportDraftInput>): ReportDraftInput {
  return {
    category: 'water',
    subcategory: 'Foam or sheen',
    title: 'White surface foam along culvert',
    description: 'Observed persistent foam and mild detergent odor downstream of culvert after overnight runoff.',
    observationDate: '2026-12-10',
    approximateTime: '08:30',
    frequency: 'ONGOING',
    observedImpact: 'Visible film along 20m bank',
    contextNotes: 'Light drizzle prior to inspection',
    areaCode: 'demo-area-1',
    locationLabel: 'DEMO Area 1 — Sample Creek Basin',
    locationMethod: 'map_pick',
    lat: 51.45912,
    lng: -0.93587,
    publicLocationPrecision: 'approximate_500m',
    measurements: [
      {
        id: 'm1',
        parameter: 'pH (strip)',
        value: 7.4,
        unit: 'pH',
        isUnknown: false,
        source: 'manual_entry',
      },
      {
        id: 'm2',
        parameter: 'Conductivity',
        value: null,
        unit: 'µS/cm',
        isUnknown: true,
        source: 'manual_entry',
      },
    ],
    ...overrides,
  };
}

function makeSyntheticJpegWithExif(): Uint8Array {
  // SOI (FF D8) + APP1 EXIF segment (FF E1 len "Exif\0\0GPS!") + SOF0 (FF C0 00 04 08 01) + SOS (FF DA 00 04 11 22) + EOI (FF D9)
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xe1, 0x00, 0x0c, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x47, 0x50, 0x53, 0x21,
    0xff, 0xc0, 0x00, 0x04, 0x08, 0x01,
    0xff, 0xda, 0x00, 0x04, 0x11, 0x22,
    0xff, 0xd9,
  ]);
}

function makeSyntheticPngWithMetadata(): Uint8Array {
  const header = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const makeChunk = (type: string, data: number[]) => {
    const len = data.length;
    return [
      (len >>> 24) & 0xff,
      (len >>> 16) & 0xff,
      (len >>> 8) & 0xff,
      len & 0xff,
      type.charCodeAt(0),
      type.charCodeAt(1),
      type.charCodeAt(2),
      type.charCodeAt(3),
      ...data,
      0x00, 0x00, 0x00, 0x00, // dummy CRC
    ];
  };
  return new Uint8Array([
    ...header,
    ...makeChunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]),
    ...makeChunk('eXIf', [0x47, 0x50, 0x53]),
    ...makeChunk('tEXt', [0x43, 0x61, 0x6d, 0x65, 0x72, 0x61]),
    ...makeChunk('IDAT', [0x78, 0x9c, 0x63]),
    ...makeChunk('IEND', []),
  ]);
}

describe('Evidence security, magic bytes, SHA-256 & EXIF stripping', () => {
  it('accepts valid JPEG, PNG, WebP, and PDF binary signatures and rejects spoofed or dangerous files', () => {
    const validJpg = makeSyntheticJpegWithExif();
    const validPng = makeSyntheticPngWithMetadata();
    const validWebp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
    const validPdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj');

    assert.equal(detectMagicBytesKind(validJpg), 'jpeg');
    assert.equal(detectMagicBytesKind(validPng), 'png');
    assert.equal(detectMagicBytesKind(validWebp), 'webp');
    assert.equal(detectMagicBytesKind(validPdf), 'pdf');

    // Executable MZ header spoofed as photo.jpg
    const fakeExe = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    assert.equal(detectMagicBytesKind(fakeExe), null);
    const exeCheck = validateEvidenceCandidate({
      fileName: 'creek.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: fakeExe.length,
      bytes: fakeExe,
    });
    assert.equal(exeCheck.valid, false);

    // SVG / XSS payload rejected
    const svgBytes = new TextEncoder().encode('<svg onload="alert(1)"></svg>');
    const svgCheck = validateEvidenceCandidate({
      fileName: 'diagram.svg',
      mimeType: 'image/svg+xml',
      sizeBytes: svgBytes.length,
      bytes: svgBytes,
    });
    assert.equal(svgCheck.valid, false);

    // HTML spoofed with .png extension rejected
    const htmlSpoof = new TextEncoder().encode('<!DOCTYPE html><html><script>alert(1)</script></html>');
    const htmlCheck = validateEvidenceCandidate({
      fileName: 'evidence.png',
      mimeType: 'image/png',
      sizeBytes: htmlSpoof.length,
      bytes: htmlSpoof,
    });
    assert.equal(htmlCheck.valid, false);

    // Empty and oversized files rejected
    assert.equal(
      validateEvidenceCandidate({
        fileName: 'empty.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 0,
        bytes: new Uint8Array(0),
      }).valid,
      false,
    );
    assert.equal(
      validateEvidenceCandidate({
        fileName: 'huge.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: MAX_EVIDENCE_FILE_BYTES + 1,
        bytes: validJpg,
      }).valid,
      false,
    );
  });

  it('sanitizes traversal filenames and enforces deterministic storage names', () => {
    assert.equal(extractSanitizedFileName('../../etc/passwd<script>.jpg'), 'passwdscript.jpg');
    assert.equal(generateSafeStorageFileName('EV-123/../../bad', 'png'), 'ev_EV-123bad.png');
  });

  it('computes deterministic SHA-256 checksums and strips JPEG EXIF & PNG metadata chunks', async () => {
    const jpgWithExif = makeSyntheticJpegWithExif();
    const h1 = await computeSha256Hex(jpgWithExif);
    const h2 = await computeSha256Hex(jpgWithExif);
    assert.equal(h1, h2);
    assert.equal(h1.length, 64);

    const strippedJpg = stripJpegMetadataSegments(jpgWithExif);
    assert.equal(strippedJpg.strippedSegments, 1);
    assert.equal(new TextDecoder().decode(strippedJpg.bytes).includes('GPS!'), false);

    const pngWithMeta = makeSyntheticPngWithMetadata();
    const strippedPng = stripPngMetadataChunks(pngWithMeta);
    assert.equal(strippedPng.strippedChunks, 2); // eXIf + tEXt removed
    assert.equal(new TextDecoder().decode(strippedPng.bytes).includes('Camera'), false);
    assert.equal(new TextDecoder().decode(strippedPng.bytes).includes('IHDR'), true);
    assert.equal(new TextDecoder().decode(strippedPng.bytes).includes('IEND'), true);
  });
});

describe('Draft autosave, reload persistence, evidence access & submission', () => {
  it('persists drafts across simulated reload, isolates other viewers, and supports discard cleanup', async () => {
    const sharedKv = new MemoryKeyValueStore();
    const sharedBlobs = new MemoryEvidenceStorageAdapter();
    const serviceBeforeReload = new ReportService({
      kv: sharedKv,
      evidenceStorage: sharedBlobs,
      emailProvider: new UnconfiguredEmailNotificationProvider(),
    });

    const pngBytes = makeSyntheticPngWithMetadata();
    const evRes = await serviceBeforeReload.attachValidatedEvidenceFile({
      fileName: 'culvert.png',
      mimeType: 'image/png',
      bytes: pngBytes,
      existingEvidence: [],
      viewer: MEMBER_VIEWER,
    });
    assert.equal(evRes.ok, true);
    if (!evRes.ok) return;
    assert.equal(evRes.data.exifStripped, true);

    const draftRes = serviceBeforeReload.saveDraft({
      input: createSampleDraftInput(),
      evidence: [evRes.data],
      viewer: MEMBER_VIEWER,
      isAutosave: true,
    });
    assert.equal(draftRes.ok, true);
    if (!draftRes.ok) return;

    // Simulate reload with fresh ReportService backed by shared kv & IndexedDB mock
    const serviceAfterReload = new ReportService({
      kv: sharedKv,
      evidenceStorage: sharedBlobs,
      emailProvider: new UnconfiguredEmailNotificationProvider(),
    });
    const reloaded = serviceAfterReload.getReportById(draftRes.data.id, MEMBER_VIEWER);
    assert.equal(reloaded.ok, true);
    if (!reloaded.ok) return;
    assert.equal(reloaded.data.status, 'DRAFT');
    assert.equal(reloaded.data.evidence.length, 1);

    // Other users cannot view unpublished drafts or unstripped original evidence
    const nonOwnerView = serviceAfterReload.getReportById(draftRes.data.id, RESEARCHER_VIEWER);
    assert.equal(nonOwnerView.ok, false);
    const nonOwnerBlob = await serviceAfterReload.readAuthorizedEvidenceBlob({
      reportId: draftRes.data.id,
      evidenceId: evRes.data.id,
      variant: 'original',
      viewer: RESEARCHER_VIEWER,
    });
    assert.equal(nonOwnerBlob.ok, false);

    // Discard removes draft and evidence blobs
    const discard = await serviceAfterReload.discardDraft(draftRes.data.id, MEMBER_VIEWER);
    assert.equal(discard.ok, true);
    assert.equal(serviceAfterReload.getReportById(draftRes.data.id, MEMBER_VIEWER).ok, false);
    assert.equal(await sharedBlobs.getBlob(evRes.data.originalBlobKey!), null);
  });

  it('validates submission inputs cleanly and prevents duplicate submission transitions', async () => {
    const invalidIssues = validateFullReportForSubmission(
      createSampleDraftInput({ title: 'abc', description: 'too short' }),
    );
    assert.equal(invalidIssues.length >= 2, true);

    const svc = createTestReportService();
    const draft = svc.saveDraft({
      input: createSampleDraftInput(),
      evidence: [],
      viewer: MEMBER_VIEWER,
    });
    assert.equal(draft.ok, true);
    if (!draft.ok) return;

    const firstSubmit = await svc.submitReport({
      input: createSampleDraftInput({ id: draft.data.id }),
      evidence: [],
      viewer: MEMBER_VIEWER,
      settings: createDefaultSettings(),
    });
    assert.equal(firstSubmit.ok, true);
    if (!firstSubmit.ok) return;
    assert.equal(firstSubmit.data.status, 'SUBMITTED');
    assert.equal(firstSubmit.data.measurements?.[1].value, null);
    assert.equal(firstSubmit.data.measurements?.[1].isUnknown, true);

    // Submitting same report again fails with INVALID_TRANSITION
    const secondSubmit = await svc.submitReport({
      input: createSampleDraftInput({ id: draft.data.id }),
      evidence: [],
      viewer: MEMBER_VIEWER,
    });
    assert.equal(secondSubmit.ok, false);
    if (!secondSubmit.ok) {
      assert.equal(secondSubmit.error.code, 'INVALID_TRANSITION');
    }
  });
});

describe('Lifecycle state machine, separation of duties, privacy redaction & audit history', () => {
  it('enforces valid lifecycle transitions and rejects invalid jumps', () => {
    assert.equal(canTransitionReportStatus('DRAFT', 'SUBMITTED'), true);
    assert.equal(canTransitionReportStatus('DRAFT', 'VERIFIED'), false);
    assert.equal(canTransitionReportStatus('SUBMITTED', 'UNDER_REVIEW'), true);
    assert.equal(canTransitionReportStatus('VERIFIED', 'DRAFT'), false);
    assert.equal(canTransitionReportStatus('ADDITIONAL_INFORMATION_REQUESTED', 'RESUBMITTED'), true);
  });

  it('supports Needs Info -> Resubmit -> Verify, blocks self-review, and strips internal notes & exact coords from public viewers', async () => {
    const svc = createTestReportService();
    const jpgBytes = makeSyntheticJpegWithExif();
    const ev = await svc.attachValidatedEvidenceFile({
      fileName: 'creek.jpg',
      mimeType: 'image/jpeg',
      bytes: jpgBytes,
      existingEvidence: [],
      viewer: MEMBER_VIEWER,
    });
    assert.equal(ev.ok, true);
    if (!ev.ok) return;

    const sub = await svc.submitReport({
      input: createSampleDraftInput(),
      evidence: [ev.data],
      viewer: MEMBER_VIEWER,
      settings: createDefaultSettings(),
    });
    assert.equal(sub.ok, true);
    if (!sub.ok) return;
    const reportId = sub.data.id;

    // Normal member cannot review reports
    const memberReviewAttempt = await svc.applyReviewDecision({
      reportId,
      nextStatus: 'VERIFIED',
      publicFeedback: 'Looks good',
      checklist: DEFAULT_REVIEWER_CHECKLIST,
      viewer: MEMBER_VIEWER,
    });
    assert.equal(memberReviewAttempt.ok, false);

    // Reviewer cannot verify a report authored by themselves (separation of duties)
    const reviewerSelfReport = await svc.submitReport({
      input: createSampleDraftInput({ title: 'Reviewer authored field observation' }),
      evidence: [],
      viewer: REVIEWER_VIEWER,
    });
    assert.equal(reviewerSelfReport.ok, true);
    if (!reviewerSelfReport.ok) return;
    const selfVerifyAttempt = await svc.applyReviewDecision({
      reportId: reviewerSelfReport.data.id,
      nextStatus: 'VERIFIED',
      publicFeedback: 'Approving own report',
      checklist: DEFAULT_REVIEWER_CHECKLIST,
      viewer: REVIEWER_VIEWER,
    });
    assert.equal(selfVerifyAttempt.ok, false);
    if (!selfVerifyAttempt.ok) {
      assert.equal(selfVerifyAttempt.error.code, 'FORBIDDEN');
    }

    // Reviewer requests additional information with internal notes
    const reqInfo = await svc.applyReviewDecision({
      reportId,
      nextStatus: 'ADDITIONAL_INFORMATION_REQUESTED',
      publicFeedback: 'Please upload downstream culvert photo with scale.',
      internalNotes: 'CONFIDENTIAL_TRIAGE_NOTE_DO_NOT_LEAK',
      checklist: DEFAULT_REVIEWER_CHECKLIST.map((c) => ({ ...c, checked: true })),
      viewer: REVIEWER_VIEWER,
    });
    assert.equal(reqInfo.ok, true);

    // Rejection requires >= 10 char explanation
    const shortReject = await svc.applyReviewDecision({
      reportId,
      nextStatus: 'REJECTED',
      publicFeedback: 'No',
      checklist: DEFAULT_REVIEWER_CHECKLIST,
      viewer: REVIEWER_VIEWER,
    });
    assert.equal(shortReject.ok, false);

    // Contributor resubmits
    const resub = await svc.resubmitReport({
      reportId,
      input: createSampleDraftInput({
        description: 'Updated with clear downstream view showing foam boundary receding.',
      }),
      evidence: [ev.data],
      contributorResponseNote: 'Added clear downstream details per reviewer request.',
      viewer: MEMBER_VIEWER,
    });
    assert.equal(resub.ok, true);
    if (!resub.ok) return;
    assert.equal(resub.data.status, 'RESUBMITTED');

    // Reviewer verifies report
    const verified = await svc.applyReviewDecision({
      reportId,
      nextStatus: 'VERIFIED',
      publicFeedback: 'Evidence matches watershed zone; community-verified.',
      internalNotes: 'INTERNAL_AUDIT_NOTE',
      checklist: DEFAULT_REVIEWER_CHECKLIST.map((c) => ({ ...c, checked: true })),
      viewer: REVIEWER_VIEWER,
    });
    assert.equal(verified.ok, true);
    if (!verified.ok) return;
    assert.equal(verified.data.status, 'VERIFIED');
    assert.equal(verified.data.reviewState, 'COMMUNITY_VERIFIED');
    assert.equal(verified.data.history.length >= 4, true);

    // Another member/researcher viewing report NEVER sees internalReviewerNotes, internalOnly history, privateCoordinates, or originalBlobKey!
    const researcherRead = svc.getReportById(reportId, RESEARCHER_VIEWER);
    assert.equal(researcherRead.ok, true);
    if (!researcherRead.ok) return;
    assert.equal(researcherRead.data.internalReviewerNotes, undefined);
    assert.equal(researcherRead.data.privateCoordinates, undefined);
    assert.equal(researcherRead.data.evidence[0].originalBlobKey, undefined);
    assert.equal(
      researcherRead.data.history.some((h) => h.internalOnly || h.note?.includes('CONFIDENTIAL')),
      false,
    );
    assert.notEqual(researcherRead.data.location?.lat, 51.45912); // privacy masked
    assert.equal(researcherRead.data.location!.precisionM >= 500, true);
  });

  it('allows owner withdrawal before terminal closure and blocks non-owner withdrawal', async () => {
    const svc = createTestReportService();
    const sub = await svc.submitReport({
      input: createSampleDraftInput(),
      evidence: [],
      viewer: MEMBER_VIEWER,
    });
    assert.equal(sub.ok, true);
    if (!sub.ok) return;

    const otherWithdraw = await svc.withdrawReport({
      reportId: sub.data.id,
      reason: 'Unauthorized withdraw attempt',
      viewer: RESEARCHER_VIEWER,
    });
    assert.equal(otherWithdraw.ok, false);

    const ownerWithdraw = await svc.withdrawReport({
      reportId: sub.data.id,
      reason: 'Duplicate reported earlier',
      viewer: MEMBER_VIEWER,
    });
    assert.equal(ownerWithdraw.ok, true);
    if (ownerWithdraw.ok) {
      assert.equal(ownerWithdraw.data.status, 'WITHDRAWN');
    }
  });
});

describe('Duplicate matching, explorer filtering, pagination & notifications', () => {
  it('flags non-binding potential duplicate candidates by area, category, timing & checksum', async () => {
    const svc = createTestReportService();
    const png = makeSyntheticPngWithMetadata();
    const ev = await svc.attachValidatedEvidenceFile({
      fileName: 'creek.png',
      mimeType: 'image/png',
      bytes: png,
      existingEvidence: [],
      viewer: MEMBER_VIEWER,
    });
    assert.equal(ev.ok, true);
    if (!ev.ok) return;

    const first = await svc.submitReport({
      input: createSampleDraftInput(),
      evidence: [ev.data],
      viewer: MEMBER_VIEWER,
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;

    const dupCandidates = detectPotentialDuplicates(
      {
        category: 'water',
        title: 'White surface foam along creek culvert',
        description: 'Persistent detergent foam along sample creek culvert after rain.',
        observedAt: '2026-12-10T10:00:00Z',
        location: { lat: 51.459, lng: -0.935, precisionM: 500, label: 'Demo 1', areaCode: 'demo-area-1' },
        evidenceHashes: [ev.data.sha256!],
      },
      [first.data],
    );
    assert.equal(dupCandidates.length >= 1, true);
    assert.equal(dupCandidates[0].candidateReportId, first.data.id);
    assert.equal(dupCandidates[0].reasons.some((r) => r.includes('SHA-256')), true);
  });

  it('supports explorer search, filters, sorting, pagination & deduplicated notifications respecting user preferences', async () => {
    const svc = createTestReportService();
    const settings = createDefaultSettings();
    const sub1 = await svc.submitReport({
      input: createSampleDraftInput({ category: 'noise', subcategory: 'Construction / generator', title: 'Alpha generator noise overnight' }),
      evidence: [],
      viewer: MEMBER_VIEWER,
      settings,
    });
    const sub2 = await svc.submitReport({
      input: createSampleDraftInput({ category: 'biodiversity', subcategory: 'Dead fish or wildlife', title: 'Zeta riverbank fish mortality check' }),
      evidence: [],
      viewer: MEMBER_VIEWER,
      settings: {
        ...settings,
        notifications: {
          ...settings.notifications,
          reportStatus: { inApp: false, email: false },
        },
      },
    });
    assert.equal(sub1.ok && sub2.ok, true);

    const list = svc.listReports(MEMBER_VIEWER, {
      ...DEFAULT_REPORT_EXPLORER_QUERY,
      search: 'Alpha generator',
      category: 'noise',
    });
    assert.equal(list.totalCount, 1);
    assert.equal(list.items[0].title, 'Alpha generator noise overnight');

    const sortedByTitle = filterAndSortReports(
      svc.listReports(MEMBER_VIEWER).items,
      { ...DEFAULT_REPORT_EXPLORER_QUERY, sortBy: 'title_az' },
      MEMBER_VIEWER,
    );
    const paged = paginateReports(sortedByTitle, 1, 2);
    assert.equal(paged.items.length, 2);
    assert.equal(paged.totalPages >= 2, true);

    // Notification emitted only when inApp setting is true; email stays honestly UNAVAILABLE
    const memberNotifs = svc.listNotificationsForViewer(MEMBER_VIEWER);
    assert.equal(memberNotifs.length, 1);
    assert.equal(memberNotifs[0].emailDeliveryStatus, 'NOT_SENT_PREFERENCE_OFF');
    assert.equal(memberNotifs[0].isRead, false);

    svc.markAllNotificationsRead(MEMBER_VIEWER);
    assert.equal(svc.listNotificationsForViewer(MEMBER_VIEWER)[0].isRead, true);

    // projectReportForViewer authorization helper sanity
    const authRes = authorizeReportAction('view_internal_notes', sub1.ok ? sub1.data : projectReportForViewer(list.items[0], MEMBER_VIEWER), MEMBER_VIEWER);
    assert.equal(authRes.allowed, false);
  });
});

describe('Local persistence adapters (BrowserLocalKeyValueStore & IndexedDbEvidenceStorageAdapter)', () => {
  it('BrowserLocalKeyValueStore reads/writes window.localStorage and falls back to memory when storage throws', () => {
    const prevWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const backing = new Map<string, string>();
    let shouldThrow = false;

    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: {
          getItem: (k: string) => {
            if (shouldThrow) throw new Error('SecurityError');
            return backing.get(k) ?? null;
          },
          setItem: (k: string, v: string) => {
            if (shouldThrow) throw new Error('QuotaExceededError');
            backing.set(k, v);
          },
          removeItem: (k: string) => {
            if (shouldThrow) throw new Error('SecurityError');
            backing.delete(k);
          },
        },
      },
    });

    try {
      const kv = new BrowserLocalKeyValueStore();
      kv.setItem('ecosphere_test_key', 'persisted_value');
      assert.equal(backing.get('ecosphere_test_key'), 'persisted_value');
      assert.equal(kv.getItem('ecosphere_test_key'), 'persisted_value');

      // Simulate QuotaExceededError / storage blocked -> falls back to memory without crashing
      shouldThrow = true;
      kv.setItem('ecosphere_fallback_key', 'mem_value');
      assert.equal(kv.getItem('ecosphere_fallback_key'), 'mem_value');
      kv.removeItem('ecosphere_fallback_key');
      assert.equal(kv.getItem('ecosphere_fallback_key'), null);
    } finally {
      if (prevWindow) {
        Object.defineProperty(globalThis, 'window', prevWindow);
      } else {
        delete (globalThis as Record<string, unknown>).window;
      }
    }
  });

  it('IndexedDbEvidenceStorageAdapter persists across fresh adapter instances and handles IDB errors safely', async () => {
    const prevIndexedDb = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
    const idbStore = new Map<string, unknown>();
    let idbClosedCount = 0;
    let idbShouldFailTx = false;

    const makeReq = <T>(runner: () => T) => {
      const req: {
        result?: T;
        error?: Error;
        onsuccess?: () => void;
        onerror?: () => void;
        onupgradeneeded?: () => void;
      } = {};
      queueMicrotask(() => {
        try {
          req.result = runner();
          req.onupgradeneeded?.();
          req.onsuccess?.();
        } catch (err) {
          req.error = err instanceof Error ? err : new Error(String(err));
          req.onerror?.();
        }
      });
      return req;
    };

    const mockIndexedDb = {
      open: () =>
        makeReq(() => ({
          objectStoreNames: { contains: () => true },
          createObjectStore: () => {},
          close: () => {
            idbClosedCount += 1;
          },
          transaction: (_storeName: string, _mode: string) => {
            const tx: {
              oncomplete?: () => void;
              onerror?: () => void;
              error?: Error;
              objectStore: () => {
                put: (val: { key: string }) => void;
                get: (key: string) => ReturnType<typeof makeReq>;
                delete: (key: string) => void;
                clear: () => void;
              };
            } = {
              objectStore: () => ({
                put: (val: { key: string }) => {
                  queueMicrotask(() => {
                    if (idbShouldFailTx) {
                      tx.error = new Error('IDB write quota failure');
                      tx.onerror?.();
                    } else {
                      idbStore.set(val.key, val);
                      tx.oncomplete?.();
                    }
                  });
                },
                get: (key: string) =>
                  makeReq(() => {
                    if (idbShouldFailTx) throw new Error('IDB read failure');
                    return idbStore.get(key) ?? undefined;
                  }),
                delete: (key: string) => {
                  queueMicrotask(() => {
                    idbStore.delete(key);
                    tx.oncomplete?.();
                  });
                },
                clear: () => {
                  queueMicrotask(() => {
                    idbStore.clear();
                    tx.oncomplete?.();
                  });
                },
              }),
            };
            return tx;
          },
        })),
    };

    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: mockIndexedDb,
    });

    try {
      const adapter1 = new IndexedDbEvidenceStorageAdapter();
      const payload = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4]);
      await adapter1.saveBlob({
        key: 'blob_reload_1',
        mimeType: 'image/png',
        bytes: payload,
        createdAt: '2026-12-12T10:00:00Z',
        isPublicDerivative: true,
      });

      // Fresh adapter simulates browser restart (memory fallback empty -> must read from IndexedDB)
      const adapter2 = new IndexedDbEvidenceStorageAdapter();
      const reloaded = await adapter2.getBlob('blob_reload_1');
      assert.ok(reloaded);
      assert.equal(reloaded.mimeType, 'image/png');
      assert.deepEqual(Array.from(reloaded.bytes), Array.from(payload));

      // Storage failure still keeps in-memory tab fallback intact & closes DB handles
      idbShouldFailTx = true;
      await adapter2.saveBlob({
        key: 'blob_mem_fallback',
        mimeType: 'image/jpeg',
        bytes: new Uint8Array([0xff, 0xd8, 0xff]),
        createdAt: '2026-12-12T10:01:00Z',
        isPublicDerivative: false,
      });
      const fallbackRead = await adapter2.getBlob('blob_mem_fallback');
      assert.ok(fallbackRead);
      assert.equal(fallbackRead.mimeType, 'image/jpeg');
      assert.ok(idbClosedCount >= 3);

      idbShouldFailTx = false;
      await adapter2.deleteBlob('blob_reload_1');
      assert.equal(await adapter2.getBlob('blob_reload_1'), null);
      await adapter2.clearAll();
    } finally {
      if (prevIndexedDb) {
        Object.defineProperty(globalThis, 'indexedDB', prevIndexedDb);
      } else {
        delete (globalThis as Record<string, unknown>).indexedDB;
      }
    }
  });
});
