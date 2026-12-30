import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Accordion,
  Alert,
  Badge,
  Button,
  Panel,
  Select,
  Tabs,
  TextField,
  useToast,
} from '../../components/ui';
import type {
  CheckpointRecord,
  EvidenceLedgerRecord,
  LedgerBackupRecord,
  LedgerExportArtifactRecord,
  LedgerSecurityEventRecord,
  OutboxRecord,
  VerificationResult,
} from '../../server/ledger/ledgerTypes';
import { LedgerCheckpointsAndBackupsPanel } from './LedgerCheckpointsAndBackupsPanel';
import { LedgerEventDetailDialog } from './LedgerEventDetailDialog';
import { LedgerExportsPanel } from './LedgerExportsPanel';
import {
  fetchLedgerDashboard,
  fetchLedgerReconciliation,
  fetchLedgerStatus,
  formatVerificationStatusLabel,
  getLedgerEventDetail,
  listLedgerBackups,
  listLedgerCheckpoints,
  listLedgerEvents,
  listLedgerExports,
  listLedgerOutbox,
  listLedgerSecurityEvents,
  listLedgerVerifications,
  mapVerificationBadgeTone,
  truncateHash,
  type LedgerDashboardResponse,
  type LedgerStatusResponse,
  type ReconciliationResponse,
} from './ledgerService';
import { LedgerVerificationPanel } from './LedgerVerificationPanel';

export interface EvidenceLedgerPageProps {
  routeMeta: RouteMeta;
}

const PAGE_SIZE = 20;

const GUIDE_ITEMS = [
  {
    id: 'how-it-works',
    title: 'How Tamper-Evident Hash Chaining Works',
    summary: 'Each event binds its canonicalized JSON payload and the previous event hash via SHA-256.',
    content: (
      <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
        Every eligible environmental record event is normalized using <span className="font-mono">ecosphere-jcs-v1</span> (deterministic UTF-8 key ordering,
        Unicode NFC normalization, zero insignificant whitespace), hashed with SHA-256 to produce <span className="font-mono">payload_hash</span>,
        and linked to <span className="font-mono">previous_hash</span> inside a length-prefixed binary envelope. SQLite triggers forbid ordinary{' '}
        <span className="font-mono">UPDATE</span> and <span className="font-mono">DELETE</span> operations on ledger rows.
      </p>
    ),
  },
  {
    id: 'limitations',
    title: 'Honest Security Boundaries (Tamper-Evident vs. Tamper-Proof)',
    summary: 'Not a decentralized blockchain; external signed checkpoint retention is recommended.',
    content: (
      <ul className="list-disc pl-5 text-sm text-[var(--color-text-secondary)] space-y-1">
        <li>An attacker with unrestricted host, database, and signing-key control can rewrite an entire chain from genesis.</li>
        <li>Checkpoints are signed with Ed25519 only when <span className="font-mono">LEDGER_SIGNING_PRIVATE_KEY_PEM</span> is configured; otherwise they are explicitly labeled <span className="font-mono">UNSIGNED</span>.</li>
        <li>Local database backups inside this server are checksummed but not immutable; export signed checkpoints and verification packages off-host for stronger protection.</li>
        <li>Corrections never overwrite historical rows—they append a new superseding event referencing the original event ID.</li>
      </ul>
    ),
  },
];

