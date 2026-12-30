import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CircleMarker,
  ImageOverlay,
  MapContainer,
  Polygon,
  Polyline,
  Rectangle,
  TileLayer,
  Tooltip as LeafletTooltip,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLngBoundsExpression } from 'leaflet';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  Droplets,
  GitBranch,
  Layers,
  MapPin,
  Play,
  RefreshCw,
  Search,
  Square,
  Trash2,
  Upload,
  Waves,
  XCircle,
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
  Checkbox,
  EmptyState,
  Panel,
  ProgressBar,
  Select,
  Tabs,
  TextField,
  useToast,
} from '../../components/ui';
import {
  HYDROLOGY_STUDY_PRESETS,
  type ConditioningMethod,
  type DemDatasetMetadata,
  type HydrologyAnalysisRunSummary,
  type HydrologyJobRecord,
  type HydrologyPoint,
  type SavedHydrologyAnalysisRecord,
} from '../../server/hydrology/hydrologyTypes';
import {
  cancelHydrologyJob,
  deleteHydrologyAnalysis,
  fetchAuthenticatedArtifactBlob,
  fetchHydrologyStatus,
  fetchIntegrationSites,
  fetchOsmWaterways,
  fileToBase64,
  getHydrologyAnalysis,
  listDemDatasets,
  listHydrologyAnalyses,
  pollHydrologyJob,
  searchDemGranules,
  submitHydrologyJob,
  triggerArtifactDownload,
  uploadDemGeoTiff,
  type DemSearchResponse,
  type HydrologyStatusResponse,
  type IntegrationSitesResponse,
  type OsmWaterwaysResponse,
} from './hydrologyService';

type MapTool = 'pan' | 'rectangle' | 'outlet' | 'source' | 'target';
type OverlayKind = 'none' | 'ELEVATION_PNG' | 'HILLSHADE_PNG' | 'SLOPE_PNG' | 'FLOW_ACC_PNG' | 'WATERSHED_PNG';

const CONFIDENCE_TONE: Record<string, 'success' | 'info' | 'warning' | 'error' | 'neutral'> = {
  HIGH_MODEL_SUPPORT: 'success',
  MODERATE_MODEL_SUPPORT: 'info',
  LOW_MODEL_SUPPORT: 'warning',
  INSUFFICIENT_DATA: 'error',
};

const CONNECTIVITY_TONE: Record<string, 'success' | 'info' | 'warning' | 'error' | 'neutral'> = {
  CONNECTED_UPSTREAM_TO_DOWNSTREAM: 'success',
  CONNECTED_DOWNSTREAM_TO_UPSTREAM: 'info',
  NOT_CONNECTED_IN_DERIVED_NETWORK: 'neutral',
  INSUFFICIENT_DEM_COVERAGE: 'error',
  UNRESOLVED_FLAT_TERRAIN: 'warning',
  OUTLET_NOT_ON_VALID_NETWORK: 'warning',
  LOW_CONFIDENCE_CONNECTIVITY: 'warning',
  MODEL_VALIDATION_REQUIRED: 'warning',
};

function strahlerColor(order: number): string {
  if (order >= 4) return '#0b4a6e';
  if (order === 3) return '#0f6a99';
  if (order === 2) return '#1d8ec2';
  return '#4aaed4';
}

function MapFitBounds({ bbox }: { bbox: [number, number, number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(
      [
        [bbox[1], bbox[0]],
        [bbox[3], bbox[2]],
      ],
      { padding: [24, 24], maxZoom: 13 },
    );
  }, [bbox[0], bbox[1], bbox[2], bbox[3], map]);
  return null;
}

