import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Download,
  Droplets,
  FileText,
  Filter,
  FlaskConical,
  Layers,
  MapPin,
  MoreHorizontal,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Trees,
  Wind,
} from 'lucide-react';
import {
  Accordion,
  Alert,
  Badge,
  BrandMark,
  Breadcrumbs,
  Button,
  Checkbox,
  ChoiceTiles,
  ConfirmDialog,
  Dialog,
  Drawer,
  DropdownMenu,
  EmptyState,
  ErrorState,
  IconButton,
  OfflineBanner,
  Panel,
  ProgressBar,
  RadioGroup,
  SearchField,
  SegmentedControl,
  Select,
  Skeleton,
  Stepper,
  Tabs,
  TextArea,
  TextField,
  Toggle,
  Wordmark,
  useToast,
} from '../../components/ui';
import {
  ChartFrame,
  DataProvenanceLabel,
  MeasurementValue,
  ProvenanceSummary,
  StationStatusBadge,
  type ChartSeries,
} from '../../components/data';
import { EnvironmentalMap } from '../../components/map';
import {
  defaultDemoRepository,
  summarizeAggregateOrigins,
  type DataProvenanceContext,
  type ForecastSeriesRecord,
  type MapFeatureMarker,
} from '../../data';
import { assessPassword, validateEmail, validateRequired } from '../../utils/ui';

interface TokenSwatch {
  name: string;
  cssVar: string;
  role: string;
}

const primitiveSwatches: TokenSwatch[] = [
  { name: 'pearl-0', cssVar: '--pearl-0', role: 'Surface white' },
  { name: 'mist-50', cssVar: '--mist-50', role: 'Light canvas' },
  { name: 'stone-100', cssVar: '--stone-100', role: 'Sunken well' },
  { name: 'silver-200', cssVar: '--silver-200', role: 'Subtle rule' },
  { name: 'silver-300', cssVar: '--silver-300', role: 'Strong edge' },
  { name: 'grey-500', cssVar: '--grey-500', role: 'Control border' },
  { name: 'grey-600', cssVar: '--grey-600', role: 'Muted text' },
  { name: 'grey-700', cssVar: '--grey-700', role: 'Secondary text' },
  { name: 'slate-800', cssVar: '--slate-800', role: 'Dark raised' },
  { name: 'graphite-900', cssVar: '--graphite-900', role: 'Dark surface' },
  { name: 'ink-950', cssVar: '--ink-950', role: 'Hero canvas' },
  { name: 'ink-text', cssVar: '--ink-text', role: 'Primary ink' },
  { name: 'mint-100', cssVar: '--mint-100', role: 'Selected tint' },
  { name: 'sage-300', cssVar: '--sage-300', role: 'Dark primary' },
  { name: 'eucalyptus-600', cssVar: '--eucalyptus-600', role: 'Link green' },
  { name: 'moss-700', cssVar: '--moss-700', role: 'Primary action' },
  { name: 'olive-500', cssVar: '--olive-500', role: 'Accent olive' },
  { name: 'parchment-100', cssVar: '--parchment-100', role: 'Editorial band' },
  { name: 'ivory-200', cssVar: '--ivory-200', role: 'Warm rule' },
  { name: 'bronze-300', cssVar: '--bronze-300', role: 'Dark earth' },
  { name: 'bronze-700', cssVar: '--bronze-700', role: 'Eyebrow earth' },
  { name: 'umber-800', cssVar: '--umber-800', role: 'Simulated earth' },
];

const semanticSurfaceSwatches: TokenSwatch[] = [
  { name: '--color-bg-canvas', cssVar: '--color-bg-canvas', role: 'Page background' },
  { name: '--color-bg-surface', cssVar: '--color-bg-surface', role: 'Panels & inputs' },
  { name: '--color-bg-sunken', cssVar: '--color-bg-sunken', role: 'Wells & headers' },
  { name: '--color-bg-editorial', cssVar: '--color-bg-editorial', role: 'Method & notes' },
  { name: '--color-bg-selected', cssVar: '--color-bg-selected', role: 'Active selection' },
  { name: '--color-action-primary', cssVar: '--color-action-primary', role: 'Primary action' },
];

const statusProvenanceSwatches: TokenSwatch[] = [
  { name: '--color-risk-low', cssVar: '--color-risk-low', role: 'Low risk' },
  { name: '--color-risk-moderate', cssVar: '--color-risk-moderate', role: 'Moderate risk' },
  { name: '--color-risk-high', cssVar: '--color-risk-high', role: 'High risk' },
  { name: '--color-risk-very-high', cssVar: '--color-risk-very-high', role: 'Very high risk' },
  { name: '--color-risk-unknown', cssVar: '--color-risk-unknown', role: 'Insufficient data' },
  { name: '--color-info', cssVar: '--color-info', role: 'Info / Imported' },
  { name: '--color-success', cssVar: '--color-success', role: 'Completed / Good' },
  { name: '--color-warning', cssVar: '--color-warning', role: 'Caution / Delayed' },
  { name: '--color-error', cssVar: '--color-error', role: 'Error / Offline' },
  { name: '--color-inferred', cssVar: '--color-inferred', role: 'Model inferred' },
  { name: '--color-simulated', cssVar: '--color-simulated', role: 'Sample / Simulated' },
];

const seriesTokens = [
  { name: '--series-1', label: 'Series 1 (Solid, Circle)' },
  { name: '--series-2', label: 'Series 2 (Long dash, Square)' },
  { name: '--series-3', label: 'Series 3 (Short dash, Triangle)' },
  { name: '--series-4', label: 'Series 4 (Dash-dot, Diamond)' },
  { name: '--series-5', label: 'Series 5 (Dotted, Cross)' },
  { name: '--series-6', label: 'Series 6 (Thin solid, Plus)' },
];

const spacingTokens = [
  { token: '--space-1', px: '4px' },
  { token: '--space-2', px: '8px' },
  { token: '--space-3', px: '12px' },
  { token: '--space-4', px: '16px' },
  { token: '--space-5', px: '20px' },
  { token: '--space-6', px: '24px' },
  { token: '--space-7', px: '32px' },
  { token: '--space-8', px: '40px' },
  { token: '--space-9', px: '48px' },
  { token: '--space-10', px: '64px' },
  { token: '--space-11', px: '96px' },
  { token: '--space-12', px: '128px' },
];

