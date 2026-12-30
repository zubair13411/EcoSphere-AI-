import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { ChartFrame, type ChartSeries } from '../../components/data';
import { AppShell } from '../../components/layout';
import { EnvironmentalMap } from '../../components/map';
import {
  Accordion,
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Panel,
  Select,
  Tabs,
  TextField,
  useToast,
} from '../../components/ui';
import type { MapFeatureMarker, Origin } from '../../data/types';
import {
  SOIL_PARAMETER_DEFINITIONS,
  type SoilParameter,
  type SoilQualityStatus,
  type SoilSampleRecord,
} from '../../server/soil/soilTypes';
import { SoilLabImportAndRangesPanel } from './SoilLabImportAndRangesPanel';
import { SoilSampleFormDialog } from './SoilSampleFormDialog';
import {
  assessSoilSampleQuality,
  correctSoilSample,
  downloadSoilExport,
  fetchSoilSamples,
  fetchSoilSiteDetail,
  formatQualityLabel,
  mapConditionBadgeTone,
  mapQualityBadgeTone,
  type SoilSiteDetailResponse,
} from './soilService';

export interface SoilSiteDetailPageProps {
  routeMeta: RouteMeta;
}

const HELP_ITEMS = [
  {
    id: 'depth',
    title: 'Why Sampling Depth Matters',
    summary: 'Surface (0–10 cm) and root-zone (15–30 cm) horizons differ sharply in moisture, temperature, and organic matter.',
    content: (
      <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
        Always filter to a matching depth when comparing dates. Pooling shallow and deep samples into one series obscures true seasonal or management changes.
      </p>
    ),
  },
  {
    id: 'methods',
    title: 'Why Methods & Moisture Basis Cannot Be Mixed',
    summary: 'Volumetric vs gravimetric moisture and CaCl₂ vs water pH produce different numerical scales.',
    content: (
      <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed">
        Volumetric moisture (% v/v) is water volume per soil volume; gravimetric (% w/w) is water mass per dry soil mass. Soil pH in 0.01M CaCl₂ reads ~0.3–0.8 units lower than 1:2.5 water suspension. EcoSphere AI separates differing methods and moisture bases into distinct chart series.
      </p>
    ),
  },
];

const PAGE_SIZE = 20;