const MapInteractionHandler: React.FC<{
  tool: MapTool;
  rectStart: [number, number] | null;
  onSetRectStart: (pt: [number, number] | null) => void;
  onCompleteRect: (bbox: [number, number, number, number]) => void;
  onPickPoint: (role: 'outlet' | 'source' | 'target', pt: HydrologyPoint) => void;
  onCursorMove: (pt: { lat: number; lng: number } | null) => void;
}> = ({ tool, rectStart, onSetRectStart, onCompleteRect, onPickPoint, onCursorMove }) => {
  useMapEvents({
    mousemove(e) {
      onCursorMove({ lat: e.latlng.lat, lng: e.latlng.lng });
    },
    mouseout() {
      onCursorMove(null);
    },
    click(e) {
      const lat = Number(e.latlng.lat.toFixed(5));
      const lng = Number(e.latlng.lng.toFixed(5));
      if (tool === 'rectangle') {
        if (!rectStart) {
          onSetRectStart([lat, lng]);
        } else {
          const minLat = Math.min(rectStart[0], lat);
          const maxLat = Math.max(rectStart[0], lat);
          const minLon = Math.min(rectStart[1], lng);
          const maxLon = Math.max(rectStart[1], lng);
          onSetRectStart(null);
          if (maxLon - minLon > 0.005 && maxLat - minLat > 0.005) {
            onCompleteRect([
              Number(minLon.toFixed(5)),
              Number(minLat.toFixed(5)),
              Number(maxLon.toFixed(5)),
              Number(maxLat.toFixed(5)),
            ]);
          }
        }
      } else if (tool === 'outlet' || tool === 'source' || tool === 'target') {
        onPickPoint(tool, {
          lat,
          lng,
          label:
            tool === 'outlet'
              ? `Outlet (${lat.toFixed(4)}, ${lng.toFixed(4)})`
              : tool === 'source'
                ? `Source A (${lat.toFixed(4)}, ${lng.toFixed(4)})`
                : `Target B (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          sourceType: 'MANUAL_TEST_POINT',
        });
      }
    },
  });
  return null;
};

export interface HydrologyIntelligencePageProps {
  routeMeta: RouteMeta;
}

export const HydrologyIntelligencePage: React.FC<HydrologyIntelligencePageProps> = ({ routeMeta }) => {
  const { firebaseUid, isDemoMode, emailVerified, roles } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isFirebaseSignedIn = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);
  const canUseAdvanced = hasAnyRole(roles, ['researcher', 'reviewer', 'admin']);

  const [statusData, setStatusData] = useState<HydrologyStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<string>('data');

  const [selectedPresetId, setSelectedPresetId] = useState<string>(HYDROLOGY_STUDY_PRESETS[0].id);
  const [aoiLabel, setAoiLabel] = useState<string>(HYDROLOGY_STUDY_PRESETS[0].label);
  const [bbox, setBbox] = useState<[number, number, number, number]>(HYDROLOGY_STUDY_PRESETS[0].bbox);
  const [bufferKm, setBufferKm] = useState<string>('2');
  const [conditioningMethod, setConditioningMethod] = useState<ConditioningMethod>('PRIORITY_FLOOD_EPSILON');
  const [includeMfdCheck, setIncludeMfdCheck] = useState<boolean>(false);
  const [streamThresholdKm2, setStreamThresholdKm2] = useState<string>(
    String(HYDROLOGY_STUDY_PRESETS[0].defaultStreamThresholdKm2),
  );
  const [maxSnapDistanceM, setMaxSnapDistanceM] = useState<string>('450');
  const [includeOsmRef, setIncludeOsmRef] = useState<boolean>(false);
  const [includeCrossCheck, setIncludeCrossCheck] = useState<boolean>(true);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>('');

  const [mapTool, setMapTool] = useState<MapTool>('pan');
  const [rectStart, setRectStart] = useState<[number, number] | null>(null);
  const [cursorCoord, setCursorCoord] = useState<{ lat: number; lng: number } | null>(null);

  const [outletPoint, setOutletPoint] = useState<HydrologyPoint | null>(
    HYDROLOGY_STUDY_PRESETS[0].suggestedOutlet ?? null,
  );
  const [sourcePoint, setSourcePoint] = useState<HydrologyPoint | null>(null);
  const [targetPoint, setTargetPoint] = useState<HydrologyPoint | null>(null);

  const [overlayKind, setOverlayKind] = useState<OverlayKind>('FLOW_ACC_PNG');
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.72);
  const [showStreams, setShowStreams] = useState<boolean>(true);
  const [showWatershed, setShowWatershed] = useState<boolean>(true);
  const [showOsmLayer, setShowOsmLayer] = useState<boolean>(false);
  const [overlayBlobUrl, setOverlayBlobUrl] = useState<string | null>(null);
  const overlayUrlRef = useRef<string | null>(null);

  const [demSearchResult, setDemSearchResult] = useState<DemSearchResponse | null>(null);
  const [searchingDem, setSearchingDem] = useState(false);
  const [osmData, setOsmData] = useState<OsmWaterwaysResponse | null>(null);
  const [loadingOsm, setLoadingOsm] = useState(false);

  const [uploadedDatasets, setUploadedDatasets] = useState<DemDatasetMetadata[]>([]);
  const [uploadingDem, setUploadingDem] = useState(false);
  const [uploadUnits, setUploadUnits] = useState<'meters' | 'feet'>('meters');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeJob, setActiveJob] = useState<HydrologyJobRecord | null>(null);
  const [runningJob, setRunningJob] = useState(false);
  const [activeAnalysis, setActiveAnalysis] = useState<SavedHydrologyAnalysisRecord | null>(null);
  const [savedRuns, setSavedRuns] = useState<HydrologyAnalysisRunSummary[]>([]);
  const [integrationSites, setIntegrationSites] = useState<IntegrationSitesResponse | null>(null);

  const loadStatus = useCallback(async () => {
    setStatusLoading(true);
    const res = await fetchHydrologyStatus();
    if (res.ok && res.data) {
      setStatusData(res.data);
    } else {
      pushToast({
        tone: 'error',
        message: res.error?.message ?? 'Hydrology status check failed — could not probe DEM providers.',
      });
    }
    setStatusLoading(false);
  }, [pushToast]);

  const loadUserWorkspaceData = useCallback(async () => {
    if (!isFirebaseSignedIn) return;
    const [runsRes, dsRes, sitesRes] = await Promise.all([
      listHydrologyAnalyses(),
      listDemDatasets(),
      fetchIntegrationSites(),
    ]);
    if (runsRes.ok && runsRes.data) setSavedRuns(runsRes.data.analyses);
    if (dsRes.ok && dsRes.data) setUploadedDatasets(dsRes.data.datasets);
    if (sitesRes.ok && sitesRes.data) setIntegrationSites(sitesRes.data);
  }, [isFirebaseSignedIn]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    void loadUserWorkspaceData();
  }, [loadUserWorkspaceData]);

  // Fetch authenticated PNG overlay blob whenever active analysis or overlayKind changes
  useEffect(() => {
    if (overlayUrlRef.current) {
      URL.revokeObjectURL(overlayUrlRef.current);
      overlayUrlRef.current = null;
    }
    if (!activeAnalysis || overlayKind === 'none' || !isFirebaseSignedIn) {
      setOverlayBlobUrl(null);
      return;
    }
    const art = activeAnalysis.artifacts.find((a) => a.kind === overlayKind);
    if (!art) {
      setOverlayBlobUrl(null);
      return;
    }
    let cancelled = false;
    void fetchAuthenticatedArtifactBlob(art.downloadUrl).then((blob) => {
      if (cancelled || !blob) return;
      const url = URL.createObjectURL(blob);
      overlayUrlRef.current = url;
      setOverlayBlobUrl(url);
    });
    return () => {
      cancelled = true;
    };
  }, [activeAnalysis, overlayKind, isFirebaseSignedIn]);

  const applyPreset = (presetId: string) => {
    const preset = HYDROLOGY_STUDY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setAoiLabel(preset.label);
    setBbox(preset.bbox);
    setStreamThresholdKm2(String(preset.defaultStreamThresholdKm2));
    setOutletPoint(preset.suggestedOutlet ?? null);
    setSourcePoint(null);
    setTargetPoint(null);
    setDemSearchResult(null);
    setOsmData(null);
    setShowOsmLayer(false);
    setSelectedDatasetId('');
  };

  const handleSearchDem = async () => {
    setSearchingDem(true);
    const res = await searchDemGranules({
      bbox,
      label: aoiLabel,
      bufferKm: Number(bufferKm) || 2,
    });
    setSearchingDem(false);
    if (res.ok && res.data) {
      setDemSearchResult(res.data);
      pushToast({
        tone: 'success',
        message: `${res.data.granules.length} SRTM 1-arc-second tile(s) cover the buffered AOI.`,
      });
    } else {
      pushToast({
        tone: 'error',
        message: res.error?.message ?? 'Unable to search DEM tiles.',
      });
    }
  };

  const handleFetchOsm = async () => {
    setLoadingOsm(true);
    const res = await fetchOsmWaterways(bbox);
    setLoadingOsm(false);
    if (res.ok && res.data) {
      setOsmData(res.data);
      setShowOsmLayer(true);
      pushToast({
        tone: 'info',
        message: res.data.note,
      });
    } else {
      pushToast({
        tone: 'warning',
        message: res.error?.message ?? 'Could not query Overpass API.',
      });
    }
  };

  const handleDemUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!isFirebaseSignedIn) {
      pushToast({ tone: 'warning', message: 'Sign in with a verified account to upload DEM files.' });
      return;
    }
    setUploadingDem(true);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await uploadDemGeoTiff({
        fileName: file.name,
        contentBase64,
        verticalUnits: uploadUnits,
        bbox,
      });
      if (res.ok && res.data) {
        setSelectedDatasetId(res.data.metadata.datasetId);
        setBbox(res.data.metadata.bbox);
        setUploadedDatasets((prev) => [res.data!.metadata, ...prev]);
        pushToast({
          tone: 'success',
          message: `DEM uploaded: ${res.data.metadata.width}×${res.data.metadata.height} raster verified (SHA-256 ${res.data.metadata.sha256.slice(0, 10)}…).`,
        });
      } else {
        pushToast({ tone: 'error', message: res.error?.message ?? 'Invalid GeoTIFF.' });
      }
    } catch (err) {
      pushToast({ tone: 'error', message: err instanceof Error ? err.message : 'File read failed.' });
    } finally {
      setUploadingDem(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRunPipeline = async () => {
    if (!isFirebaseSignedIn) {
      pushToast({
        tone: 'warning',
        message: 'Cloud terrain processing and persistence require an authenticated Firebase session.',
      });
      return;
    }

    setRunningJob(true);
    setActiveJob(null);
    const submitRes = await submitHydrologyJob({
      title: `${aoiLabel} — Watershed Analysis`,
      bbox,
      aoiLabel,
      bufferKm: Number(bufferKm) || 2,
      datasetId: selectedDatasetId || undefined,
      conditioningMethod,
      flowAlgorithm: includeMfdCheck && canUseAdvanced ? 'D8_WITH_MFD_CHECK' : 'D8',
      streamThresholdKm2: Number(streamThresholdKm2) || 1.0,
      maxSnapDistanceM: Number(maxSnapDistanceM) || 450,
      includeOsmReference: includeOsmRef,
      includeElevationCrossCheck: includeCrossCheck,
      outlet: outletPoint ?? undefined,
      sourcePoint: sourcePoint ?? undefined,
      targetPoint: targetPoint ?? undefined,
    });

    if (!submitRes.ok || !submitRes.data) {
      setRunningJob(false);
      pushToast({
        tone: 'error',
        message: submitRes.error?.message ?? 'Unable to queue hydrology job.',
      });
      return;
    }

    const jobId = submitRes.data.job.id;
    setActiveJob(submitRes.data.job);

    for (let attempt = 0; attempt < 90; attempt++) {
      await new Promise((r) => setTimeout(r, 800));
      const pollRes = await pollHydrologyJob(jobId);
      if (!pollRes.ok || !pollRes.data) continue;
      const job = pollRes.data.job;
      setActiveJob(job);
      if (job.status === 'COMPLETED' && job.analysisRunId) {
        const analysisRes = await getHydrologyAnalysis(job.analysisRunId);
        if (analysisRes.ok && analysisRes.data) {
          setActiveAnalysis(analysisRes.data.analysis);
          if (analysisRes.data.analysis.watersheds.length > 0) {
            setOverlayKind('WATERSHED_PNG');
            setActiveTab('watersheds');
          } else {
            setOverlayKind('FLOW_ACC_PNG');
            setActiveTab('terrain');
          }
          if (analysisRes.data.analysis.connectivityResults.length > 0) {
            setActiveTab('connectivity');
          }
          void loadUserWorkspaceData();
          pushToast({
            tone: 'success',
            message: `Run ${job.analysisRunId} saved with ${analysisRes.data.analysis.artifacts.length} verified artifacts.`,
          });
        }
        setRunningJob(false);
        return;
      }
      if (job.status === 'FAILED' || job.status === 'CANCELLED') {
        setRunningJob(false);
        pushToast({
          tone: job.status === 'CANCELLED' ? 'info' : 'error',
          message: job.error?.message ?? job.currentStageMessage,
        });
        return;
      }
    }
    setRunningJob(false);
  };

  const handleCancelJob = async () => {
    if (!activeJob) return;
    await cancelHydrologyJob(activeJob.id);
    setRunningJob(false);
  };

  const handleOpenSavedRun = async (runId: string) => {
    const res = await getHydrologyAnalysis(runId);
    if (res.ok && res.data) {
      setActiveAnalysis(res.data.analysis);
      setBbox(res.data.analysis.parameters.aoi.bbox);
      setAoiLabel(res.data.analysis.aoiLabel);
      setOverlayKind(res.data.analysis.watersheds.length > 0 ? 'WATERSHED_PNG' : 'FLOW_ACC_PNG');
      pushToast({ tone: 'info', message: `Loaded saved run ${runId}.` });
    }
  };

  const handleDeleteSavedRun = async (runId: string) => {
    const res = await deleteHydrologyAnalysis(runId);
    if (res.ok) {
      setSavedRuns((prev) => prev.filter((r) => r.id !== runId));
      if (activeAnalysis?.id === runId) setActiveAnalysis(null);
      pushToast({ tone: 'info', message: `Removed run ${runId} and its artifacts.` });
    }
  };

  const activeBounds: LatLngBoundsExpression | null = useMemo(() => {
    const b = activeAnalysis?.bbox ?? bbox;
    return [
      [b[1], b[0]],
      [b[3], b[2]],
    ];
  }, [activeAnalysis, bbox]);

  const workflowSteps = useMemo(
    () => [
      { label: '1. Area', done: Boolean(bbox) },
      { label: '2. DEM', done: Boolean(demSearchResult || selectedDatasetId || activeAnalysis) },
      { label: '3. Condition', done: Boolean(activeAnalysis) },
      { label: '4. Drainage', done: Boolean(activeAnalysis?.streamNetwork) },
      { label: '5. Watershed', done: Boolean(activeAnalysis?.watersheds.length) },
      { label: '6. Connectivity', done: Boolean(activeAnalysis?.connectivityResults.length) },
      { label: '7. Export', done: Boolean(activeAnalysis?.artifacts.length) },
    ],
    [bbox, demSearchResult, selectedDatasetId, activeAnalysis],
  );

  const primaryWatershed = activeAnalysis?.watersheds[0] ?? null;
  const primaryConnectivity = activeAnalysis?.connectivityResults[0] ?? null;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-5">
        {/* Readiness Banner */}
        <Panel>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 type-label text-[var(--color-text-primary)]">
                  <GitBranch className="h-4 w-4 text-[var(--color-action-primary)]" aria-hidden="true" />
                  Hydrological Terrain Engine
                </span>
                <Badge
                  tone={statusData?.primaryDemStatus === 'DEM_READY' ? 'success' : statusLoading ? 'neutral' : 'warning'}
                  text={statusLoading ? 'Checking DEM…' : statusData?.primaryDemStatus ?? 'UNKNOWN'}
                />
                {activeAnalysis && (
                  <Badge
                    tone={CONFIDENCE_TONE[activeAnalysis.confidenceCategory] ?? 'neutral'}
                    text={activeAnalysis.confidenceCategory}
                  />
                )}
              </div>
              <p className="type-body-s text-[var(--color-text-secondary)] max-w-3xl">
                {aoiLabel} · Bounds [{bbox.map((v) => v.toFixed(3)).join(', ')}] · Buffer {bufferKm} km · Native TypeScript D8/Priority-Flood engine (no external binaries).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/app/monitoring/satellite"
                className="type-body-s text-[var(--color-text-accent)] hover:underline inline-flex items-center gap-1"
              >
                Open Satellite Analysis <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
              <Button variant="secondary" size="sm" onClick={() => void loadStatus()} leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}>
                Refresh providers
              </Button>
            </div>
          </div>

          {/* 7-Step Guided Workflow Strip */}
          <div className="mt-4 pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center gap-2">
            {workflowSteps.map((s) => (
              <span
                key={s.label}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[var(--radius-xs)] type-mono-s border ${
                  s.done
                    ? 'border-[var(--color-success)]/40 bg-[var(--color-bg-success)] text-[var(--color-success)]'
                    : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)]'
                }`}
              >
                {s.done && <CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
                {s.label}
              </span>
            ))}
          </div>
        </Panel>

        {!isFirebaseSignedIn && (
          <Alert
            tone="info"
            title="Preview mode active — verified sign-in required for live terrain runs"
            message="DEM provider readiness, SRTM tile search, and OpenStreetMap waterway reference layers work immediately. Acquiring/uploading DEMs, running watershed delineation, tracing connectivity, and downloading artifacts require a verified Firebase account."
          />
        )}

        {/* Active Job Progress */}
        {activeJob && (runningJob || activeJob.status === 'FAILED' || activeJob.status === 'CANCELLED') && (
          <Panel>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Badge
                    tone={activeJob.status === 'FAILED' ? 'error' : activeJob.status === 'CANCELLED' ? 'neutral' : 'info'}
                    text={activeJob.status}
                  />
                  <span className="type-body-s text-[var(--color-text-primary)]">{activeJob.currentStageMessage}</span>
                </div>
                {runningJob && (
                  <Button variant="secondary" size="sm" onClick={() => void handleCancelJob()} leadingIcon={<XCircle className="h-3.5 w-3.5" />}>
                    Cancel
                  </Button>
                )}
              </div>
              <ProgressBar value={activeJob.progressPct} label="Hydrological processing progress" />
            </div>
          </Panel>
        )}

        {/* Main 12-Column Interactive Map + 5-Tab Workbench */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* LEFT: Interactive Map & Layer Controls */}
          <div className="xl:col-span-6 space-y-4">
            <Panel title="Study Area, Drainage & Connectivity Map" eyebrow="GEOGRAPHIC WORKSPACE">
              <div className="space-y-3">
                {/* Map Tool Strip */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'pan', label: 'Pan', icon: <Layers className="h-3.5 w-3.5" /> },
                      { id: 'rectangle', label: 'Box', icon: <Square className="h-3.5 w-3.5" /> },
                      { id: 'outlet', label: 'Outlet', icon: <Droplets className="h-3.5 w-3.5" /> },
                      { id: 'source', label: 'Source', icon: <MapPin className="h-3.5 w-3.5" /> },
                      { id: 'target', label: 'Target', icon: <Waves className="h-3.5 w-3.5" /> },
                    ] as const
                  ).map((t) => (
                    <Button
                      key={t.id}
                      size="sm"
                      variant={mapTool === t.id ? 'primary' : 'secondary'}
                      onClick={() => {
                        setMapTool(t.id);
                        setRectStart(null);
                      }}
                      leadingIcon={t.icon}
                    >
                      {t.label}
                    </Button>
                  ))}
                </div>

                {/* Preset & AOI Label */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Study Region Preset"
                    value={selectedPresetId}
                    onChange={(e) => applyPreset(e.target.value)}
                    options={HYDROLOGY_STUDY_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
                  />
                  <TextField
                    label="AOI Label"
                    value={aoiLabel}
                    onChange={(e) => setAoiLabel(e.target.value)}
                    placeholder="Study region name"
                  />
                </div>

                {/* Leaflet Map */}
                <div className="relative h-[400px] sm:h-[460px] w-full rounded-[var(--radius-m)] overflow-hidden border border-[var(--color-border-subtle)]">
                  <MapContainer
                    center={[(bbox[1] + bbox[3]) / 2, (bbox[0] + bbox[2]) / 2]}
                    zoom={11}
                    className="h-full w-full z-0"
                    scrollWheelZoom={true}
                  >
                    <TileLayer
                      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <MapFitBounds bbox={bbox} />
                    <MapInteractionHandler
                      tool={mapTool}
                      rectStart={rectStart}
                      onSetRectStart={setRectStart}
                      onCompleteRect={(next) => {
                        setBbox(next);
                        setAoiLabel(`Custom AOI (${((next[1] + next[3]) / 2).toFixed(3)}, ${((next[0] + next[2]) / 2).toFixed(3)})`);
                        setMapTool('pan');
                      }}
                      onPickPoint={(role, pt) => {
                        if (role === 'outlet') setOutletPoint(pt);
                        else if (role === 'source') setSourcePoint(pt);
                        else setTargetPoint(pt);
                        setMapTool('pan');
                      }}
                      onCursorMove={setCursorCoord}
                    />

                    {/* Requested AOI Box */}
                    <Rectangle
                      bounds={[
                        [bbox[1], bbox[0]],
                        [bbox[3], bbox[2]],
                      ]}
                      pathOptions={{ color: '#1b6b57', weight: 2, fillOpacity: 0.06 }}
                    />

                    {/* Buffered DEM Extent */}
                    {activeAnalysis && (
                      <Rectangle
                        bounds={[
                          [activeAnalysis.bbox[1], activeAnalysis.bbox[0]],
                          [activeAnalysis.bbox[3], activeAnalysis.bbox[2]],
                        ]}
                        pathOptions={{ color: '#6b7280', weight: 1, dashArray: '5 5', fillOpacity: 0 }}
                      />
                    )}

                    {/* Raster Image Overlay */}
                    {overlayBlobUrl && activeBounds && (
                      <ImageOverlay url={overlayBlobUrl} bounds={activeBounds} opacity={overlayOpacity} />
                    )}

                    {/* Optional OSM Reference Waterways (visually distinct dashed slate) */}
                    {showOsmLayer &&
                      osmData?.featureCollection.features.map((f, idx) => (
                        <Polyline
                          key={`osm-${idx}`}
                          positions={f.geometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number])}
                          pathOptions={{ color: '#64748b', weight: 2, dashArray: '4 4', opacity: 0.85 }}
                        >
                          <LeafletTooltip>
                            OSM Mapped {f.properties.waterway}: {f.properties.name || 'Unnamed'} (Reference only — ODbL)
                          </LeafletTooltip>
                        </Polyline>
                      ))}

                    {/* DEM-Derived Stream Network */}
                    {showStreams &&
                      activeAnalysis?.streamNetwork.geojson.features.map((f) => (
                        <Polyline
                          key={f.properties.reachId}
                          positions={f.geometry.coordinates.map(([lon, lat]) => [lat, lon] as [number, number])}
                          pathOptions={{
                            color: strahlerColor(f.properties.strahlerOrder),
                            weight: Math.min(5, 1.3 + f.properties.strahlerOrder * 0.8),
                            opacity: 0.9,
                          }}
                        >
                          <LeafletTooltip>
                            {f.properties.reachId} · Order {f.properties.strahlerOrder} · {f.properties.upstreamAreaKm2} km² upstream
                          </LeafletTooltip>
                        </Polyline>
                      ))}

                    {/* Delineated Watershed Boundary */}
                    {showWatershed &&
                      activeAnalysis?.watersheds.map((w) => (
                        <Polygon
                          key={w.watershedId}
                          positions={w.geometryGeoJson.geometry.coordinates[0].map(([lon, lat]) => [lat, lon] as [number, number])}
                          pathOptions={{ color: '#146b59', weight: 2.5, fillColor: '#2d8a70', fillOpacity: 0.16 }}
                        >
                          <LeafletTooltip>
                            {w.label} · {w.areaKm2} km²
                          </LeafletTooltip>
                        </Polygon>
                      ))}

                    {/* Connectivity Flow Path */}
                    {primaryConnectivity?.pathGeoJson && (
                      <Polyline
                        positions={primaryConnectivity.pathGeoJson.geometry.coordinates.map(
                          ([lon, lat]) => [lat, lon] as [number, number],
                        )}
                        pathOptions={{ color: '#d97706', weight: 4.5, opacity: 0.95 }}
                      >
                        <LeafletTooltip>
                          {primaryConnectivity.status} · {primaryConnectivity.metrics.hydrologicalPathLengthKm ?? '—'} km
                        </LeafletTooltip>
                      </Polyline>
                    )}

                    {/* Selected Outlet, Source A, Target B Markers */}
                    {outletPoint && (
                      <CircleMarker
                        center={[outletPoint.lat, outletPoint.lng]}
                        radius={7}
                        pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#146b59', fillOpacity: 1 }}
                      >
                        <LeafletTooltip permanent={false}>{outletPoint.label || 'Outlet'}</LeafletTooltip>
                      </CircleMarker>
                    )}
                    {sourcePoint && (
                      <CircleMarker
                        center={[sourcePoint.lat, sourcePoint.lng]}
                        radius={7}
                        pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#d97706', fillOpacity: 1 }}
                      >
                        <LeafletTooltip>{sourcePoint.label || 'Source A'}</LeafletTooltip>
                      </CircleMarker>
                    )}
                    {targetPoint && (
                      <CircleMarker
                        center={[targetPoint.lat, targetPoint.lng]}
                        radius={7}
                        pathOptions={{ color: '#ffffff', weight: 2, fillColor: '#0284c7', fillOpacity: 1 }}
                      >
                        <LeafletTooltip>{targetPoint.label || 'Target B'}</LeafletTooltip>
                      </CircleMarker>
                    )}
                  </MapContainer>

                  {/* Coordinate Readout */}
                  <div className="pointer-events-none absolute bottom-2 left-2 z-[400] rounded-[var(--radius-xs)] bg-[var(--color-bg-surface)]/92 border border-[var(--color-border-subtle)] px-2 py-1 type-mono-s text-[var(--color-text-secondary)]">
                    {cursorCoord
                      ? `${cursorCoord.lat.toFixed(4)}°N, ${cursorCoord.lng.toFixed(4)}°E`
                      : mapTool === 'pan'
                        ? 'Hover map for coords'
                        : `Click map to place: ${mapTool}`}
                  </div>
                </div>

                {/* Overlay & Layer Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <Select
                    label="Raster Overlay Layer"
                    value={overlayKind}
                    onChange={(e) => setOverlayKind(e.target.value as OverlayKind)}
                    options={[
                      { value: 'none', label: 'None (basemap only)' },
                      { value: 'ELEVATION_PNG', label: 'Elevation (Hypsometric)' },
                      { value: 'HILLSHADE_PNG', label: 'Terrain Hillshade' },
                      { value: 'SLOPE_PNG', label: 'Slope (Degrees)' },
                      { value: 'FLOW_ACC_PNG', label: 'Flow Accumulation (Log)' },
                      { value: 'WATERSHED_PNG', label: 'Watershed Mask' },
                    ]}
                  />
                  <div className="space-y-1.5">
                    <label className="type-label text-[var(--color-text-secondary)] block">
                      Overlay Opacity ({Math.round(overlayOpacity * 100)}%)
                    </label>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={overlayOpacity}
                      onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                      className="w-full accent-[var(--color-action-primary)]"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                  <Checkbox label="DEM Streams" checked={showStreams} onChange={setShowStreams} />
                  <Checkbox label="Watershed" checked={showWatershed} onChange={setShowWatershed} />
                  <Checkbox
                    label="OSM Waterways (ODbL ref)"
                    checked={showOsmLayer}
                    onChange={setShowOsmLayer}
                  />
                </div>
                <p className="type-body-s text-[var(--color-text-muted)]">
                  Solid teal/blue lines: DEM-derived drainage (Strahler thickness) · Dashed slate: OSM mapped waterway reference (never merged into DEM) · Amber: modeled connectivity flow path.
                </p>
              </div>
            </Panel>
          </div>

          {/* RIGHT: 5-Tab Hydrological Intelligence Workbench */}
          <div className="xl:col-span-6 space-y-4">
            <Panel>
              <Tabs
                activeId={activeTab}
                onChange={setActiveTab}
                ariaLabel="Hydrological workbench sections"
                items={[
                  { id: 'data', label: 'DEM' },
                  { id: 'terrain', label: 'Terrain' },
                  { id: 'watersheds', label: 'Watersheds' },
                  { id: 'connectivity', label: 'Connectivity' },
                  { id: 'exports', label: 'Exports' },
                ]}
              />

              {activeTab === 'data' && (
                <div className="space-y-4 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      isLoading={searchingDem}
                      onClick={() => void handleSearchDem()}
                      leadingIcon={<Search className="h-3.5 w-3.5" />}
                    >
                      Search SRTM Tiles
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      isLoading={loadingOsm}
                      onClick={() => void handleFetchOsm()}
                      leadingIcon={<Waves className="h-3.5 w-3.5" />}
                    >
                      Load OSM Reference
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={runningJob}
                      disabled={!isFirebaseSignedIn}
                      onClick={() => void handleRunPipeline()}
                      leadingIcon={<Play className="h-3.5 w-3.5" />}
                    >
                      Run Analysis
                    </Button>
                  </div>

                  {demSearchResult && (
                    <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="type-label text-[var(--color-text-primary)]">
                          {demSearchResult.granules.length} Required SRTM Tile(s)
                        </span>
                        <Badge tone="success" text={demSearchResult.cmrReachable ? 'CMR Verified' : 'Skadi Ready'} />
                      </div>
                      <p className="type-body-s text-[var(--color-text-secondary)]">{demSearchResult.note}</p>
                      <div className="divide-y divide-[var(--color-border-subtle)]">
                        {demSearchResult.granules.map((g) => (
                          <div key={g.tileId} className="py-1.5 flex flex-wrap items-center justify-between gap-2 type-mono-s">
                            <span>{g.granuleId}</span>
                            <span className="text-[var(--color-text-muted)]">
                              ~{g.resolutionM} m · {g.acquisitionDate ?? 'SRTM'}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* User GeoTIFF Upload */}
                  <div className="rounded-[var(--radius-s)] border border-dashed border-[var(--color-border-strong)] p-3 space-y-2">
                    <p className="type-label text-[var(--color-text-primary)]">Upload Custom GeoTIFF DEM (.tif / .tiff)</p>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="w-32">
                        <Select
                          label="Vertical Units"
                          value={uploadUnits}
                          onChange={(e) => setUploadUnits(e.target.value as 'meters' | 'feet')}
                          options={[
                            { value: 'meters', label: 'Meters' },
                            { value: 'feet', label: 'Feet → m' },
                          ]}
                        />
                      </div>
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".tif,.tiff,image/tiff"
                        onChange={handleDemUpload}
                        className="hidden"
                        aria-label="Upload DEM GeoTIFF"
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={!isFirebaseSignedIn}
                        isLoading={uploadingDem}
                        onClick={() => fileInputRef.current?.click()}
                        leadingIcon={<Upload className="h-3.5 w-3.5" />}
                      >
                        Choose GeoTIFF
                      </Button>
                    </div>
                    {uploadedDatasets.length > 0 && (
                      <Select
                        label="Active DEM Dataset"
                        value={selectedDatasetId}
                        onChange={(e) => setSelectedDatasetId(e.target.value)}
                        options={[
                          { value: '', label: 'Auto-acquire NASA SRTM 1-Arc-Sec (~30 m)' },
                          ...uploadedDatasets.map((d) => ({
                            value: d.datasetId,
                            label: `${d.productName} (${d.width}×${d.height})`,
                          })),
                        ]}
                      />
                    )}
                  </div>

                  {/* Live DEM Provider Readiness Matrix */}
                  <div className="space-y-2">
                    <p className="type-eyebrow text-[var(--color-text-muted)]">Configured Geospatial Providers</p>
                    <div className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                      {(statusData?.providers ?? []).map((p) => (
                        <div key={p.id} className="p-2.5 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="type-body-s font-medium text-[var(--color-text-primary)]">{p.name}</span>
                            <Badge
                              tone={p.available ? 'success' : 'warning'}
                              text={p.available ? 'AVAILABLE' : 'LIMITED'}
                            />
                          </div>
                          <p className="type-body-s text-[var(--color-text-muted)]">
                            {p.nominalResolutionM ? `~${p.nominalResolutionM} m · ` : ''}
                            {p.license} · {p.failureReason || p.authNote}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'terrain' && (
                <div className="space-y-4 pt-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Select
                      label="Conditioning Method"
                      value={conditioningMethod}
                      onChange={(e) => setConditioningMethod(e.target.value as ConditioningMethod)}
                      options={[
                        { value: 'PRIORITY_FLOOD_EPSILON', label: 'Priority-Flood + Epsilon Flat' },
                        { value: 'PRIORITY_FLOOD', label: 'Priority-Flood Fill' },
                        { value: 'NONE', label: 'Unconditioned (diagnostic)' },
                      ]}
                    />
                    <TextField
                      label="Stream Threshold (km²)"
                      type="number"
                      value={streamThresholdKm2}
                      onChange={(e) => setStreamThresholdKm2(e.target.value)}
                    />
                    <TextField
                      label="Upstream Buffer (km)"
                      type="number"
                      value={bufferKm}
                      onChange={(e) => setBufferKm(e.target.value)}
                    />
                    <TextField
                      label="Max Snap Distance (m)"
                      type="number"
                      value={maxSnapDistanceM}
                      onChange={(e) => setMaxSnapDistanceM(e.target.value)}
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <Checkbox
                      label="Open-Meteo elevation cross-check"
                      checked={includeCrossCheck}
                      onChange={setIncludeCrossCheck}
                    />
                    <Checkbox
                      label="Compare D8 vs MFD (researcher+)"
                      checked={includeMfdCheck}
                      disabled={!canUseAdvanced}
                      onChange={setIncludeMfdCheck}
                    />
                    <Checkbox
                      label="Include OSM reference"
                      checked={includeOsmRef}
                      onChange={setIncludeOsmRef}
                    />
                  </div>

                  <Button
                    variant="primary"
                    size="sm"
                    isLoading={runningJob}
                    disabled={!isFirebaseSignedIn}
                    onClick={() => void handleRunPipeline()}
                    leadingIcon={<Play className="h-3.5 w-3.5" />}
                  >
                    Run Terrain & Drainage Pipeline
                  </Button>

                  {!activeAnalysis ? (
                    <EmptyState
                      title="No terrain analysis loaded"
                      reason="Run an analysis with a verified account or open a saved run from Reports & Exports."
                    />
                  ) : (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                        {[
                          { k: 'Elevation Range', v: `${activeAnalysis.demMetadata.minElevationM}–${activeAnalysis.demMetadata.maxElevationM} m` },
                          { k: 'Mean Slope', v: `${activeAnalysis.qualityReport.meanSlopeDeg}°` },
                          { k: 'Flat Cells', v: `${activeAnalysis.qualityReport.flatCellPct}%` },
                          { k: 'Stream Reaches', v: `${activeAnalysis.streamNetwork.reachCount} (Ord ${activeAnalysis.streamNetwork.maxStrahlerOrder})` },
                        ].map((stat) => (
                          <div key={stat.k} className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-2.5">
                            <p className="type-eyebrow text-[var(--color-text-muted)]">{stat.k}</p>
                            <p className="type-mono-s font-semibold text-[var(--color-text-primary)] mt-0.5">{stat.v}</p>
                          </div>
                        ))}
                      </div>
                      {activeAnalysis.qualityReport.crossCheckSummary && (
                        <Alert
                          tone={activeAnalysis.qualityReport.crossCheckSummary.status === 'VERIFIED' ? 'success' : 'info'}
                          title={`Independent Elevation Cross-Check (${activeAnalysis.qualityReport.crossCheckSummary.status})`}
                          message={
                            activeAnalysis.qualityReport.crossCheckSummary.rmseM !== null
                              ? `RMSE ${activeAnalysis.qualityReport.crossCheckSummary.rmseM} m across ${activeAnalysis.qualityReport.crossCheckSummary.sampleCount} samples vs Open-Meteo Copernicus GLO-90.`
                              : activeAnalysis.qualityReport.crossCheckSummary.note
                          }
                        />
                      )}
                      {activeAnalysis.mfdSensitivity && (
                        <p className="type-body-s text-[var(--color-text-secondary)]">
                          <strong>D8 vs MFD Sensitivity:</strong> {activeAnalysis.mfdSensitivity.note}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'watersheds' && (
                <div className="space-y-4 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setMapTool('outlet')}
                      leadingIcon={<Droplets className="h-3.5 w-3.5" />}
                    >
                      Pick Outlet on Map
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={runningJob}
                      disabled={!isFirebaseSignedIn || !outletPoint}
                      onClick={() => void handleRunPipeline()}
                      leadingIcon={<Play className="h-3.5 w-3.5" />}
                    >
                      Delineate Watershed
                    </Button>
                  </div>

                  {outletPoint && (
                    <p className="type-mono-s text-[var(--color-text-secondary)]">
                      Outlet: {outletPoint.lat.toFixed(5)}°N, {outletPoint.lng.toFixed(5)}°E ({outletPoint.label})
                    </p>
                  )}

                  {!primaryWatershed ? (
                    <EmptyState
                      title="No watershed delineated yet"
                      reason="Place an outlet on the map and click Delineate Watershed to compute its upstream catchment boundary and metrics."
                    />
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h4 className="type-heading-s text-[var(--color-text-primary)]">{primaryWatershed.label}</h4>
                        <Badge
                          tone={primaryWatershed.touchesDemEdge ? 'warning' : 'success'}
                          text={primaryWatershed.touchesDemEdge ? 'DEM EDGE WARNING' : 'INTERIOR CATCHMENT'}
                        />
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {[
                          { k: 'Catchment Area', v: `${primaryWatershed.areaKm2} km² (${primaryWatershed.areaHa} ha)` },
                          { k: 'Perimeter', v: `${primaryWatershed.perimeterKm} km` },
                          { k: 'Relief', v: `${primaryWatershed.reliefM} m` },
                          { k: 'Mean / Max Slope', v: `${primaryWatershed.slopeMeanDeg}° / ${primaryWatershed.slopeMaxDeg}°` },
                          { k: 'Snap Offset', v: `${primaryWatershed.outlet.snapDistanceM} m` },
                          { k: 'Drainage Density', v: primaryWatershed.drainageDensityKmPerKm2 !== null ? `${primaryWatershed.drainageDensityKmPerKm2} km/km²` : 'N/A' },
                        ].map((s) => (
                          <div key={s.k} className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-2.5">
                            <p className="type-eyebrow text-[var(--color-text-muted)]">{s.k}</p>
                            <p className="type-mono-s font-semibold text-[var(--color-text-primary)] mt-0.5">{s.v}</p>
                          </div>
                        ))}
                      </div>
                      <p className="type-body-s text-[var(--color-text-muted)]">
                        Raster-to-polygon area delta: {primaryWatershed.rasterToPolygonDiffPct}% · EPSG:{primaryWatershed.crsEpsg} · Valid geometry: {primaryWatershed.polygonValid ? 'Yes' : 'No'}.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'connectivity' && (
                <div className="space-y-4 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" size="sm" onClick={() => setMapTool('source')}>
                      Pick Source A
                    </Button>
                    <Button variant="secondary" size="sm" onClick={() => setMapTool('target')}>
                      Pick Target B
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      isLoading={runningJob}
                      disabled={!isFirebaseSignedIn || !sourcePoint || !targetPoint}
                      onClick={() => void handleRunPipeline()}
                      leadingIcon={<Play className="h-3.5 w-3.5" />}
                    >
                      Trace Connectivity
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 type-mono-s">
                    <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] p-2">
                      <span className="text-[var(--color-text-muted)] block">Source A (Upstream test)</span>
                      <span>{sourcePoint ? `${sourcePoint.lat.toFixed(5)}, ${sourcePoint.lng.toFixed(5)}` : 'Not selected'}</span>
                    </div>
                    <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] p-2">
                      <span className="text-[var(--color-text-muted)] block">Target B (Downstream test)</span>
                      <span>{targetPoint ? `${targetPoint.lat.toFixed(5)}, ${targetPoint.lng.toFixed(5)}` : 'Not selected'}</span>
                    </div>
                  </div>

                  {integrationSites && (integrationSites.monitoringSites.length > 0 || integrationSites.citizenReports.length > 0) && (
                    <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] p-2.5 space-y-1.5">
                      <p className="type-eyebrow text-[var(--color-text-muted)]">Existing EcoSphere Locations (Canonical Records)</p>
                      <div className="flex flex-wrap gap-1.5">
                        {integrationSites.monitoringSites.slice(0, 4).map((s) => (
                          <Button
                            key={s.id}
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setTargetPoint({
                                lat: s.lat,
                                lng: s.lng,
                                label: s.label,
                                sourceType: 'MONITORING_SITE',
                                sourceRefId: s.id,
                              })
                            }
                          >
                            Target: {s.label}
                          </Button>
                        ))}
                        {integrationSites.citizenReports.slice(0, 4).map((r) => (
                          <Button
                            key={r.id}
                            size="sm"
                            variant="secondary"
                            onClick={() =>
                              setSourcePoint({
                                lat: r.lat,
                                lng: r.lng,
                                label: r.label,
                                sourceType: 'CITIZEN_REPORT',
                                sourceRefId: r.id,
                              })
                            }
                          >
                            Source: {r.label.slice(0, 22)}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}

                  {!primaryConnectivity ? (
                    <EmptyState
                      title="No connectivity trace yet"
                      reason="Select Source A and Target B on the map and run Trace Connectivity to evaluate directed topographic flow relationships."
                    />
                  ) : (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          tone={CONNECTIVITY_TONE[primaryConnectivity.status] ?? 'neutral'}
                          text={primaryConnectivity.status}
                        />
                        <Badge
                          tone={CONFIDENCE_TONE[primaryConnectivity.confidenceCategory] ?? 'neutral'}
                          text={primaryConnectivity.confidenceCategory}
                        />
                      </div>
                      <p className="type-body-s text-[var(--color-text-primary)]">{primaryConnectivity.directionDescription}</p>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {[
                          { k: 'Direct Distance', v: `${primaryConnectivity.metrics.directDistanceKm} km` },
                          { k: 'Flow Path Length', v: primaryConnectivity.metrics.hydrologicalPathLengthKm !== null ? `${primaryConnectivity.metrics.hydrologicalPathLengthKm} km` : 'Disconnected' },
                          { k: 'Elevation Drop', v: primaryConnectivity.metrics.elevationDropM !== null ? `${primaryConnectivity.metrics.elevationDropM} m` : 'N/A' },
                          { k: 'Mean Path Slope', v: primaryConnectivity.metrics.meanPathSlopePct !== null ? `${primaryConnectivity.metrics.meanPathSlopePct}%` : 'N/A' },
                          { k: 'Confluences', v: String(primaryConnectivity.metrics.interveningConfluences) },
                          { k: 'Source in Catchment', v: primaryConnectivity.sourceInTargetCatchment ? 'Yes' : 'No' },
                        ].map((m) => (
                          <div key={m.k} className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 p-2">
                            <p className="type-eyebrow text-[var(--color-text-muted)]">{m.k}</p>
                            <p className="type-mono-s font-semibold">{m.v}</p>
                          </div>
                        ))}
                      </div>
                      <Alert
                        tone="warning"
                        title="Topographic Connectivity Only — Not Pollution Attribution"
                        message={primaryConnectivity.scientificDisclaimer}
                      />
                    </div>
                  )}
                </div>
              )}

              {activeTab === 'exports' && (
                <div className="space-y-4 pt-3">
                  {/* Saved Analyses */}
                  <div className="space-y-2">
                    <p className="type-eyebrow text-[var(--color-text-muted)]">Saved Hydrological Runs</p>
                    {savedRuns.length === 0 ? (
                      <p className="type-body-s text-[var(--color-text-muted)]">
                        {isFirebaseSignedIn
                          ? 'No saved analyses yet. Run a watershed or connectivity analysis to persist results.'
                          : 'Sign in to inspect your saved hydrological runs.'}
                      </p>
                    ) : (
                      <div className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                        {savedRuns.map((run) => (
                          <div key={run.id} className="p-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0">
                              <p className="type-body-s font-medium text-[var(--color-text-primary)] truncate">{run.title}</p>
                              <p className="type-mono-s text-[var(--color-text-muted)]">
                                {run.id} · {run.resolutionM} m · {run.confidenceCategory}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5">
                              <Button size="sm" variant="secondary" onClick={() => void handleOpenSavedRun(run.id)}>
                                Open
                              </Button>
                              <Button
                                size="sm"
                                variant="tertiary"
                                aria-label={`Delete ${run.id}`}
                                onClick={() => void handleDeleteSavedRun(run.id)}
                                leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Artifacts & Checksums */}
                  {activeAnalysis && (
                    <>
                      <div className="space-y-2">
                        <p className="type-eyebrow text-[var(--color-text-muted)]">
                          Reproducible Exports ({activeAnalysis.artifacts.length} files · SHA-256 verified)
                        </p>
                        <div className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)] max-h-[240px] overflow-y-auto">
                          {activeAnalysis.artifacts.map((art) => (
                            <div key={art.id} className="p-2 flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="type-body-s text-[var(--color-text-primary)] truncate">{art.label}</p>
                                <p className="type-mono-s text-[var(--color-text-muted)]">
                                  {(art.sizeBytes / 1024).toFixed(1)} KB · SHA-256 {art.sha256.slice(0, 12)}…
                                </p>
                              </div>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => void triggerArtifactDownload(art.downloadUrl, art.fileName)}
                                leadingIcon={<Download className="h-3.5 w-3.5" />}
                              >
                                Download
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Explainable Model Quality Breakdown */}
                      <div className="space-y-2">
                        <p className="type-eyebrow text-[var(--color-text-muted)]">Explainable Model Confidence Factors</p>
                        <div className="space-y-1.5">
                          {activeAnalysis.confidenceAssessment.factors.map((f) => (
                            <div
                              key={f.factor}
                              className="rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] p-2 flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <p className="type-body-s font-medium text-[var(--color-text-primary)]">{f.factor}</p>
                                <p className="type-body-s text-[var(--color-text-muted)]">{f.value} — {f.explanation}</p>
                              </div>
                              <Badge
                                tone={
                                  f.status === 'SUPPORTIVE'
                                    ? 'success'
                                    : f.status === 'CAUTION'
                                      ? 'warning'
                                      : f.status === 'LIMITING'
                                        ? 'error'
                                        : 'neutral'
                                }
                                text={f.status}
                              />
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Warnings */}
                      {activeAnalysis.warnings.length > 0 && (
                        <div className="space-y-1.5">
                          <p className="type-eyebrow text-[var(--color-text-muted)] flex items-center gap-1">
                            <AlertTriangle className="h-3.5 w-3.5 text-[var(--color-warning)]" aria-hidden="true" />
                            Scientific Warnings & Limitations
                          </p>
                          {activeAnalysis.warnings.map((w, idx) => (
                            <Alert key={`${w.code}-${idx}`} tone={w.severity === 'critical' ? 'error' : w.severity === 'warning' ? 'warning' : 'info'} title={w.title} message={w.detail} />
                          ))}
                        </div>
                      )}
                    </>
                  )}
                </div>
              )}
            </Panel>
          </div>
        </div>
      </div>
    </AppShell>
  );
};
