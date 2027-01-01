import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ImageOverlay,
  MapContainer,
  Polygon,
  Polyline,
  Rectangle,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLngBoundsExpression } from 'leaflet';
import {
  ArrowRight,
  Calendar,
  Download,
  Eye,
  GitCompare,
  Layers,
  MapPin,
  Pencil,
  Play,
  RefreshCw,
  Satellite,
  Search,
  ShieldAlert,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { hasAnyRole } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Accordion,
  Alert,
  Badge,
  Button,
  Checkbox,
  Dialog,
  EmptyState,
  Panel,
  SearchField,
  Select,
  Tabs,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import type {
  AoiPolygonGeometry,
  CompositeStrategy,
  HistogramBin,
  ImageryProductMode,
  SatelliteProviderStatusSummary,
  SatelliteSceneRecord,
  SavedSatelliteAnalysisRecord,
  SinglePeriodIndexAnalysis,
  SpectralIndexStatistics,
  SpectralIndexType,
  SurfaceCoverProxyCategory,
  TemporalChangeAnalysisResult,
  TemporalChangeCategoryStat,
} from '../../server/satellite/satelliteTypes';
import {
  AOI_PRESETS,
  bboxToPolygonGeometry,
  computeClientAoiPreview,
  deleteSavedSatelliteAnalysis,
  fetchSatelliteStatus,
  listSavedSatelliteAnalyses,
  renderSatellitePreview,
  runSpectralIndexAnalysis,
  runTemporalChangeAnalysisApi,
  searchSatelliteScenes,
  validatePolygonClosure,
  validatePolygonVertexAddition,
} from './satelliteService';

type DrawTool = 'pan' | 'rectangle' | 'polygon';

function MapAutoFit({ bbox }: { bbox: [number, number, number, number] }) {
  const map = useMap();
  useEffect(() => {
    const [minLon, minLat, maxLon, maxLat] = bbox;
    map.fitBounds(
      [
        [minLat, minLon],
        [maxLat, maxLon],
      ],
      { padding: [26, 26], maxZoom: 13 },
    );
  }, [bbox[0], bbox[1], bbox[2], bbox[3], map]);
  return null;
}

const MapDrawHandler: React.FC<{
  drawTool: DrawTool;
  rectFirstCorner: [number, number] | null;
  onSetRectCorner: (pt: [number, number] | null) => void;
  onCompleteRect: (bbox: [number, number, number, number]) => void;
  onAddPolygonVertex: (pt: [number, number]) => void;
}> = ({ drawTool, rectFirstCorner, onSetRectCorner, onCompleteRect, onAddPolygonVertex }) => {
  const map = useMap();

  useEffect(() => {
    const wasDoubleClickZoomEnabled = map.doubleClickZoom.enabled();
    if (drawTool === 'polygon') map.doubleClickZoom.disable();
    return () => {
      if (wasDoubleClickZoomEnabled) map.doubleClickZoom.enable();
      else map.doubleClickZoom.disable();
    };
  }, [drawTool, map]);

  useMapEvents({
    click(e) {
      if (drawTool === 'rectangle') {
        const pt: [number, number] = [Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5))];
        if (!rectFirstCorner) {
          onSetRectCorner(pt);
        } else {
          const minLat = Math.min(rectFirstCorner[0], pt[0]);
          const maxLat = Math.max(rectFirstCorner[0], pt[0]);
          const minLon = Math.min(rectFirstCorner[1], pt[1]);
          const maxLon = Math.max(rectFirstCorner[1], pt[1]);
          onSetRectCorner(null);
          if (maxLon - minLon > 0.002 && maxLat - minLat > 0.002) {
            onCompleteRect([minLon, minLat, maxLon, maxLat]);
          }
        }
      } else if (drawTool === 'polygon') {
        onAddPolygonVertex([Number(e.latlng.lat.toFixed(5)), Number(e.latlng.lng.toFixed(5))]);
      }
    },
  });
  return null;
};

const SpectralHistogramSvg: React.FC<{ histogram: HistogramBin[]; indexType: SpectralIndexType }> = ({
  histogram,
  indexType,
}) => {
  const maxPct = Math.max(10, ...histogram.map((h) => h.percentOfValid));
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-mono tabular-nums-lining text-[var(--color-text-muted)]">
        <span>{indexType} Distribution (-1.0 to +1.0)</span>
        <span>Max bin: {Math.round(maxPct)}%</span>
      </div>
      <svg
        viewBox="0 0 240 68"
        role="img"
        aria-label={`${indexType} spectral value histogram`}
        className="w-full h-16 bg-[var(--color-bg-sunken)]/60 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] p-1"
      >
        {histogram.map((bin, idx) => {
          const barW = 20;
          const x = 6 + idx * 23;
          const barH = Math.max(2, (bin.percentOfValid / maxPct) * 46);
          const y = 52 - barH;
          const isPositive = bin.binEnd > 0;
          const fill =
            indexType === 'NDVI'
              ? isPositive
                ? '#16a34a'
                : '#94a3b8'
              : indexType === 'NDWI' || indexType === 'MNDWI'
                ? isPositive
                  ? '#0284c7'
                  : '#94a3b8'
                : isPositive
                  ? '#d97706'
                  : '#64748b';
          return (
            <g key={`${bin.binStart}-${idx}`}>
              <rect x={x} y={y} width={barW} height={barH} rx={2} fill={fill} opacity={0.88} />
              <title>{`[${bin.binStart}, ${bin.binEnd}): ${bin.count} px (${bin.percentOfValid}%)`}</title>
            </g>
          );
        })}
        <text x="6" y="64" fontSize="8" fill="currentColor" opacity="0.7">
          -1.0
        </text>
        <text x="115" y="64" fontSize="8" fill="currentColor" opacity="0.7" textAnchor="middle">
          0.0
        </text>
        <text x="232" y="64" fontSize="8" fill="currentColor" opacity="0.7" textAnchor="end">
          +1.0
        </text>
      </svg>
    </div>
  );
};