export const SoilSiteDetailPage: React.FC<SoilSiteDetailPageProps> = ({ routeMeta }) => {
  const navigate = useNavigate();
  const { siteId = '' } = useParams<{ siteId: string }>();
  const { firebaseUid, isDemoMode, emailVerified, roles } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);
  const canWriteSamples = isVerifiedCloud && (roles.includes('researcher') || roles.includes('admin'));
  const canAssessQuality =
    isVerifiedCloud && (roles.includes('reviewer') || roles.includes('researcher') || roles.includes('admin'));
  const isAdmin = isVerifiedCloud && roles.includes('admin');

  const [activeTab, setActiveTab] = useState('overview');
  const [depthFilter, setDepthFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [basisFilter, setBasisFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [chartParam, setChartParam] = useState<SoilParameter>('moisture');

  const [detail, setDetail] = useState<SoilSiteDetailResponse | null>(null);
  const [samples, setSamples] = useState<SoilSampleRecord[]>([]);
  const [samplesTotal, setSamplesTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState<string | null>(null);

  const [sampleModalOpen, setSampleModalOpen] = useState(false);

  // Quality dialog
  const [qaSample, setQaSample] = useState<SoilSampleRecord | null>(null);
  const [qaStatus, setQaStatus] = useState<SoilQualityStatus>('VALIDATED');
  const [qaFlags, setQaFlags] = useState('');
  const [qaBusy, setQaBusy] = useState(false);

  // Correction dialog (append-only)
  const [corrSample, setCorrSample] = useState<SoilSampleRecord | null>(null);
  const [corrValue, setCorrValue] = useState('');
  const [corrNote, setCorrNote] = useState('');
  const [corrBusy, setCorrBusy] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!siteId) return;
    setLoading(true);
    setNotFoundError(null);
    try {
      const [dRes, sRes] = await Promise.all([
        fetchSoilSiteDetail(siteId, {
          depthCm: depthFilter || undefined,
          method: methodFilter || undefined,
          moistureBasis: basisFilter || undefined,
          fromIso: fromDate ? `${fromDate}T00:00:00.000Z` : undefined,
          toIso: toDate ? `${toDate}T23:59:59.999Z` : undefined,
          parameter: chartParam,
        }),
        fetchSoilSamples(siteId, {
          depthCm: depthFilter || undefined,
          method: methodFilter || undefined,
          moistureBasis: basisFilter || undefined,
          fromIso: fromDate ? `${fromDate}T00:00:00.000Z` : undefined,
          toIso: toDate ? `${toDate}T23:59:59.999Z` : undefined,
          limit: PAGE_SIZE,
          offset,
          order: 'desc',
        }),
      ]);
      if (!dRes.ok || !dRes.data) {
        setNotFoundError(dRes.error?.message || 'Unable to load soil monitoring site.');
        setDetail(null);
        return;
      }
      setDetail(dRes.data);
      if (sRes.ok && sRes.data) {
        setSamples(sRes.data.samples);
        setSamplesTotal(sRes.data.pagination.total);
      }
    } finally {
      setLoading(false);
    }
  }, [siteId, depthFilter, methodFilter, basisFilter, fromDate, toDate, chartParam, offset]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const mapMarkers: MapFeatureMarker[] = useMemo(() => {
    if (!detail?.site) return [];
    const s = detail.site;
    return [
      {
        id: s.id,
        layer: 'soil',
        title: s.name,
        subtitle: `${s.region} · ${detail.totalSamples} sample(s)`,
        location: {
          lat: s.lat,
          lng: s.lng,
          label: s.name,
          precisionM: s.precisionM,
          isApproximate: s.privacyMode === 'public_approximate',
        },
        origin: 'MEASURED',
        reviewState: 'NOT_VERIFIED',
        quality: 'NOT_ASSESSED',
        isDemo: s.isDemo,
        isSimulated: false,
        observedAt: s.latestSampledAt ?? s.updatedAt,
        sourceName: 'Soil Health Monitoring',
        linkedRoute: `/app/monitoring/soil/${s.id}`,
      },
    ];
  }, [detail]);

  const chartSeries: ChartSeries[] = useMemo(() => {
    if (!detail?.chart.series) return [];
    return detail.chart.series.map((s) => ({
      id: s.seriesId,
      label: s.label,
      origin: (s.dataOrigin === 'MEASURED' ? 'MEASURED' : s.dataOrigin === 'IMPORTED' ? 'IMPORTED' : s.dataOrigin === 'SIMULATED' ? 'SIMULATED' : 'SAMPLE') as Origin,
      isSimulated: s.dataOrigin === 'SIMULATED',
      points: s.points.map((p) => ({
        timestamp: p.sampledAt,
        label: `${p.sampledAt.slice(0, 10)} (${p.depthCm} cm)`,
        value: p.value,
      })),
    }));
  }, [detail]);

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      await downloadSoilExport(siteId, format, {
        depthCm: depthFilter || undefined,
        method: methodFilter || undefined,
      });
      pushToast({ tone: 'success', message: `Exported ${format.toUpperCase()} soil readings.` });
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'Export failed.' });
    }
  };

  const handleSaveQuality = async () => {
    if (!qaSample) return;
    setQaBusy(true);
    try {
      const flags = qaFlags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await assessSoilSampleQuality(siteId, qaSample.id, {
        qualityStatus: qaStatus,
        qualityFlags: flags,
      });
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'Unable to update quality status.' });
        return;
      }
      pushToast({ tone: 'success', message: `Sample quality marked ${formatQualityLabel(qaStatus)}.` });
      setQaSample(null);
      void loadDetail();
    } finally {
      setQaBusy(false);
    }
  };

  const handleSaveCorrection = async () => {
    if (!corrSample) return;
    const val = Number(corrValue);
    if (!Number.isFinite(val)) {
      pushToast({ tone: 'error', message: 'Enter a valid numeric corrected value.' });
      return;
    }
    setCorrBusy(true);
    try {
      const res = await correctSoilSample(siteId, corrSample.id, {
        value: val,
        note: corrNote.trim() || `Corrected value for ${corrSample.id}`,
      });
      if (!res.ok) {
        pushToast({ tone: 'error', message: res.error?.message || 'Correction failed.' });
        return;
      }
      pushToast({ tone: 'success', message: 'Append-only correction recorded and anchored to the evidence ledger.' });
      setCorrSample(null);
      void loadDetail();
    } finally {
      setCorrBusy(false);
    }
  };

  const effectiveMeta = detail?.site
    ? { ...routeMeta, title: detail.site.name }
    : routeMeta;

  if (notFoundError && !loading) {
    return (
      <AppShell routeMeta={routeMeta}>
        <EmptyState
          title="Soil monitoring site unavailable"
          reason={notFoundError}
          action={{ label: 'Back to Soil Health', onClick: () => navigate('/app/monitoring/soil') }}
        />
      </AppShell>
    );
  }

  return (
    <AppShell routeMeta={effectiveMeta}>
      <div className="space-y-6 pb-12">
        {/* Top actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-muted)]">
            <Link to="/app/monitoring/soil" className="hover:underline text-[var(--color-link)]">
              ← All soil sites
            </Link>
            {detail?.site && (
              <>
                <span>·</span>
                <Badge text={detail.site.region} tone="neutral" size="sm" />
                <span className="font-mono">
                  {detail.site.lat.toFixed(4)}, {detail.site.lng.toFixed(4)}
                </span>
                {detail.site.linkedDeviceId && (
                  <Link to={`/app/monitoring/sensors/${detail.site.linkedDeviceId}`} className="hover:underline">
                    <Badge text={`Probe: ${detail.site.linkedDeviceId}`} tone="info" size="sm" />
                  </Link>
                )}
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleExport('csv')}
              leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Export CSV
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void handleExport('json')}
              leadingIcon={<Download className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Export JSON
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadDetail()}
              isLoading={loading}
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Refresh
            </Button>
            {canWriteSamples && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setSampleModalOpen(true)}
                leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Add sample
              </Button>
            )}
          </div>
        </div>

        {/* ContextBar (§12.9): Depth · Period · Method · Moisture basis */}
        <Panel title="Context Filters" provenanceSummary="Filter depth, method, moisture basis, and period so incompatible measurements are never mixed.">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <Select
              label="Depth"
              value={depthFilter}
              onChange={(e) => {
                setOffset(0);
                setDepthFilter(e.target.value);
              }}
              options={[
                { value: '', label: 'All depths' },
                ...(detail?.availableDepths ?? []).map((d) => ({ value: String(d), label: `${d} cm` })),
              ]}
            />
            <Select
              label="Method"
              value={methodFilter}
              onChange={(e) => {
                setOffset(0);
                setMethodFilter(e.target.value);
              }}
              options={[
                { value: '', label: 'All methods' },
                ...(detail?.availableMethods ?? []).map((m) => ({ value: m, label: m })),
              ]}
            />
            <Select
              label="Moisture basis"
              value={basisFilter}
              onChange={(e) => {
                setOffset(0);
                setBasisFilter(e.target.value);
              }}
              options={[
                { value: '', label: 'Separate automatically' },
                { value: 'VOLUMETRIC', label: 'Volumetric (% v/v)' },
                { value: 'GRAVIMETRIC', label: 'Gravimetric (% w/w)' },
              ]}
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
          </div>
        </Panel>

        <Tabs
          activeId={activeTab}
          onChange={setActiveTab}
          ariaLabel="Soil site sections"
          items={[
            { id: 'overview', label: 'Overview & Trends' },
            { id: 'samples', label: 'Sample Records', count: samplesTotal },
            { id: 'import', label: 'Lab Import & Ranges' },
          ]}
        />

        {activeTab === 'overview' && detail && (
          <div className="space-y-6">
            {/* Row 1: Site map (7) + Condition overview (5) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7">
                <EnvironmentalMap
                  title={`${detail.site.name} — Site Map`}
                  areaLabel={`${detail.site.region} (${detail.site.soilTexture || 'Texture not recorded'})`}
                  markers={mapMarkers}
                  initialActiveLayers={['soil']}
                />
              </div>

              <div className="lg:col-span-5">
                <Panel
                  title="Condition Overview"
                  provenanceSummary="Individual parameter status against configured ranges — no composite score."
                >
                  <div className="space-y-2.5 text-sm">
                    {detail.conditionOverview.map((item) => (
                      <div
                        key={item.parameter}
                        className="flex items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2 last:border-b-0 last:pb-0"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[var(--color-text-primary)]">{item.label}</div>
                          <div className="text-xs font-mono text-[var(--color-text-muted)]">
                            {item.latestValue !== null
                              ? `${item.latestValue} ${item.unit}${item.moistureBasis ? ` ${item.moistureBasis.toLowerCase()}` : ''} @ ${item.depthCm} cm`
                              : 'No readings'}
                          </div>
                        </div>
                        <Badge
                          text={item.statusLabel}
                          tone={mapConditionBadgeTone(item.status)}
                          size="sm"
                        />
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-[var(--color-text-muted)] mt-3 pt-3 border-t border-[var(--color-border-subtle)]">
                    {detail.noCompositeScoreNotice}
                  </p>
                </Panel>
              </div>
            </div>

            {/* Row 2: Parameter cards (12) — Nutrients ONLY rendered if records exist (§12.9) */}
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {detail.conditionOverview.map((item) => (
                  <button
                    key={item.parameter}
                    type="button"
                    onClick={() => setChartParam(item.parameter)}
                    className={`text-left p-4 rounded-[var(--radius-s)] border transition-colors ${
                      chartParam === item.parameter
                        ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-elevated)]'
                        : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] hover:border-[var(--color-border-strong)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                        {SOIL_PARAMETER_DEFINITIONS[item.parameter].shortLabel}
                      </span>
                      <Badge text={item.statusLabel} tone={mapConditionBadgeTone(item.status)} size="sm" />
                    </div>
                    <div className="text-2xl font-serif font-semibold text-[var(--color-text-primary)] mt-1.5 tabular-nums-lining">
                      {item.latestValue !== null ? `${item.latestValue} ${item.unit}` : '—'}
                    </div>
                    <div className="text-xs text-[var(--color-text-muted)] mt-1 space-y-0.5">
                      {item.moistureBasis && <div>Basis: {item.moistureBasis.toLowerCase()}</div>}
                      {item.method && <div className="truncate">Method: {item.method}</div>}
                      {item.depthCm !== null && <div>Depth: {item.depthCm} cm · {item.sampleCount} sample(s)</div>}
                      {item.trendMessage && (
                        <div className="text-[var(--color-text-secondary)] italic">{item.trendMessage}</div>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              {!detail.hasNutrients && (
                <p className="text-sm text-[var(--color-text-muted)] italic px-1">
                  {detail.nutrientMessage || 'Nutrient data not collected at this site'}
                </p>
              )}
            </div>

            {/* Row 3: Trend chart (8) + Methods & quality (4) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-8 space-y-3">
                {detail.chart.mixedMethodsWarning && (
                  <Alert
                    tone="warning"
                    title="Mixed sampling methods or moisture bases detected"
                    message="Series are plotted separately by method and moisture basis so incompatible values are never combined. Use the Method or Moisture basis filter above to isolate one series."
                  />
                )}
                {detail.chart.singleSampleMessage && (
                  <Alert
                    tone="info"
                    title="Single sample recorded"
                    message={detail.chart.singleSampleMessage}
                  />
                )}
                <ChartFrame
                  title={`${SOIL_PARAMETER_DEFINITIONS[chartParam].label} — Discrete Sampling Series`}
                  description={SOIL_PARAMETER_DEFINITIONS[chartParam].helpNote}
                  metric={SOIL_PARAMETER_DEFINITIONS[chartParam].shortLabel}
                  unit={
                    detail.chart.series[0]?.unit ||
                    SOIL_PARAMETER_DEFINITIONS[chartParam].defaultUnit
                  }
                  locationLabel={detail.site.name}
                  timeRangeLabel={fromDate || toDate ? `${fromDate || 'start'} → ${toDate || 'latest'}` : 'All recorded dates'}
                  lastUpdatedAt={detail.site.latestSampledAt || detail.site.updatedAt}
                  provenance={{
                    origin: (detail.chart.series[0]?.dataOrigin === 'IMPORTED' ? 'IMPORTED' : 'MEASURED') as Origin,
                    reviewState: 'NOT_VERIFIED',
                    quality: 'NOT_ASSESSED',
                    isDemo: detail.site.isDemo,
                    isSimulated: detail.chart.series[0]?.dataOrigin === 'SIMULATED',
                    observedAt: detail.site.latestSampledAt || detail.site.updatedAt,
                    sourceName: 'Soil Health Monitoring',
                  }}
                  series={chartSeries}
                  status={chartSeries.length === 0 ? 'empty' : 'ready'}
                  emptyTitle={`No ${SOIL_PARAMETER_DEFINITIONS[chartParam].shortLabel} samples match these filters`}
                  emptyReason="Add a soil sample or broaden the depth/method/period filters."
                  onExport={() => void handleExport('csv')}
                />
              </div>

              <div className="lg:col-span-4 space-y-4">
                <Panel
                  title="Methods & Quality"
                  provenanceSummary="Provenance summary for active site filters."
                >
                  <dl className="space-y-2.5 text-sm">
                    <div className="flex justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                      <dt className="text-[var(--color-text-muted)]">Land use</dt>
                      <dd className="text-right">{detail.site.landUse || 'Not recorded'}</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                      <dt className="text-[var(--color-text-muted)]">Soil texture</dt>
                      <dd className="text-right">{detail.site.soilTexture || 'Not recorded'}</dd>
                    </div>
                    <div className="flex justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                      <dt className="text-[var(--color-text-muted)]">Depths sampled</dt>
                      <dd className="font-mono text-xs text-right">
                        {detail.availableDepths.length > 0 ? `${detail.availableDepths.join(', ')} cm` : 'None'}
                      </dd>
                    </div>
                    <div className="border-b border-[var(--color-border-subtle)] pb-2">
                      <dt className="text-[var(--color-text-muted)] mb-1">Active methods</dt>
                      <dd className="text-xs text-[var(--color-text-secondary)]">
                        {detail.availableMethods.length > 0 ? detail.availableMethods.join('; ') : 'None yet'}
                      </dd>
                    </div>
                    <div className="pt-1">
                      <Link
                        to="/app/evidence/ledger"
                        className="inline-flex items-center gap-1.5 text-xs text-[var(--color-link)] hover:underline"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Verify sample chain in Evidence Ledger
                      </Link>
                    </div>
                  </dl>
                </Panel>

                <Accordion items={HELP_ITEMS} />
              </div>
            </div>
          </div>
        )}

        {activeTab === 'samples' && (
          <Panel
            title={`Sample Records (${samplesTotal})`}
            provenanceSummary="Every sample preserves depth, method, moisture basis, origin, quality assessment, and evidence ledger lineage."
          >
            {samples.length === 0 ? (
              <p className="text-sm text-[var(--color-text-secondary)]">No soil sample records match the current filters.</p>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="border-b border-[var(--color-border-subtle)] text-left text-xs uppercase tracking-wide text-[var(--color-text-muted)]">
                        <th className="py-2 pr-3">Date (UTC)</th>
                        <th className="py-2 pr-3">Depth</th>
                        <th className="py-2 pr-3">Parameter</th>
                        <th className="py-2 pr-3">Value</th>
                        <th className="py-2 pr-3">Method &amp; Source</th>
                        <th className="py-2 pr-3">Quality</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {samples.map((s) => (
                        <tr key={s.id} className="border-b border-[var(--color-border-subtle)]">
                          <td className="py-2.5 pr-3 font-mono text-xs whitespace-nowrap">
                            {s.sampledAt.slice(0, 16).replace('T', ' ')}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-xs whitespace-nowrap">{s.depthLabel}</td>
                          <td className="py-2.5 pr-3 font-medium">
                            {SOIL_PARAMETER_DEFINITIONS[s.parameter].shortLabel}
                            {s.moistureBasis && (
                              <span className="block text-[11px] text-[var(--color-text-muted)]">
                                {s.moistureBasis.toLowerCase()}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 font-mono text-xs font-semibold">
                            {s.value} {s.unit}
                          </td>
                          <td className="py-2.5 pr-3 text-xs">
                            <div>{s.method}</div>
                            <div className="text-[var(--color-text-muted)]">
                              <Badge text={s.dataOrigin} tone={s.dataOrigin === 'SIMULATED' ? 'warning' : 'neutral'} size="sm" />
                              {s.providerName ? ` · ${s.providerName}` : ''}
                              {s.instrumentOrLab ? ` · ${s.instrumentOrLab}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <Badge
                              text={formatQualityLabel(s.qualityStatus)}
                              tone={mapQualityBadgeTone(s.qualityStatus)}
                              size="sm"
                            />
                            {s.supersedesSampleId && (
                              <div className="text-[11px] font-mono text-[var(--color-text-muted)] mt-0.5">
                                Supersedes {s.supersedesSampleId.slice(0, 12)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex gap-1">
                              {s.attachmentStorageName && (
                                <a
                                  href={`/api/v1/monitoring/soil/sites/${encodeURIComponent(siteId)}/samples/${encodeURIComponent(s.id)}/attachment`}
                                  className="text-xs px-2 py-1 text-[var(--color-link)] hover:underline"
                                >
                                  File
                                </a>
                              )}
                              {canAssessQuality && (
                                <Button
                                  variant="tertiary"
                                  size="sm"
                                  onClick={() => {
                                    setQaSample(s);
                                    setQaStatus(s.qualityStatus);
                                    setQaFlags(s.qualityFlags.join(', '));
                                  }}
                                >
                                  QA
                                </Button>
                              )}
                              {canWriteSamples && (
                                <Button
                                  variant="tertiary"
                                  size="sm"
                                  onClick={() => {
                                    setCorrSample(s);
                                    setCorrValue(String(s.value));
                                    setCorrNote('');
                                  }}
                                  leadingIcon={<Edit3 className="h-3.5 w-3.5" aria-hidden="true" />}
                                >
                                  Correct
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between pt-4 text-xs text-[var(--color-text-secondary)]">
                  <span>
                    Showing {offset + 1}–{Math.min(offset + samples.length, samplesTotal)} of {samplesTotal}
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
                      disabled={offset + samples.length >= samplesTotal}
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
        )}

        {activeTab === 'import' && detail && (
          <SoilLabImportAndRangesPanel
            siteId={siteId}
            siteName={detail.site.name}
            canWriteSamples={canWriteSamples}
            isAdmin={isAdmin}
            ranges={detail.ranges}
            onUpdated={() => void loadDetail()}
          />
        )}
      </div>

      {detail && (
        <SoilSampleFormDialog
          isOpen={sampleModalOpen}
          onClose={() => setSampleModalOpen(false)}
          siteId={siteId}
          siteName={detail.site.name}
          initialParameter={chartParam}
          onSaved={() => void loadDetail()}
        />
      )}

      {/* Quality assessment modal */}
      <Dialog
        isOpen={Boolean(qaSample)}
        onClose={() => setQaSample(null)}
        title="Assess Sample Quality"
        description={qaSample ? `${qaSample.id} — ${SOIL_PARAMETER_DEFINITIONS[qaSample.parameter].label}` : ''}
        isBusy={qaBusy}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setQaSample(null)} disabled={qaBusy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void handleSaveQuality()} isLoading={qaBusy}>
              Save assessment
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <Select
            label="Quality status"
            value={qaStatus}
            onChange={(e) => setQaStatus(e.target.value as SoilQualityStatus)}
            options={[
              { value: 'NOT_ASSESSED', label: 'Not assessed' },
              { value: 'VALIDATED', label: 'Validated' },
              { value: 'SUSPECT', label: 'Suspect' },
              { value: 'POOR', label: 'Poor' },
              { value: 'INVALID', label: 'Invalid' },
            ]}
          />
          <TextField
            label="Quality flags (comma-separated)"
            isOptional
            placeholder="e.g., calibration-drift, replicate-mismatch"
            value={qaFlags}
            onChange={(e) => setQaFlags(e.target.value)}
          />
        </div>
      </Dialog>

      {/* Append-only correction modal */}
      <Dialog
        isOpen={Boolean(corrSample)}
        onClose={() => setCorrSample(null)}
        title="Record Superseding Correction"
        description="Original readings are never overwritten. A new corrected sample is appended and the prior row is marked Invalid (superseded)."
        isBusy={corrBusy}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCorrSample(null)} disabled={corrBusy}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void handleSaveCorrection()} isLoading={corrBusy}>
              Save correction
            </Button>
          </div>
        }
      >
        {corrSample && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--color-text-muted)] font-mono">
              Original: {corrSample.value} {corrSample.unit} ({corrSample.method})
            </p>
            <TextField
              label={`Corrected value (${corrSample.unit})`}
              type="number"
              step="any"
              required
              value={corrValue}
              onChange={(e) => setCorrValue(e.target.value)}
            />
            <TextField
              label="Reason for correction"
              placeholder="Lab re-assay / transcription fix"
              value={corrNote}
              onChange={(e) => setCorrNote(e.target.value)}
            />
          </div>
        )}
      </Dialog>
    </AppShell>
  );
};
