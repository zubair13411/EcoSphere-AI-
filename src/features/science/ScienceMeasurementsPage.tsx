import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpDown,
  FlaskConical,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { hasAnyRole } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Panel,
  Select,
  Tabs,
  TextField,
  useToast,
} from '../../components/ui';
import type {
  MeasurementDuplicateReviewRecord,
  MeasurementQaResult,
  MeasurementUncertaintyRecord,
  ParameterDefinition,
  ReplicateGroupStatistics,
  ScienceCalibrationRecord,
  ScienceExportRecord,
  ScienceInstrumentRecord,
  ScienceMeasurementRecord,
  ValidationHistoryEntry,
  WaterParameterCode,
} from '../../server/science/scienceTypes';
import { ScienceImportExportPanel } from './ScienceImportExportPanel';
import { ScienceInstrumentsPanel } from './ScienceInstrumentsPanel';
import { ScienceMeasurementForm } from './ScienceMeasurementForm';
import { ScienceQaQcLabPanel } from './ScienceQaQcLabPanel';
import {
  fetchScienceStatus,
  fetchScienceSummary,
  getScienceRecordDetail,
  listScienceCalibrations,
  listScienceDuplicates,
  listScienceInstruments,
  listScienceRecords,
  updateScienceParameter,
  type ScienceStatusResponse,
  type ScienceSummaryResponse,
} from './scienceService';

type WorkspaceTabId =
  | 'registry'
  | 'entry'
  | 'qaqc'
  | 'instruments'
  | 'import-export'
  | 'parameters';

function validationTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  if (status === 'VALIDATED' || status === 'PASS') return 'success';
  if (status === 'REJECTED') return 'error';
  if (status === 'REVIEW_REQUIRED' || status === 'PENDING') return 'warning';
  if (status === 'WARNING') return 'info';
  return 'neutral';
}

function watershedLabel(ws?: ScienceMeasurementRecord['watershedAssociation']): string {
  if (!ws || ws.status === 'NONE') return 'No basin match';
  if (ws.status === 'CONFIRMED_INTERSECTION') {
    return `${ws.watershedLabel || ws.watershedId || 'Watershed'} (Polygon)`;
  }
  return `${ws.watershedLabel || 'Watershed AOI'} (Approx bbox)`;
}