export const SatelliteIntelligencePage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { roles, isDemoMode, emailVerified } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const { pushToast } = useToast();
  const canProcessSatellite = isShowcaseDemo || (!isDemoMode && emailVerified && hasAnyRole(roles, ['researcher', 'reviewer', 'admin']));

  // Provider Status
  const [statusSummary, setStatusSummary] = useState<SatelliteProviderStatusSummary | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  // AOI Selection State (defaults to Dhaka Buriganga-Turag Basin)
  const initialPreset = AOI_PRESETS[0];
  const [selectedPresetId, setSelectedPresetId] = useState<string>(initialPreset.id);
  const [aoiLabel, setAoiLabel] = useState<string>(initialPreset.label);
  const [aoiGeometry, setAoiGeometry] = useState<AoiPolygonGeometry>(() =>
    bboxToPolygonGeometry(initialPreset.bbox),
  );
  const [bboxText, setBboxText] = useState(() => initialPreset.bbox.join(', '));
  const [drawTool, setDrawTool] = useState<DrawTool>('pan');
  const [rectCorner, setRectCorner] = useState<[number, number] | null>(null);
  const [polyVertices, setPolyVertices] = useState<Array<[number, number]>>([]);
  const [geoJsonModalOpen, setGeoJsonModalOpen] = useState(false);
  const [geoJsonInput, setGeoJsonInput] = useState('');
  const [geoJsonError, setGeoJsonError] = useState<string | null>(null);

  const normalizedAoi = useMemo(
    () => computeClientAoiPreview(aoiGeometry, aoiLabel),
    [aoiGeometry, aoiLabel],
  );

  // Map Raster Overlay State
  const [overlayImageUrl, setOverlayImageUrl] = useState<string | null>(null);
  const [overlayBounds, setOverlayBounds] = useState<LatLngBoundsExpression | null>(null);
  const [overlayOpacity, setOverlayOpacity] = useState(0.78);
  const [overlayLabel, setOverlayLabel] = useState<string | null>(null);

  // Right Tabs
  const [activeTab, setActiveTab] = useState<'scenes' | 'indices' | 'change' | 'saved'>('scenes');

  // Tab 1: Scene Discovery (Default recent 90 days)
  const [dateFrom, setDateFrom] = useState(() =>
    new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10),
  );
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [maxCloudCover, setMaxCloudCover] = useState(35);
  const [scenes, setScenes] = useState<SatelliteSceneRecord[]>([]);
  const [nextPaginationToken, setNextPaginationToken] = useState<string | null>(null);
  const [scenesLoading, setScenesLoading] = useState(false);
  const [scenesError, setScenesError] = useState<string | null>(null);
  const [selectedScene, setSelectedScene] = useState<SatelliteSceneRecord | null>(null);
  const [quicklookErrorId, setQuicklookErrorId] = useState<string | null>(null);

  // Tab 2: Single-Period Spectral Indices
  const [selectedIndices, setSelectedIndices] = useState<SpectralIndexType[]>([
    'NDVI',
    'NDWI',
    'MNDWI',
    'NDBI',
    'NDMI',
  ]);
  const [compositeStrategy, setCompositeStrategy] = useState<CompositeStrategy>('LEAST_CLOUDY');
  const [excludeDarkAreas, setExcludeDarkAreas] = useState(false);
  const [minValidCoveragePct, setMinValidCoveragePct] = useState(15);
  const [analysisTitle, setAnalysisTitle] = useState('');
  const [previewMode, setPreviewMode] = useState<Exclude<ImageryProductMode, 'CHANGE_MAP'>>('NDWI');
  const [isRunningSingle, setIsRunningSingle] = useState(false);
  const [singleResult, setSingleResult] = useState<SinglePeriodIndexAnalysis | null>(null);
  const [singlePreviewsBase64, setSinglePreviewsBase64] = useState<Record<string, string>>({});
  const [singleError, setSingleError] = useState<{ code: string; message: string } | null>(null);

  // Tab 3: Two-Period Temporal Change Detection
  const [refDateFrom, setRefDateFrom] = useState(() =>
    new Date(Date.now() - 180 * 86_400_000).toISOString().slice(0, 10),
  );
  const [refDateTo, setRefDateTo] = useState(() =>
    new Date(Date.now() - 120 * 86_400_000).toISOString().slice(0, 10),
  );
  const [compDateFrom, setCompDateFrom] = useState(() =>
    new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10),
  );
  const [compDateTo, setCompDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [refStrategy, setRefStrategy] = useState<CompositeStrategy>('MEDIAN');
  const [compStrategy, setCompStrategy] = useState<CompositeStrategy>('MEDIAN');
  const [changeWaterIndex, setChangeWaterIndex] = useState<'MNDWI' | 'NDWI'>('MNDWI');
  const [changeTitle, setChangeTitle] = useState('');
  const [isRunningChange, setIsRunningChange] = useState(false);
  const [changeResult, setChangeResult] = useState<TemporalChangeAnalysisResult | null>(null);
  const [changeImagesBase64, setChangeImagesBase64] = useState<{
    CHANGE_MAP: string;
    PERIOD_A_TRUE_COLOR: string;
    PERIOD_B_TRUE_COLOR: string;
  } | null>(null);
  const [changeCompareView, setChangeCompareView] = useState<'change' | 'side-by-side'>('change');
  const [changeError, setChangeError] = useState<{ code: string; message: string } | null>(null);

  // Tab 4: Saved Analyses
  const [savedAnalyses, setSavedAnalyses] = useState<SavedSatelliteAnalysisRecord[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedSearch, setSavedSearch] = useState('');
  const [activeSavedRecord, setActiveSavedRecord] = useState<SavedSatelliteAnalysisRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadStatusAndSaved = useCallback(async () => {
    setStatusLoading(true);
    setSavedLoading(true);
    const [stRes, savedRes] = await Promise.all([
      fetchSatelliteStatus(),
      listSavedSatelliteAnalyses(),
    ]);
    if (stRes.ok && stRes.data) {
      setStatusSummary(stRes.data);
    }
    if (savedRes.ok && savedRes.data?.analyses) {
      setSavedAnalyses(savedRes.data.analyses);
    }
    setStatusLoading(false);
    setSavedLoading(false);
  }, []);

  useEffect(() => {
    void loadStatusAndSaved();
  }, [loadStatusAndSaved]);

  const handleSelectPreset = (presetId: string) => {
    const preset = AOI_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setSelectedPresetId(preset.id);
    setAoiLabel(preset.label);
    setAoiGeometry(bboxToPolygonGeometry(preset.bbox));
    setBboxText(preset.bbox.join(', '));
    setOverlayImageUrl(null);
    setOverlayLabel(null);
  };

  const applyBboxText = () => {
    const parts = bboxText
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (parts.length !== 4 || parts[0] >= parts[2] || parts[1] >= parts[3]) {
      pushToast({
        tone: 'error',
        message: 'Enter valid WGS84 bounds: minLon, minLat, maxLon, maxLat.',
      });
      return;
    }
    const bbox: [number, number, number, number] = [parts[0], parts[1], parts[2], parts[3]];
    const geom = bboxToPolygonGeometry(bbox);
    const preview = computeClientAoiPreview(geom, aoiLabel);
    if (!preview) {
      pushToast({ tone: 'error', message: 'Adjust the bounding box so it covers a valid area.' });
      return;
    }
    setSelectedPresetId('custom');
    setAoiGeometry(geom);
  };

  const handleAddPolygonVertex = (pt: [number, number]) => {
    const validation = validatePolygonVertexAddition(polyVertices, pt);
    if (!validation.valid) {
      pushToast({ tone: 'error', message: validation.message });
      return;
    }
    if (validation.duplicate) return;
    setPolyVertices((prev) => [...prev, pt]);
  };

  const handleFinishPolygonDraw = () => {
    if (polyVertices.length < 3) {
      pushToast({ tone: 'error', message: 'Add three or more vertices to define a polygon area of interest.' });
      return;
    }
    const closure = validatePolygonClosure(polyVertices);
    if (!closure.valid) {
      pushToast({ tone: 'error', message: closure.message });
      return;
    }
    const ring = [...polyVertices.map(([lat, lng]) => [lng, lat]), [polyVertices[0][1], polyVertices[0][0]]];
    const geom: AoiPolygonGeometry = { type: 'Polygon', coordinates: [ring] };
    const preview = computeClientAoiPreview(geom, 'Drawn Polygon AOI');
    if (!preview) {
      pushToast({
        tone: 'error',
        message: 'This outline is not a valid area. Undo the last corner, adjust the boundary, and complete it again.',
      });
      return;
    }
    setSelectedPresetId('custom');
    setAoiLabel(preview.label);
    setAoiGeometry(geom);
    setBboxText(preview.bbox.join(', '));
    setPolyVertices([]);
    setDrawTool('pan');
  };

  const handleImportGeoJson = () => {
    setGeoJsonError(null);
    try {
      const parsed = JSON.parse(geoJsonInput) as Record<string, unknown>;
      let geom: AoiPolygonGeometry | null = null;
      if (parsed.type === 'Polygon' && Array.isArray(parsed.coordinates)) {
        geom = parsed as unknown as AoiPolygonGeometry;
      } else if (parsed.type === 'Feature' && (parsed.geometry as Record<string, unknown>)?.type === 'Polygon') {
        geom = parsed.geometry as unknown as AoiPolygonGeometry;
      } else if (parsed.type === 'FeatureCollection' && Array.isArray(parsed.features) && parsed.features[0]) {
        const f0 = parsed.features[0] as { geometry?: Record<string, unknown> };
        if (f0.geometry?.type === 'Polygon') {
          geom = f0.geometry as unknown as AoiPolygonGeometry;
        }
      }
      if (!geom) {
        setGeoJsonError('Supply a valid GeoJSON Polygon, Feature, or FeatureCollection containing a Polygon.');
        return;
      }
      const preview = computeClientAoiPreview(geom, 'Imported GeoJSON AOI');
      if (!preview) {
        setGeoJsonError('GeoJSON Polygon is self-intersecting or outside valid WGS84 bounds.');
        return;
      }
      setSelectedPresetId('custom');
      setAoiLabel(preview.label);
      setAoiGeometry(geom);
      setBboxText(preview.bbox.join(', '));
      setGeoJsonModalOpen(false);
      pushToast({ tone: 'success', message: `Loaded AOI (${preview.geodesicAreaKm2} km²).` });
    } catch {
      setGeoJsonError('Invalid JSON syntax.');
    }
  };

  const handleSearchScenes = async (paginationToken: string | null = null) => {
    if (!normalizedAoi) {
      pushToast({ tone: 'error', message: 'Define your area of interest to search Copernicus scenes.' });
      return;
    }
    setScenesLoading(true);
    setScenesError(null);
    const res = await searchSatelliteScenes({
      bbox: normalizedAoi.bbox,
      aoiGeoJson: normalizedAoi.geometry,
      aoiLabel: normalizedAoi.label,
      dateFrom,
      dateTo,
      maxCloudCover,
      limit: 12,
      paginationToken,
    });
    setScenesLoading(false);

    if (!res.ok || !res.data) {
      setScenesError(res.error?.message || 'Unable to query Copernicus Sentinel-2 STAC catalogue.');
      return;
    }

    const incoming = res.data.scenes;
    setNextPaginationToken(res.data.nextPaginationToken);
    if (paginationToken) {
      setScenes((prev) => [...prev, ...incoming]);
    } else {
      setScenes(incoming);
      if (incoming.length > 0) {
        setSelectedScene(incoming[0]);
      } else {
        setSelectedScene(null);
      }
    }
  };

  const activateRasterOverlay = (
    base64Png: string,
    bbox: [number, number, number, number],
    label: string,
  ) => {
    const [minLon, minLat, maxLon, maxLat] = bbox;
    setOverlayImageUrl(`data:image/png;base64,${base64Png}`);
    setOverlayBounds([
      [minLat, minLon],
      [maxLat, maxLon],
    ]);
    setOverlayLabel(label);
  };

  const handleRenderPreviewOnly = async () => {
    if (!normalizedAoi) return;
    setIsRunningSingle(true);
    setSingleError(null);
    const res = await renderSatellitePreview({
      bbox: normalizedAoi.bbox,
      aoiGeoJson: normalizedAoi.geometry,
      aoiLabel: normalizedAoi.label,
      mode: previewMode,
      dateFrom,
      dateTo,
    });
    setIsRunningSingle(false);
    if (!res.ok || !res.data) {
      setSingleError({
        code: res.error?.code || 'PROCESSING_FAILED',
        message: res.error?.message || 'Preview rendering needs attention. Check the Copernicus processing status and retry.',
      });
      return;
    }
    setSinglePreviewsBase64((prev) => ({ ...prev, [previewMode]: res.data!.imageBase64 }));
    activateRasterOverlay(res.data.imageBase64, res.data.aoi.bbox, `${previewMode} (${res.data.effectiveResolutionM}m)`);
    pushToast({ tone: 'success', message: `Rendered ${previewMode} overlay on map.` });
  };

  const handleRunSpectralAnalysis = async () => {
    if (!normalizedAoi) return;
    if (selectedIndices.length === 0) {
      pushToast({ tone: 'error', message: 'Select at least one spectral index.' });
      return;
    }
    setIsRunningSingle(true);
    setSingleError(null);
    const res = await runSpectralIndexAnalysis({
      title: analysisTitle.trim() || undefined,
      bbox: normalizedAoi.bbox,
      aoiGeoJson: normalizedAoi.geometry,
      aoiLabel: normalizedAoi.label,
      dateFrom,
      dateTo,
      sceneId: selectedScene?.sceneId ?? null,
      compositeStrategy,
      indices: selectedIndices,
      cloudMaskPolicy: {
        excludeDarkAreaPixels: excludeDarkAreas,
        minValidCoveragePercent: minValidCoveragePct,
      },
      save: true,
    });
    setIsRunningSingle(false);

    if (!res.ok || !res.data) {
      setSingleError({
        code: res.error?.code || 'PROCESSING_FAILED',
        message: res.error?.message || 'Spectral analysis needs attention. Check the Copernicus processing status and retry.',
      });
      return;
    }

    setSingleResult(res.data.analysis);
    setSinglePreviewsBase64(res.data.previewImagesBase64 || {});
    if (res.data.savedRecord) {
      setActiveSavedRecord(res.data.savedRecord);
      setSavedAnalyses((prev) => [res.data!.savedRecord!, ...prev.filter((p) => p.id !== res.data!.savedRecord!.id)]);
    }

    const firstKey = selectedIndices[0];
    const firstImg = res.data.previewImagesBase64?.[firstKey] || res.data.previewImagesBase64?.TRUE_COLOR;
    if (firstImg) {
      activateRasterOverlay(firstImg, res.data.analysis.aoi.bbox, `${firstKey} Layer`);
    }
    pushToast({ tone: 'success', message: 'Spectral index analysis completed and saved.' });
  };

  const handleRunTemporalChange = async () => {
    if (!normalizedAoi) return;
    setIsRunningChange(true);
    setChangeError(null);
    const res = await runTemporalChangeAnalysisApi({
      title: changeTitle.trim() || undefined,
      bbox: normalizedAoi.bbox,
      aoiGeoJson: normalizedAoi.geometry,
      aoiLabel: normalizedAoi.label,
      referencePeriod: {
        dateFrom: refDateFrom,
        dateTo: refDateTo,
        compositeStrategy: refStrategy,
      },
      comparisonPeriod: {
        dateFrom: compDateFrom,
        dateTo: compDateTo,
        compositeStrategy: compStrategy,
      },
      thresholds: {
        waterIndex: changeWaterIndex,
      },
      cloudMaskPolicy: {
        excludeDarkAreaPixels: excludeDarkAreas,
        minValidCoveragePercent: minValidCoveragePct,
      },
      save: true,
    });
    setIsRunningChange(false);

    if (!res.ok || !res.data) {
      setChangeError({
        code: res.error?.code || 'PROCESSING_FAILED',
        message: res.error?.message || 'Temporal comparison needs attention. Check the Copernicus processing status and retry.',
      });
      return;
    }

    setChangeResult(res.data.changeResult);
    setChangeImagesBase64(res.data.imagesBase64);
    if (res.data.savedRecord) {
      setActiveSavedRecord(res.data.savedRecord);
      setSavedAnalyses((prev) => [res.data!.savedRecord!, ...prev.filter((p) => p.id !== res.data!.savedRecord!.id)]);
    }
    if (res.data.imagesBase64?.CHANGE_MAP) {
      activateRasterOverlay(res.data.imagesBase64.CHANGE_MAP, res.data.changeResult.aoi.bbox, 'Temporal Change Map');
    }
    pushToast({ tone: 'success', message: 'Temporal change analysis completed and saved.' });
  };

  const handleReopenSavedAnalysis = (rec: SavedSatelliteAnalysisRecord) => {
    setSelectedPresetId('custom');
    setAoiLabel(rec.aoiLabel);
    setAoiGeometry(rec.aoiGeoJson);
    setBboxText(rec.bbox.join(', '));
    setActiveSavedRecord(rec);

    const pngArt = rec.artifacts.find((a) => a.kind === 'PNG');
    if (pngArt) {
      const [minLon, minLat, maxLon, maxLat] = rec.bbox;
      setOverlayImageUrl(pngArt.downloadUrl);
      setOverlayBounds([
        [minLat, minLon],
        [maxLat, maxLon],
      ]);
      setOverlayLabel(pngArt.label);
    }

    if (rec.analysisType === 'SINGLE_INDEX') {
      const s = rec.summary as Record<string, unknown>;
      const aoiPreview = computeClientAoiPreview(rec.aoiGeoJson, rec.aoiLabel);
      if (aoiPreview && s.cloudMask && Array.isArray(s.indices)) {
        setSingleResult({
          analysisId: rec.id,
          runStatus: rec.status,
          dataOrigin: 'CALCULATED_DATA',
          processingStatus: 'PROCESSING_READY',
          aoi: aoiPreview,
          dateFrom: String((rec.parameters as Record<string, unknown>).dateFrom ?? ''),
          dateTo: String((rec.parameters as Record<string, unknown>).dateTo ?? ''),
          targetSceneId: rec.sceneIds[0] ?? null,
          compositeStrategy: ((rec.parameters as Record<string, unknown>).compositeStrategy as CompositeStrategy) ?? 'SINGLE_SCENE',
          requestedIndices: ((rec.parameters as Record<string, unknown>).requestedIndices as SpectralIndexType[]) ?? [],
          effectiveResolutionM: Number(s.effectiveResolutionM ?? 20),
          cloudMask: s.cloudMask as SinglePeriodIndexAnalysis['cloudMask'],
          indices: s.indices as SpectralIndexStatistics[],
          surfaceCoverProxies: (s.surfaceCoverProxies as SurfaceCoverProxyCategory[]) ?? [],
          waterQualityDisclaimer: (s.waterQualityDisclaimer as SinglePeriodIndexAnalysis['waterQualityDisclaimer']) ?? {
            status: 'NOT_VALIDATED',
            message: 'Optical satellite indices never measure dissolved chemical pollutants.',
            unmeasuredChemicalParameters: ['pH', 'DO', 'BOD/COD', 'heavy metals'],
          },
          limitations: rec.limitations,
          methodologySummary: 'Reopened persisted Sentinel-2 Level-2A analysis run.',
          attribution: 'Copernicus Data Space Ecosystem (Sentinel-2 Level-2A)',
          createdAt: rec.createdAt,
          artifacts: rec.artifacts,
        });
        setActiveTab('indices');
      }
    } else if (rec.analysisType === 'TEMPORAL_CHANGE') {
      const s = rec.summary as Record<string, unknown>;
      const aoiPreview = computeClientAoiPreview(rec.aoiGeoJson, rec.aoiLabel);
      if (aoiPreview) {
        setChangeResult({
          analysisId: rec.id,
          runStatus: rec.status,
          processingStatus: 'PROCESSING_READY',
          aoi: aoiPreview,
          referencePeriod: s.referencePeriod as TemporalChangeAnalysisResult['referencePeriod'],
          comparisonPeriod: s.comparisonPeriod as TemporalChangeAnalysisResult['comparisonPeriod'],
          daysBetweenMidpoints: Number(s.daysBetweenMidpoints ?? 0),
          effectiveResolutionM: Number(s.effectiveResolutionM ?? 20),
          pairedValidPixels: Number(s.pairedValidPixels ?? 0),
          maskedEitherPeriodPixels: Number(s.maskedEitherPeriodPixels ?? 0),
          totalAoiPixels: Number(s.pairedValidPixels ?? 0) + Number(s.maskedEitherPeriodPixels ?? 0),
          pairedValidCoveragePercent: Number(s.pairedValidCoveragePercent ?? 0),
          thresholdsUsed: ((rec.parameters as Record<string, unknown>).thresholdsUsed as TemporalChangeAnalysisResult['thresholdsUsed']) ?? {
            waterIndex: 'MNDWI',
            waterThreshold: 0.05,
            waterDeltaThreshold: 0.15,
            vegetationDeltaThreshold: 0.15,
            builtUpDeltaThreshold: 0.12,
          },
          indexDeltas: (s.indexDeltas as TemporalChangeAnalysisResult['indexDeltas']) ?? [],
          changeCategories: rec.changeResults as TemporalChangeCategoryStat[],
          confoundersAndLimitations: rec.limitations,
          methodologySummary: 'Reopened persisted two-period Sentinel-2 temporal change analysis.',
          attribution: 'Copernicus Data Space Ecosystem (Sentinel-2 Level-2A)',
          createdAt: rec.createdAt,
          artifacts: rec.artifacts,
        });
        setActiveTab('change');
      }
    }
    pushToast({ tone: 'info', message: `Reopened "${rec.title}".` });
  };

  const handleDeleteSaved = async (analysisId: string) => {
    setDeletingId(analysisId);
    const res = await deleteSavedSatelliteAnalysis(analysisId);
    setDeletingId(null);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Saved analysis update needs another attempt.' });
      return;
    }
    setSavedAnalyses((prev) => prev.filter((a) => a.id !== analysisId));
    if (activeSavedRecord?.id === analysisId) {
      setActiveSavedRecord(null);
    }
    pushToast({ tone: 'success', message: 'Deleted saved analysis and exported artifacts.' });
  };

  const toggleIndexSelection = (idx: SpectralIndexType, checked: boolean) => {
    setSelectedIndices((prev) => {
      if (checked) return Array.from(new Set([...prev, idx]));
      return prev.filter((x) => x !== idx);
    });
  };

  const filteredSavedAnalyses = useMemo(() => {
    const q = savedSearch.trim().toLowerCase();
    if (!q) return savedAnalyses;
    return savedAnalyses.filter(
      (a) =>
        a.title.toLowerCase().includes(q) ||
        a.aoiLabel.toLowerCase().includes(q) ||
        a.analysisType.toLowerCase().includes(q),
    );
  }, [savedAnalyses, savedSearch]);

  const aoiLeafletPositions = useMemo(() => {
    return aoiGeometry.coordinates[0].map(([lon, lat]) => [lat, lon] as [number, number]);
  }, [aoiGeometry]);

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-5">
        {/* Telemetry Status Header Bar (Zero static pill clutter — crisp typographic separators) */}
        <section
          aria-label="Copernicus Sentinel-2 Service Telemetry"
          className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] px-4 py-3.5 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
            <div className="flex items-center gap-2">
              <Satellite className="h-4 w-4 text-[var(--color-action-primary)] shrink-0" aria-hidden="true" />
              <span className="font-semibold text-[var(--color-text-primary)]">
                Copernicus Sentinel-2 L2A
              </span>
            </div>
            <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--color-text-muted)]">STAC Catalogue:</span>
              <Badge
                text={statusLoading ? 'CHECKING' : statusSummary?.catalogStatus === 'CATALOG_AVAILABLE' ? 'CATALOG READY' : 'SYNCING'}
                tone={statusSummary?.catalogStatus === 'CATALOG_AVAILABLE' ? 'success' : 'neutral'}
                size="sm"
              />
            </div>
            <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
            <div className="flex items-center gap-1.5">
              <span className="text-[var(--color-text-muted)]">Pixel Processing:</span>
              <Badge
                text={
                  statusLoading
                    ? 'CHECKING'
                    : statusSummary?.processingStatus === 'PROCESSING_READY'
                      ? 'PROCESSING READY'
                      : statusSummary?.processingStatus === 'CONFIGURATION_REQUIRED'
                        ? 'PROCESSING SETUP'
                        : statusSummary?.catalogStatus === 'CATALOG_AVAILABLE'
                          ? 'CATALOGUE ACTIVE'
                          : 'CHECK STATUS'
                }
                tone={statusSummary?.processingStatus === 'PROCESSING_READY' ? 'success' : statusSummary?.processingStatus === 'CONFIGURATION_REQUIRED' ? 'neutral' : 'info'}
                size="sm"
              />
            </div>
            {normalizedAoi && (
              <>
                <span className="text-[var(--color-text-muted)]" aria-hidden="true">·</span>
                <span className="font-mono tabular-nums-lining text-[var(--color-text-secondary)]">
                  AOI {normalizedAoi.geodesicAreaKm2} km² ({normalizedAoi.geodesicAreaHa} ha) · EPSG:{normalizedAoi.utmEpsg}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/app/intelligence/anomalies"
              className="type-body-s font-medium text-[var(--color-link)] hover:underline inline-flex items-center gap-1"
            >
              Correlate with Anomaly Engine <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadStatusAndSaved()}
            >
              Refresh status
            </Button>
          </div>
        </section>

        {/* Asymmetric Split Workspace: Spatial Selector (Left 5 cols) + Investigation Console (Right 7 cols) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* LEFT PANEL: Geographic AOI Selector + Interactive Leaflet Raster Map */}
          <div className="xl:col-span-5 space-y-4">
            <Panel
              eyebrow="Geographic Area of Interest (AOI)"
              title="AOI Selector & Raster Overlay Map"
              actions={
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant={drawTool === 'pan' ? 'primary' : 'secondary'}
                    onClick={() => {
                      setDrawTool('pan');
                      setRectCorner(null);
                      setPolyVertices([]);
                    }}
                  >
                    Pan
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={drawTool === 'rectangle' ? 'primary' : 'secondary'}
                    leadingIcon={<Square className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setDrawTool('rectangle');
                      setRectCorner(null);
                      setPolyVertices([]);
                    }}
                  >
                    Draw Box
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={drawTool === 'polygon' ? 'primary' : 'secondary'}
                    leadingIcon={<Pencil className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setDrawTool('polygon');
                      setRectCorner(null);
                    }}
                  >
                    Polygon
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    leadingIcon={<Upload className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setGeoJsonInput(JSON.stringify(aoiGeometry, null, 2));
                      setGeoJsonError(null);
                      setGeoJsonModalOpen(true);
                    }}
                  >
                    GeoJSON
                  </Button>
                </div>
              }
            >
              <div className="space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Select
                    label="Basin / Reference AOI Preset"
                    value={selectedPresetId}
                    onChange={(e) => handleSelectPreset(e.target.value)}
                    options={[
                      ...AOI_PRESETS.map((p) => ({
                        value: p.id,
                        label: `${p.label} (${p.region})`,
                      })),
                      { value: 'custom', label: 'Custom Drawn / Coordinates' },
                    ]}
                  />
                  <TextField
                    label="AOI Label"
                    value={aoiLabel}
                    onChange={(e) => setAoiLabel(e.target.value)}
                  />
                </div>

                {drawTool === 'rectangle' && (
                  <p className="type-body-s text-[var(--color-text-accent)] font-medium">
                    {rectCorner
                      ? `First corner set (${rectCorner[0]}, ${rectCorner[1]}). Click opposite corner on map.`
                      : 'Click two opposite corners on the map to draw a bounding box AOI.'}
                  </p>
                )}

                {drawTool === 'polygon' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]">
                    <div className="space-y-0.5">
                      <span className="type-body-s text-[var(--color-text-primary)]">
                        Clicked vertices: <strong className="font-mono">{polyVertices.length}</strong>
                      </span>
                      <p className="type-caption text-[var(--color-text-muted)]">
                        Mark corners in boundary order. Crossing edges and duplicate clicks are prevented.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={polyVertices.length === 0}
                        onClick={() => setPolyVertices((prev) => prev.slice(0, -1))}
                      >
                        Undo last
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => setPolyVertices([])}
                      >
                        Reset
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="primary"
                        disabled={polyVertices.length < 3}
                        onClick={handleFinishPolygonDraw}
                      >
                        Complete Polygon
                      </Button>
                    </div>
                  </div>
                )}

                {/* Leaflet Map Viewport */}
                <div className="relative h-[380px] w-full rounded-[var(--radius-s)] overflow-hidden border border-[var(--color-border-strong)]">
                  <MapContainer
                    center={normalizedAoi ? [normalizedAoi.centroid.lat, normalizedAoi.centroid.lng] : [23.74, 90.38]}
                    zoom={12}
                    className="h-full w-full z-0"
                  >
                    <TileLayer
                      attribution="&copy; OpenStreetMap contributors"
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    {normalizedAoi && <MapAutoFit bbox={normalizedAoi.bbox} />}
                    <MapDrawHandler
                      drawTool={drawTool}
                      rectFirstCorner={rectCorner}
                      onSetRectCorner={setRectCorner}
                      onCompleteRect={(bbox) => {
                        setSelectedPresetId('custom');
                        setAoiGeometry(bboxToPolygonGeometry(bbox));
                        setBboxText(bbox.join(', '));
                        setAoiLabel(`Custom Box (${bbox[1].toFixed(3)}, ${bbox[0].toFixed(3)})`);
                        setDrawTool('pan');
                      }}
                      onAddPolygonVertex={handleAddPolygonVertex}
                    />

                    {/* Selected Scene Footprint Outline */}
                    {selectedScene && selectedScene.bbox.length === 4 && (
                      <Rectangle
                        bounds={[
                          [selectedScene.bbox[1], selectedScene.bbox[0]],
                          [selectedScene.bbox[3], selectedScene.bbox[2]],
                        ]}
                        pathOptions={{
                          color: '#64748b',
                          weight: 1.5,
                          dashArray: '5 5',
                          fillOpacity: 0.03,
                        }}
                      />
                    )}

                    {/* Active AOI Polygon Outline */}
                    <Polygon
                      positions={aoiLeafletPositions}
                      pathOptions={{
                        color: '#0d9488',
                        weight: 2.5,
                        fillColor: '#14b8a6',
                        fillOpacity: overlayImageUrl ? 0.04 : 0.14,
                      }}
                    />

                    {/* In-progress polygon sketch */}
                    {polyVertices.length > 0 && (
                      <Polyline
                        positions={polyVertices}
                        pathOptions={{ color: '#f59e0b', weight: 2, dashArray: '4 4' }}
                      />
                    )}

                    {/* Processed Sentinel-2 Raster ImageOverlay */}
                    {overlayImageUrl && overlayBounds && (
                      <ImageOverlay
                        url={overlayImageUrl}
                        bounds={overlayBounds}
                        opacity={overlayOpacity}
                      />
                    )}
                  </MapContainer>
                </div>

                {/* Overlay Controls */}
                {overlayImageUrl && (
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 border-t border-[var(--color-border-subtle)] text-xs">
                    <div className="flex items-center gap-2">
                      <Layers className="h-3.5 w-3.5 text-[var(--color-action-primary)]" aria-hidden="true" />
                      <span className="font-medium text-[var(--color-text-primary)]">
                        Active overlay: {overlayLabel || 'Satellite Layer'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <label className="flex items-center gap-2 text-[var(--color-text-muted)]">
                        Opacity
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={overlayOpacity}
                          onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                          className="w-24 accent-[var(--color-action-primary)]"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setOverlayImageUrl(null);
                          setOverlayLabel(null);
                        }}
                        className="text-[var(--color-link)] hover:underline"
                      >
                        Clear layer
                      </button>
                    </div>
                  </div>
                )}

                {/* Direct Coordinate BBox Editor + CRS Metadata */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end pt-1">
                  <div className="sm:col-span-9">
                    <TextField
                      label="WGS84 Bounding Box (minLon, minLat, maxLon, maxLat)"
                      value={bboxText}
                      onChange={(e) => setBboxText(e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Button type="button" variant="secondary" fullWidth onClick={applyBboxText}>
                      Apply Box
                    </Button>
                  </div>
                </div>

                {normalizedAoi ? (
                  <dl className="grid grid-cols-3 gap-2 pt-2 border-t border-[var(--color-border-subtle)] text-xs font-mono tabular-nums-lining">
                    <div>
                      <dt className="text-[var(--color-text-muted)] font-sans">Geodesic Area</dt>
                      <dd className="text-[var(--color-text-primary)] font-semibold">
                        {normalizedAoi.geodesicAreaKm2} km²
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)] font-sans">Hectares</dt>
                      <dd className="text-[var(--color-text-primary)] font-semibold">
                        {normalizedAoi.geodesicAreaHa} ha
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--color-text-muted)] font-sans">Target UTM CRS</dt>
                      <dd className="text-[var(--color-text-primary)] font-semibold">
                        EPSG:{normalizedAoi.utmEpsg}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <Alert
                    tone="error"
                    title="Invalid AOI Geometry"
                    message="Current AOI geometry is invalid or self-intersecting. Apply a valid preset or bounding box."
                  />
                )}
              </div>
            </Panel>
          </div>

          {/* RIGHT PANEL: 4-Tab Scientific Investigation Console */}
          <div className="xl:col-span-7 space-y-4">
            <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 sm:p-5 space-y-5">
              <Tabs
                activeId={activeTab}
                onChange={(id) => setActiveTab(id as typeof activeTab)}
                ariaLabel="Satellite intelligence workspace sections"
                items={[
                  { id: 'scenes', label: 'Scenes', count: scenes.length || undefined },
                  { id: 'indices', label: 'Indices & Cover' },
                  { id: 'change', label: 'Temporal Change' },
                  { id: 'saved', label: 'Saved & Exports', count: savedAnalyses.length || undefined },
                ]}
              />

              {/* ============================================================
                  TAB 1: COPERNICUS SENTINEL-2 L2A SCENE DISCOVERY
                 ============================================================ */}
              {activeTab === 'scenes' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                    <TextField
                      label="Start Date (UTC)"
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                    />
                    <TextField
                      label="End Date (UTC)"
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                    />
                    <TextField
                      label="Max Cloud Cover (%)"
                      type="number"
                      min={0}
                      max={100}
                      value={String(maxCloudCover)}
                      onChange={(e) => setMaxCloudCover(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
                    />
                    <Button
                      type="button"
                      variant="primary"
                      fullWidth
                      isLoading={scenesLoading}
                      leadingIcon={<Search className="h-4 w-4" />}
                      onClick={() => void handleSearchScenes(null)}
                    >
                      Search Scenes
                    </Button>
                  </div>

                  {scenesError && (
                    <Alert tone="error" title="Scene search needs attention" message={scenesError} />
                  )}

                  {!scenesLoading && scenes.length === 0 && (
                    <EmptyState
                      icon="contour"
                      title="No Sentinel-2 scenes loaded yet"
                      reason="Choose an Area of Interest on the map, adjust date range and cloud cover limit, and click Search Scenes to query Copernicus Data Space STAC live."
                      action={{ label: 'Search Copernicus Sentinel-2 L2A', onClick: () => void handleSearchScenes(null) }}
                    />
                  )}

                  {scenes.length > 0 && (
                    <div className="space-y-4">
                      <div className="overflow-x-auto border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] border-b border-[var(--color-border-subtle)]">
                            <tr>
                              <th className="py-2.5 px-3 font-medium">Acquisition (UTC)</th>
                              <th className="py-2.5 px-3 font-medium">Platform · Tile</th>
                              <th className="py-2.5 px-3 font-medium">Cloud %</th>
                              <th className="py-2.5 px-3 font-medium">Sun Elev</th>
                              <th className="py-2.5 px-3 font-medium text-right">Inspect</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--color-border-subtle)] font-mono tabular-nums-lining">
                            {scenes.map((sc) => {
                              const isSelected = selectedScene?.sceneId === sc.sceneId;
                              return (
                                <tr
                                  key={sc.sceneId}
                                  className={
                                    isSelected
                                      ? 'bg-[var(--color-bg-selected)]'
                                      : 'hover:bg-[var(--color-bg-sunken)]/50'
                                  }
                                >
                                  <td className="py-2.5 px-3 whitespace-nowrap">
                                    <div className="font-semibold text-[var(--color-text-primary)]">
                                      {sc.acquisitionDate}
                                    </div>
                                    <div className="text-[11px] text-[var(--color-text-muted)]">
                                      {sc.acquisitionDatetimeUtc.slice(11, 19)}Z
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <div className="text-[var(--color-text-primary)] uppercase">
                                      {sc.platform}
                                    </div>
                                    <div className="text-[11px] text-[var(--color-text-muted)]">
                                      {sc.mgrsTile || 'MGRS —'} · Orbit {sc.relativeOrbit ?? '—'}
                                    </div>
                                  </td>
                                  <td className="py-2.5 px-3">
                                    <Badge
                                      text={
                                        sc.cloudCoverPercent !== null
                                          ? `${sc.cloudCoverPercent.toFixed(1)}%`
                                          : 'N/A'
                                      }
                                      tone={
                                        (sc.cloudCoverPercent ?? 100) <= 15
                                          ? 'success'
                                          : (sc.cloudCoverPercent ?? 100) <= 40
                                            ? 'warning'
                                            : 'error'
                                      }
                                      size="sm"
                                    />
                                  </td>
                                  <td className="py-2.5 px-3 text-[var(--color-text-secondary)]">
                                    {sc.sunElevationDeg !== null ? `${sc.sunElevationDeg.toFixed(1)}°` : '—'}
                                  </td>
                                  <td className="py-2.5 px-3 text-right font-sans">
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant={isSelected ? 'primary' : 'secondary'}
                                      leadingIcon={<Eye className="h-3.5 w-3.5" />}
                                      onClick={() => {
                                        setSelectedScene(sc);
                                        setQuicklookErrorId(null);
                                      }}
                                    >
                                      {isSelected ? 'Selected' : 'Inspect'}
                                    </Button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      {nextPaginationToken && (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            isLoading={scenesLoading}
                            onClick={() => void handleSearchScenes(nextPaginationToken)}
                          >
                            Load next STAC page
                          </Button>
                        </div>
                      )}

                      {/* Scene Metadata & Genuine Copernicus Quicklook Inspector */}
                      {selectedScene && (
                        <div className="rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)]/40 p-4 space-y-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <span className="type-eyebrow text-[var(--color-text-accent)]">
                                Selected Acquisition Metadata · {selectedScene.origin}
                              </span>
                              <h3 className="type-heading-s font-mono text-[var(--color-text-primary)] break-all">
                                {selectedScene.sceneId}
                              </h3>
                              <p className="type-body-s text-[var(--color-text-muted)]">
                                {selectedScene.attribution} · {selectedScene.productType} · Baseline{' '}
                                {selectedScene.processingBaseline ?? 'N/A'}
                              </p>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              onClick={() => {
                                setDateFrom(selectedScene.acquisitionDate);
                                setDateTo(selectedScene.acquisitionDate);
                                setCompositeStrategy('SINGLE_SCENE');
                                setActiveTab('indices');
                              }}
                            >
                              Analyze this date →
                            </Button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                            {/* Quicklook Image Preview */}
                            <div className="md:col-span-5">
                              {selectedScene.quicklookProxyUrl && quicklookErrorId !== selectedScene.sceneId ? (
                                <figure className="space-y-1.5">
                                  <img
                                    src={selectedScene.quicklookProxyUrl}
                                    alt={`Sentinel-2 quicklook for ${selectedScene.sceneId}`}
                                    loading="lazy"
                                    decoding="async"
                                    onError={() => setQuicklookErrorId(selectedScene.sceneId)}
                                    className="w-full h-44 object-cover rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-slate-950"
                                  />
                                  <figcaption className="text-[11px] text-[var(--color-text-muted)]">
                                    Live Copernicus Creodias quicklook preview
                                  </figcaption>
                                </figure>
                              ) : (
                                <div className="h-44 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex items-center justify-center p-4 text-center text-xs text-[var(--color-text-muted)]">
                                  No quicklook thumbnail published for this STAC tile.
                                </div>
                              )}
                            </div>

                            {/* ESA SCL Statistics Breakdown */}
                            <div className="md:col-span-7 space-y-2.5">
                              <p className="type-label text-[var(--color-text-primary)]">
                                Tile-Level ESA Sen2Cor Scene Classification (%)
                              </p>
                              {selectedScene.sclStatisticsPct ? (
                                <dl className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-mono tabular-nums-lining">
                                  <div className="p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]">
                                    <dt className="font-sans text-[var(--color-text-muted)]">Water</dt>
                                    <dd className="font-semibold text-sky-600">
                                      {selectedScene.sclStatisticsPct.water?.toFixed(2) ?? '—'}%
                                    </dd>
                                  </div>
                                  <div className="p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]">
                                    <dt className="font-sans text-[var(--color-text-muted)]">Vegetation</dt>
                                    <dd className="font-semibold text-emerald-600">
                                      {selectedScene.sclStatisticsPct.vegetation?.toFixed(2) ?? '—'}%
                                    </dd>
                                  </div>
                                  <div className="p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]">
                                    <dt className="font-sans text-[var(--color-text-muted)]">Not Vegetated</dt>
                                    <dd className="font-semibold text-[var(--color-text-primary)]">
                                      {selectedScene.sclStatisticsPct.notVegetated?.toFixed(2) ?? '—'}%
                                    </dd>
                                  </div>
                                  <div className="p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]">
                                    <dt className="font-sans text-[var(--color-text-muted)]">High Clouds</dt>
                                    <dd className="font-semibold text-amber-600">
                                      {selectedScene.sclStatisticsPct.highProbaClouds?.toFixed(2) ?? '—'}%
                                    </dd>
                                  </div>
                                  <div className="p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]">
                                    <dt className="font-sans text-[var(--color-text-muted)]">Cloud Shadow</dt>
                                    <dd className="font-semibold text-[var(--color-text-secondary)]">
                                      {selectedScene.sclStatisticsPct.cloudShadow?.toFixed(2) ?? '—'}%
                                    </dd>
                                  </div>
                                  <div className="p-2 rounded bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]">
                                    <dt className="font-sans text-[var(--color-text-muted)]">Thin Cirrus</dt>
                                    <dd className="font-semibold text-[var(--color-text-secondary)]">
                                      {selectedScene.sclStatisticsPct.thinCirrus?.toFixed(2) ?? '—'}%
                                    </dd>
                                  </div>
                                </dl>
                              ) : (
                                <p className="type-body-s text-[var(--color-text-muted)]">
                                  Detailed SCL statistics were not attached to this STAC item.
                                </p>
                              )}
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* ============================================================
                  TAB 2: SPECTRAL INDICES & SURFACE COVER PROXIES
                 ============================================================ */}
              {activeTab === 'indices' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <TextField
                      label="Window Start Date (UTC)"
                      type="date"
                      value={dateFrom}
                      onChange={(e) => setDateFrom(e.target.value)}
                    />
                    <TextField
                      label="Window End Date (UTC)"
                      type="date"
                      value={dateTo}
                      onChange={(e) => setDateTo(e.target.value)}
                    />
                    <Select
                      label="Compositing Strategy"
                      value={compositeStrategy}
                      onChange={(e) => setCompositeStrategy(e.target.value as CompositeStrategy)}
                      options={[
                        { value: 'LEAST_CLOUDY', label: 'Least-Cloudy Mosaic (Recommended)' },
                        { value: 'MEDIAN', label: 'Multi-Date Pixel Median Composite' },
                        { value: 'SINGLE_SCENE', label: 'Single Acquisition / Window Latest' },
                      ]}
                    />
                    <TextField
                      label="Min Clear Coverage Threshold (%)"
                      type="number"
                      min={1}
                      max={95}
                      value={String(minValidCoveragePct)}
                      onChange={(e) => setMinValidCoveragePct(Number(e.target.value) || 15)}
                    />
                  </div>

                  <div className="space-y-2">
                    <span className="type-label text-[var(--color-text-primary)] block">
                      Select Sentinel-2 L2A Spectral Indices
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {(
                        [
                          ['NDVI', 'Vegetation (10m)'],
                          ['NDWI', 'Water McFeeters (10m)'],
                          ['MNDWI', 'Water Xu SWIR (20m)'],
                          ['NDBI', 'Built-up SWIR (20m)'],
                          ['NDMI', 'Moisture SWIR (20m)'],
                        ] as Array<[SpectralIndexType, string]>
                      ).map(([idx, desc]) => (
                        <Checkbox
                          key={idx}
                          label={`${idx} · ${desc}`}
                          checked={selectedIndices.includes(idx)}
                          onChange={(checked) => toggleIndexSelection(idx, checked)}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-6">
                      <TextField
                        label="Analysis Title"
                        isOptional
                        placeholder="e.g. Dhaka Buriganga Dry-Season Water Extent"
                        value={analysisTitle}
                        onChange={(e) => setAnalysisTitle(e.target.value)}
                      />
                    </div>
                    <div className="sm:col-span-6">
                      <Checkbox
                        label="Also mask dark/terrain shadow pixels (SCL class 2)"
                        checked={excludeDarkAreas}
                        onChange={setExcludeDarkAreas}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--color-border-subtle)]">
                    <div className="flex items-center gap-2">
                      <Select
                        label="Quick Overlay Mode"
                        value={previewMode}
                        onChange={(e) =>
                          setPreviewMode(e.target.value as Exclude<ImageryProductMode, 'CHANGE_MAP'>)
                        }
                        options={[
                          { value: 'TRUE_COLOR', label: 'True Color (B04/B03/B02)' },
                          { value: 'FALSE_COLOR', label: 'False Color NIR (B08/B04/B03)' },
                          { value: 'NDWI', label: 'NDWI Water Layer (10m)' },
                          { value: 'MNDWI', label: 'MNDWI Water Layer (20m)' },
                          { value: 'NDVI', label: 'NDVI Vegetation Layer (10m)' },
                          { value: 'NDBI', label: 'NDBI Built-up Layer (20m)' },
                          { value: 'SCL_MASK', label: 'ESA SCL Cloud Mask' },
                        ]}
                      />
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!canProcessSatellite || isRunningSingle}
                        onClick={() => void handleRenderPreviewOnly()}
                      >
                        Render Overlay
                      </Button>
                      <Button
                        type="button"
                        variant="primary"
                        isLoading={isRunningSingle}
                        disabled={!canProcessSatellite || !normalizedAoi}
                        leadingIcon={<Play className="h-4 w-4" />}
                        onClick={() => void handleRunSpectralAnalysis()}
                      >
                        Run Spectral Analysis
                      </Button>
                    </div>
                  </div>

                  {!canProcessSatellite && (
                    <Alert
                      tone="info"
                      title="Use an authorized researcher, reviewer, or administrator account for on-demand raster processing"
                      message="Sign in with a verified Researcher, Reviewer, or Administrator account to execute server-side Sentinel-2 pixel processing and save analysis artifacts."
                    />
                  )}

                  {singleError && (
                    <Alert
                      tone="error"
                      title={`Satellite Processing Needs Attention (${singleError.code})`}
                      message={singleError.message}
                    />
                  )}

                  {/* Computed Results Display */}
                  {singleResult && (
                    <div className="space-y-5 pt-3 border-t border-[var(--color-border-strong)]">
                      {/* Mandatory Water Quality Scientific Boundary Notice */}
                      <Alert
                        tone="warning"
                        title={`Water Quality Chemical Validation: ${singleResult.waterQualityDisclaimer.status}`}
                        message={`${singleResult.waterQualityDisclaimer.message} Unmeasured parameters: ${singleResult.waterQualityDisclaimer.unmeasuredChemicalParameters.join(', ')}.`}
                      />

                      {/* Layer Switcher over Leaflet */}
                      {Object.keys(singlePreviewsBase64).length > 0 && (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="type-body-s text-[var(--color-text-muted)] mr-1">
                            Map PNG Overlay:
                          </span>
                          {Object.entries(singlePreviewsBase64).map(([modeKey, b64]) => (
                            <Button
                              key={modeKey}
                              type="button"
                              size="sm"
                              variant={overlayLabel?.startsWith(modeKey) ? 'primary' : 'secondary'}
                              onClick={() =>
                                activateRasterOverlay(b64, singleResult.aoi.bbox, `${modeKey} Overlay`)
                              }
                            >
                              {modeKey}
                            </Button>
                          ))}
                        </div>
                      )}

                      {/* Cloud Mask & Coverage Summary */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono tabular-nums-lining text-xs">
                        <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/60 border border-[var(--color-border-subtle)]">
                          <span className="font-sans text-[var(--color-text-muted)] block">Run Status</span>
                          <span className="font-semibold text-[var(--color-text-primary)]">
                            {singleResult.runStatus}
                          </span>
                        </div>
                        <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/60 border border-[var(--color-border-subtle)]">
                          <span className="font-sans text-[var(--color-text-muted)] block">Clear Coverage</span>
                          <span className="font-semibold text-[var(--color-text-primary)]">
                            {singleResult.cloudMask.validCoveragePercent}% ({singleResult.cloudMask.validPixels} px)
                          </span>
                        </div>
                        <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/60 border border-[var(--color-border-subtle)]">
                          <span className="font-sans text-[var(--color-text-muted)] block">Masked Cloud/Shadow</span>
                          <span className="font-semibold text-[var(--color-text-primary)]">
                            {singleResult.cloudMask.aoiCloudShadowPercent}%
                          </span>
                        </div>
                        <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/60 border border-[var(--color-border-subtle)]">
                          <span className="font-sans text-[var(--color-text-muted)] block">Effective Res.</span>
                          <span className="font-semibold text-[var(--color-text-primary)]">
                            {singleResult.effectiveResolutionM} m
                          </span>
                        </div>
                      </div>

                      {/* Spectral Indices Statistics Table */}
                      <div className="overflow-x-auto border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] border-b border-[var(--color-border-subtle)]">
                            <tr>
                              <th className="py-2 px-3 font-medium">Index</th>
                              <th className="py-2 px-3 font-medium">Res.</th>
                              <th className="py-2 px-3 font-medium">Mean</th>
                              <th className="py-2 px-3 font-medium">Median</th>
                              <th className="py-2 px-3 font-medium">StdDev</th>
                              <th className="py-2 px-3 font-medium">P10 / P90</th>
                              <th className="py-2 px-3 font-medium">Valid Px</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--color-border-subtle)] font-mono tabular-nums-lining">
                            {singleResult.indices.map((idxStat) => (
                              <tr key={idxStat.indexType}>
                                <td className="py-2 px-3 font-semibold text-[var(--color-text-primary)]">
                                  {idxStat.indexType}
                                </td>
                                <td className="py-2 px-3">{idxStat.effectiveResolutionM}m</td>
                                <td className="py-2 px-3 font-semibold">{idxStat.mean ?? '—'}</td>
                                <td className="py-2 px-3">{idxStat.median ?? '—'}</td>
                                <td className="py-2 px-3">{idxStat.stdDev ?? '—'}</td>
                                <td className="py-2 px-3">
                                  {idxStat.p10 ?? '—'} / {idxStat.p90 ?? '—'}
                                </td>
                                <td className="py-2 px-3">{idxStat.validPixelCount}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Histograms Grid */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {singleResult.indices.map((idxStat) => (
                          <SpectralHistogramSvg
                            key={idxStat.indexType}
                            histogram={idxStat.histogram}
                            indexType={idxStat.indexType}
                          />
                        ))}
                      </div>

                      {/* Surface Cover Proxy Table */}
                      {singleResult.surfaceCoverProxies.length > 0 && (
                        <div className="space-y-2">
                          <h4 className="type-label text-[var(--color-text-primary)]">
                            Surface Cover Proxy Summary (SPECTRAL_LAND_COVER_PROXY · EPSG:{singleResult.aoi.utmEpsg})
                          </h4>
                          <div className="overflow-x-auto border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead className="bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] border-b border-[var(--color-border-subtle)]">
                                <tr>
                                  <th className="py-2 px-3 font-medium">Proxy Class</th>
                                  <th className="py-2 px-3 font-medium">Area (ha)</th>
                                  <th className="py-2 px-3 font-medium">Area (km²)</th>
                                  <th className="py-2 px-3 font-medium">% Valid</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--color-border-subtle)] font-mono tabular-nums-lining">
                                {singleResult.surfaceCoverProxies.map((cat) => (
                                  <tr key={cat.category}>
                                    <td className="py-2 px-3 font-sans">
                                      <div className="font-medium text-[var(--color-text-primary)]">{cat.label}</div>
                                      <div className="text-[11px] text-[var(--color-text-muted)]">{cat.ruleSummary}</div>
                                    </td>
                                    <td className="py-2 px-3">{cat.areaHa} ha</td>
                                    <td className="py-2 px-3">{cat.areaKm2} km²</td>
                                    <td className="py-2 px-3 font-semibold">{cat.percentOfValidPixels}%</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {/* Methodology & Limitations Disclosure */}
                      <Accordion
                        items={[
                          {
                            id: 'interpret-spectral',
                            title: 'How to interpret this & scientific limitations',
                            summary: singleResult.methodologySummary,
                            content: (
                              <ul className="list-disc pl-5 space-y-1.5 type-body-s">
                                {singleResult.limitations.map((lim, i) => (
                                  <li key={i}>{lim}</li>
                                ))}
                              </ul>
                            ),
                          },
                        ]}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* ============================================================
                  TAB 3: TEMPORAL LAND-COVER & WATER CHANGE DETECTION
                 ============================================================ */}
              {activeTab === 'change' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 2xl:grid-cols-2 gap-4">
                    <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/35 space-y-3">
                      <span className="type-eyebrow text-[var(--color-text-accent)]">
                        Period A · Reference Baseline
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <TextField
                          label="From"
                          type="date"
                          value={refDateFrom}
                          onChange={(e) => setRefDateFrom(e.target.value)}
                        />
                        <TextField
                          label="To"
                          type="date"
                          value={refDateTo}
                          onChange={(e) => setRefDateTo(e.target.value)}
                        />
                      </div>
                      <Select
                        label="Reference Composite"
                        value={refStrategy}
                        onChange={(e) => setRefStrategy(e.target.value as CompositeStrategy)}
                        options={[
                          { value: 'MEDIAN', label: 'Multi-Date Median' },
                          { value: 'LEAST_CLOUDY', label: 'Least-Cloudy' },
                          { value: 'SINGLE_SCENE', label: 'Single Scene / Latest' },
                        ]}
                      />
                    </div>

                    <div className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/35 space-y-3">
                      <span className="type-eyebrow text-[var(--color-text-accent)]">
                        Period B · Comparison Target
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <TextField
                          label="From"
                          type="date"
                          value={compDateFrom}
                          onChange={(e) => setCompDateFrom(e.target.value)}
                        />
                        <TextField
                          label="To"
                          type="date"
                          value={compDateTo}
                          onChange={(e) => setCompDateTo(e.target.value)}
                        />
                      </div>
                      <Select
                        label="Comparison Composite"
                        value={compStrategy}
                        onChange={(e) => setCompStrategy(e.target.value as CompositeStrategy)}
                        options={[
                          { value: 'MEDIAN', label: 'Multi-Date Median' },
                          { value: 'LEAST_CLOUDY', label: 'Least-Cloudy' },
                          { value: 'SINGLE_SCENE', label: 'Single Scene / Latest' },
                        ]}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    <div className="sm:col-span-4">
                      <Select
                        label="Water Change Index"
                        value={changeWaterIndex}
                        onChange={(e) => setChangeWaterIndex(e.target.value as 'MNDWI' | 'NDWI')}
                        options={[
                          { value: 'MNDWI', label: 'MNDWI (20m SWIR · Urban-safe)' },
                          { value: 'NDWI', label: 'NDWI (10m McFeeters)' },
                        ]}
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <TextField
                        label="Comparison Title"
                        isOptional
                        placeholder="e.g. Pre- vs Post-Monsoon Surface Change"
                        value={changeTitle}
                        onChange={(e) => setChangeTitle(e.target.value)}
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <Button
                        type="button"
                        variant="primary"
                        fullWidth
                        isLoading={isRunningChange}
                        disabled={!canProcessSatellite || !normalizedAoi}
                        leadingIcon={<GitCompare className="h-4 w-4" />}
                        onClick={() => void handleRunTemporalChange()}
                      >
                        Run Change
                      </Button>
                    </div>
                  </div>

                  {changeError && (
                    <Alert
                      tone="error"
                      title={`Change Detection Needs Attention (${changeError.code})`}
                      message={changeError.message}
                    />
                  )}

                  {changeResult && (
                    <div className="space-y-4 pt-3 border-t border-[var(--color-border-strong)]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-mono tabular-nums-lining text-[var(--color-text-secondary)]">
                          Paired Clear Coverage:{' '}
                          <strong className="text-[var(--color-text-primary)]">
                            {changeResult.pairedValidCoveragePercent}%
                          </strong>{' '}
                          · Masked in Either Period: {changeResult.maskedEitherPeriodPixels} px · ΔDays:{' '}
                          {changeResult.daysBetweenMidpoints}d
                        </div>
                        {changeImagesBase64 && (
                          <div className="flex gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              variant={changeCompareView === 'change' ? 'primary' : 'secondary'}
                              onClick={() => {
                                setChangeCompareView('change');
                                activateRasterOverlay(
                                  changeImagesBase64.CHANGE_MAP,
                                  changeResult.aoi.bbox,
                                  'Temporal Change Map',
                                );
                              }}
                            >
                              Change Map
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant={changeCompareView === 'side-by-side' ? 'primary' : 'secondary'}
                              onClick={() => setChangeCompareView('side-by-side')}
                            >
                              Side-by-Side
                            </Button>
                          </div>
                        )}
                      </div>

                      {changeImagesBase64 && changeCompareView === 'side-by-side' && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <figure className="space-y-1">
                            <img
                              src={`data:image/png;base64,${changeImagesBase64.PERIOD_A_TRUE_COLOR}`}
                              alt="Period A Reference True Color"
                              loading="lazy"
                              decoding="async"
                              className="w-full h-36 object-contain rounded border border-[var(--color-border-subtle)] bg-slate-950"
                            />
                            <figcaption className="text-[11px] font-mono text-[var(--color-text-muted)]">
                              Period A ({changeResult.referencePeriod.dateFrom})
                            </figcaption>
                          </figure>
                          <figure className="space-y-1">
                            <img
                              src={`data:image/png;base64,${changeImagesBase64.PERIOD_B_TRUE_COLOR}`}
                              alt="Period B Comparison True Color"
                              loading="lazy"
                              decoding="async"
                              className="w-full h-36 object-contain rounded border border-[var(--color-border-subtle)] bg-slate-950"
                            />
                            <figcaption className="text-[11px] font-mono text-[var(--color-text-muted)]">
                              Period B ({changeResult.comparisonPeriod.dateFrom})
                            </figcaption>
                          </figure>
                          <figure className="space-y-1">
                            <img
                              src={`data:image/png;base64,${changeImagesBase64.CHANGE_MAP}`}
                              alt="Pixelwise Surface Change Classification Map"
                              loading="lazy"
                              decoding="async"
                              className="w-full h-36 object-contain rounded border border-[var(--color-border-subtle)] bg-slate-950"
                            />
                            <figcaption className="text-[11px] font-mono text-[var(--color-text-muted)]">
                              Change Map ({changeResult.effectiveResolutionM}m)
                            </figcaption>
                          </figure>
                        </div>
                      )}

                      {/* Change Area Breakdown Table */}
                      <div className="overflow-x-auto border border-[var(--color-border-subtle)] rounded-[var(--radius-s)]">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] border-b border-[var(--color-border-subtle)]">
                            <tr>
                              <th className="py-2 px-3 font-medium">Observed Surface-Cover Change</th>
                              <th className="py-2 px-3 font-medium">Area (ha)</th>
                              <th className="py-2 px-3 font-medium">Area (km²)</th>
                              <th className="py-2 px-3 font-medium">% Valid Paired</th>
                              <th className="py-2 px-3 font-medium">Mean Δ</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--color-border-subtle)] font-mono tabular-nums-lining">
                            {changeResult.changeCategories.map((cat) => (
                              <tr key={cat.category}>
                                <td className="py-2 px-3 font-sans">
                                  <div className="font-medium text-[var(--color-text-primary)]">{cat.label}</div>
                                  <div className="text-[11px] text-[var(--color-text-muted)]">
                                    {cat.classificationType}
                                  </div>
                                </td>
                                <td className="py-2 px-3">{cat.areaHa} ha</td>
                                <td className="py-2 px-3">{cat.areaKm2} km²</td>
                                <td className="py-2 px-3 font-semibold">
                                  {cat.percentOfValidPairedPixels !== null
                                    ? `${cat.percentOfValidPairedPixels}%`
                                    : 'EXCLUDED'}
                                </td>
                                <td className="py-2 px-3">{cat.meanDeltaPrimaryIndex ?? '—'}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {/* Confounders & Limitations */}
                      <Alert
                        tone="info"
                        title="Temporal Confounders & Scientific Scope"
                        message={changeResult.confoundersAndLimitations.join(' ')}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* ============================================================
                  TAB 4: SAVED ANALYSES & EXPORT ARTIFACTS
                 ============================================================ */}
              {activeTab === 'saved' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex-1 min-w-[220px]">
                      <SearchField
                        label="Filter saved satellite analyses"
                        value={savedSearch}
                        onChange={setSavedSearch}
                        placeholder="Search by title, AOI, or analysis type"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
                      onClick={() => void loadStatusAndSaved()}
                    >
                      Refresh
                    </Button>
                  </div>

                  {!savedLoading && filteredSavedAnalyses.length === 0 && (
                    <EmptyState
                      icon="contour"
                      title="No saved Sentinel-2 analyses yet"
                      reason="Run a single-period spectral index analysis or a two-period temporal change comparison (with Researcher/Reviewer/Admin role and configured Copernicus credentials) to persist and export results."
                    />
                  )}

                  {filteredSavedAnalyses.length > 0 && (
                    <div className="space-y-3">
                      {filteredSavedAnalyses.map((rec) => (
                        <div
                          key={rec.id}
                          className="p-4 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/35 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Badge text={rec.analysisType} tone="info" size="sm" />
                                <Badge
                                  text={rec.status}
                                  tone={rec.status === 'COMPLETED' ? 'success' : 'warning'}
                                  size="sm"
                                />
                                <span className="text-xs font-mono tabular-nums-lining text-[var(--color-text-muted)]">
                                  {rec.areaKm2} km² · EPSG:{rec.crsEpsg}
                                </span>
                              </div>
                              <h4 className="type-heading-s text-[var(--color-text-primary)]">{rec.title}</h4>
                              <p className="type-body-s text-[var(--color-text-muted)]">
                                AOI: {rec.aoiLabel} · Saved {rec.createdAt.slice(0, 16).replace('T', ' ')}Z
                              </p>
                            </div>

                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => handleReopenSavedAnalysis(rec)}
                              >
                                Reopen
                              </Button>
                              {canProcessSatellite && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="secondary"
                                  isLoading={deletingId === rec.id}
                                  leadingIcon={<Trash2 className="h-3.5 w-3.5" />}
                                  onClick={() => void handleDeleteSaved(rec.id)}
                                >
                                  Delete
                                </Button>
                              )}
                            </div>
                          </div>

                          {rec.artifacts.length > 0 && (
                            <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--color-border-subtle)]">
                              {rec.artifacts.map((art) => (
                                <a
                                  key={art.id}
                                  href={art.downloadUrl}
                                  download={art.fileName}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-xs font-medium text-[var(--color-text-primary)] hover:border-[var(--color-action-primary)]"
                                >
                                  <Download className="h-3 w-3 text-[var(--color-action-primary)]" aria-hidden="true" />
                                  <span>{art.kind}</span>
                                  <span className="text-[var(--color-text-muted)] font-mono">
                                    ({Math.max(1, Math.round(art.sizeBytes / 1024))} KB)
                                  </span>
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* GeoJSON Import Dialog */}
      <Dialog
        isOpen={geoJsonModalOpen}
        onClose={() => setGeoJsonModalOpen(false)}
        title="Import GeoJSON AOI Polygon"
        description="Paste a GeoJSON Polygon, Feature, or FeatureCollection (WGS84 lon/lat) to set the active analysis boundary."
        footer={
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setGeoJsonModalOpen(false)}>
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={handleImportGeoJson}>
              Apply GeoJSON AOI
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <TextArea
            label="GeoJSON Geometry"
            value={geoJsonInput}
            maxLength={12000}
            onChange={(e) => setGeoJsonInput(e.target.value)}
            error={geoJsonError ?? undefined}
          />
        </div>
      </Dialog>
    </AppShell>
  );
};
