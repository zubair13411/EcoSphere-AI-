import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Database,
  Download,
  ExternalLink,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Scale,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Panel,
  Select,
  Tabs,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import type {
  CanonicalMeasurementView,
  CanonicalSiteSummary,
  ComparisonAssessmentRecord,
  ComparisonDatasetRecord,
  ComparisonGroupRecord,
} from '../../server/comparison/comparisonTypes';
import type { ToastItem } from '../../components/ui';
import {
  addSiteToGroup,
  assembleDataset,
  createComparisonGroup,
  exportComparisonDatasetFile,
  fetchComparisonDashboard,
  fetchComparisonGroupDetail,
  fetchComparisonStatus,
  fetchSiteMeasurements,
  handoffDatasetToF07,
  listCanonicalSites,
  listComparisonGroups,
  removeSiteFromGroup,
  reviewComparisonDataset,
  runComparabilityAssessment,
  submitDatasetForReview,
  type ComparisonDashboardResponse,
  type ComparisonStatusResponse,
  type GroupDetailResponse,
} from './comparisonService';
import { SiteCoordinateMap } from './SiteCoordinateMap';

export interface ComparisonEnginePageProps {
  routeMeta: RouteMeta;
}

function eligibilityTone(status: string): 'success' | 'warning' | 'error' | 'info' | 'neutral' {
  switch (status) {
    case 'ELIGIBLE':
    case 'APPROVED':
    case 'PASS':
    case 'VERIFIED':
    case 'HANDED_OFF':
      return 'success';
    case 'PROVISIONALLY_ELIGIBLE':
    case 'REQUIRES_REVIEW':
    case 'WARN':
    case 'WARNINGS_PRESENT':
    case 'IN_REVIEW':
    case 'CHANGES_REQUESTED':
    case 'READY':
      return 'warning';
    case 'INELIGIBLE':
    case 'FAIL':
    case 'REJECTED':
    case 'BLOCKED':
      return 'error';
    case 'INSUFFICIENT_DATA':
    case 'INCOMPLETE':
      return 'info';
    default:
      return 'neutral';
  }
}