export const ScienceMeasurementsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { firebaseUid, isDemoMode, emailVerified, roles } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);
  const canManageInstrumentsOrImports = hasAnyRole(roles, ['researcher', 'admin']);
  const canRevalidateOrResolve = hasAnyRole(roles, ['researcher', 'reviewer', 'admin']);
  const canReviewerDecide = hasAnyRole(roles, ['reviewer', 'admin']);
  const isAdmin = hasAnyRole(roles, ['admin']);

  const [activeTab, setActiveTab] = useState<WorkspaceTabId>('registry');
  const [statusInfo, setStatusInfo] = useState<ScienceStatusResponse | null>(null);
  const [summary, setSummary] = useState<ScienceSummaryResponse | null>(null);
  const [records, setRecords] = useState<ScienceMeasurementRecord[]>([]);
  const [totalRecords, setTotalRecords] = useState(0);
  const [instruments, setInstruments] = useState<ScienceInstrumentRecord[]>([]);
  const [calibrations, setCalibrations] = useState<ScienceCalibrationRecord[]>([]);
  const [duplicates, setDuplicates] = useState<MeasurementDuplicateReviewRecord[]>([]);
  const [selectedDetail, setSelectedDetail] = useState<{
    record: ScienceMeasurementRecord;
    qaResult: MeasurementQaResult | null;
    uncertainty: MeasurementUncertaintyRecord | null;
    history: ValidationHistoryEntry[];
  } | null>(null);

  // Filters & sorting for Registry
  const [filterParam, setFilterParam] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterSite, setFilterSite] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'measured_at' | 'canonical_value' | 'validation_status'>('measured_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Admin parameter editor state
  const [editParamCode, setEditParamCode] = useState<WaterParameterCode>('PH');
  const [editMinValid, setEditMinValid] = useState('0');
  const [editMaxValid, setEditMaxValid] = useState('14');
  const [editWarnMin, setEditWarnMin] = useState('6.5');
  const [editWarnMax, setEditWarnMax] = useState('8.5');
  const [editNotes, setEditNotes] = useState('');
  const [savingParam, setSavingParam] = useState(false);

  const parameters: ParameterDefinition[] = useMemo(
    () => statusInfo?.parameters ?? [],
    [statusInfo],
  );

  const loadWorkspaceData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const statusRes = await fetchScienceStatus();
      if (statusRes.ok && statusRes.data) {
        setStatusInfo(statusRes.data);
      }

      if (!isVerifiedCloud) {
        setSummary(null);
        setRecords([]);
        setTotalRecords(0);
        setInstruments([]);
        setCalibrations([]);
        setDuplicates([]);
        return;
      }

      const [sumRes, recRes, instRes, calRes, dupRes] = await Promise.all([
        fetchScienceSummary(),
        listScienceRecords({
          parameter: filterParam || undefined,
          status: filterStatus || undefined,
          siteId: filterSite || undefined,
          search: searchQuery || undefined,
          sortBy,
          sortDir,
          limit: 100,
          offset: 0,
        }),
        listScienceInstruments(),
        listScienceCalibrations(),
        listScienceDuplicates(),
      ]);

      if (!sumRes.ok && sumRes.error) {
        setLoadError(sumRes.error.message);
      } else if (sumRes.data) {
        setSummary(sumRes.data);
      }

      if (recRes.ok && recRes.data) {
        setRecords(recRes.data.records);
        setTotalRecords(recRes.data.total);
      }
      if (instRes.ok && instRes.data) {
        setInstruments(instRes.data.instruments);
      }
      if (calRes.ok && calRes.data) {
        setCalibrations(calRes.data.calibrations);
      }
      if (dupRes.ok && dupRes.data) {
        setDuplicates(dupRes.data.duplicates);
      }
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load water quality QA/QC laboratory.');
    } finally {
      setLoading(false);
    }
  }, [filterParam, filterSite, filterStatus, isVerifiedCloud, searchQuery, sortBy, sortDir]);

  useEffect(() => {
    void loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Sync admin threshold form when parameter selection or definitions change
  useEffect(() => {
    const def = parameters.find((p) => p.code === editParamCode);
    if (def) {
      setEditMinValid(String(def.minValid));
      setEditMaxValid(String(def.maxValid));
      setEditWarnMin(String(def.warnMin));
      setEditWarnMax(String(def.warnMax));
      setEditNotes(def.scientificNotes);
    }
  }, [editParamCode, parameters]);

  const loadRecordDetail = useCallback(
    async (id: string, switchToLab = false) => {
      if (!isVerifiedCloud) return;
      const res = await getScienceRecordDetail(id);
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Unable to inspect record details.' });
        return;
      }
      setSelectedDetail({
        record: res.data.record,
        qaResult: res.data.qaResult,
        uncertainty: res.data.uncertainty,
        history: res.data.history,
      });
      if (switchToLab) {
        setActiveTab('qaqc');
      }
    },
    [isVerifiedCloud, pushToast],
  );

  const handleSaveParameter = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingParam(true);
    try {
      const res = await updateScienceParameter(editParamCode, {
        minValid: Number(editMinValid),
        maxValid: Number(editMaxValid),
        warnMin: Number(editWarnMin),
        warnMax: Number(editWarnMax),
        scientificNotes: editNotes,
      });
      if (!res.ok || !res.data) {
        pushToast({ tone: 'error', message: res.error?.message || 'Parameter threshold update failed.' });
        return;
      }
      pushToast({
        tone: 'success',
        message: `Updated ${res.data.parameter.code} bounds (v${res.data.parameter.version}).`,
      });
      await loadWorkspaceData();
    } finally {
      setSavingParam(false);
    }
  };

  const kpis = summary?.kpis;
  const replicates: ReplicateGroupStatistics[] = summary?.replicates ?? [];
  const recentExports: ScienceExportRecord[] = summary?.recentExports ?? [];

  const tabItems = [
    { id: 'registry', label: 'Registry', count: totalRecords },
    { id: 'entry', label: 'New Measurement' },
    { id: 'qaqc', label: 'QA/QC Lab', count: kpis?.pendingDuplicateReviews },
    { id: 'instruments', label: 'Instruments & Calibrations', count: instruments.length },
    { id: 'import-export', label: 'Import & Exports', count: recentExports.length },
    { id: 'parameters', label: 'Parameters & Audit', count: parameters.length },
  ];

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        {/* Top Scientific Telemetry & Controls Strip */}
        <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-5 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 min-w-[260px]">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)] font-mono">
              <span>{statusInfo?.service ?? 'science-water-quality-qaqc'}</span>
              <span aria-hidden="true">·</span>
              <span>Rule Engine {statusInfo?.qaRuleVersion ?? 'QAQC-1.0.0'}</span>
              <span aria-hidden="true">·</span>
              <span>5 Canonical Parameters</span>
            </div>
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Canonical SI unit normalization, calibration traceability, GUM uncertainty propagation, and watershed linkage.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/app/monitoring/hydrology"
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-sunken)] whitespace-nowrap shrink-0"
            >
              Open Hydrology
            </Link>
            <Button
              variant="secondary"
              size="sm"
              isLoading={loading}
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadWorkspaceData()}
            >
              Refresh Lab
            </Button>
          </div>
        </div>

        {/* Auth & Synthetic Data Disclosures */}
        {!isVerifiedCloud && (
          <Alert
            tone="info"
            title="Signed-Out / Unverified View — Public Reference Only"
            message="You are viewing public parameter definitions and canonical unit specifications. Sign in with a verified account to query persisted measurements, submit field/lab records, log calibrations, or export SHA-256 bundles."
            action={{ label: 'Sign in', onClick: () => navigate('/sign-in') }}
          />
        )}

        {kpis && kpis.syntheticTestRecords > 0 && (
          <Alert
            tone="warning"
            title={`Synthetic QA/QC Test Records Present (${kpis.syntheticTestRecords})`}
            message="Records tagged as synthetic test data exist in the registry for QA/QC software verification. They remain visibly marked and must not be interpreted as real environmental field observations."
          />
        )}

        {loadError && (
          <Alert tone="error" title="Unable to Load Laboratory Data" message={loadError} />
        )}

        {/* KPI Summary Grid */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <p className="type-caption text-[var(--color-text-muted)]">Total Records</p>
            <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--color-text-primary)] mt-1">
              {kpis ? kpis.totalMeasurements : '—'}
            </p>
            <p className="type-body-s text-[var(--color-text-secondary)] mt-0.5">
              Validated: <span className="font-mono tabular-nums">{kpis ? kpis.validatedMeasurements : '—'}</span>
            </p>
          </div>
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <p className="type-caption text-[var(--color-text-muted)]">QA Review / Warnings</p>
            <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--color-text-primary)] mt-1">
              {kpis ? kpis.reviewRequiredMeasurements + kpis.warningMeasurements : '—'}
            </p>
            <p className="type-body-s text-[var(--color-text-secondary)] mt-0.5">
              Rejected: <span className="font-mono tabular-nums">{kpis ? kpis.rejectedMeasurements : '—'}</span>
            </p>
          </div>
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <p className="type-caption text-[var(--color-text-muted)]">Instrument Calibration Risk</p>
            <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--color-text-primary)] mt-1">
              {kpis ? kpis.expiredOrOutOfTolInstruments : '—'}
            </p>
            <p className="type-body-s text-[var(--color-text-secondary)] mt-0.5">
              Registered: <span className="font-mono tabular-nums">{summary ? summary.instrumentsCount : '—'}</span>
            </p>
          </div>
          <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4">
            <p className="type-caption text-[var(--color-text-muted)]">Pending Duplicates / Missing GUM</p>
            <p className="text-2xl font-mono tabular-nums font-semibold text-[var(--color-text-primary)] mt-1">
              {kpis ? `${kpis.pendingDuplicateReviews} / ${kpis.missingUncertaintyRecords}` : '—'}
            </p>
            <p className="type-body-s text-[var(--color-text-secondary)] mt-0.5">
              Synthetic tagged: <span className="font-mono tabular-nums">{kpis ? kpis.syntheticTestRecords : '—'}</span>
            </p>
          </div>
        </div>

        {/* Workspace Section Tabs */}
        <Tabs
          items={tabItems}
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as WorkspaceTabId)}
          ariaLabel="Water quality QA/QC laboratory sections"
        />

        {/* Tab 1: Registry */}
        {activeTab === 'registry' && (
          <Panel
            eyebrow="Canonical Water Quality Ledger"
            title={`Measurement Registry (${totalRecords})`}
            provenanceSummary="Displays normalized canonical SI readings alongside original submitted values, QA/QC status, and watershed linkages."
            actions={
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<FlaskConical className="h-3.5 w-3.5" />}
                onClick={() => setActiveTab('entry')}
              >
                New Measurement
              </Button>
            }
          >
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                <div className="md:col-span-3">
                  <TextField
                    label="Search ID / Sample / Site"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="meas-, SYN-SMP, turag..."
                  />
                </div>
                <div className="md:col-span-2">
                  <Select
                    label="Parameter"
                    value={filterParam}
                    onChange={(e) => setFilterParam(e.target.value)}
                    options={[
                      { value: '', label: 'All parameters' },
                      { value: 'PH', label: 'pH' },
                      { value: 'DO', label: 'Dissolved Oxygen' },
                      { value: 'EC', label: 'Conductivity' },
                      { value: 'TURBIDITY', label: 'Turbidity' },
                      { value: 'WATER_TEMPERATURE', label: 'Water Temperature' },
                    ]}
                  />
                </div>
                <div className="md:col-span-2">
                  <Select
                    label="QA Status"
                    value={filterStatus}
                    onChange={(e) => setFilterStatus(e.target.value)}
                    options={[
                      { value: '', label: 'All statuses' },
                      { value: 'VALIDATED', label: 'Validated' },
                      { value: 'WARNING', label: 'Warning' },
                      { value: 'REVIEW_REQUIRED', label: 'Review Required' },
                      { value: 'REJECTED', label: 'Rejected' },
                    ]}
                  />
                </div>
                <div className="md:col-span-2">
                  <TextField
                    label="Site ID"
                    value={filterSite}
                    onChange={(e) => setFilterSite(e.target.value)}
                    placeholder="Filter by siteId"
                  />
                </div>
                <div className="md:col-span-3 flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <Select
                      label="Sort By"
                      value={sortBy}
                      onChange={(e) =>
                        setSortBy(e.target.value as 'measured_at' | 'canonical_value' | 'validation_status')
                      }
                      options={[
                        { value: 'measured_at', label: 'Measured Time' },
                        { value: 'canonical_value', label: 'Canonical Value' },
                        { value: 'validation_status', label: 'QA Status' },
                      ]}
                    />
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    aria-label="Toggle sort order"
                    onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
                    className="whitespace-nowrap shrink-0"
                    leadingIcon={<ArrowUpDown className="h-3.5 w-3.5" />}
                  >
                    {sortDir.toUpperCase()}
                  </Button>
                </div>
              </div>

              {!isVerifiedCloud ? (
                <EmptyState
                  title="Sign in to view persisted scientific measurements"
                  reason="Authenticated accounts can browse normalized measurements, filter QA/QC flags, and inspect full provenance."
                  action={{ label: 'Sign in', onClick: () => navigate('/sign-in') }}
                />
              ) : records.length === 0 ? (
                <EmptyState
                  title="No measurements match these filters"
                  reason="Submit a field/laboratory reading in New Measurement or import a CSV batch in Import & Exports."
                  action={{ label: 'Submit Measurement', onClick: () => setActiveTab('entry') }}
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)] text-xs">
                        <th className="py-2 pr-3 font-medium">Record / Sample</th>
                        <th className="py-2 pr-3 font-medium">Param</th>
                        <th className="py-2 pr-3 font-medium">Canonical</th>
                        <th className="py-2 pr-3 font-medium">Original</th>
                        <th className="py-2 pr-3 font-medium">Timestamp (UTC)</th>
                        <th className="py-2 pr-3 font-medium">Watershed Basin</th>
                        <th className="py-2 pr-3 font-medium">QA Status</th>
                        <th className="py-2 font-medium">Inspect</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {records.map((rec) => (
                        <tr
                          key={rec.id}
                          className="hover:bg-[var(--color-bg-sunken)]/60 transition-colors"
                        >
                          <td className="py-2.5 pr-3">
                            <p className="font-mono text-xs text-[var(--color-text-primary)]">{rec.id}</p>
                            <p className="text-xs text-[var(--color-text-muted)]">
                              {rec.sampleId || 'no-sample'} · {rec.siteId || 'no-site'}
                              {rec.metadata?.isSyntheticTestData ? ' · SYNTHETIC' : ''}
                            </p>
                          </td>
                          <td className="py-2.5 pr-3 font-medium whitespace-nowrap">{rec.parameter}</td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums whitespace-nowrap">
                            {rec.canonicalValue} <span className="text-xs text-[var(--color-text-muted)]">{rec.canonicalUnit}</span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-xs text-[var(--color-text-secondary)] whitespace-nowrap">
                            {rec.originalValue} {rec.originalUnit}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-xs whitespace-nowrap">
                            {rec.measuredAt}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-[var(--color-text-secondary)]">
                            {watershedLabel(rec.watershedAssociation)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <Badge
                              text={rec.validationStatus}
                              tone={validationTone(rec.validationStatus)}
                              size="sm"
                            />
                          </td>
                          <td className="py-2.5">
                            <Button
                              size="sm"
                              variant="tertiary"
                              leadingIcon={<Search className="h-3.5 w-3.5" />}
                              onClick={() => void loadRecordDetail(rec.id, true)}
                            >
                              QA Lab
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </Panel>
        )}

        {/* Tab 2: New Measurement */}
        {activeTab === 'entry' && (
          <ScienceMeasurementForm
            parameters={parameters}
            instruments={instruments}
            isAuthenticatedCloud={isVerifiedCloud}
            onCreated={(id) => {
              void loadWorkspaceData();
              void loadRecordDetail(id, true);
            }}
          />
        )}

        {/* Tab 3: QA/QC Lab */}
        {activeTab === 'qaqc' && (
          <ScienceQaQcLabPanel
            selectedDetail={selectedDetail}
            duplicates={duplicates}
            replicates={replicates}
            canRevalidate={isVerifiedCloud && canRevalidateOrResolve}
            canReviewerDecide={isVerifiedCloud && canReviewerDecide}
            onRefresh={() => void loadWorkspaceData()}
            onReloadDetail={(id) => void loadRecordDetail(id, false)}
          />
        )}

        {/* Tab 4: Instruments & Calibrations */}
        {activeTab === 'instruments' && (
          <ScienceInstrumentsPanel
            instruments={instruments}
            calibrations={calibrations}
            canManage={isVerifiedCloud && canManageInstrumentsOrImports}
            onRefresh={() => void loadWorkspaceData()}
          />
        )}

        {/* Tab 5: Import & Exports */}
        {activeTab === 'import-export' && (
          <ScienceImportExportPanel
            recentExports={recentExports}
            canImportExport={isVerifiedCloud && (canManageInstrumentsOrImports || canReviewerDecide)}
            onRefresh={() => void loadWorkspaceData()}
          />
        )}

        {/* Tab 6: Parameters & Audit */}
        {activeTab === 'parameters' && (
          <div className="space-y-6">
            <Panel
              eyebrow="Versioned Physical & Operational Bounds"
              title="Supported Water Quality Parameters & Canonical SI Units"
              provenanceSummary="Threshold updates create an audited version bump and never silently rewrite historical submitted values."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-[var(--color-border-subtle)] text-[var(--color-text-muted)] text-xs">
                      <th className="py-2 pr-3 font-medium">Code</th>
                      <th className="py-2 pr-3 font-medium">Parameter</th>
                      <th className="py-2 pr-3 font-medium">Canonical Unit</th>
                      <th className="py-2 pr-3 font-medium">Physical Range</th>
                      <th className="py-2 pr-3 font-medium">Operational Band</th>
                      <th className="py-2 pr-3 font-medium">Accepted Units</th>
                      <th className="py-2 font-medium">Version</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {parameters.map((p) => (
                      <tr key={p.code}>
                        <td className="py-2.5 pr-3 font-mono text-xs font-semibold">{p.code}</td>
                        <td className="py-2.5 pr-3">
                          <p className="font-medium text-[var(--color-text-primary)]">{p.name}</p>
                          <p className="text-xs text-[var(--color-text-secondary)]">{p.scientificNotes}</p>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs whitespace-nowrap">{p.canonicalUnit}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-xs whitespace-nowrap">
                          {p.minValid} .. {p.maxValid}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-xs whitespace-nowrap">
                          {p.warnMin} .. {p.warnMax}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs">{p.supportedUnits.join(', ')}</td>
                        <td className="py-2.5 font-mono tabular-nums text-xs">v{p.version}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            {isAdmin && (
              <Panel
                eyebrow="Administrator Controls"
                title="Configure Versioned Parameter QA/QC Thresholds"
                provenanceSummary="Enforces minValid <= warnMin < warnMax <= maxValid with immutable audit logging."
              >
                <form onSubmit={handleSaveParameter} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                    <Select
                      label="Parameter"
                      value={editParamCode}
                      onChange={(e) => setEditParamCode(e.target.value as WaterParameterCode)}
                      options={parameters.map((p) => ({ value: p.code, label: `${p.code} (${p.canonicalUnit})` }))}
                    />
                    <TextField
                      label="Physical Min"
                      type="number"
                      step="any"
                      value={editMinValid}
                      onChange={(e) => setEditMinValid(e.target.value)}
                    />
                    <TextField
                      label="Operational Warn Min"
                      type="number"
                      step="any"
                      value={editWarnMin}
                      onChange={(e) => setEditWarnMin(e.target.value)}
                    />
                    <TextField
                      label="Operational Warn Max"
                      type="number"
                      step="any"
                      value={editWarnMax}
                      onChange={(e) => setEditWarnMax(e.target.value)}
                    />
                    <TextField
                      label="Physical Max"
                      type="number"
                      step="any"
                      value={editMaxValid}
                      onChange={(e) => setEditMaxValid(e.target.value)}
                    />
                  </div>
                  <TextField
                    label="Scientific Threshold Rationale"
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                  />
                  <Button
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={savingParam}
                    disabled={!isVerifiedCloud}
                    leadingIcon={<SlidersHorizontal className="h-3.5 w-3.5" />}
                  >
                    Save Threshold Version
                  </Button>
                </form>
              </Panel>
            )}

            <Panel
              eyebrow="Immutable Scientific Event Log"
              title={`Recent QA/QC Audit Events (${summary?.recentAudit.length ?? 0})`}
            >
              {!summary || summary.recentAudit.length === 0 ? (
                <EmptyState
                  title="No scientific audit events recorded"
                  reason="Measurement submissions, calibrations, reviewer decisions, CSV commits, and exports appear here chronologically."
                />
              ) : (
                <div className="divide-y divide-[var(--color-border-subtle)] text-xs">
                  {summary.recentAudit.map((evt) => (
                    <div key={evt.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <p className="font-medium text-[var(--color-text-primary)]">
                          {evt.action} · <span className="font-mono">{evt.entityType}/{evt.entityId}</span>
                        </p>
                        <p className="text-[var(--color-text-secondary)]">
                          Actor: {evt.actorDisplay} · {JSON.stringify(evt.detail)}
                        </p>
                      </div>
                      <span className="font-mono text-[var(--color-text-muted)]">{evt.createdAt}</span>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        )}
      </div>
    </AppShell>
  );
};