export const EvidenceLedgerPage: React.FC<EvidenceLedgerPageProps> = ({ routeMeta }) => {
  const { firebaseUid, isDemoMode, emailVerified, roles } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);
  const isAdmin = roles.includes('admin');
  const canCreateCheckpoint = roles.includes('admin') || roles.includes('reviewer');
  const canReconcile = roles.includes('admin') || roles.includes('reviewer') || roles.includes('researcher');

  const [activeTab, setActiveTab] = useState('overview');
  const [statusInfo, setStatusInfo] = useState<LedgerStatusResponse | null>(null);
  const [dashboard, setDashboard] = useState<LedgerDashboardResponse | null>(null);
  const [reconciliation, setReconciliation] = useState<ReconciliationResponse['reconciliation'] | null>(null);
  const [events, setEvents] = useState<EvidenceLedgerRecord[]>([]);
  const [totalEvents, setTotalEvents] = useState(0);
  const [verifications, setVerifications] = useState<
    Array<Omit<VerificationResult, 'findings'> & { triggeredByUid: string }>
  >([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([]);
  const [signingCfg, setSigningCfg] = useState<{
    configured: boolean;
    algorithm: string | null;
    publicKeyFingerprint: string | null;
  }>({ configured: false, algorithm: null, publicKeyFingerprint: null });
  const [backups, setBackups] = useState<LedgerBackupRecord[]>([]);
  const [outboxItems, setOutboxItems] = useState<OutboxRecord[]>([]);
  const [securityEvents, setSecurityEvents] = useState<LedgerSecurityEventRecord[]>([]);
  const [exportsList, setExportsList] = useState<LedgerExportArtifactRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters & pagination for Event Timeline
  const [sourceTypeFilter, setSourceTypeFilter] = useState('');
  const [eventTypeFilter, setEventTypeFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');
  const [offset, setOffset] = useState(0);

  // Event detail modal
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailEvent, setDetailEvent] = useState<EvidenceLedgerRecord | null>(null);
  const [detailVerification, setDetailVerification] = useState<VerificationResult | null>(null);
  const [detailRelated, setDetailRelated] = useState<
    Array<{ id: string; sequenceNumber: number; eventType: string; recordedAt: string; currentHash: string }>
  >([]);
  const [detailSourceExists, setDetailSourceExists] = useState(true);

  const loadEvents = useCallback(async () => {
    if (!isVerifiedCloud) return;
    const res = await listLedgerEvents({
      sourceType: sourceTypeFilter || undefined,
      eventType: eventTypeFilter || undefined,
      search: searchQuery.trim() || undefined,
      fromIso: fromDate ? `${fromDate}T00:00:00.000Z` : undefined,
      toIso: toDate ? `${toDate}T23:59:59.999Z` : undefined,
      order: sortOrder,
      limit: PAGE_SIZE,
      offset,
    });
    if (res.ok && res.data) {
      setEvents(res.data.events);
      setTotalEvents(res.data.pagination.total);
    }
  }, [isVerifiedCloud, sourceTypeFilter, eventTypeFilter, searchQuery, fromDate, toDate, sortOrder, offset]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const st = await fetchLedgerStatus();
      if (st.ok && st.data) {
        setStatusInfo(st.data);
        setSigningCfg({
          configured: st.data.checkpointSigning.configured,
          algorithm: st.data.checkpointSigning.algorithm,
          publicKeyFingerprint: st.data.checkpointSigning.publicKeyFingerprint,
        });
      }
      if (isVerifiedCloud) {
        const [dRes, vRes, cpRes, expRes] = await Promise.all([
          fetchLedgerDashboard(),
          listLedgerVerifications(20),
          listLedgerCheckpoints(),
          listLedgerExports(),
        ]);
        if (dRes.ok && dRes.data) setDashboard(dRes.data);
        if (vRes.ok && vRes.data) setVerifications(vRes.data.verifications);
        if (cpRes.ok && cpRes.data) {
          setCheckpoints(cpRes.data.checkpoints);
          setSigningCfg({
            configured: cpRes.data.signingConfigured,
            algorithm: cpRes.data.signingAlgorithm,
            publicKeyFingerprint: cpRes.data.publicKeyFingerprint,
          });
        }
        if (expRes.ok && expRes.data) setExportsList(expRes.data.exports);

        if (canReconcile) {
          const recRes = await fetchLedgerReconciliation();
          if (recRes.ok && recRes.data) setReconciliation(recRes.data.reconciliation);
        }
        if (isAdmin) {
          const [bRes, oRes, sRes] = await Promise.all([
            listLedgerBackups(),
            listLedgerOutbox(),
            listLedgerSecurityEvents(),
          ]);
          if (bRes.ok && bRes.data) setBackups(bRes.data.backups);
          if (oRes.ok && oRes.data) setOutboxItems(oRes.data.items);
          if (sRes.ok && sRes.data) setSecurityEvents(sRes.data.events);
        }
        await loadEvents();
      }
    } catch {
      pushToast({ tone: 'error', message: 'Unable to load evidence ledger data.' });
    } finally {
      setLoading(false);
    }
  }, [isVerifiedCloud, canReconcile, isAdmin, loadEvents, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (isVerifiedCloud) {
      void loadEvents();
    }
  }, [isVerifiedCloud, loadEvents]);

  const openEventDetail = async (id: string) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const res = await getLedgerEventDetail(id);
      if (res.ok && res.data) {
        setDetailEvent(res.data.event);
        setDetailVerification(res.data.verification);
        setDetailRelated(res.data.relatedEvents);
        setDetailSourceExists(res.data.sourceExists);
      } else {
        pushToast({ tone: 'error', message: res.error?.message || 'Failed to load event detail.' });
        setDetailOpen(false);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const overallStatus =
    dashboard?.latestVerification?.status ?? statusInfo?.summary.lastVerificationStatus ?? 'UNVERIFIED';
  const totalCount = dashboard?.counts.totalEvents ?? statusInfo?.summary.totalEvents ?? 0;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {/* Top bar — note: AppShell renders the single page <h1> */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <Badge
              text={`Chain: ${formatVerificationStatusLabel(overallStatus)}`}
              tone={mapVerificationBadgeTone(overallStatus)}
              size="md"
              icon={
                overallStatus === 'VERIFIED' ? (
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                ) : overallStatus === 'TAMPER_DETECTED' ? (
                  <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                ) : undefined
              }
            />
            <Badge
              text={signingCfg.configured ? `Signed (${signingCfg.algorithm})` : 'UNSIGNED CHECKPOINTS'}
              tone={signingCfg.configured ? 'success' : 'warning'}
              size="md"
            />
            <span className="font-mono text-xs text-[var(--color-text-muted)]">
              {statusInfo ? `${statusInfo.hashAlgorithm} • ${statusInfo.canonicalizationVersion}` : 'SHA-256'}
            </span>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadAll()}
            isLoading={loading}
            leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          >
            Refresh
          </Button>
        </div>

        {!isVerifiedCloud && (
          <Alert
            tone="info"
            title="Signed-in verified account required for full ledger operations"
            message="You are viewing public cryptographic readiness metadata only. Sign in with a verified Firebase account to inspect events, run verification, create checkpoints, or export portable evidence packages."
          />
        )}

        {overallStatus === 'TAMPER_DETECTED' && (
          <Alert
            tone="error"
            title="TAMPER DETECTED — Integrity verification failed"
            message={
              dashboard?.latestVerification?.summaryMessage ||
              'One or more ledger records failed cryptographic verification. Open the Verification tab immediately to inspect the earliest invalid sequence.'
            }
          />
        )}

        <Tabs
          activeId={activeTab}
          onChange={setActiveTab}
          ariaLabel="Evidence ledger sections"
          items={[
            { id: 'overview', label: 'Overview' },
            { id: 'timeline', label: 'Event Timeline', count: totalCount },
            { id: 'verification', label: 'Verification' },
            { id: 'checkpoints', label: 'Checkpoints & Backups', count: checkpoints.length },
            { id: 'exports', label: 'Exports & Verifier' },
          ]}
        />

        {activeTab === 'overview' && (
          <div className="space-y-6">
            {/* Live KPI grid */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
              {[
                { label: 'Total Ledger Events', value: dashboard?.counts.totalEvents ?? statusInfo?.summary.totalEvents ?? 0 },
                { label: 'Citizen Report Events', value: dashboard?.counts.citizenReportEvents ?? 0 },
                { label: 'Measurement Events', value: dashboard?.counts.measurementEvents ?? 0 },
                { label: 'Verification Events', value: dashboard?.counts.verificationEvents ?? 0 },
                { label: 'Intervention Events', value: dashboard?.counts.interventionEvents ?? 0 },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-elevated)] border border-[var(--color-border-subtle)]"
                >
                  <div className="text-xs text-[var(--color-text-muted)] uppercase tracking-wide">{kpi.label}</div>
                  <div className="text-2xl font-serif font-semibold text-[var(--color-text-primary)] mt-1 tabular-nums-lining">
                    {kpi.value}
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Panel
                title="Chain Head & Verification Status"
                provenanceSummary="Current append-only SQLite ledger tip and latest verification metadata."
              >
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Overall status</dt>
                    <dd>
                      <Badge
                        text={formatVerificationStatusLabel(overallStatus)}
                        tone={mapVerificationBadgeTone(overallStatus)}
                        size="sm"
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Latest sequence</dt>
                    <dd className="font-mono text-xs">
                      #{dashboard?.latestEvent?.sequenceNumber ?? statusInfo?.summary.latestSequenceNumber ?? 0}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Latest event hash</dt>
                    <dd className="font-mono text-xs">{truncateHash(dashboard?.latestEvent?.currentHash)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Latest checkpoint</dt>
                    <dd className="font-mono text-xs">
                      {dashboard?.latestCheckpoint
                        ? `${dashboard.latestCheckpoint.id} (${dashboard.latestCheckpoint.signatureStatus})`
                        : statusInfo?.summary.latestCheckpointId || 'None'}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--color-text-muted)]">Last verified</dt>
                    <dd className="font-mono text-xs">
                      {(dashboard?.latestVerification?.verifiedAt ?? statusInfo?.summary.lastVerifiedAt)?.slice(0, 19).replace('T', ' ') || 'Never'}
                    </dd>
                  </div>
                </dl>
              </Panel>

              <Panel
                title="Cryptographic Specification"
                provenanceSummary="Versioned determinism and hash-chain contract verified identically by Node.js and Python."
              >
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Ledger ID</dt>
                    <dd className="font-mono text-xs">{statusInfo?.ledgerId || 'ecosphere-primary-evidence-ledger'}</dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Schema version</dt>
                    <dd className="font-mono text-xs">{statusInfo?.schemaVersion || '1.0.0'}</dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Canonicalization</dt>
                    <dd className="font-mono text-xs">{statusInfo?.canonicalizationVersion || 'ecosphere-jcs-v1'}</dd>
                  </div>
                  <div className="flex justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-2">
                    <dt className="text-[var(--color-text-muted)]">Hash chain spec</dt>
                    <dd className="font-mono text-xs">{statusInfo?.hashChainVersion || 'ecosphere-ledger-chain-v1'}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[var(--color-text-muted)]">Genesis previous hash</dt>
                    <dd className="font-mono text-xs">{truncateHash(statusInfo?.genesisPreviousHash || '0'.repeat(64))}</dd>
                  </div>
                </dl>
              </Panel>
            </div>

            {reconciliation && (
              <Panel
                title="Canonical Source Reconciliation"
                provenanceSummary="Compares canonical EcoSphere tables against committed evidence ledger entries."
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                  {[
                    { label: 'Citizen Reports', data: reconciliation.reports, link: '/app/reports' },
                    { label: 'Verification Reviews', data: reconciliation.verificationReviews, link: '/app/verification' },
                    { label: 'Scientific Measurements', data: reconciliation.scientificMeasurements, link: '/app/science/measurements' },
                    { label: 'BACI Interventions', data: reconciliation.interventions, link: '/app/impact/baci' },
                  ].map((item) => {
                    const missing = item.data.missingIds.length;
                    return (
                      <div key={item.label} className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
                        <div className="flex items-center justify-between gap-2">
                          <Link to={item.link} className="font-medium hover:underline">
                            {item.label}
                          </Link>
                          <Badge
                            text={missing === 0 ? 'SYNCED' : `${missing} MISSING`}
                            tone={missing === 0 ? 'success' : 'warning'}
                            size="sm"
                          />
                        </div>
                        <div className="text-xs font-mono text-[var(--color-text-secondary)] mt-1.5">
                          {item.data.ledgeredCount} / {item.data.totalCanonical} ledgered
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Panel>
            )}

            <Accordion items={GUIDE_ITEMS} />
          </div>
        )}

        {activeTab === 'timeline' && (
          <div className="space-y-4">
            <Panel title="Evidence Source Explorer" provenanceSummary="Filter and inspect append-only environmental evidence events across EcoSphere AI.">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
                <Select
                  label="Source type"
                  value={sourceTypeFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setSourceTypeFilter(e.target.value);
                  }}
                  options={[
                    { value: '', label: 'All sources' },
                    { value: 'citizen_report', label: 'Citizen Reports' },
                    { value: 'scientific_measurement', label: 'Scientific Measurements' },
                    { value: 'verification_decision', label: 'Verification Decisions' },
                    { value: 'intervention', label: 'Interventions' },
                    { value: 'hydrology_analysis', label: 'Hydrology' },
                    { value: 'satellite_analysis', label: 'Satellite' },
                    { value: 'soil_sample', label: 'Soil Samples' },
                    { value: 'sensor_device', label: 'IoT Sensor Devices' },
                    { value: 'comparison_dataset', label: 'Comparison Datasets' },
                    { value: 'evidence_ledger_correction', label: 'Corrections' },
                  ]}
                />
                <Select
                  label="Event type"
                  value={eventTypeFilter}
                  onChange={(e) => {
                    setOffset(0);
                    setEventTypeFilter(e.target.value);
                  }}
                  options={[
                    { value: '', label: 'All event types' },
                    ...(statusInfo?.supportedEventTypes ?? []).map((t) => ({ value: t, label: t })),
                  ]}
                />
                <TextField
                  label="Search ID / hash"
                  placeholder="evl-... / rep-..."
                  value={searchQuery}
                  onChange={(e) => {
                    setOffset(0);
                    setSearchQuery(e.target.value);
                  }}
                />
                <TextField
                  label="From date"
                  type="date"
                  value={fromDate}
                  onChange={(e) => {
                    setOffset(0);
                    setFromDate(e.target.value);
                  }}
                />
                <TextField
                  label="To date"
                  type="date"
                  value={toDate}
                  onChange={(e) => {
                    setOffset(0);
                    setToDate(e.target.value);
                  }}
                />
                <Select
                  label="Sequence order"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value as 'asc' | 'desc')}
                  options={[
                    { value: 'desc', label: 'Newest first' },
                    { value: 'asc', label: 'Oldest (genesis first)' },
                  ]}
                />
              </div>
            </Panel>

            <Panel
              title={`Ledger Event Timeline (${totalEvents})`}
              provenanceSummary="Click any row to inspect its canonical payload, full SHA-256 hashes, source record link, and single-event verification."
            >
              {!isVerifiedCloud ? (
                <p className="text-sm text-[var(--color-text-secondary)]">Sign in with a verified Firebase account to browse ledger events.</p>
              ) : events.length === 0 ? (
                <p className="text-sm text-[var(--color-text-secondary)]">No ledger events match the current filters.</p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                          <th className="py-2 pr-3">Seq</th>
                          <th className="py-2 pr-3">Event Type</th>
                          <th className="py-2 pr-3">Source</th>
                          <th className="py-2 pr-3">Actor Role</th>
                          <th className="py-2 pr-3">Prev → Current Hash</th>
                          <th className="py-2 pr-3">Recorded (UTC)</th>
                          <th className="py-2 text-right">Inspect</th>
                        </tr>
                      </thead>
                      <tbody>
                        {events.map((ev) => (
                          <tr
                            key={ev.id}
                            className="border-b border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)]/60"
                          >
                            <td className="py-2.5 pr-3 font-mono text-xs font-semibold">#{ev.sequenceNumber}</td>
                            <td className="py-2.5 pr-3">
                              <div className="font-mono text-xs">{ev.eventType}</div>
                              <div className="text-[11px] font-mono text-[var(--color-text-muted)]">{truncateHash(ev.id, 10, 4)}</div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="text-xs font-medium">{ev.sourceType}</div>
                              <div className="font-mono text-[11px] text-[var(--color-text-muted)]">{truncateHash(ev.sourceRecordId, 12, 4)}</div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <Badge text={ev.actorRole} tone="neutral" size="sm" />
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--color-text-secondary)]">
                              <div>← {truncateHash(ev.previousHash, 8, 6)}</div>
                              <div className="text-[var(--color-text-primary)]">→ {truncateHash(ev.currentHash, 8, 6)}</div>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-xs text-[var(--color-text-muted)]">
                              {ev.recordedAt.slice(0, 19).replace('T', ' ')}
                            </td>
                            <td className="py-2.5 text-right">
                              <Button variant="tertiary" size="sm" onClick={() => void openEventDetail(ev.id)}>
                                Inspect
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="flex items-center justify-between pt-4 text-xs text-[var(--color-text-secondary)]">
                    <span>
                      Showing {offset + 1}–{Math.min(offset + events.length, totalEvents)} of {totalEvents}
                    </span>
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={offset === 0}
                        onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                        leadingIcon={<ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Previous
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={offset + events.length >= totalEvents}
                        onClick={() => setOffset(offset + PAGE_SIZE)}
                        trailingIcon={<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                </>
              )}
            </Panel>
          </div>
        )}

        {activeTab === 'verification' && (
          <LedgerVerificationPanel
            isVerifiedCloud={isVerifiedCloud}
            history={verifications}
            onVerified={() => void loadAll()}
          />
        )}

        {activeTab === 'checkpoints' && (
          <LedgerCheckpointsAndBackupsPanel
            isVerifiedCloud={isVerifiedCloud}
            canCreateCheckpoint={canCreateCheckpoint}
            isAdmin={isAdmin}
            signingConfigured={signingCfg.configured}
            signingAlgorithm={signingCfg.algorithm}
            publicKeyFingerprint={signingCfg.publicKeyFingerprint}
            checkpoints={checkpoints}
            backups={backups}
            outboxItems={outboxItems}
            securityEvents={securityEvents}
            onRefresh={() => void loadAll()}
          />
        )}

        {activeTab === 'exports' && (
          <LedgerExportsPanel
            isVerifiedCloud={isVerifiedCloud}
            exportsList={exportsList}
            onRefresh={() => void loadAll()}
          />
        )}
      </div>

      <LedgerEventDetailDialog
        isOpen={detailOpen}
        onClose={() => setDetailOpen(false)}
        loading={detailLoading}
        event={detailEvent}
        verification={detailVerification}
        relatedEvents={detailRelated}
        sourceExists={detailSourceExists}
        onSelectEvent={(id) => void openEventDetail(id)}
      />
    </AppShell>
  );
};