export const ComparisonEnginePage: React.FC<ComparisonEnginePageProps> = ({ routeMeta }) => {
  const { firebaseUid, isDemoMode, emailVerified, hasRole } = useAuth();
  const { pushToast } = useToast();
  const notify = (t: { tone: ToastItem['tone']; title: string }) =>
    pushToast({ tone: t.tone, message: t.title });
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);
  const isReviewerOrAdmin = hasRole(['reviewer', 'admin']);

  const [activeTab, setActiveTab] = useState('overview');
  const [statusInfo, setStatusInfo] = useState<ComparisonStatusResponse | null>(null);
  const [dashboard, setDashboard] = useState<ComparisonDashboardResponse | null>(null);
  const [sites, setSites] = useState<CanonicalSiteSummary[]>([]);
  const [missingCoordsCount, setMissingCoordsCount] = useState(0);
  const [groups, setGroups] = useState<
    Array<ComparisonGroupRecord & { siteCount: number; datasetCount: number; latestDatasetStatus: string | null }>
  >([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [groupDetail, setGroupDetail] = useState<GroupDetailResponse | null>(null);
  const [selectedSiteId, setSelectedSiteId] = useState<string | null>(null);
  const [siteMeasurements, setSiteMeasurements] = useState<CanonicalMeasurementView[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Site Explorer filters
  const [siteSearch, setSiteSearch] = useState('');
  const [siteCategory, setSiteCategory] = useState('all');
  const [siteParamFilter, setSiteParamFilter] = useState('');

  // Create Group form
  const [newName, setNewName] = useState('');
  const [newObjective, setNewObjective] = useState('');
  const [newParam, setNewParam] = useState('do');
  const [newUnit, setNewUnit] = useState('mg/L');
  const [newBeforeStart, setNewBeforeStart] = useState('2026-01-01');
  const [newBeforeEnd, setNewBeforeEnd] = useState('2026-06-30');
  const [newAfterStart, setNewAfterStart] = useState('2026-07-01');
  const [newAfterEnd, setNewAfterEnd] = useState('2026-12-31');
  const [newInterventionId, setNewInterventionId] = useState('');
  const [newConnectivityId, setNewConnectivityId] = useState('');
  const [newMinBefore, setNewMinBefore] = useState('3');
  const [newMinAfter, setNewMinAfter] = useState('3');
  const [newMaxDistKm, setNewMaxDistKm] = useState('100');

  // Review & Dataset state
  const [selectedDatasetId, setSelectedDatasetId] = useState('');
  const [reviewDecision, setReviewDecision] = useState<'APPROVE' | 'REJECT' | 'REQUEST_CHANGES'>('APPROVE');
  const [reviewReason, setReviewReason] = useState('');
  const [datasetFilterMode, setDatasetFilterMode] = useState<'all' | 'included' | 'excluded'>('all');
  const [excludeWarnings, setExcludeWarnings] = useState(false);
  const [includeSimulated, setIncludeSimulated] = useState(false);
  const [confirmHandoffDs, setConfirmHandoffDs] = useState<ComparisonDatasetRecord | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const stRes = await fetchComparisonStatus();
      if (stRes.ok && stRes.data) setStatusInfo(stRes.data);

      if (isVerifiedCloud) {
        const [dRes, gRes, sRes] = await Promise.all([
          fetchComparisonDashboard(),
          listComparisonGroups(),
          listCanonicalSites({
            search: siteSearch || undefined,
            category: siteCategory !== 'all' ? siteCategory : undefined,
            parameter: siteParamFilter || undefined,
          }),
        ]);
        if (dRes.ok && dRes.data) setDashboard(dRes.data);
        if (gRes.ok && gRes.data) {
          setGroups(gRes.data.groups);
          setSelectedGroupId((prev) => prev || gRes.data!.groups[0]?.id || '');
        }
        if (sRes.ok && sRes.data) {
          setSites(sRes.data.sites);
          setMissingCoordsCount(sRes.data.missingCoordinatesCount);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [isVerifiedCloud, siteSearch, siteCategory, siteParamFilter]);

  const loadGroupDetail = useCallback(async (groupId: string) => {
    if (!isVerifiedCloud || !groupId) {
      setGroupDetail(null);
      return;
    }
    const res = await fetchComparisonGroupDetail(groupId);
    if (res.ok && res.data) {
      setGroupDetail(res.data);
      setSelectedDatasetId((prev) =>
        prev && res.data!.datasets.some((d) => d.id === prev) ? prev : res.data!.datasets[0]?.id || '',
      );
    }
  }, [isVerifiedCloud]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedGroupId) {
      void loadGroupDetail(selectedGroupId);
    }
  }, [selectedGroupId, loadGroupDetail]);

  const handleInspectSite = async (siteId: string) => {
    setSelectedSiteId(siteId);
    if (!isVerifiedCloud) return;
    const res = await fetchSiteMeasurements(siteId);
    if (res.ok && res.data) {
      setSiteMeasurements(res.data.measurements);
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || newName.trim().length < 3) {
      notify({ tone: 'error', title: 'Group name must be at least 3 characters.' });
      return;
    }
    setBusyAction('create-group');
    const res = await createComparisonGroup({
      name: newName.trim(),
      objective: newObjective.trim(),
      parameterCode: newParam,
      canonicalUnit: newUnit.trim(),
      beforeStart: `${newBeforeStart}T00:00:00.000Z`,
      beforeEnd: `${newBeforeEnd}T23:59:59.000Z`,
      afterStart: `${newAfterStart}T00:00:00.000Z`,
      afterEnd: `${newAfterEnd}T23:59:59.000Z`,
      interventionId: newInterventionId || null,
      f04ConnectivityId: newConnectivityId || null,
      thresholds: {
        minBeforeObservations: Number(newMinBefore) || 3,
        minAfterObservations: Number(newMinAfter) || 3,
        maxDistanceKm: Number(newMaxDistKm) || 100,
      },
    });
    setBusyAction(null);
    if (!res.ok || !res.data) {
      notify({ tone: 'error', title: res.error?.message || 'Could not create comparison group.' });
      return;
    }
    notify({ tone: 'success', title: `Created comparison group "${res.data.group.name}".` });
    setNewName('');
    setNewObjective('');
    setSelectedGroupId(res.data.group.id);
    await loadAll();
    await loadGroupDetail(res.data.group.id);
  };

  const handleAddSite = async (siteId: string, role: 'TREATMENT' | 'CANDIDATE_COMPARISON') => {
    if (!selectedGroupId) {
      notify({ tone: 'warning', title: 'Create or select a comparison group first.' });
      setActiveTab('groups');
      return;
    }
    setBusyAction(`add-${siteId}`);
    const res = await addSiteToGroup(selectedGroupId, siteId, role);
    setBusyAction(null);
    if (!res.ok) {
      notify({ tone: 'error', title: res.error?.message || 'Could not assign site.' });
      return;
    }
    notify({ tone: 'success', title: `Added site as ${role === 'TREATMENT' ? 'Treatment' : 'Candidate Comparison'}.` });
    await loadGroupDetail(selectedGroupId);
    await loadAll();
  };

  const handleRemoveSite = async (siteId: string) => {
    if (!selectedGroupId) return;
    setBusyAction(`rm-${siteId}`);
    const res = await removeSiteFromGroup(selectedGroupId, siteId);
    setBusyAction(null);
    if (!res.ok) {
      notify({ tone: 'error', title: res.error?.message || 'Could not remove site.' });
      return;
    }
    notify({ tone: 'success', title: 'Removed site from draft group.' });
    await loadGroupDetail(selectedGroupId);
  };

  const handleRunAssessment = async () => {
    if (!selectedGroupId) return;
    setBusyAction('assess');
    const res = await runComparabilityAssessment(selectedGroupId);
    setBusyAction(null);
    if (!res.ok) {
      notify({ tone: 'error', title: res.error?.message || 'Assessment failed.' });
      return;
    }
    notify({ tone: 'success', title: `Assessed ${res.data?.assessments.length ?? 0} candidate site(s).` });
    await loadGroupDetail(selectedGroupId);
    await loadAll();
    setActiveTab('comparability');
  };

  const handleAssembleDataset = async () => {
    if (!selectedGroupId) return;
    setBusyAction('assemble');
    const res = await assembleDataset(selectedGroupId, {
      excludeWarnings,
      includeSimulated,
    });
    setBusyAction(null);
    if (!res.ok || !res.data) {
      notify({ tone: 'error', title: res.error?.message || 'Dataset assembly failed.' });
      return;
    }
    notify({
      tone: 'success',
      title: `Assembled Dataset v${res.data.dataset.version} (${res.data.dataset.includedRefs.length} included, ${res.data.dataset.excludedRefs.length} excluded).`,
    });
    setSelectedDatasetId(res.data.dataset.id);
    await loadGroupDetail(selectedGroupId);
    await loadAll();
    setActiveTab('datasets');
  };

  const handleSubmitReview = async (datasetId: string) => {
    setBusyAction('submit-review');
    const res = await submitDatasetForReview(datasetId, 'Ready for scientific comparability review.');
    setBusyAction(null);
    if (!res.ok) {
      notify({ tone: 'error', title: res.error?.message || 'Submission failed.' });
      return;
    }
    notify({ tone: 'success', title: 'Submitted dataset for reviewer approval.' });
    await loadGroupDetail(selectedGroupId);
    await loadAll();
  };

  const handleReviewDecision = async (datasetId: string) => {
    if (reviewReason.trim().length < 4) {
      notify({ tone: 'error', title: 'Enter a review reason (at least 4 characters).' });
      return;
    }
    setBusyAction('review-decision');
    const res = await reviewComparisonDataset(datasetId, reviewDecision, reviewReason.trim());
    setBusyAction(null);
    if (!res.ok) {
      notify({ tone: 'error', title: res.error?.message || 'Review decision failed.' });
      return;
    }
    notify({ tone: 'success', title: `Recorded review decision: ${reviewDecision}.` });
    setReviewReason('');
    await loadGroupDetail(selectedGroupId);
    await loadAll();
  };

  const handleHandoff = async (dataset: ComparisonDatasetRecord) => {
    setConfirmHandoffDs(null);
    setBusyAction('handoff');
    const res = await handoffDatasetToF07(dataset.id);
    setBusyAction(null);
    if (!res.ok || !res.data) {
      notify({ tone: 'error', title: res.error?.message || 'BACI handoff failed.' });
      return;
    }
    notify({
      tone: 'success',
      title: `Handed off to BACI Evaluation as ${res.data.f07DatasetId}.`,
    });
    await loadGroupDetail(selectedGroupId);
    await loadAll();
  };

  const handleExport = async (ds: ComparisonDatasetRecord, format: 'csv' | 'json') => {
    const res = await exportComparisonDatasetFile(ds.id, ds.version, format);
    if (!res.ok) {
      notify({ tone: 'error', title: res.error || 'Export failed.' });
      return;
    }
    notify({ tone: 'success', title: `Exported ${format.toUpperCase()} (SHA-256: ${res.sha256?.slice(0, 12) || 'ok'}…).` });
  };

  const activeDataset = groupDetail?.datasets.find((d) => d.id === selectedDatasetId) ?? groupDetail?.datasets[0] ?? null;

  const tabs = [
    { id: 'overview', label: 'Overview' },
    { id: 'sites', label: `Site Explorer (${sites.length})` },
    { id: 'groups', label: `Groups (${groups.length})` },
    { id: 'comparability', label: 'Comparability' },
    { id: 'datasets', label: 'Dataset Assembly' },
    { id: 'review', label: 'Review & BACI Handoff' },
  ];

  const datasetRows = activeDataset
    ? datasetFilterMode === 'included'
      ? activeDataset.includedRefs
      : datasetFilterMode === 'excluded'
        ? activeDataset.excludedRefs
        : [...activeDataset.includedRefs, ...activeDataset.excludedRefs]
    : [];

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-5">
        {/* Header strip */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-1">
              <Badge text="Comparison Engine" tone="info" />
              <Badge
                text={`Water Quality Records: ${statusInfo?.dependencies.f05Measurements.total ?? 0}`}
                tone="neutral"
              />
              <Badge
                text={`Watershed Connectivity: ${statusInfo?.dependencies.f04Connectivity.count ?? 0}`}
                tone="neutral"
              />
              <Badge text="BACI Connected" tone="success" />
            </div>
            <p className="text-sm text-[var(--color-text-secondary)] max-w-3xl mt-1">
              Discover canonical monitoring sites, run explainable 8-dimension comparability and hydrological spillover
              assessments, assemble reproducible SHA-256 datasets without duplicating measurements, and hand off
              approved datasets directly to BACI Causal Evaluation.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            leadingIcon={<RefreshCw className="h-4 w-4" />}
            onClick={() => {
              void loadAll();
              if (selectedGroupId) void loadGroupDetail(selectedGroupId);
            }}
            disabled={loading}
          >
            Refresh
          </Button>
        </div>

        {!isVerifiedCloud && (
          <Alert
            tone="info"
            title="Read-Only Preview Mode"
            message="Sign in with a verified Firebase account to discover private sites, create comparison groups, run comparability assessments, assemble datasets, approve versions, and hand off to BACI Evaluation."
          />
        )}

        {/* Active group selector */}
        {groups.length > 0 && (
          <div className="max-w-md">
            <Select
              label="Active Comparison Group"
              value={selectedGroupId}
              onChange={(e) => setSelectedGroupId(e.target.value)}
              options={groups.map((g) => ({
                value: g.id,
                label: `${g.name} (${g.parameterCode.toUpperCase()} · ${g.status})`,
              }))}
            />
          </div>
        )}

        <Tabs items={tabs} activeId={activeTab} onChange={setActiveTab} />

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <Panel title="Available Sites">
                <p className="text-2xl font-semibold text-[var(--color-text-primary)]">
                  {dashboard?.summary.totalAvailableSites ?? statusInfo?.dependencies.canonicalSites.publicCount ?? 0}
                </p>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
                  {dashboard?.summary.sitesWithCoordinates ?? 0} georeferenced canonical records
                </p>
              </Panel>
              <Panel title="Comparison Groups">
                <p className="text-2xl font-semibold text-[var(--color-text-primary)]">
                  {dashboard?.summary.totalGroups ?? 0}
                </p>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
                  {dashboard?.summary.approvedGroupsCount ?? 0} approved · {dashboard?.summary.candidateSitesCount ?? 0} candidates
                </p>
              </Panel>
              <Panel title="BACI-Ready Datasets">
                <p className="text-2xl font-semibold text-[var(--color-text-primary)]">
                  {dashboard?.summary.baciReadyDatasetsCount ?? 0}
                </p>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
                  {dashboard?.summary.handedOffCount ?? 0} handed off to BACI
                </p>
              </Panel>
              <Panel title="Quality & Review Queue">
                <p className="text-2xl font-semibold text-[var(--color-text-primary)]">
                  {dashboard?.summary.pendingAssessmentsCount ?? 0}
                </p>
                <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
                  {dashboard?.summary.warningCount ?? 0} warning(s) · {dashboard?.summary.incompleteDatasetsCount ?? 0} incomplete
                </p>
              </Panel>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Panel title="Workflow Sequence">
                <ol className="space-y-2 text-sm text-[var(--color-text-secondary)] list-decimal list-inside">
                  <li>Discover canonical sites in <strong>Site Explorer</strong> (zero duplicate registries).</li>
                  <li>Create a group with treatment &amp; candidate sites, target parameter, and BEFORE/AFTER windows.</li>
                  <li>Run the server-computed <strong>8-Dimension Comparability Assessment</strong>.</li>
                  <li>Assemble a reproducible dataset referencing canonical water quality measurements with unit harmonisation.</li>
                  <li>Submit for <strong>Reviewer/Admin Approval</strong> (anchored in the Evidence Ledger).</li>
                  <li>Hand off the approved version directly to <strong>BACI Evaluation</strong>.</li>
                </ol>
                <div className="flex flex-wrap gap-2 mt-4">
                  <Button size="sm" leadingIcon={<MapPin className="h-4 w-4" />} onClick={() => setActiveTab('sites')}>
                    Explore Sites
                  </Button>
                  <Button size="sm" variant="secondary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setActiveTab('groups')}>
                    Create Group
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    leadingIcon={<ExternalLink className="h-4 w-4" />}
                    onClick={() => {
                      window.location.href = '/app/impact/baci';
                    }}
                  >
                    Open BACI Evaluation
                  </Button>
                </div>
              </Panel>

              <Panel title="Recent Comparison Activity">
                {dashboard && dashboard.summary.recentActivity.length > 0 ? (
                  <ul className="divide-y divide-[var(--color-border-subtle)] text-sm">
                    {dashboard.summary.recentActivity.slice(0, 6).map((ev) => (
                      <li key={ev.id} className="py-2 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-medium text-[var(--color-text-primary)]">{ev.action}</span>
                          <span className="text-xs text-[var(--color-text-tertiary)] block">
                            {ev.actorDisplay} · {new Date(ev.createdAt).toLocaleString()}
                          </span>
                        </div>
                        <Badge text={ev.groupId ? ev.groupId.slice(0, 10) : 'system'} tone="neutral" />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--color-text-tertiary)]">
                    No comparison activity recorded yet. Create a comparison group to begin.
                  </p>
                )}
              </Panel>
            </div>
          </div>
        )}

        {/* TAB 2: SITE EXPLORER */}
        {activeTab === 'sites' && (
          <div className="space-y-4">
            <Panel title="Canonical Monitoring-Site Filters">
              <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                <div className="md:col-span-2">
                  <TextField
                    label="Search sites"
                    placeholder="Site ID, code, name, or region..."
                    value={siteSearch}
                    onChange={(e) => setSiteSearch(e.target.value)}
                  />
                </div>
                <Select
                  label="Category"
                  value={siteCategory}
                  onChange={(e) => setSiteCategory(e.target.value)}
                  options={[
                    { value: 'all', label: 'All categories' },
                    { value: 'impact', label: 'Impact Sites' },
                    { value: 'multi', label: 'Stations' },
                    { value: 'water', label: 'Water Devices' },
                    { value: 'soil', label: 'Soil Sites' },
                    { value: 'air', label: 'Air Devices' },
                  ]}
                />
                <TextField
                  label="Parameter filter"
                  placeholder="e.g., do, ph, bod"
                  value={siteParamFilter}
                  onChange={(e) => setSiteParamFilter(e.target.value)}
                />
              </div>
              {missingCoordsCount > 0 && (
                <p className="text-xs text-[var(--color-text-tertiary)] mt-2">
                  {missingCoordsCount} site(s) currently lack coordinates and are omitted from the spatial plot.
                </p>
              )}
            </Panel>

            <SiteCoordinateMap
              sites={sites}
              groupSites={groupDetail?.sites ?? []}
              selectedSiteId={selectedSiteId}
              onSelectSite={(id) => void handleInspectSite(id)}
            />

            <Panel title={`Discovered Sites (${sites.length})`}>
              {sites.length === 0 ? (
                <EmptyState
                  title="No monitoring sites available."
                  reason="Register monitoring stations (/app/admin/stations), soil sites (/app/monitoring/soil), IoT devices (/app/monitoring/sensors), or BACI impact sites (/app/impact/baci) to discover comparison candidates here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead>
                      <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase text-[var(--color-text-tertiary)]">
                        <th className="py-2 pr-3">Site</th>
                        <th className="py-2 pr-3">Source</th>
                        <th className="py-2 pr-3">Coords</th>
                        <th className="py-2 pr-3">Parameters</th>
                        <th className="py-2 pr-3">Obs</th>
                        <th className="py-2 pr-3">Hydrology</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--color-border-subtle)]">
                      {sites.map((s) => (
                        <tr key={s.siteId} className={selectedSiteId === s.siteId ? 'bg-[var(--color-surface-subtle)]' : ''}>
                          <td className="py-2.5 pr-3">
                            <button
                              type="button"
                              className="text-left font-medium text-[var(--color-text-primary)] hover:underline"
                              onClick={() => void handleInspectSite(s.siteId)}
                            >
                              {s.name}
                            </button>
                            <div className="text-xs text-[var(--color-text-tertiary)]">
                              {s.siteCode}{s.region ? ` · ${s.region}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <Badge text={s.sourceEntity} tone="neutral" />
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-[var(--color-text-secondary)] tabular-nums">
                            {s.lat !== null && s.lng !== null ? `${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}` : 'Missing'}
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-[var(--color-text-secondary)]">
                            {s.availableParameters.length > 0 ? s.availableParameters.join(', ') : 'None'}
                          </td>
                          <td className="py-2.5 pr-3 text-xs tabular-nums">
                            {s.measurementCount} ({s.validatedCount} val.)
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-[var(--color-text-secondary)]">
                            {s.hydrologicalPosition}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap space-x-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={!isVerifiedCloud || !selectedGroupId || busyAction === `add-${s.siteId}`}
                              onClick={() => void handleAddSite(s.siteId, 'TREATMENT')}
                            >
                              + Treatment
                            </Button>
                            <Button
                              size="sm"
                              disabled={!isVerifiedCloud || !selectedGroupId || busyAction === `add-${s.siteId}`}
                              onClick={() => void handleAddSite(s.siteId, 'CANDIDATE_COMPARISON')}
                            >
                              + Candidate
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            {selectedSiteId && (
              <Panel title={`Canonical Measurements Preview — ${selectedSiteId} (${siteMeasurements.length})`}>
                {siteMeasurements.length === 0 ? (
                  <p className="text-sm text-[var(--color-text-tertiary)]">
                    No canonical water quality measurements recorded for this site yet.
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-64">
                    <table className="min-w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--color-border-subtle)] text-left text-[var(--color-text-tertiary)]">
                          <th className="py-1.5 pr-3">Timestamp (UTC)</th>
                          <th className="py-1.5 pr-3">Parameter</th>
                          <th className="py-1.5 pr-3">Value</th>
                          <th className="py-1.5 pr-3">QA Status</th>
                          <th className="py-1.5">Origin</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border-subtle)]">
                        {siteMeasurements.slice(0, 40).map((m) => (
                          <tr key={m.id}>
                            <td className="py-1.5 pr-3 tabular-nums">{m.measuredAtUtc}</td>
                            <td className="py-1.5 pr-3">{m.parameter}</td>
                            <td className="py-1.5 pr-3 tabular-nums">
                              {m.originalValue === null ? 'UNAVAILABLE' : `${m.originalValue} ${m.originalUnit}`}
                            </td>
                            <td className="py-1.5 pr-3">
                              <Badge text={m.qaStatus} tone={eligibilityTone(m.qaStatus)} />
                            </td>
                            <td className="py-1.5">{m.dataOrigin}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Panel>
            )}
          </div>
        )}

        {/* TAB 3: GROUPS & BUILDER */}
        {activeTab === 'groups' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Panel title="Create Comparison Group">
              <form onSubmit={(e) => void handleCreateGroup(e)} className="space-y-3">
                <TextField
                  label="Group name"
                  placeholder="e.g., Turag Biofilter Reference Group"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  required
                />
                <TextField
                  label="Objective / study note"
                  placeholder="Select independent upstream control sites for BACI evaluation"
                  value={newObjective}
                  onChange={(e) => setNewObjective(e.target.value)}
                />
                <div className="grid grid-cols-2 gap-3">
                  <TextField label="Parameter code" value={newParam} onChange={(e) => setNewParam(e.target.value)} placeholder="do, ph, bod" required />
                  <TextField label="Canonical unit" value={newUnit} onChange={(e) => setNewUnit(e.target.value)} placeholder="mg/L" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <TextField label="BEFORE start" type="date" value={newBeforeStart} onChange={(e) => setNewBeforeStart(e.target.value)} required />
                  <TextField label="BEFORE end" type="date" value={newBeforeEnd} onChange={(e) => setNewBeforeEnd(e.target.value)} required />
                  <TextField label="AFTER start" type="date" value={newAfterStart} onChange={(e) => setNewAfterStart(e.target.value)} required />
                  <TextField label="AFTER end" type="date" value={newAfterEnd} onChange={(e) => setNewAfterEnd(e.target.value)} required />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <TextField label="Min BEFORE obs" type="number" value={newMinBefore} onChange={(e) => setNewMinBefore(e.target.value)} />
                  <TextField label="Min AFTER obs" type="number" value={newMinAfter} onChange={(e) => setNewMinAfter(e.target.value)} />
                  <TextField label="Max dist (km)" type="number" value={newMaxDistKm} onChange={(e) => setNewMaxDistKm(e.target.value)} />
                </div>
                {dashboard && dashboard.dependencies.interventions.length > 0 && (
                  <Select
                    label="Linked intervention (optional)"
                    value={newInterventionId}
                    onChange={(e) => setNewInterventionId(e.target.value)}
                    options={[
                      { value: '', label: 'None linked' },
                      ...dashboard.dependencies.interventions.map((iv) => ({ value: iv.id, label: iv.title })),
                    ]}
                  />
                )}
                {dashboard && dashboard.dependencies.f04ConnectivityRuns.length > 0 && (
                  <Select
                    label="Linked hydrological connectivity run (optional)"
                    value={newConnectivityId}
                    onChange={(e) => setNewConnectivityId(e.target.value)}
                    options={[
                      { value: '', label: 'None linked' },
                      ...dashboard.dependencies.f04ConnectivityRuns.map((c) => ({
                        value: c.connectivityId,
                        label: `${c.connectivityId} (${c.confidenceCategory})`,
                      })),
                    ]}
                  />
                )}
                <Button
                  type="submit"
                  leadingIcon={<Plus className="h-4 w-4" />}
                  disabled={!isVerifiedCloud || busyAction === 'create-group'}
                >
                  {busyAction === 'create-group' ? 'Creating…' : 'Create Comparison Group'}
                </Button>
              </form>
            </Panel>

            <Panel title={groupDetail ? `Active Group Sites — ${groupDetail.group.name}` : 'Active Group Sites'}>
              {!groupDetail ? (
                <EmptyState
                  title="No comparison group selected."
                  reason="Create a comparison group on the left, then assign treatment and candidate comparison sites from Site Explorer."
                />
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge text={groupDetail.group.status} tone={eligibilityTone(groupDetail.group.status)} />
                    <Badge text={`${groupDetail.group.parameterCode} (${groupDetail.group.canonicalUnit || 'raw'})`} tone="info" />
                    <span className="text-xs text-[var(--color-text-tertiary)]">
                      {groupDetail.group.beforeStart.slice(0, 10)} → {groupDetail.group.beforeEnd.slice(0, 10)} | {groupDetail.group.afterStart.slice(0, 10)} → {groupDetail.group.afterEnd.slice(0, 10)}
                    </span>
                  </div>

                  {groupDetail.sites.length === 0 ? (
                    <p className="text-sm text-[var(--color-text-tertiary)]">
                      No sites assigned yet. Open <strong>Site Explorer</strong> to add Treatment and Candidate Comparison sites.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--color-border-subtle)]">
                      {groupDetail.sites.map((gs) => (
                        <li key={gs.id} className="py-2 flex items-center justify-between gap-2 text-sm">
                          <div>
                            <span className="font-medium text-[var(--color-text-primary)]">{gs.siteName}</span>
                            <div className="text-xs text-[var(--color-text-tertiary)]">
                              {gs.siteId} · {gs.sourceEntity}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge text={gs.siteRole} tone={gs.siteRole === 'TREATMENT' ? 'warning' : eligibilityTone(gs.siteRole)} />
                            {groupDetail.group.status !== 'APPROVED' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
                                onClick={() => void handleRemoveSite(gs.siteId)}
                                disabled={busyAction === `rm-${gs.siteId}`}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}

                  <div className="flex flex-wrap gap-2 pt-2">
                    <Button
                      size="sm"
                      leadingIcon={<Scale className="h-4 w-4" />}
                      disabled={!isVerifiedCloud || groupDetail.sites.length < 2 || busyAction === 'assess'}
                      onClick={() => void handleRunAssessment()}
                    >
                      {busyAction === 'assess' ? 'Assessing…' : 'Run Comparability Assessment'}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      leadingIcon={<Database className="h-4 w-4" />}
                      disabled={!isVerifiedCloud || groupDetail.sites.length < 2 || busyAction === 'assemble'}
                      onClick={() => void handleAssembleDataset()}
                    >
                      {busyAction === 'assemble' ? 'Assembling…' : 'Assemble Dataset'}
                    </Button>
                  </div>
                </div>
              )}
            </Panel>
          </div>
        )}

        {/* TAB 4: COMPARABILITY */}
        {activeTab === 'comparability' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-[var(--color-text-secondary)]">
                Server-computed 8-dimension explainable assessment. Hard disqualifiers always override high aggregate scores.
              </p>
              <Button
                size="sm"
                leadingIcon={<Scale className="h-4 w-4" />}
                disabled={!isVerifiedCloud || !groupDetail || groupDetail.sites.length < 2 || busyAction === 'assess'}
                onClick={() => void handleRunAssessment()}
              >
                {busyAction === 'assess' ? 'Assessing…' : 'Recalculate Assessment'}
              </Button>
            </div>

            {!groupDetail || groupDetail.currentAssessments.length === 0 ? (
              <EmptyState
                title="No comparability assessments yet."
                reason="Assign at least one Treatment site and one Candidate Comparison site, then click Run Comparability Assessment."
              />
            ) : (
              groupDetail.currentAssessments.map((assess: ComparisonAssessmentRecord) => (
                <Panel
                  key={assess.id}
                  title={`Candidate Site: ${assess.siteId} (v${assess.assessmentVersion})`}
                >
                  <div className="flex flex-wrap items-center gap-2 mb-3">
                    <Badge text={assess.eligibilityStatus} tone={eligibilityTone(assess.eligibilityStatus)} />
                    <Badge
                      text={`Aggregate Score: ${assess.aggregateScore !== null ? `${(assess.aggregateScore * 100).toFixed(1)}%` : 'N/A'}`}
                      tone="neutral"
                    />
                    <Badge text={assess.baselineEvidenceStatus} tone={assess.baselineEvidenceStatus === 'EVALUATED' ? 'success' : 'info'} />
                    <span className="text-xs text-[var(--color-text-tertiary)]">
                      Effective weight sum: {assess.effectiveWeightSum.toFixed(2)} · Rule {assess.scoringModelVersion}
                    </span>
                  </div>

                  {assess.disqualifiers.length > 0 && (
                    <div className="mb-3 space-y-1.5">
                      {assess.disqualifiers.map((dq, idx) => (
                        <Alert
                          key={`${dq.code}-${idx}`}
                          tone="error"
                          title={`HARD DISQUALIFIER: ${dq.code}`}
                          message={dq.message}
                        />
                      ))}
                    </div>
                  )}

                  {assess.warnings.length > 0 && (
                    <div className="mb-3 space-y-1">
                      {assess.warnings.map((w, idx) => (
                        <div key={idx} className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{w}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {assess.dimensions.map((d) => (
                      <div key={d.key} className="rounded-lg border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-3 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--color-text-primary)]">{d.label}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="tabular-nums text-[var(--color-text-secondary)]">
                              {d.score !== null ? `${(d.score * 100).toFixed(0)}%` : '—'} (w={d.weight})
                            </span>
                            <Badge text={d.status} tone={eligibilityTone(d.status)} />
                          </div>
                        </div>
                        <p className="text-[var(--color-text-secondary)]">{d.reasoning}</p>
                        <p className="text-[var(--color-text-tertiary)]">
                          <strong>Method:</strong> {d.method} · <strong>Source:</strong> {d.sourceData} · <strong>Completeness:</strong> {(d.completeness * 100).toFixed(0)}%
                        </p>
                      </div>
                    ))}
                  </div>
                </Panel>
              ))
            )}
          </div>
        )}

        {/* TAB 5: DATASET ASSEMBLY */}
        {activeTab === 'datasets' && (
          <div className="space-y-4">
            <Panel title="Assemble Reproducible Comparison Dataset">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-sm text-[var(--color-text-secondary)]">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={excludeWarnings} onChange={(e) => setExcludeWarnings(e.target.checked)} />
                    Exclude QA warnings/suspect
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={includeSimulated} onChange={(e) => setIncludeSimulated(e.target.checked)} />
                    Include simulated telemetry (labeled)
                  </label>
                </div>
                <Button
                  size="sm"
                  leadingIcon={<Layers className="h-4 w-4" />}
                  disabled={!isVerifiedCloud || !groupDetail || busyAction === 'assemble'}
                  onClick={() => void handleAssembleDataset()}
                >
                  {busyAction === 'assemble' ? 'Assembling…' : 'Assemble New Version'}
                </Button>
              </div>
            </Panel>

            {!activeDataset ? (
              <EmptyState
                title="No assembled datasets yet."
                reason="Click Assemble New Version above to discover canonical water quality measurements, apply unit harmonisation, and compute inclusion/exclusion provenance."
              />
            ) : (
              <>
                <Panel title={`Dataset v${activeDataset.version}: ${activeDataset.name}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge text={activeDataset.status} tone={eligibilityTone(activeDataset.status)} />
                      <Badge text={activeDataset.qualityStatus} tone={eligibilityTone(activeDataset.qualityStatus)} />
                      <Badge text={`Units: ${activeDataset.coverageSummary.unitCompatibilityStatus}`} tone="neutral" />
                      <Badge text={`BACI: ${activeDataset.f07HandoffStatus}`} tone={eligibilityTone(activeDataset.f07HandoffStatus)} />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={() => void handleExport(activeDataset, 'csv')}>
                        Export CSV
                      </Button>
                      <Button size="sm" variant="secondary" leadingIcon={<Download className="h-3.5 w-3.5" />} onClick={() => void handleExport(activeDataset, 'json')}>
                        Export JSON
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center mb-4">
                    <div className="rounded-lg border border-[var(--color-border-subtle)] p-2.5">
                      <div className="text-lg font-semibold tabular-nums">{activeDataset.coverageSummary.totalDiscoveredRecords}</div>
                      <div className="text-[11px] text-[var(--color-text-tertiary)]">Discovered</div>
                    </div>
                    <div className="rounded-lg border border-[var(--color-border-subtle)] p-2.5">
                      <div className="text-lg font-semibold tabular-nums text-emerald-700">{activeDataset.coverageSummary.includedRecords}</div>
                      <div className="text-[11px] text-[var(--color-text-tertiary)]">Included</div>
                    </div>
                    <div className="rounded-lg border border-[var(--color-border-subtle)] p-2.5">
                      <div className="text-lg font-semibold tabular-nums text-rose-700">{activeDataset.coverageSummary.excludedRecords}</div>
                      <div className="text-[11px] text-[var(--color-text-tertiary)]">Excluded</div>
                    </div>
                    <div className="rounded-lg border border-[var(--color-border-subtle)] p-2.5">
                      <div className="text-lg font-semibold tabular-nums">
                        {activeDataset.coverageSummary.treatmentBeforeCount}/{activeDataset.coverageSummary.treatmentAfterCount}
                      </div>
                      <div className="text-[11px] text-[var(--color-text-tertiary)]">Treat. B/A</div>
                    </div>
                    <div className="rounded-lg border border-[var(--color-border-subtle)] p-2.5">
                      <div className="text-lg font-semibold tabular-nums">
                        {activeDataset.coverageSummary.controlBeforeCount}/{activeDataset.coverageSummary.controlAfterCount}
                      </div>
                      <div className="text-[11px] text-[var(--color-text-tertiary)]">Control B/A</div>
                    </div>
                  </div>

                  <p className="text-[11px] font-mono text-[var(--color-text-tertiary)] break-all mb-3">
                    SHA-256: {activeDataset.sha256}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 mb-2">
                    <Button size="sm" variant={datasetFilterMode === 'all' ? 'primary' : 'secondary'} onClick={() => setDatasetFilterMode('all')}>
                      All ({activeDataset.includedRefs.length + activeDataset.excludedRefs.length})
                    </Button>
                    <Button size="sm" variant={datasetFilterMode === 'included' ? 'primary' : 'secondary'} onClick={() => setDatasetFilterMode('included')}>
                      Included ({activeDataset.includedRefs.length})
                    </Button>
                    <Button size="sm" variant={datasetFilterMode === 'excluded' ? 'primary' : 'secondary'} onClick={() => setDatasetFilterMode('excluded')}>
                      Excluded ({activeDataset.excludedRefs.length})
                    </Button>
                  </div>

                  <div className="overflow-x-auto max-h-80">
                    <table className="min-w-full text-xs">
                      <thead>
                        <tr className="border-b border-[var(--color-border-subtle)] text-left text-[var(--color-text-tertiary)]">
                          <th className="py-1.5 pr-2">Site / Role</th>
                          <th className="py-1.5 pr-2">Period</th>
                          <th className="py-1.5 pr-2">Timestamp</th>
                          <th className="py-1.5 pr-2">Original → Canonical</th>
                          <th className="py-1.5 pr-2">QA</th>
                          <th className="py-1.5">Decision &amp; Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--color-border-subtle)]">
                        {datasetRows.slice(0, 120).map((r) => (
                          <tr key={`${r.measurementId}-${r.decision}`}>
                            <td className="py-1.5 pr-2">
                              {r.siteId} <span className="text-[var(--color-text-tertiary)]">({r.siteRole})</span>
                            </td>
                            <td className="py-1.5 pr-2">{r.period}</td>
                            <td className="py-1.5 pr-2 tabular-nums">{r.measuredAtUtc.slice(0, 19)}</td>
                            <td className="py-1.5 pr-2 tabular-nums">
                              {r.originalValue ?? 'NULL'} {r.originalUnit} → {r.canonicalValue ?? 'NULL'} {r.canonicalUnit}
                              {r.conversionApplied ? ' *' : ''}
                            </td>
                            <td className="py-1.5 pr-2">{r.qaStatus}</td>
                            <td className="py-1.5">
                              <Badge text={r.decision} tone={r.decision === 'INCLUDED' ? 'success' : 'error'} />{' '}
                              {r.reasonCode && <span className="text-[var(--color-text-tertiary)]">{r.reasonCode}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </>
            )}
          </div>
        )}

        {/* TAB 6: REVIEW & BACI HANDOFF */}
        {activeTab === 'review' && (
          <div className="space-y-4">
            {!activeDataset ? (
              <EmptyState
                title="No dataset available for review or handoff."
                reason="Assemble a comparison dataset version in the Dataset Assembly tab first."
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <Panel title={`Review & Approval — Dataset v${activeDataset.version}`}>
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge text={activeDataset.status} tone={eligibilityTone(activeDataset.status)} />
                      <Badge text={activeDataset.qualityStatus} tone={eligibilityTone(activeDataset.qualityStatus)} />
                    </div>
                    <p className="text-xs text-[var(--color-text-tertiary)]">
                      Approval and rejection decisions are server-enforced (Reviewer/Admin) and anchored to the Tamper-Evident Evidence Ledger (`comparison_dataset`).
                    </p>

                    {activeDataset.status === 'DRAFT' && (
                      <Button
                        size="sm"
                        leadingIcon={<Send className="h-4 w-4" />}
                        disabled={!isVerifiedCloud || busyAction === 'submit-review'}
                        onClick={() => void handleSubmitReview(activeDataset.id)}
                      >
                        Submit for Scientific Review
                      </Button>
                    )}

                    {isReviewerOrAdmin && activeDataset.status !== 'APPROVED' && (
                      <div className="space-y-2 pt-2 border-t border-[var(--color-border-subtle)]">
                        <Select
                          label="Reviewer decision"
                          value={reviewDecision}
                          onChange={(e) => setReviewDecision(e.target.value as 'APPROVE' | 'REJECT' | 'REQUEST_CHANGES')}
                          options={[
                            { value: 'APPROVE', label: 'APPROVE — eligible for BACI evaluation' },
                            { value: 'REQUEST_CHANGES', label: 'REQUEST_CHANGES — revise sites/windows' },
                            { value: 'REJECT', label: 'REJECT — unsuitable comparison' },
                          ]}
                        />
                        <TextArea
                          label="Review reason (required)"
                          placeholder="Document scientific basis for approving or rejecting this comparison dataset..."
                          value={reviewReason}
                          onChange={(e) => setReviewReason(e.target.value)}
                        />
                        <Button
                          size="sm"
                          leadingIcon={<ShieldCheck className="h-4 w-4" />}
                          disabled={busyAction === 'review-decision'}
                          onClick={() => void handleReviewDecision(activeDataset.id)}
                        >
                          Record Decision
                        </Button>
                      </div>
                    )}

                    {!isReviewerOrAdmin && (
                      <Alert
                        tone="info"
                        title="Reviewer Role Required"
                        message="Only verified Reviewer or Admin accounts can approve or reject comparison datasets."
                      />
                    )}
                  </div>
                </Panel>

                <Panel title="BACI Integration Handoff">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge text={`Handoff: ${activeDataset.f07HandoffStatus}`} tone={eligibilityTone(activeDataset.f07HandoffStatus)} />
                      {activeDataset.f07DatasetId && <Badge text={activeDataset.f07DatasetId} tone="info" />}
                    </div>

                    <ul className="text-xs text-[var(--color-text-secondary)] space-y-1.5">
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 className={`h-3.5 w-3.5 ${activeDataset.status === 'APPROVED' ? 'text-emerald-600' : 'text-slate-400'}`} />
                        Dataset version approved by Reviewer/Admin
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 className={`h-3.5 w-3.5 ${activeDataset.includedRefs.length > 0 ? 'text-emerald-600' : 'text-slate-400'}`} />
                        {activeDataset.includedRefs.length} canonical measurement reference(s) ready (zero duplicates)
                      </li>
                      <li className="flex items-center gap-1.5">
                        <CheckCircle2 className={`h-3.5 w-3.5 ${activeDataset.sha256 ? 'text-emerald-600' : 'text-slate-400'}`} />
                        SHA-256 provenance digest computed
                      </li>
                    </ul>

                    <div className="flex flex-wrap gap-2 pt-2">
                      <Button
                        size="sm"
                        leadingIcon={<ArrowRight className="h-4 w-4" />}
                        disabled={!isVerifiedCloud || activeDataset.status !== 'APPROVED' || busyAction === 'handoff'}
                        onClick={() => setConfirmHandoffDs(activeDataset)}
                      >
                        {activeDataset.f07HandoffStatus === 'HANDED_OFF' ? 'Already Handed Off' : 'Hand Off to BACI'}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<ExternalLink className="h-4 w-4" />}
                        onClick={() => {
                          window.location.href = '/app/impact/baci';
                        }}
                      >
                        Open BACI Evaluation
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        leadingIcon={<ExternalLink className="h-4 w-4" />}
                        onClick={() => {
                          window.location.href = '/app/evidence/ledger';
                        }}
                      >
                        Open Evidence Ledger
                      </Button>
                    </div>
                  </div>
                </Panel>
              </div>
            )}

            {groupDetail && groupDetail.reviews.length > 0 && (
              <Panel title="Review & Handoff History">
                <ul className="divide-y divide-[var(--color-border-subtle)] text-sm">
                  {groupDetail.reviews.map((r) => (
                    <li key={r.id} className="py-2 flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <Badge text={r.action} tone={eligibilityTone(r.decision)} />
                          <span className="font-medium text-[var(--color-text-primary)]">{r.actorDisplay}</span>
                          <span className="text-xs text-[var(--color-text-tertiary)]">({r.actorRole})</span>
                        </div>
                        <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">{r.reason}</p>
                      </div>
                      <span className="text-xs text-[var(--color-text-tertiary)]">
                        {new Date(r.createdAt).toLocaleString()}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(confirmHandoffDs)}
        title="Hand Off Approved Dataset to BACI Evaluation"
        consequence={
          confirmHandoffDs
            ? `Expose approved Dataset v${confirmHandoffDs.version} (${confirmHandoffDs.includedRefs.length} canonical measurement references, SHA-256 ${confirmHandoffDs.sha256.slice(0, 12)}…) to BACI Evaluation as a versioned canonical snapshot dataset without duplicating raw measurements?`
            : ''
        }
        confirmLabel="Confirm Handoff"
        tone="primary"
        onConfirm={() => {
          if (confirmHandoffDs) void handleHandoff(confirmHandoffDs);
        }}
        onClose={() => setConfirmHandoffDs(null)}
      />
    </AppShell>
  );
};