export const ComponentPreviewPage: React.FC = () => {
  const { pushToast } = useToast();

  // Reduced motion preview toggle
  const [reducedMotion, setReducedMotion] = useState(false);

  // Section 3 states (Buttons & Disclosure)
  const [isLoadingBtn, setIsLoadingBtn] = useState(false);
  const [activeTab, setActiveTab] = useState('all');
  const [viewMode, setViewMode] = useState('list');
  const [lastMenuAction, setLastMenuAction] = useState('None yet');

  // Section 4 states (Form Controls)
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | undefined>();
  const [titleValue, setTitleValue] = useState('');
  const [titleError, setTitleError] = useState<string | undefined>();
  const [password, setPassword] = useState('');
  const [notes, setNotes] = useState(
    'Turbid discharge noted along the north bank following heavy rainfall.',
  );
  const [domainSelect, setDomainSelect] = useState('water');
  const [searchValue, setSearchValue] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [checkItems, setCheckItems] = useState({ water: true, air: false });
  const [precisionRadio, setPrecisionRadio] = useState('approximate');
  const [stripExif, setStripExif] = useState(true);
  const [categoryTile, setCategoryTile] = useState('water');
  const [currentStep, setCurrentStep] = useState(1);

  // Section 5 states (Panels, Alerts, Banners)
  const [panelStateMode, setPanelStateMode] = useState<'ready' | 'loading' | 'error'>('ready');
  const [showInfoAlert, setShowInfoAlert] = useState(true);
  const [offlineRestored, setOfflineRestored] = useState(false);

  // Section 6 states (Overlays, Progress, States)
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [typedConfirmOpen, setTypedConfirmOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerPlacement, setDrawerPlacement] = useState<'right' | 'bottom'>('right');
  const [progressValue, setProgressValue] = useState(64);
  const [skeletonShape, setSkeletonShape] = useState<'text' | 'panel' | 'chart' | 'table'>('panel');
  const [emptyVariant, setEmptyVariant] = useState<'contour' | 'search' | 'not-connected'>(
    'contour',
  );
  const [errorKind, setErrorKind] = useState<
    'network' | 'permission' | 'server' | 'not-connected'
  >('network');
  const [isRetrying, setIsRetrying] = useState(false);

  // Section 7 states (Phase 3 Provenance, ChartFrame, EnvironmentalMap)
  const [provenanceVariant, setProvenanceVariant] = useState<'chip' | 'inline' | 'detailed'>('chip');
  const [chartStateMode, setChartStateMode] = useState<
    'ready' | 'loading' | 'empty' | 'error' | 'unavailable'
  >('ready');
  const [mapStateMode, setMapStateMode] = useState<
    'ready' | 'loading' | 'empty' | 'error' | 'unavailable'
  >('ready');
  const [demoForecast, setDemoForecast] = useState<ForecastSeriesRecord | null>(null);
  const [demoMapMarkers, setDemoMapMarkers] = useState<MapFeatureMarker[]>([]);

  useEffect(() => {
    let active = true;
    Promise.all([
      defaultDemoRepository.getForecasts(),
      defaultDemoRepository.getMapFeatures(),
    ]).then(([forecasts, features]) => {
      if (!active) return;
      setDemoForecast(forecasts[0] ?? null);
      setDemoMapMarkers(features);
    });
    return () => {
      active = false;
    };
  }, []);

  const previewChartSeries = useMemo<ChartSeries[]>(() => {
    if (!demoForecast) return [];
    const formatTimeLabel = (iso: string) => {
      const d = new Date(iso);
      const day = String(d.getUTCDate()).padStart(2, '0');
      const hh = String(d.getUTCHours()).padStart(2, '0');
      return `${day} Dec ${hh}:00`;
    };
    return [
      {
        id: 'observed-do',
        label: 'Observed (Sample Weir)',
        origin: 'MEASURED',
        isSimulated: false,
        points: demoForecast.points.map((pt) => ({
          timestamp: pt.timestamp,
          label: formatTimeLabel(pt.timestamp),
          value: pt.observed,
          quality: pt.quality,
        })),
      },
      {
        id: 'forecast-do',
        label: 'Forecast 24h (Sample Model)',
        origin: 'INFERRED',
        isInferred: true,
        isSimulated: true,
        points: demoForecast.points.map((pt) => ({
          timestamp: pt.timestamp,
          label: formatTimeLabel(pt.timestamp),
          value: pt.predicted,
          lowerBand: pt.lower80 ?? null,
          upperBand: pt.upper80 ?? null,
        })),
      },
    ];
  }, [demoForecast]);

  const provenanceCombinations = useMemo<
    Array<{ title: string; note: string; context: DataProvenanceContext }>
  >(
    () => [
      {
        title: 'Measured + Not reviewed',
        note: 'Direct field probe reading before peer/community check',
        context: {
          origin: 'MEASURED',
          sourceName: 'Station A — Creek Weir',
          observedAt: '2026-12-10T13:30:00Z',
          isDemo: true,
          isSimulated: false,
          reviewState: 'NOT_REVIEWED',
          quality: 'GOOD',
          instrument: 'Optical Sonde #01',
        },
      },
      {
        title: 'Imported + Community-verified',
        note: 'External CSV record passed community review (not scientific certification)',
        context: {
          origin: 'IMPORTED',
          sourceName: 'Basin Archive CSV',
          observedAt: '2026-12-10T12:00:00Z',
          isDemo: true,
          isSimulated: false,
          reviewState: 'COMMUNITY_VERIFIED',
          quality: 'GOOD',
        },
      },
      {
        title: 'Community-reported + Under review',
        note: 'Citizen submission currently in verification queue',
        context: {
          origin: 'COMMUNITY_REPORTED',
          sourceName: 'Observer 14',
          observedAt: '2026-12-10T11:20:00Z',
          isDemo: true,
          isSimulated: false,
          reviewState: 'UNDER_REVIEW',
          quality: 'NOT_ASSESSED',
        },
      },
      {
        title: 'Calculated + Simulated',
        note: 'Arithmetic rolling mean across simulated station slots',
        context: {
          origin: 'CALCULATED',
          sourceName: 'Aggregation Rule v1',
          observedAt: '2026-12-10T14:00:00Z',
          isDemo: true,
          isSimulated: true,
          quality: 'GOOD',
          method: '24h arithmetic mean (22 of 24 slots present)',
        },
      },
      {
        title: 'Inferred + Confidence',
        note: 'Model estimate with explicit confidence and stated reason',
        context: {
          origin: 'INFERRED',
          sourceName: 'Spatial Model',
          observedAt: '2026-12-10T14:00:00Z',
          isDemo: true,
          isSimulated: true,
          quality: 'NOT_ASSESSED',
          confidence: 'MEDIUM',
          confidenceReason: 'Derived from 1 simulated station and coarse wind input.',
          method: 'Spatial Interpolation v0.4',
        },
      },
      {
        title: 'Unavailable + Missing',
        note: 'Offline sensor interval — omitted explicitly, never rendered as 0',
        context: {
          origin: 'UNAVAILABLE',
          sourceName: null,
          observedAt: '2026-12-10T13:30:00Z',
          isDemo: true,
          isSimulated: false,
          quality: 'MISSING',
          unavailableReason: 'Station C offline during telemetry interval.',
        },
      },
      {
        title: 'Suspect quality flag',
        note: 'Imported spike exceeding rolling range threshold',
        context: {
          origin: 'IMPORTED',
          sourceName: 'Basin Archive CSV',
          observedAt: '2026-12-10T12:00:00Z',
          isDemo: true,
          isSimulated: false,
          reviewState: 'NEEDS_INFORMATION',
          quality: 'SUSPECT',
        },
      },
      {
        title: 'Poor quality flag',
        note: 'Uncalibrated batch sample kept visible with warning',
        context: {
          origin: 'IMPORTED',
          sourceName: 'Field Sheet Import',
          observedAt: '2026-12-08T10:00:00Z',
          isDemo: true,
          isSimulated: false,
          reviewState: 'NOT_VERIFIED',
          quality: 'POOR',
        },
      },
    ],
    [],
  );

  const aggregateSummary = useMemo(
    () => summarizeAggregateOrigins(provenanceCombinations.map((item) => item.context)),
    [provenanceCombinations],
  );

  const allChecked = checkItems.water && checkItems.air;
  const someChecked = (checkItems.water || checkItems.air) && !allChecked;
  const passwordEval = assessPassword(password);

  const handleRetrySimulation = () => {
    setIsRetrying(true);
    window.setTimeout(() => {
      setIsRetrying(false);
      pushToast({
        tone: 'info',
        message: 'Retry check finished in preview.',
      });
    }, 900);
  };

  return (
    <div
      data-reduced-motion={reducedMotion ? 'true' : 'false'}
      className="min-h-screen bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]"
    >
      <a
        href="#preview-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-tooltip)] focus:px-4 focus:py-2 focus:rounded-[var(--radius-s)] focus:bg-[var(--color-bg-raised)] focus:text-[var(--color-text-primary)] focus:border focus:border-[var(--color-border-strong)]"
      >
        Skip to content
      </a>

      <header className="sticky top-0 z-[var(--z-sticky)] bg-[var(--color-bg-surface)]/95 backdrop-blur-xs border-b border-[var(--color-border-subtle)]">
        <div className="max-w-[1440px] mx-auto px-4 md:px-8 lg:px-10 py-3 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-6">
            <Wordmark size="md" />
            <nav aria-label="Preview sections" className="hidden lg:flex items-center gap-5">
              <a
                href="#tokens"
                className="type-label text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] whitespace-nowrap"
              >
                Tokens
              </a>
              <a
                href="#typography"
                className="type-label text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] whitespace-nowrap"
              >
                Typography
              </a>
              <a
                href="#actions"
                className="type-label text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] whitespace-nowrap"
              >
                Actions &amp; Disclosure
              </a>
              <a
                href="#forms"
                className="type-label text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] whitespace-nowrap"
              >
                Forms
              </a>
              <a
                href="#surfaces"
                className="type-label text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] whitespace-nowrap"
              >
                Surfaces &amp; Badges
              </a>
              <a
                href="#states"
                className="type-label text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] whitespace-nowrap"
              >
                Overlays &amp; States
              </a>
              <a
                href="#provenance-charts-maps"
                className="type-label text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] whitespace-nowrap"
              >
                Data, Charts &amp; Maps
              </a>
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <Toggle
              label="Reduce motion"
              isOn={reducedMotion}
              onChange={setReducedMotion}
              className="py-0"
            />
          </div>
        </div>
      </header>

      <main id="preview-main" className="max-w-[1440px] mx-auto px-4 md:px-8 lg:px-10 py-8 md:py-12 space-y-16">
        {/* Intro Editorial Band */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end border-b border-[var(--color-border-subtle)] pb-10">
          <div className="lg:col-span-8 space-y-4">
            <p className="type-eyebrow text-[var(--color-text-accent)]">
              Phase 1 · Design System &amp; Component Preview
            </p>
            <h1 className="type-display-l text-[var(--color-text-primary)]">
              The Field Atlas <em>design language</em>
            </h1>
            <p className="type-body-l text-[var(--color-text-secondary)] max-w-[65ch]">
              Design tokens, typography scale, reusable UI primitives, and core interface states
              for EcoSphere AI. Every value and state signal pairs colour with shape, icon, and
              plain-language text.
            </p>
          </div>
          <div className="lg:col-span-4">
            <div className="p-5 rounded-[var(--radius-m)] bg-[var(--color-bg-editorial)] border border-[var(--color-border-strong)] space-y-2">
              <p className="type-eyebrow text-[var(--color-text-accent)]">Implementation scope</p>
              <p className="type-body-s text-[var(--color-text-primary)]">
                Phase 1 covers semantic tokens, Cormorant Garamond + Inter + IBM Plex Mono,
                accessible primitives, and loading/empty/error states. Full routes and modules
                follow in Phases 2–13.
              </p>
            </div>
          </div>
        </section>

        {/* ================================================================
            SECTION 1: BRAND & COLOUR TOKENS
           ================================================================ */}
        <section id="tokens" className="space-y-8 scroll-mt-24">
          <div className="space-y-1">
            <p className="type-eyebrow text-[var(--color-text-accent)]">01 · Identity &amp; Palette</p>
            <h2 className="type-display-m text-[var(--color-text-primary)]">
              Brand mark, primitive palette, and semantic tokens
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel
              eyebrow="Brand elements"
              title="Wordmark & contour mark"
              className="lg:col-span-5"
              footer="Single colour (ink or pearl); minimum height 20px."
            >
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-6">
                  <Wordmark size="sm" />
                  <Wordmark size="md" />
                  <Wordmark size="lg" />
                </div>
                <div className="surface-dark rounded-[var(--radius-m)] p-5 bg-[var(--color-bg-canvas)] border border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-4">
                  <Wordmark size="md" />
                  <div className="flex items-center gap-3 text-[var(--color-text-muted)]">
                    <BrandMark size={20} />
                    <span className="type-body-s">On dark surface</span>
                  </div>
                </div>
              </div>
            </Panel>

            <Panel
              eyebrow="Semantic surfaces"
              title="Light canvas vs dark surface"
              className="lg:col-span-7"
              footer="Components reference semantic tokens only; dark bands swap token values automatically."
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="type-label text-[var(--color-text-primary)]">Light surface</p>
                  <div className="grid grid-cols-1 gap-2">
                    {semanticSurfaceSwatches.map((swatch) => (
                      <div
                        key={swatch.name}
                        className="p-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex items-center gap-2.5"
                      >
                        <span
                          className="w-6 h-6 rounded-[var(--radius-xs)] border border-[var(--color-border-strong)] shrink-0"
                          style={{ backgroundColor: `var(${swatch.cssVar})` }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
                          <p className="type-mono-s">{swatch.name}</p>
                          <p className="type-body-s text-[var(--color-text-muted)] shrink-0">
                            {swatch.role}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="surface-dark p-4 rounded-[var(--radius-m)] bg-[var(--color-bg-canvas)] border border-[var(--color-border-subtle)] space-y-2">
                  <p className="type-label text-[var(--color-text-primary)]">Dark surface</p>
                  <div className="grid grid-cols-1 gap-2">
                    {semanticSurfaceSwatches.map((swatch) => (
                      <div
                        key={swatch.name}
                        className="p-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex items-center gap-2.5"
                      >
                        <span
                          className="w-6 h-6 rounded-[var(--radius-xs)] border border-[var(--color-border-strong)] shrink-0"
                          style={{ backgroundColor: `var(${swatch.cssVar})` }}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
                          <p className="type-mono-s text-[var(--color-text-primary)]">
                            {swatch.name}
                          </p>
                          <p className="type-body-s text-[var(--color-text-muted)] shrink-0">
                            {swatch.role}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </Panel>
          </div>

          <Panel
            eyebrow="Status, risk & provenance tokens (§4.3)"
            title="Accessible signal pigments (all >=5.2:1 on light canvas)"
            footer="Every status colour in the UI is paired with a geometric shape or icon and text."
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
              {statusProvenanceSwatches.map((swatch) => (
                <div
                  key={swatch.name}
                  className="p-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex items-center gap-2.5"
                >
                  <span
                    className="w-6 h-6 rounded-[var(--radius-xs)] shrink-0"
                    style={{ backgroundColor: `var(${swatch.cssVar})` }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p className="type-mono-s text-[var(--color-text-primary)]">{swatch.name}</p>
                    <p className="type-body-s text-[var(--color-text-muted)]">{swatch.role}</p>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel
            eyebrow="Primitive palette"
            title="22 foundational pigments"
            footer="Neutral (40%), Charcoal (30%), Muted green (20%), Vintage earth (10%) across the product."
          >
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-3">
              {primitiveSwatches.map((swatch) => (
                <div
                  key={swatch.name}
                  className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] overflow-hidden"
                >
                  <div
                    className="h-12 w-full border-b border-[var(--color-border-subtle)]"
                    style={{ backgroundColor: `var(${swatch.cssVar})` }}
                    aria-hidden="true"
                  />
                  <div className="p-2">
                    <p className="type-mono-s text-[var(--color-text-primary)] truncate">
                      {swatch.name}
                    </p>
                    <p className="type-body-s text-[var(--color-text-muted)] truncate">
                      {swatch.role}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel
            eyebrow="Visualisation tokens"
            title="Data series & sequential / diverging ramps"
            footer="Order is fixed so the same series index yields the same colour and stroke pattern."
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {seriesTokens.map((s) => (
                  <div
                    key={s.name}
                    className="flex items-center gap-2.5 p-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)]"
                  >
                    <span
                      className="w-5 h-5 rounded-[var(--radius-xs)] shrink-0"
                      style={{ backgroundColor: `var(${s.name})` }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className="type-mono-s truncate">{s.name}</p>
                      <p className="type-body-s text-[var(--color-text-muted)] truncate">
                        {s.label}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-4">
                <div>
                  <p className="type-label text-[var(--color-text-primary)] mb-1.5">
                    Sequential ramp (low to high density)
                  </p>
                  <div className="grid grid-cols-6 h-7 rounded-[var(--radius-s)] overflow-hidden border border-[var(--color-border-subtle)]">
                    {[1, 2, 3, 4, 5, 6].map((n) => (
                      <div
                        key={n}
                        style={{ backgroundColor: `var(--ramp-seq-${n})` }}
                        aria-label={`Sequential step ${n}`}
                      />
                    ))}
                  </div>
                </div>

                <div>
                  <p className="type-label text-[var(--color-text-primary)] mb-1.5">
                    Diverging ramp (loss to gain — direction stated in legend)
                  </p>
                  <div className="grid grid-cols-7 h-7 rounded-[var(--radius-s)] overflow-hidden border border-[var(--color-border-subtle)]">
                    {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                      <div
                        key={n}
                        style={{ backgroundColor: `var(--ramp-div-${n})` }}
                        aria-label={`Diverging step ${n}`}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </Panel>
        </section>

        {/* ================================================================
            SECTION 2: TYPOGRAPHY, SPACING, RADIUS & ELEVATION
           ================================================================ */}
        <section id="typography" className="space-y-8 scroll-mt-24">
          <div className="space-y-1">
            <p className="type-eyebrow text-[var(--color-text-accent)]">
              02 · Typography &amp; Spatial Scale
            </p>
            <h2 className="type-display-m text-[var(--color-text-primary)]">
              Editorial serif, interface sans, and tabular identifiers
            </h2>
          </div>

          <Panel
            eyebrow="Type scale"
            title="Cormorant Garamond · Inter · IBM Plex Mono"
            footer="All numeric metrics enforce tabular-nums lining-nums for vertical column alignment."
          >
            <div className="divide-y divide-[var(--color-border-subtle)]">
              <div className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
                <span className="md:col-span-3 type-mono-s text-[var(--color-text-muted)]">
                  display-xl · 80 / 44px
                </span>
                <p className="md:col-span-9 type-display-xl">
                  Understand your <em>environment</em>
                </p>
              </div>
              <div className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
                <span className="md:col-span-3 type-mono-s text-[var(--color-text-muted)]">
                  display-l · 56 / 36px
                </span>
                <p className="md:col-span-9 type-display-l">Every value shows its source</p>
              </div>
              <div className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
                <span className="md:col-span-3 type-mono-s text-[var(--color-text-muted)]">
                  display-m · 40 / 30px
                </span>
                <p className="md:col-span-9 type-display-m">Community-verified field records</p>
              </div>
              <div className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
                <span className="md:col-span-3 type-mono-s text-[var(--color-text-muted)]">
                  display-s · 30 / 26px
                </span>
                <p className="md:col-span-9 type-display-s">Smart Water Monitoring</p>
              </div>
              <div className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
                <span className="md:col-span-3 type-mono-s text-[var(--color-text-muted)]">
                  heading-m · 20 / 18px
                </span>
                <p className="md:col-span-9 type-heading-m">Station health and recent samples</p>
              </div>
              <div className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
                <span className="md:col-span-3 type-mono-s text-[var(--color-text-muted)]">
                  body-l / body-m / body-s
                </span>
                <div className="md:col-span-9 space-y-2 max-w-[65ch]">
                  <p className="type-body-l">
                    Public editorial body copy uses a 60–75 character reading measure.
                  </p>
                  <p className="type-body-m text-[var(--color-text-secondary)]">
                    Application body copy separates measured observations from model inferences and
                    sample placeholders, with <a href="#tokens" className="prose-link">underlined body links</a>.
                  </p>
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    Supporting hint or table metadata at 13px desktop / 14px mobile.
                  </p>
                </div>
              </div>
              <div className="py-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-baseline">
                <span className="md:col-span-3 type-mono-s text-[var(--color-text-muted)]">
                  eyebrow · metric-l · mono-s
                </span>
                <div className="md:col-span-9 flex flex-wrap items-baseline gap-8">
                  <span className="type-eyebrow text-[var(--color-text-accent)]">
                    Illustrative metric
                  </span>
                  <span className="type-metric-l">
                    7.14 <span className="type-body-s text-[var(--color-text-muted)]">pH</span>
                  </span>
                  <span className="type-metric-m">
                    18.6 <span className="type-body-s text-[var(--color-text-muted)]">NTU</span>
                  </span>
                  <span className="type-mono-s text-[var(--color-text-secondary)]">
                    STN-01 · 2026-12-10T14:00Z
                  </span>
                </div>
              </div>
            </div>
          </Panel>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel title="Spacing scale (4px base)" className="lg:col-span-6">
              <div className="space-y-2.5">
                {spacingTokens.map((sp) => (
                  <div key={sp.token} className="flex items-center gap-3">
                    <span className="type-mono-s w-24 text-[var(--color-text-muted)]">
                      {sp.token}
                    </span>
                    <span className="type-mono-s w-12 text-right text-[var(--color-text-secondary)]">
                      {sp.px}
                    </span>
                    <div
                      className="h-3 rounded-[var(--radius-xs)] bg-[var(--color-action-primary)]"
                      style={{ width: `var(${sp.token})` }}
                      aria-hidden="true"
                    />
                  </div>
                ))}
              </div>
            </Panel>

            <Panel title="Radius & elevation" className="lg:col-span-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-[var(--radius-xs)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
                  <p className="type-mono-s">radius-xs (2px)</p>
                  <p className="type-body-s text-[var(--color-text-muted)]">Badges, bars</p>
                </div>
                <div className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
                  <p className="type-mono-s">radius-s (4px)</p>
                  <p className="type-body-s text-[var(--color-text-muted)]">Buttons, inputs</p>
                </div>
                <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] shadow-[var(--shadow-1)]">
                  <p className="type-mono-s">radius-m (8px)</p>
                  <p className="type-body-s text-[var(--color-text-muted)]">Panels · shadow-1</p>
                </div>
                <div className="p-4 rounded-[var(--radius-l)] border border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] shadow-[var(--shadow-2)]">
                  <p className="type-mono-s">radius-l (12px)</p>
                  <p className="type-body-s text-[var(--color-text-muted)]">Menus · shadow-2</p>
                </div>
                <div className="p-4 rounded-[var(--radius-l)] border border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] shadow-[var(--shadow-3)] col-span-2 sm:col-span-2">
                  <p className="type-mono-s">shadow-3</p>
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    Modal dialogs and drawers
                  </p>
                </div>
              </div>
            </Panel>
          </div>
        </section>

        {/* ================================================================
            SECTION 3: ACTIONS & DISCLOSURE
           ================================================================ */}
        <section id="actions" className="space-y-8 scroll-mt-24">
          <div className="space-y-1">
            <p className="type-eyebrow text-[var(--color-text-accent)]">03 · Actions &amp; Navigation</p>
            <h2 className="type-display-m text-[var(--color-text-primary)]">
              Buttons, icon buttons, tabs, segmented controls, and disclosure
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel
              title="Buttons & IconButtons"
              className="lg:col-span-6"
              footer="Radius 4px (radius-s); zero pill buttons. Disabled buttons explain why."
            >
              <div className="space-y-5">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    leadingIcon={<Plus className="h-4 w-4" />}
                    onClick={() =>
                      pushToast({ tone: 'success', message: 'Primary action triggered in preview.' })
                    }
                  >
                    Report observation
                  </Button>
                  <Button variant="secondary" leadingIcon={<Download className="h-4 w-4" />}>
                    Export data
                  </Button>
                  <Button variant="tertiary">Why this?</Button>
                  <Button
                    variant="danger"
                    leadingIcon={<Trash2 className="h-4 w-4" />}
                    onClick={() => setConfirmOpen(true)}
                  >
                    Withdraw report
                  </Button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" size="sm">
                    Small (32px desktop)
                  </Button>
                  <Button variant="secondary" size="md">
                    Medium (40px)
                  </Button>
                  <Button variant="secondary" size="lg">
                    Large (48px)
                  </Button>
                </div>

                <div className="flex flex-wrap items-start gap-4">
                  <Button
                    variant="primary"
                    isLoading={isLoadingBtn}
                    onClick={() => {
                      setIsLoadingBtn(true);
                      window.setTimeout(() => setIsLoadingBtn(false), 1200);
                    }}
                  >
                    {isLoadingBtn ? 'Saving draft' : 'Test loading state'}
                  </Button>

                  <Button
                    variant="secondary"
                    disabled
                    disabledReason="You cannot review your own submission."
                  >
                    Record decision
                  </Button>

                  <IconButton
                    icon={<Filter className="h-4 w-4" />}
                    label="Filter observations"
                    onClick={() =>
                      pushToast({ tone: 'info', message: 'Icon button tooltip & action active.' })
                    }
                  />
                  <IconButton
                    icon={<RefreshCw className="h-4 w-4" />}
                    label="Refresh readings"
                    variant="tertiary"
                  />
                </div>

                <div className="surface-dark p-4 rounded-[var(--radius-m)] bg-[var(--color-bg-canvas)] border border-[var(--color-border-subtle)] flex flex-wrap items-center gap-3">
                  <Button variant="onDark">Explore the map</Button>
                  <Button variant="secondary">How it works</Button>
                </div>
              </div>
            </Panel>

            <Panel
              title="Breadcrumbs, Tabs, SegmentedControl, DropdownMenu & Accordion"
              className="lg:col-span-6"
            >
              <div className="space-y-6">
                <div className="space-y-2">
                  <p className="type-eyebrow text-[var(--color-text-muted)]">Breadcrumbs</p>
                  <Breadcrumbs
                    items={[
                      { label: 'Monitor', href: '#actions' },
                      { label: 'Water', href: '#actions' },
                      { label: 'Station A' },
                    ]}
                  />
                  <Breadcrumbs
                    variant="back-only"
                    items={[
                      { label: 'Monitor', href: '#actions' },
                      { label: 'Water', href: '#actions' },
                      { label: 'Station A' },
                    ]}
                  />
                </div>

                <div className="space-y-3">
                  <Tabs
                    activeId={activeTab}
                    onChange={setActiveTab}
                    items={[
                      { id: 'all', label: 'All reports', count: 14 },
                      { id: 'review', label: 'In review', count: 4 },
                      { id: 'needs-info', label: 'Needs information', count: 2 },
                      { id: 'archived', label: 'Archived', disabled: true },
                    ]}
                  />
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    Active tab: <span className="type-mono-s">{activeTab}</span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <SegmentedControl
                    ariaLabel="View mode"
                    value={viewMode}
                    onChange={setViewMode}
                    options={[
                      { value: 'list', label: 'List', icon: <FileText className="h-3.5 w-3.5" /> },
                      { value: 'map', label: 'Map', icon: <MapPin className="h-3.5 w-3.5" /> },
                      { value: 'board', label: 'Board', icon: <Layers className="h-3.5 w-3.5" /> },
                    ]}
                  />

                  <DropdownMenu
                    triggerLabel="Row actions"
                    triggerIcon={<MoreHorizontal className="h-4 w-4" />}
                    items={[
                      {
                        id: 'inspect',
                        label: 'Inspect provenance',
                        icon: <Activity className="h-4 w-4" />,
                        onSelect: () => setLastMenuAction('Inspect provenance'),
                      },
                      {
                        id: 'export',
                        label: 'Export CSV (Sample)',
                        icon: <Download className="h-4 w-4" />,
                        onSelect: () => setLastMenuAction('Export CSV (Sample)'),
                      },
                      {
                        id: 'withdraw',
                        label: 'Withdraw observation',
                        icon: <Trash2 className="h-4 w-4" />,
                        tone: 'danger',
                        onSelect: () => setLastMenuAction('Withdraw observation'),
                      },
                    ]}
                  />
                </div>
                <p className="type-body-s text-[var(--color-text-muted)]">
                  View mode: <span className="type-mono-s">{viewMode}</span> · Last menu action:{' '}
                  <span className="type-mono-s">{lastMenuAction}</span>
                </p>

                <Accordion
                  defaultOpenIds={['trust']}
                  items={[
                    {
                      id: 'trust',
                      title: 'What does Community-Verified mean?',
                      summary: 'Explains the difference between community review and scientific certification.',
                      content:
                        'Community-verified indicates that a reviewer checked timestamp, location plausibility, and attached evidence. It is not a scientific certification.',
                    },
                    {
                      id: 'missing',
                      title: 'Why are missing readings left blank?',
                      summary: 'Absence is information.',
                      content:
                        'Missing data is never rendered as zero or silently interpolated, and never implies safe conditions.',
                    },
                  ]}
                />
              </div>
            </Panel>
          </div>
        </section>

        {/* ================================================================
            SECTION 4: FORM CONTROLS
           ================================================================ */}
        <section id="forms" className="space-y-8 scroll-mt-24">
          <div className="space-y-1">
            <p className="type-eyebrow text-[var(--color-text-accent)]">04 · Form Controls</p>
            <h2 className="type-display-m text-[var(--color-text-primary)]">
              Accessible inputs, validation on blur, selection controls, and steppers
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel
              title="Text inputs, selection, and search"
              className="lg:col-span-7"
              footer="Validation runs on blur and submit; mobile inputs stay >=16px to prevent zoom."
            >
              <div className="space-y-5">
                <SearchField
                  value={searchValue}
                  onChange={setSearchValue}
                  onDebouncedChange={setDebouncedSearch}
                  placeholder="Try typing a station name (300ms debounce)"
                />
                {debouncedSearch && (
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    Debounced query: <span className="type-mono-s">{debouncedSearch}</span>
                  </p>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TextField
                    label="Observer email"
                    type="email"
                    placeholder="name@example.org"
                    hint="Validated when you leave the field."
                    value={email}
                    error={emailError}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (emailError) setEmailError(undefined);
                    }}
                    onBlur={() => setEmailError(validateEmail(email))}
                  />

                  <TextField
                    label="Observation title"
                    placeholder="Brief description of what you observed"
                    value={titleValue}
                    error={titleError}
                    onChange={(e) => {
                      setTitleValue(e.target.value);
                      if (titleError) setTitleError(undefined);
                    }}
                    onBlur={() => setTitleError(validateRequired(titleValue, 'Observation title'))}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <TextField
                    label="Passphrase"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    hint={`10+ characters, no composition puzzles. Current strength: ${passwordEval.strength}`}
                    error={password.length > 0 && !passwordEval.isValid ? passwordEval.error : undefined}
                  />

                  <Select
                    label="Environmental domain"
                    isOptional
                    value={domainSelect}
                    onChange={(e) => setDomainSelect(e.target.value)}
                    options={[
                      { value: 'water', label: 'Water monitoring' },
                      { value: 'air', label: 'Air quality' },
                      { value: 'soil', label: 'Soil health' },
                      { value: 'waste', label: 'Waste disposal' },
                      { value: 'trees', label: 'Tree tracking' },
                    ]}
                  />
                </div>

                <TextArea
                  label="Observation notes"
                  hint="Describe what you saw, where, and how large the area seemed."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  maxLength={2000}
                />
              </div>
            </Panel>

            <Panel title="Checkboxes, radios, toggles & choice tiles" className="lg:col-span-5">
              <div className="space-y-6">
                <div className="space-y-1 border-b border-[var(--color-border-subtle)] pb-4">
                  <Checkbox
                    label="Select all sample monitoring layers"
                    checked={allChecked}
                    indeterminate={someChecked}
                    onChange={(next) => setCheckItems({ water: next, air: next })}
                  />
                  <div className="pl-7">
                    <Checkbox
                      label="Water stations"
                      checked={checkItems.water}
                      onChange={(next) => setCheckItems((prev) => ({ ...prev, water: next }))}
                    />
                    <Checkbox
                      label="Air quality stations"
                      checked={checkItems.air}
                      onChange={(next) => setCheckItems((prev) => ({ ...prev, air: next }))}
                    />
                  </div>
                </div>

                <RadioGroup
                  label="Public location precision"
                  name="precision-preview"
                  orientation="inline"
                  value={precisionRadio}
                  onChange={setPrecisionRadio}
                  options={[
                    { value: 'approximate', label: 'Approximate area (default)' },
                    { value: 'exact', label: 'Exact coordinates' },
                  ]}
                />

                <div className="border-t border-[var(--color-border-subtle)] pt-3">
                  <Toggle
                    label="Remove photo location metadata"
                    description="Strips EXIF coordinates from public copies."
                    isOn={stripExif}
                    onChange={setStripExif}
                  />
                </div>
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel title="ChoiceTiles (Report category)" className="lg:col-span-7">
              <ChoiceTiles
                label="Choose an observation category"
                name="category-tiles"
                columns={3}
                value={categoryTile}
                onChange={setCategoryTile}
                options={[
                  {
                    value: 'water',
                    title: 'Water pollution',
                    example: 'Discolouration, surface sheen, or unusual discharge',
                    icon: <Droplets className="h-5 w-5" />,
                  },
                  {
                    value: 'air',
                    title: 'Air pollution',
                    example: 'Smoke plumes, dust clouds, or persistent odour from safe distance',
                    icon: <Wind className="h-5 w-5" />,
                  },
                  {
                    value: 'trees',
                    title: 'Deforestation or trees',
                    example: 'Unpermitted clearing or tree condition check-in',
                    icon: <Trees className="h-5 w-5" />,
                  },
                ]}
              />
            </Panel>

            <Panel
              title="Stepper (Side & Compact)"
              className="lg:col-span-5"
              actions={
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={currentStep === 0}
                    onClick={() => setCurrentStep((s) => Math.max(0, s - 1))}
                  >
                    Back
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={currentStep === 3}
                    onClick={() => setCurrentStep((s) => Math.min(3, s + 1))}
                  >
                    Continue
                  </Button>
                </div>
              }
            >
              <div className="space-y-6">
                <Stepper
                  variant="compact"
                  currentIndex={currentStep}
                  steps={[
                    { id: 'cat', label: 'Category' },
                    { id: 'desc', label: 'Describe' },
                    { id: 'loc', label: 'Location' },
                    { id: 'rev', label: 'Review' },
                  ]}
                />
                <Stepper
                  variant="side"
                  currentIndex={currentStep}
                  onStepSelect={setCurrentStep}
                  steps={[
                    { id: 'cat', label: 'Category', description: 'Select topic & safety note' },
                    { id: 'desc', label: 'Describe', description: 'What you observed' },
                    { id: 'loc', label: 'Location', description: 'Pin or area precision' },
                    { id: 'rev', label: 'Review', description: 'Confirm and submit' },
                  ]}
                />
              </div>
            </Panel>
          </div>
        </section>

        {/* ================================================================
            SECTION 5: PANELS, BADGES, ALERTS & BANNERS
           ================================================================ */}
        <section id="surfaces" className="space-y-8 scroll-mt-24">
          <div className="space-y-1">
            <p className="type-eyebrow text-[var(--color-text-accent)]">
              05 · Surfaces, Badges &amp; Provenance Vocabulary
            </p>
            <h2 className="type-display-m text-[var(--color-text-primary)]">
              Panel variants, non-pill badges with geometric shapes, and alerts
            </h2>
          </div>

          <Panel
            eyebrow="Badges (§4.3, §14.5, §15.3)"
            title="Every status and risk level pairs colour with shape and text"
            footer="Badges use radius-xs (2px), height 20px (sm) or 24px (md), and never rely on hue alone."
          >
            <div className="space-y-5">
              <div className="space-y-2">
                <p className="type-label text-[var(--color-text-secondary)]">
                  Risk level indicators (circle 1/4, diamond 2/4, triangle 3/4, octagon 4/4, dashed
                  unknown)
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge tone="risk-low" text="Low risk" />
                  <Badge tone="risk-moderate" text="Moderate risk" />
                  <Badge tone="risk-high" text="High risk" />
                  <Badge tone="risk-very-high" text="Very high risk" />
                  <Badge tone="risk-unknown" text="Insufficient data" />
                </div>
              </div>

              <div className="space-y-2">
                <p className="type-label text-[var(--color-text-secondary)]">
                  Provenance &amp; operational tones (sm &amp; md)
                </p>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Badge tone="neutral" text="MEASURED" size="sm" />
                  <Badge tone="info" text="IMPORTED" />
                  <Badge tone="success" text="COMMUNITY-VERIFIED" />
                  <Badge tone="warning" text="DELAYED" />
                  <Badge tone="error" text="OFFLINE" />
                  <Badge tone="inferred" text="INFERRED" />
                  <Badge tone="simulated" text="SIMULATED" />
                </div>
              </div>
            </div>
          </Panel>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Panel
              title="Default panel with live state switch"
              eyebrow="Panel variant: default"
              isLoading={panelStateMode === 'loading'}
              error={
                panelStateMode === 'error'
                  ? 'We could not reach the station feed. Your filters are preserved.'
                  : undefined
              }
              onRetry={() => setPanelStateMode('ready')}
              actions={
                <SegmentedControl
                  ariaLabel="Panel state preview"
                  value={panelStateMode}
                  onChange={(v) => setPanelStateMode(v as 'ready' | 'loading' | 'error')}
                  options={[
                    { value: 'ready', label: 'Ready' },
                    { value: 'loading', label: 'Loading' },
                    { value: 'error', label: 'Error' },
                  ]}
                />
              }
              footer="Source: Station A · Updated 3 March, 14:00 UTC"
            >
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="type-eyebrow text-[var(--color-text-muted)]">Turbidity</p>
                  <p className="type-metric-l mt-1">
                    14.2 <span className="type-body-s text-[var(--color-text-muted)]">NTU</span>
                  </p>
                </div>
                <Badge tone="neutral" text="MEASURED" />
              </div>
            </Panel>

            <Panel
              variant="editorial"
              eyebrow="Panel variant: editorial (parchment)"
              title="Methodology & limitations"
              footer="Version TS-1 · Documented limitations always remain visible."
            >
              <p className="type-body-m text-[var(--color-text-primary)]">
                These readings describe selected physical and chemical properties. They do not show
                whether water is safe to drink or use.
              </p>
            </Panel>

            <Panel
              variant="inferred"
              eyebrow="Panel variant: inferred (dashed edge)"
              title="Analytical risk indication"
              provenanceSummary={<Badge tone="inferred" text="INFERRED" size="sm" />}
            >
              <p className="type-body-m text-[var(--color-text-secondary)]">
                An analytical estimate, not a certified scientific conclusion. Model inferences are
                visually distinguished by dashed borders and hollow diamond glyphs.
              </p>
            </Panel>

            <Panel
              variant="dark"
              eyebrow="Panel variant: dark"
              title="Satellite & imagery viewer container"
              actions={<Button variant="onDark" size="sm">Compare dates</Button>}
            >
              <p className="type-body-m text-[var(--color-text-secondary)]">
                Charcoal surfaces reserve high contrast for editorial heroes, map chrome, and
                imagery viewers without inverting the whole application.
              </p>
            </Panel>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="type-heading-s">Alerts &amp; Connectivity Banners</p>
              <div className="flex items-center gap-2">
                {!showInfoAlert && (
                  <Button variant="secondary" size="sm" onClick={() => setShowInfoAlert(true)}>
                    Restore info alert
                  </Button>
                )}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setOfflineRestored((prev) => !prev)}
                >
                  Toggle offline / restored
                </Button>
              </div>
            </div>

            <OfflineBanner
              isRestored={offlineRestored}
              onRetry={() =>
                pushToast({ tone: 'info', message: 'Checked connection status.' })
              }
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {showInfoAlert && (
                <Alert
                  tone="info"
                  title="Imported feed note"
                  message="External station metadata is shown as supplied by the sample fixture."
                  onDismiss={() => setShowInfoAlert(false)}
                />
              )}
              <Alert
                tone="success"
                title="Draft saved locally"
                message="Your observation draft is stored on this device only."
              />
              <Alert
                tone="warning"
                title="Incomplete monitoring window"
                message="Only 62% of expected readings are present. Averages may be misleading."
              />
              <Alert
                tone="error"
                isUrgent
                title="Upload failed"
                message="Photo 2 could not be read. Your report text is preserved."
                action={{
                  label: 'Retry upload',
                  onClick: () =>
                    pushToast({ tone: 'info', message: 'Upload retry triggered in preview.' }),
                }}
              />
            </div>
          </div>
        </section>

        {/* ================================================================
            SECTION 6: OVERLAYS, PROGRESS & SYSTEM STATES
           ================================================================ */}
        <section id="states" className="space-y-8 scroll-mt-24">
          <div className="space-y-1">
            <p className="type-eyebrow text-[var(--color-text-accent)]">
              06 · Overlays, Progress &amp; States
            </p>
            <h2 className="type-display-m text-[var(--color-text-primary)]">
              Dialogs, drawers, toasts, skeletons, empty states, and error recovery
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel title="Interactive Overlays & Toasts" className="lg:col-span-6">
              <div className="space-y-5">
                <div className="flex flex-wrap gap-3">
                  <Button variant="primary" onClick={() => setDialogOpen(true)}>
                    Open Dialog
                  </Button>
                  <Button variant="secondary" onClick={() => setConfirmOpen(true)}>
                    Open ConfirmDialog
                  </Button>
                  <Button variant="danger" onClick={() => setTypedConfirmOpen(true)}>
                    Typed ConfirmDialog
                  </Button>
                  <Button
                    variant="secondary"
                    leadingIcon={<SlidersHorizontal className="h-4 w-4" />}
                    onClick={() => {
                      setDrawerPlacement('right');
                      setDrawerOpen(true);
                    }}
                  >
                    Side Drawer
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setDrawerPlacement('bottom');
                      setDrawerOpen(true);
                    }}
                  >
                    Bottom Sheet
                  </Button>
                </div>

                <div className="border-t border-[var(--color-border-subtle)] pt-4 space-y-2">
                  <p className="type-label text-[var(--color-text-secondary)]">
                    Toast notifications (max 3 visible; errors persist)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        pushToast({
                          tone: 'success',
                          message: 'Observation saved to local drafts.',
                          action: { label: 'View', onClick: () => setDrawerOpen(true) },
                        })
                      }
                    >
                      Success Toast
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        pushToast({ tone: 'info', message: 'Citation copied to clipboard.' })
                      }
                    >
                      Info Toast
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        pushToast({
                          tone: 'warning',
                          message: 'Reviewer lock expires in 2 minutes.',
                        })
                      }
                    >
                      Warning Toast
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        pushToast({
                          tone: 'error',
                          message: 'Could not save configuration. Your edits remain open.',
                        })
                      }
                    >
                      Persistent Error Toast
                    </Button>
                  </div>
                </div>
              </div>
            </Panel>

            <Panel title="ProgressBar variants" className="lg:col-span-6">
              <div className="space-y-5">
                <ProgressBar
                  label="Evidence upload progress (determinate)"
                  value={progressValue}
                  max={100}
                />
                <div className="flex items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setProgressValue((v) => Math.max(0, v - 16))}
                  >
                    −16%
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setProgressValue((v) => Math.min(100, v + 16))}
                  >
                    +16%
                  </Button>
                </div>
                <ProgressBar
                  label="Checking data availability (indeterminate)"
                  variant="indeterminate"
                />
                <ProgressBar
                  label="Photo 2 upload stalled"
                  value={42}
                  max={100}
                  state="error"
                />
              </div>
            </Panel>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Panel title="Skeleton shapes" className="lg:col-span-4">
              <div className="space-y-4">
                <SegmentedControl
                  ariaLabel="Skeleton shape"
                  value={skeletonShape}
                  onChange={(v) => setSkeletonShape(v as 'text' | 'panel' | 'chart' | 'table')}
                  options={[
                    { value: 'text', label: 'Text' },
                    { value: 'panel', label: 'Panel' },
                    { value: 'chart', label: 'Chart' },
                    { value: 'table', label: 'Table' },
                  ]}
                />
                <Skeleton shape={skeletonShape} label={`Loading ${skeletonShape} preview`} />
              </div>
            </Panel>

            <Panel title="EmptyState variants" className="lg:col-span-4">
              <div className="space-y-4">
                <SegmentedControl
                  ariaLabel="Empty state icon"
                  value={emptyVariant}
                  onChange={(v) => setEmptyVariant(v as 'contour' | 'search' | 'not-connected')}
                  options={[
                    { value: 'contour', label: 'Empty' },
                    { value: 'search', label: 'Search' },
                    { value: 'not-connected', label: 'Offline API' },
                  ]}
                />
                <EmptyState
                  icon={emptyVariant}
                  title={
                    emptyVariant === 'search'
                      ? "No results for 'riverbank'"
                      : emptyVariant === 'not-connected'
                        ? 'Satellite source not connected'
                        : 'No water monitoring locations here yet'
                  }
                  reason={
                    emptyVariant === 'search'
                      ? 'Try removing a category filter or broadening the date window.'
                      : emptyVariant === 'not-connected'
                        ? 'Live imagery ingestion is not connected in this prototype.'
                        : 'Stations appear after an administrator configures this region.'
                  }
                  action={{
                    label:
                      emptyVariant === 'search'
                        ? 'Clear filters'
                        : emptyVariant === 'not-connected'
                          ? 'View sample imagery'
                          : 'Report a concern',
                    onClick: () =>
                      pushToast({ tone: 'info', message: 'EmptyState action clicked.' }),
                  }}
                />
              </div>
            </Panel>

            <Panel title="ErrorState variants" className="lg:col-span-4">
              <div className="space-y-4">
                <SegmentedControl
                  ariaLabel="Error state kind"
                  value={errorKind}
                  onChange={(v) =>
                    setErrorKind(
                      v as 'network' | 'permission' | 'server' | 'not-connected',
                    )
                  }
                  options={[
                    { value: 'network', label: 'Network' },
                    { value: 'permission', label: 'Access' },
                    { value: 'server', label: 'Server' },
                    { value: 'not-connected', label: 'Offline' },
                  ]}
                />
                <ErrorState
                  kind={errorKind}
                  message={
                    errorKind === 'permission'
                      ? 'This page requires reviewer access. Your role is currently Community member.'
                      : errorKind === 'not-connected'
                        ? 'No analysis model is connected in this environment.'
                        : errorKind === 'server'
                          ? 'Your selections are saved. Try again in a moment.'
                          : 'We could not load this module. Check your connection and retry.'
                  }
                  referenceId={errorKind === 'server' ? 'ERR-SAMPLE-104' : undefined}
                  isRetrying={isRetrying}
                  onRetry={errorKind !== 'permission' ? handleRetrySimulation : undefined}
                  secondaryAction={{
                    label: errorKind === 'permission' ? 'Request access' : 'Go back',
                    onClick: () =>
                      pushToast({ tone: 'info', message: 'Secondary recovery action triggered.' }),
                  }}
                />
              </div>
            </Panel>
          </div>
        </section>

        {/* ================================================================
            SECTION 7: PHASE 3 — DATA PROVENANCE, CHARTFRAME & ENVIRONMENTALMAP
           ================================================================ */}
        <section id="provenance-charts-maps" className="space-y-8 scroll-mt-24">
          <div className="space-y-1">
            <p className="type-eyebrow text-[var(--color-text-accent)]">
              07 · Phase 3 Foundation
            </p>
            <h2 className="type-display-m text-[var(--color-text-primary)]">
              Data Provenance, ChartFrame, and EnvironmentalMap
            </h2>
            <p className="type-body-m text-[var(--color-text-secondary)] max-w-[70ch]">
              Strict §15 display order (origin → review state → quality), explicit
              unavailable values that never coerce to zero, accessible tables, and scroll-safe maps.
            </p>
          </div>

          {/* 7A: DataProvenanceLabel Combinations */}
          <Panel
            eyebrow="Provenance combinations (§15.3)"
            title="DataProvenanceLabel & StationStatusBadge"
            actions={
              <SegmentedControl
                ariaLabel="Provenance display variant"
                value={provenanceVariant}
                onChange={(v) => setProvenanceVariant(v as 'chip' | 'inline' | 'detailed')}
                options={[
                  { value: 'chip', label: 'Chip' },
                  { value: 'inline', label: 'Inline' },
                  { value: 'detailed', label: 'Detailed' },
                ]}
              />
            }
            footer={`Aggregate check (§15.5): ${aggregateSummary.summaryText} — carries SIMULATED because one or more inputs are simulated.`}
          >
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {provenanceCombinations.map((item) => (
                  <div
                    key={item.title}
                    className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-canvas)]/50 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="type-heading-s text-[var(--color-text-primary)]">
                          {item.title}
                        </h3>
                        <p className="type-body-s text-[var(--color-text-muted)]">{item.note}</p>
                      </div>
                    </div>
                    <DataProvenanceLabel provenance={item.context} variant={provenanceVariant} />
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[var(--color-border-subtle)]">
                <MeasurementValue
                  variant="card"
                  parameter="Sample Creek pH (Measured)"
                  value={7.2}
                  unit="pH"
                  provenance={provenanceCombinations[0].context}
                />
                <MeasurementValue
                  variant="card"
                  parameter="East Channel Conductivity (Null)"
                  value={null}
                  unit="µS/cm"
                  provenance={provenanceCombinations[5].context}
                />
                <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] space-y-3">
                  <span className="type-eyebrow text-[var(--color-text-muted)]">
                    Station status &amp; SIMULATED rule (§20.6)
                  </span>
                  <div className="flex flex-wrap gap-2">
                    <StationStatusBadge
                      status="ONLINE"
                      mode="SIMULATED"
                      lastSeenAt="2026-12-10T14:00:00Z"
                    />
                    <StationStatusBadge
                      status="ONLINE"
                      mode="PHYSICAL"
                      lastSeenAt="2026-12-10T14:00:00Z"
                    />
                    <StationStatusBadge
                      status="DELAYED"
                      mode="PHYSICAL"
                      lastSeenAt="2026-12-10T06:00:00Z"
                    />
                    <StationStatusBadge
                      status="OFFLINE"
                      mode="PHYSICAL"
                      lastSeenAt="2026-12-09T18:15:00Z"
                    />
                  </div>
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    Even when raw status is ONLINE, mode SIMULATED displays as Simulated.
                  </p>
                </div>
              </div>

              <ProvenanceSummary
                provenance={provenanceCombinations[4].context}
                precisionM={25}
                coverage="Area 1 — Sample Creek Basin"
              />
            </div>
          </Panel>

          {/* 7B: ChartFrame Showcase */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="type-heading-m text-[var(--color-text-primary)]">
                  ChartFrame (observed, inferred forecast, gap preservation &amp; table alternative)
                </h3>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  Test state transitions, toggle series visibility, or switch to the accessible data
                  table.
                </p>
              </div>
              <SegmentedControl
                ariaLabel="Chart preview state"
                value={chartStateMode}
                onChange={(v) =>
                  setChartStateMode(v as 'ready' | 'loading' | 'empty' | 'error' | 'unavailable')
                }
                options={[
                  { value: 'ready', label: 'Populated' },
                  { value: 'loading', label: 'Loading' },
                  { value: 'empty', label: 'Empty' },
                  { value: 'error', label: 'Error' },
                  { value: 'unavailable', label: 'Unavailable' },
                ]}
              />
            </div>

            <ChartFrame
              title="Dissolved Oxygen & 24h Model Forecast — Station A"
              description="Observed probe readings (06:00 UTC telemetry gap intentionally unbroken) paired with dashed INFERRED forecast and 80% uncertainty band."
              metric="Dissolved oxygen"
              unit="mg/L"
              locationLabel="Station A — Creek Weir"
              timeRangeLabel="2026-12-10 02:00 to 12-11 02:00"
              timezoneLabel="UTC"
              lastUpdatedAt="2026-12-10T14:00:00Z"
              status={chartStateMode}
              onRetry={() => {
                setChartStateMode('ready');
                pushToast({ tone: 'info', message: 'Chart reloaded from local repository.' });
              }}
              onExport={() =>
                pushToast({
                  tone: 'success',
                  message: 'Export schema prepared with UTC timestamps and origin.',
                })
              }
              provenance={{
                origin: 'INFERRED',
                sourceName: 'Station A + Forecast Engine',
                observedAt: '2026-12-10T14:00:00Z',
                isDemo: true,
                isSimulated: true,
                quality: 'GOOD',
                confidence: 'MEDIUM',
                confidenceReason: '80% interval widens across the 24h synthetic horizon.',
                method: 'Seasonal-AR v0.1',
              }}
              series={previewChartSeries}
              referenceBand={{
                min: 6.0,
                max: 9.0,
                label: 'Reference band (6.0–9.0 mg/L)',
              }}
            />
          </div>

          {/* 7C: EnvironmentalMap Showcase */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="type-heading-m text-[var(--color-text-primary)]">
                  EnvironmentalMap (provider-agnostic, shape-coded layers &amp; list fallback)
                </h3>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  Switch states (error auto-opens accessible List view), toggle layers, or click a
                  marker to inspect provenance and privacy precision.
                </p>
              </div>
              <SegmentedControl
                ariaLabel="Map preview state"
                value={mapStateMode}
                onChange={(v) =>
                  setMapStateMode(v as 'ready' | 'loading' | 'empty' | 'error' | 'unavailable')
                }
                options={[
                  { value: 'ready', label: 'Populated' },
                  { value: 'loading', label: 'Loading' },
                  { value: 'empty', label: 'Empty' },
                  { value: 'error', label: 'Error' },
                  { value: 'unavailable', label: 'Unavailable' },
                ]}
              />
            </div>

            <EnvironmentalMap
              title="Sample Creek & Ridge Plot Layers"
              areaLabel="Sample Area — Illustrative Coordinates"
              markers={demoMapMarkers}
              status={mapStateMode}
              onRetry={() => {
                setMapStateMode('ready');
                pushToast({ tone: 'info', message: 'Map layers restored from local repository.' });
              }}
              onOpenMarkerRecord={(marker) =>
                pushToast({
                  tone: 'info',
                  message: `Selected ${marker.title} (${marker.linkedRoute}).`,
                })
              }
            />
          </div>
        </section>
      </main>

      <footer className="surface-dark mt-16 bg-[var(--color-bg-canvas)] border-t border-[var(--color-border-subtle)] py-10">
        <div className="max-w-[1440px] mx-auto px-4 md:px-8 lg:px-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <Wordmark size="sm" />
          <p className="type-body-s text-[var(--color-text-muted)]">
            Phase 1 Component Preview · Design system tokens and primitives verified against the
            Master Blueprint.
          </p>
        </div>
      </footer>

      {/* Dialog Preview */}
      <Dialog
        isOpen={dialogOpen}
        onClose={() => setDialogOpen(false)}
        title="About Data Provenance"
        description="How EcoSphere AI distinguishes sources and limitations."
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialogOpen(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                setDialogOpen(false);
                pushToast({ tone: 'success', message: 'Confirmed dialog review.' });
              }}
            >
              Understood
            </Button>
          </>
        }
      >
        <div className="space-y-3 type-body-m text-[var(--color-text-secondary)]">
          <p>
            Every measurement carries a single origin label (Measured, Imported, Community-reported,
            Calculated, Inferred, or Unavailable) alongside its timestamp and quality flag.
          </p>
          <p>
            Focus stays trapped inside this dialog while open, Escape closes it, and focus returns
            to the button that opened it.
          </p>
        </div>
      </Dialog>

      {/* ConfirmDialog Preview */}
      <ConfirmDialog
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          setConfirmOpen(false);
          pushToast({ tone: 'warning', message: 'Report withdrawn in preview.' });
        }}
        title="Withdraw this report?"
        consequence="Reviewers will stop assessing this report. This action cannot be undone."
        confirmLabel="Withdraw report"
        tone="danger"
      />

      {/* Typed ConfirmDialog Preview */}
      <ConfirmDialog
        isOpen={typedConfirmOpen}
        onClose={() => setTypedConfirmOpen(false)}
        onConfirm={() => {
          setTypedConfirmOpen(false);
          pushToast({ tone: 'info', message: 'Typed confirmation verified in preview.' });
        }}
        title="Delete Device?"
        consequence="Past readings are kept and marked as from a retired device. Type DELETE to confirm."
        confirmLabel="Delete device"
        requiredText="DELETE"
        tone="danger"
      />

      {/* Drawer / Bottom Sheet Preview */}
      <Drawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        placement={drawerPlacement}
        title="Station A — Measurement Detail"
        description="Illustrative record demonstrating drawer and bottom sheet layout."
        footer={
          <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
            Close panel
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral" text="MEASURED" />
            <Badge tone="success" text="GOOD" />
          </div>
          <dl className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
            <div className="px-3.5 py-2.5 flex justify-between gap-4">
              <dt className="type-body-s text-[var(--color-text-muted)]">Parameter</dt>
              <dd className="type-body-s font-medium">Dissolved oxygen</dd>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-4">
              <dt className="type-body-s text-[var(--color-text-muted)]">Value</dt>
              <dd className="type-mono-s">6.8 mg/L</dd>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-4">
              <dt className="type-body-s text-[var(--color-text-muted)]">Observed</dt>
              <dd className="type-mono-s">2026-12-10 13:30 UTC</dd>
            </div>
            <div className="px-3.5 py-2.5 flex justify-between gap-4">
              <dt className="type-body-s text-[var(--color-text-muted)]">Method</dt>
              <dd className="type-body-s">Optical probe (sample fixture)</dd>
            </div>
          </dl>
          <p className="type-body-s text-[var(--color-text-muted)] flex items-center gap-1.5">
            <FlaskConical className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Example fixture only — not a live or real environmental measurement.</span>
          </p>
        </div>
      </Drawer>
    </div>
  );
};
