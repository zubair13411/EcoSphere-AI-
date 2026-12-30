import React, { useId, useMemo, useState } from 'react';
import {
  Compass,
  Layers,
  List,
  Map as MapIcon,
  Minus,
  Moon,
  Plus,
  RotateCcw,
  Sun,
} from 'lucide-react';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  ErrorState,
  ProgressBar,
  SegmentedControl,
} from '../ui';
import { DataProvenanceLabel, MeasurementValue, StationStatusBadge } from '../data';
import { cn } from '../../utils/ui';
import { formatTimestampPair } from '../../data/provenance';
import type { MapFeatureMarker, MapLayerId } from '../../data/types';

/* ==========================================================================
   Provider-Agnostic Map Contracts (§12.4, §14.7, §20.7)
   ========================================================================== */

export interface MapViewport {
  centerLat: number;
  centerLng: number;
  zoom: number;
  basemap: 'light' | 'dark';
}

export interface MapLayerConfig {
  id: MapLayerId;
  label: string;
  isAvailable: boolean;
  unavailableReason?: string;
}

export const DEFAULT_MAP_LAYERS: MapLayerConfig[] = [
  { id: 'water', label: 'Water', isAvailable: true },
  { id: 'air', label: 'Air', isAvailable: true },
  { id: 'soil', label: 'Soil', isAvailable: true },
  { id: 'reports', label: 'Reports', isAvailable: true },
  { id: 'stations', label: 'Stations', isAvailable: true },
  { id: 'trees', label: 'Trees', isAvailable: true },
  { id: 'interventions', label: 'Interventions', isAvailable: true },
  {
    id: 'satellite',
    label: 'Satellite layer',
    isAvailable: false,
    unavailableReason: 'Not connected',
  },
];

/* ==========================================================================
   Marker Shape & Geometry Helpers (§12.4)
   Water = Drop · Air = Circle with lines · Soil = Square
   Reports = Flag pin · Stations = Hexagon · Trees = Canopy triangle
   Interventions = Diamond ring
   Verified = Solid fill + check notch · Unverified = Dashed outline
   Simulated = Diagonal hatch + "S"
   ========================================================================== */

function getLayerTokenColor(layer: MapLayerId): string {
  switch (layer) {
    case 'water':
      return 'var(--color-info)';
    case 'air':
      return 'var(--series-3)';
    case 'soil':
      return 'var(--color-text-accent)';
    case 'reports':
      return 'var(--color-warning)';
    case 'stations':
      return 'var(--color-action-primary)';
    case 'trees':
      return 'var(--color-success)';
    case 'interventions':
      return 'var(--color-inferred)';
    default:
      return 'var(--color-text-secondary)';
  }
}

export const MapMarkerGlyph: React.FC<{
  layer: MapLayerId;
  verified?: boolean;
  simulated?: boolean;
  size?: number;
}> = ({ layer, verified = false, simulated = false, size = 24 }) => {
  const color = simulated ? 'var(--color-simulated)' : getLayerTokenColor(layer);
  const patternId = useId();
  const fill = simulated
    ? `url(#${patternId})`
    : verified
      ? color
      : 'var(--color-bg-surface)';
  const strokeDash = !verified && !simulated ? '2.5 2' : undefined;
  const strokeColor = verified && !simulated ? 'var(--pearl-0)' : color;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {simulated && (
        <defs>
          <pattern
            id={patternId}
            width="4"
            height="4"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <rect width="4" height="4" fill="var(--color-bg-simulated)" />
            <line x1="0" y1="0" x2="0" y2="4" stroke={color} strokeWidth="1.4" />
          </pattern>
        </defs>
      )}

      {layer === 'water' && (
        <path
          d="M12 3C12 3 6 10.2 6 14.5C6 17.8 8.7 20.5 12 20.5C15.3 20.5 18 17.8 18 14.5C18 10.2 12 3 12 3Z"
          fill={fill}
          stroke={color}
          strokeWidth="1.8"
          strokeDasharray={strokeDash}
        />
      )}

      {layer === 'air' && (
        <g>
          <circle
            cx="12"
            cy="12"
            r="8.5"
            fill={fill}
            stroke={color}
            strokeWidth="1.8"
            strokeDasharray={strokeDash}
          />
          <line
            x1="7.5"
            y1="10"
            x2="16.5"
            y2="10"
            stroke={verified && !simulated ? 'var(--pearl-0)' : color}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <line
            x1="8.5"
            y1="14"
            x2="15.5"
            y2="14"
            stroke={verified && !simulated ? 'var(--pearl-0)' : color}
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </g>
      )}

      {layer === 'soil' && (
        <rect
          x="4.5"
          y="4.5"
          width="15"
          height="15"
          rx="2"
          fill={fill}
          stroke={color}
          strokeWidth="1.8"
          strokeDasharray={strokeDash}
        />
      )}

      {layer === 'reports' && (
        <g>
          <line x1="6.5" y1="4" x2="6.5" y2="20.5" stroke={color} strokeWidth="2" strokeLinecap="round" />
          <path
            d="M6.5 4.5H18L15.2 8.75L18 13H6.5V4.5Z"
            fill={fill}
            stroke={color}
            strokeWidth="1.7"
            strokeDasharray={strokeDash}
            strokeLinejoin="round"
          />
        </g>
      )}

      {layer === 'stations' && (
        <polygon
          points="12,3 19.8,7.5 19.8,16.5 12,21 4.2,16.5 4.2,7.5"
          fill={fill}
          stroke={color}
          strokeWidth="1.8"
          strokeDasharray={strokeDash}
        />
      )}

      {layer === 'trees' && (
        <g>
          <polygon
            points="12,3.5 19,16.5 5,16.5"
            fill={fill}
            stroke={color}
            strokeWidth="1.8"
            strokeDasharray={strokeDash}
            strokeLinejoin="round"
          />
          <line x1="12" y1="16.5" x2="12" y2="21" stroke={color} strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {layer === 'interventions' && (
        <polygon
          points="12,3 21,12 12,21 3,12"
          fill={fill}
          stroke={color}
          strokeWidth="1.8"
          strokeDasharray={strokeDash}
        />
      )}

      {/* Check notch for verified non-simulated points */}
      {verified && !simulated && layer !== 'air' && (
        <circle cx="18.5" cy="5.5" r="3.4" fill="var(--color-success)" stroke={strokeColor} strokeWidth="1" />
      )}

      {/* Explicit "S" badge for simulated stations/markers (§12.4) */}
      {simulated && (
        <text
          x="12"
          y="15"
          textAnchor="middle"
          fill={color}
          fontSize="9"
          fontWeight="700"
          fontFamily="var(--font-mono)"
        >
          S
        </text>
      )}
    </svg>
  );
};

/* ==========================================================================
   EnvironmentalMap (§12.4, §14.7, §16, §17)
   ========================================================================== */

export interface EnvironmentalMapProps {
  title?: string;
  areaLabel?: string;
  markers: MapFeatureMarker[];
  layers?: MapLayerConfig[];
  initialActiveLayers?: MapLayerId[];
  selectedMarkerId?: string | null;
  onSelectMarker?: (marker: MapFeatureMarker | null) => void;
  onOpenMarkerRecord?: (marker: MapFeatureMarker) => void;
  status?: 'ready' | 'loading' | 'empty' | 'error' | 'unavailable';
  errorMessage?: string;
  unavailableReason?: string;
  onRetry?: () => void;
  mode?: 'embedded' | 'full';
  defaultView?: 'map' | 'list';
  className?: string;
}

const DEFAULT_VIEWPORT: MapViewport = {
  centerLat: 51.458,
  centerLng: -0.918,
  zoom: 1,
  basemap: 'light',
};

export const EnvironmentalMap: React.FC<EnvironmentalMapProps> = ({
  title = 'Environmental map',
  areaLabel = 'Sample Basin (Illustrative Schematic)',
  markers,
  layers = DEFAULT_MAP_LAYERS,
  initialActiveLayers = ['water', 'air', 'soil', 'reports', 'stations', 'trees', 'interventions'],
  selectedMarkerId: controlledSelectedId,
  onSelectMarker,
  onOpenMarkerRecord,
  status = 'ready',
  errorMessage = 'Could not load map tiles or station coordinates.',
  unavailableReason = 'No spatial provider is connected in this environment.',
  onRetry,
  mode = 'embedded',
  defaultView = 'map',
  className,
}) => {
  const [viewMode, setViewMode] = useState<'map' | 'list'>(
    status === 'error' ? 'list' : defaultView,
  );
  const [activeLayers, setActiveLayers] = useState<MapLayerId[]>(initialActiveLayers);
  const [viewport, setViewport] = useState<MapViewport>(DEFAULT_VIEWPORT);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(null);
  const headingId = useId();

  const effectiveSelectedId =
    controlledSelectedId !== undefined ? controlledSelectedId : internalSelectedId;

  const visibleMarkers = useMemo(
    () => markers.filter((m) => activeLayers.includes(m.layer)),
    [markers, activeLayers],
  );

  const selectedMarker = useMemo(
    () => visibleMarkers.find((m) => m.id === effectiveSelectedId) ?? null,
    [visibleMarkers, effectiveSelectedId],
  );

  const selectMarker = (marker: MapFeatureMarker | null) => {
    if (controlledSelectedId === undefined) {
      setInternalSelectedId(marker?.id ?? null);
    }
    onSelectMarker?.(marker);
  };

  const toggleLayer = (layerId: MapLayerId) => {
    setActiveLayers((prev) =>
      prev.includes(layerId) ? prev.filter((l) => l !== layerId) : [...prev, layerId],
    );
  };

  const resetFiltersAndView = () => {
    setActiveLayers(layers.filter((l) => l.isAvailable).map((l) => l.id));
    setViewport(DEFAULT_VIEWPORT);
  };

  // Compute bounding box from all markers for deterministic schematic projection
  const bounds = useMemo(() => {
    if (markers.length === 0) {
      return { minLat: 51.43, maxLat: 51.49, minLng: -0.96, maxLng: -0.87 };
    }
    const lats = markers.map((m) => m.location.lat);
    const lngs = markers.map((m) => m.location.lng);
    const minLat = Math.min(...lats) - 0.012;
    const maxLat = Math.max(...lats) + 0.012;
    const minLng = Math.min(...lngs) - 0.018;
    const maxLng = Math.max(...lngs) + 0.018;
    return { minLat, maxLat, minLng, maxLng };
  }, [markers]);

  const projectMarker = (lat: number, lng: number) => {
    const baseW = 720;
    const baseH = 400;
    const normX = (lng - bounds.minLng) / Math.max(bounds.maxLng - bounds.minLng, 0.001);
    const normY = 1 - (lat - bounds.minLat) / Math.max(bounds.maxLat - bounds.minLat, 0.001);

    const centerNormX =
      (viewport.centerLng - bounds.minLng) / Math.max(bounds.maxLng - bounds.minLng, 0.001);
    const centerNormY =
      1 - (viewport.centerLat - bounds.minLat) / Math.max(bounds.maxLat - bounds.minLat, 0.001);

    const x = baseW / 2 + (normX - centerNormX) * baseW * 0.84 * viewport.zoom;
    const y = baseH / 2 + (normY - centerNormY) * baseH * 0.8 * viewport.zoom;
    return { x, y };
  };

  // Timestamp span for SourceAttributionBar (§12.4)
  const timestampRange = useMemo(() => {
    const times = visibleMarkers
      .map((m) => new Date(m.observedAt).getTime())
      .filter((t) => !Number.isNaN(t));
    if (times.length === 0) return null;
    const oldest = formatTimestampPair(new Date(Math.min(...times)).toISOString()).utc;
    const newest = formatTimestampPair(new Date(Math.max(...times)).toISOString()).utc;
    return { oldest, newest };
  }, [visibleMarkers]);

  const activeLayerConfigs = useMemo(
    () => layers.filter((l) => l.isAvailable && activeLayers.includes(l.id)),
    [layers, activeLayers],
  );

  const handleStageKeyDown = (e: React.KeyboardEvent) => {
    const panStep = 0.005 / viewport.zoom;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setViewport((v) => ({ ...v, centerLat: v.centerLat + panStep }));
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setViewport((v) => ({ ...v, centerLat: v.centerLat - panStep }));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setViewport((v) => ({ ...v, centerLng: v.centerLng - panStep }));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setViewport((v) => ({ ...v, centerLng: v.centerLng + panStep }));
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      setViewport((v) => ({ ...v, zoom: Math.min(2.5, Number((v.zoom + 0.25).toFixed(2))) }));
    } else if (e.key === '-') {
      e.preventDefault();
      setViewport((v) => ({ ...v, zoom: Math.max(0.75, Number((v.zoom - 0.25).toFixed(2))) }));
    }
  };

  const effectiveView = status === 'error' ? 'list' : viewMode;

  return (
    <section
      aria-labelledby={headingId}
      className={cn(
        'rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] overflow-hidden min-w-0',
        className,
      )}
    >
      {/* Top Map Toolbar */}
      <header className="px-4 py-3.5 md:px-6 border-b border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 id={headingId} className="type-heading-m text-[var(--color-text-primary)]">
              {title}
            </h3>
          </div>
          <p className="type-body-s text-[var(--color-text-secondary)]">
            {areaLabel} ·{' '}
            <span aria-live="polite" className="font-medium text-[var(--color-text-primary)]">
              {status === 'ready'
                ? `${visibleMarkers.length} ${visibleMarkers.length === 1 ? 'result' : 'results'} shown`
                : status === 'loading'
                  ? 'Loading map layers'
                  : 'Map status'}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">
          <SegmentedControl
            ariaLabel="Map or list view"
            value={effectiveView}
            onChange={(val) => setViewMode(val as 'map' | 'list')}
            options={[
              { value: 'map', label: 'Map', icon: <MapIcon className="h-3.5 w-3.5" /> },
              { value: 'list', label: 'List', icon: <List className="h-3.5 w-3.5" /> },
            ]}
          />
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              setViewport((v) => ({
                ...v,
                basemap: v.basemap === 'light' ? 'dark' : 'light',
              }))
            }
            leadingIcon={
              viewport.basemap === 'light' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : (
                <Sun className="h-3.5 w-3.5" />
              )
            }
          >
            {viewport.basemap === 'light' ? 'Dark basemap' : 'Light basemap'}
          </Button>
        </div>
      </header>

      {/* Layer Controls Bar */}
      <div className="px-4 py-2.5 md:px-6 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 type-label text-[var(--color-text-secondary)] mr-1">
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
          Layers:
        </span>
        {layers.map((layer) => {
          const isChecked = layer.isAvailable && activeLayers.includes(layer.id);
          return (
            <button
              key={layer.id}
              type="button"
              disabled={!layer.isAvailable}
              aria-pressed={isChecked}
              onClick={() => toggleLayer(layer.id)}
              title={
                layer.isAvailable
                  ? `Toggle ${layer.label} layer`
                  : `${layer.label} — ${layer.unavailableReason ?? 'Not connected'}`
              }
              className={cn(
                'inline-flex max-w-full items-center gap-1.5 px-2.5 py-1 min-h-[34px] rounded-[var(--radius-s)] border type-body-s text-left transition-colors',
                !layer.isAvailable
                  ? 'border-dashed border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)] cursor-not-allowed'
                  : isChecked
                    ? 'border-[var(--color-action-primary)] bg-[var(--color-bg-selected)] text-[var(--color-text-primary)] font-medium'
                    : 'border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-sunken)]',
              )}
            >
              <MapMarkerGlyph layer={layer.id} verified={isChecked} size={16} />
              <span>
                {layer.label}
                {!layer.isAvailable && ` — ${layer.unavailableReason ?? 'Not connected'}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Loading progress strip (§12.4: thin progress bar; existing markers remain) */}
      {status === 'loading' && (
        <div className="px-4 py-2 border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
          <ProgressBar label="Loading spatial layers" variant="indeterminate" />
        </div>
      )}

      {/* Error state auto-switches to List alternative per §12.4 */}
      {status === 'error' && (
        <div className="p-4 md:p-6 space-y-4">
          <Alert
            tone="warning"
            title="Basemap unavailable — switched to list view"
            message={`${errorMessage} You can still inspect all available records in the list below.`}
            action={onRetry ? { label: 'Retry map', onClick: onRetry } : undefined}
          />
          <ErrorState
            variant="panel"
            kind="network"
            message={errorMessage}
            onRetry={onRetry}
          />
        </div>
      )}

      {status === 'unavailable' && (
        <div className="p-4 md:p-6">
          <EmptyState
            variant="panel"
            icon="not-connected"
            title="Spatial provider not connected"
            reason={unavailableReason}
            action={onRetry ? { label: 'Check connection', onClick: onRetry } : undefined}
          />
        </div>
      )}

      {status !== 'unavailable' && (
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Primary Map or List Area */}
          <div className={cn(selectedMarker ? 'lg:col-span-8' : 'lg:col-span-12')}>
            {effectiveView === 'map' ? (
              <div
                tabIndex={0}
                role="application"
                aria-label={`${title} interactive schematic map. Use arrow keys to pan, plus and minus to zoom, or switch to List view.`}
                onKeyDown={handleStageKeyDown}
                className={cn(
                  viewport.basemap === 'dark' && 'surface-dark',
                  'relative w-full overflow-hidden select-none',
                  'bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]',
                  mode === 'full'
                    ? 'h-[360px] sm:h-[420px] lg:h-[520px]'
                    : 'h-[300px] sm:h-[340px] lg:h-[400px]',
                )}
              >
                {/* Schematic Topographic Basemap SVG (No external API / zero page-scroll trapping) */}
                <svg
                  viewBox="0 0 720 400"
                  preserveAspectRatio="xMidYMid slice"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                  aria-hidden="true"
                >
                  {/* Subtle coordinate graticule */}
                  {[80, 160, 240, 320].map((y) => (
                    <line
                      key={`hy-${y}`}
                      x1="0"
                      y1={y}
                      x2="720"
                      y2={y}
                      stroke="var(--color-border-subtle)"
                      strokeWidth="0.8"
                      strokeDasharray="3 4"
                    />
                  ))}
                  {[120, 240, 360, 480, 600].map((x) => (
                    <line
                      key={`vx-${x}`}
                      x1={x}
                      y1="0"
                      x2={x}
                      y2="400"
                      stroke="var(--color-border-subtle)"
                      strokeWidth="0.8"
                      strokeDasharray="3 4"
                    />
                  ))}

                  {/* Topographic contour bands */}
                  <path
                    d="M-20 95 C 140 60, 270 140, 440 110 C 570 88, 660 130, 740 105"
                    fill="none"
                    stroke="var(--color-border-strong)"
                    strokeWidth="1"
                    opacity="0.55"
                  />
                  <path
                    d="M-20 145 C 150 115, 290 190, 460 155 C 585 130, 670 165, 740 145"
                    fill="none"
                    stroke="var(--color-border-strong)"
                    strokeWidth="1"
                    opacity="0.45"
                  />
                  <path
                    d="M-20 300 C 180 265, 320 330, 500 285 C 610 258, 680 295, 740 275"
                    fill="none"
                    stroke="var(--color-border-strong)"
                    strokeWidth="1"
                    opacity="0.5"
                  />

                  {/* Fictional creek geometry */}
                  <path
                    d="M 40 340 C 160 280, 270 250, 385 215 C 480 185, 560 155, 680 110"
                    fill="none"
                    stroke="var(--color-info)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    opacity="0.28"
                  />
                  <path
                    d="M 40 340 C 160 280, 270 250, 385 215 C 480 185, 560 155, 680 110"
                    fill="none"
                    stroke="var(--color-info)"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    opacity="0.7"
                  />
                </svg>

                {/* Privacy zone halos & Interactive Marker Buttons */}
                <div className="relative w-full h-full">
                  {visibleMarkers.map((marker) => {
                    const { x, y } = projectMarker(marker.location.lat, marker.location.lng);
                    const pctX = (x / 720) * 100;
                    const pctY = (y / 400) * 100;
                    if (pctX < -8 || pctX > 108 || pctY < -8 || pctY > 108) {
                      return null;
                    }
                    const isVerified = marker.reviewState === 'COMMUNITY_VERIFIED';
                    const isSelected = marker.id === effectiveSelectedId;
                    const showPrivacyHalo =
                      marker.location.isApproximate || marker.layer === 'reports';

                    return (
                      <div
                        key={marker.id}
                        style={{ left: `${pctX}%`, top: `${pctY}%` }}
                        className="absolute -translate-x-1/2 -translate-y-1/2"
                      >
                        {showPrivacyHalo && (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full border border-dashed border-[var(--color-warning)]/65 bg-[var(--color-bg-warning)]/25"
                          />
                        )}
                        <button
                          type="button"
                          aria-label={`${marker.title}, ${marker.layer} layer${isVerified ? ', community-verified' : ''}${marker.isSimulated ? ', simulated' : ''}`}
                          aria-pressed={isSelected}
                          onClick={() => selectMarker(isSelected ? null : marker)}
                          className={cn(
                            'relative inline-flex items-center justify-center w-[44px] h-[44px] rounded-[var(--radius-s)] transition-transform duration-[var(--motion-fast)]',
                            'hover:scale-110 focus-visible:scale-110',
                            isSelected &&
                              'bg-[var(--color-bg-surface)]/95 ring-2 ring-[var(--color-focus)] shadow-[var(--shadow-2)]',
                          )}
                        >
                          <MapMarkerGlyph
                            layer={marker.layer}
                            verified={isVerified}
                            simulated={marker.isSimulated || marker.deviceMode === 'SIMULATED'}
                            size={26}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {/* Empty area overlay (§12.4: Basemap stays; clear filters / zoom out) */}
                {(status === 'empty' || (status === 'ready' && visibleMarkers.length === 0)) && (
                  <div className="absolute inset-0 flex items-center justify-center p-4 bg-[var(--color-bg-canvas)]/60 backdrop-blur-[1px]">
                    <div className="max-w-sm w-full rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] p-5 text-center shadow-[var(--shadow-2)] space-y-3">
                      <p className="type-heading-s text-[var(--color-text-primary)]">
                        No data for these layers here.
                      </p>
                      <p className="type-body-s text-[var(--color-text-secondary)]">
                        A blank area means no recorded points match the active filters — not that no
                        problem exists.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button variant="primary" size="sm" onClick={resetFiltersAndView}>
                          Clear filters
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            setViewport((v) => ({
                              ...v,
                              zoom: Math.max(0.75, Number((v.zoom - 0.25).toFixed(2))),
                            }))
                          }
                        >
                          Zoom out
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {/* MapControls (bottom-right, 44x44px touch targets, non-scroll-trapping) */}
                <div
                  role="group"
                  aria-label="Map zoom and reset controls"
                  className="absolute bottom-3 right-3 z-[var(--z-map-controls)] flex flex-col gap-1.5"
                >
                  <button
                    type="button"
                    aria-label="Zoom in"
                    onClick={() =>
                      setViewport((v) => ({
                        ...v,
                        zoom: Math.min(2.5, Number((v.zoom + 0.25).toFixed(2))),
                      }))
                    }
                    className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-1)] hover:bg-[var(--color-bg-sunken)]"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Zoom out"
                    onClick={() =>
                      setViewport((v) => ({
                        ...v,
                        zoom: Math.max(0.75, Number((v.zoom - 0.25).toFixed(2))),
                      }))
                    }
                    className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-1)] hover:bg-[var(--color-bg-sunken)]"
                  >
                    <Minus className="h-4 w-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Reset map view"
                    onClick={() => setViewport((v) => ({ ...DEFAULT_VIEWPORT, basemap: v.basemap }))}
                    className="inline-flex items-center justify-center w-[44px] h-[44px] rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-1)] hover:bg-[var(--color-bg-sunken)]"
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {/* MapLegend (bottom-left, active layers only per §12.4) */}
                <aside
                  aria-label="Map symbol legend"
                  className="hidden sm:block absolute bottom-3 left-3 z-[var(--z-map-controls)] max-w-[290px] rounded-[var(--radius-s)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]/95 px-3 py-2.5 shadow-[var(--shadow-1)] space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="type-eyebrow text-[var(--color-text-muted)]">Active layers</span>
                    <span className="inline-flex items-center gap-1 type-mono-s text-[var(--color-text-muted)]">
                      <Compass className="h-3 w-3" aria-hidden="true" /> N
                    </span>
                  </div>
                  {activeLayerConfigs.length === 0 ? (
                    <p className="type-body-s text-[var(--color-text-muted)]">No active layers</p>
                  ) : (
                    <ul className="flex flex-wrap gap-x-3 gap-y-1">
                      {activeLayerConfigs.map((layer) => (
                        <li key={layer.id} className="inline-flex items-center gap-1 text-[12px]">
                          <MapMarkerGlyph layer={layer.id} verified size={14} />
                          <span>{layer.label}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[11px] text-[var(--color-text-muted)] leading-snug">
                    Solid fill: verified · Dashed: unverified · Hatch S: simulated
                  </p>
                </aside>
              </div>
            ) : (
              /* Accessible List Alternative (§12.4, §16, §17) */
              <div className="p-4 md:p-6 space-y-3">
                {visibleMarkers.length === 0 ? (
                  <EmptyState
                    variant="panel"
                    icon="contour"
                    title="No data for these layers here."
                    reason="Clear layer filters or reset the map to show all map features."
                    action={{ label: 'Clear filters', onClick: resetFiltersAndView }}
                  />
                ) : (
                  <ul className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] overflow-hidden">
                    {visibleMarkers.map((marker) => {
                      const isVerified = marker.reviewState === 'COMMUNITY_VERIFIED';
                      const isSelected = marker.id === effectiveSelectedId;
                      return (
                        <li
                          key={marker.id}
                          className={cn(
                            'p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[var(--color-bg-surface)]',
                            isSelected && 'bg-[var(--color-bg-selected)]',
                          )}
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            <MapMarkerGlyph
                              layer={marker.layer}
                              verified={isVerified}
                              simulated={marker.isSimulated || marker.deviceMode === 'SIMULATED'}
                              size={24}
                            />
                            <div className="space-y-1 min-w-0">
                              <p className="type-heading-s text-[var(--color-text-primary)]">
                                {marker.title}
                              </p>
                              <p className="type-body-s text-[var(--color-text-secondary)]">
                                {marker.location.label} · Precision ±{marker.location.precisionM} m
                                {marker.location.isApproximate ? ' (approximate privacy area)' : ''}
                              </p>
                              <DataProvenanceLabel
                                provenance={{
                                  origin: marker.origin,
                                  sourceName: marker.sourceName,
                                  observedAt: marker.observedAt,
                                  isDemo: marker.isDemo,
                                  isSimulated: marker.isSimulated,
                                  reviewState: marker.reviewState,
                                  quality: marker.quality,
                                }}
                                size="sm"
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              variant={isSelected ? 'primary' : 'secondary'}
                              size="sm"
                              onClick={() => selectMarker(marker)}
                            >
                              {isSelected ? 'Selected' : 'Inspect'}
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* LocationDetailDrawer Side Panel / Sheet (§12.4, §14.7) */}
          {selectedMarker && (
            <aside
              aria-label={`Location details for ${selectedMarker.title}`}
              className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 md:p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <MapMarkerGlyph
                    layer={selectedMarker.layer}
                    verified={selectedMarker.reviewState === 'COMMUNITY_VERIFIED'}
                    simulated={selectedMarker.isSimulated || selectedMarker.deviceMode === 'SIMULATED'}
                    size={24}
                  />
                  <div className="min-w-0">
                    <span className="type-eyebrow text-[var(--color-text-accent)]">
                      {selectedMarker.layer} layer
                    </span>
                    <h4 className="type-heading-s text-[var(--color-text-primary)]">
                      {selectedMarker.title}
                    </h4>
                  </div>
                </div>
                <Button variant="tertiary" size="sm" onClick={() => selectMarker(null)}>
                  Close
                </Button>
              </div>

              <DataProvenanceLabel
                provenance={{
                  origin: selectedMarker.origin,
                  sourceName: selectedMarker.sourceName,
                  observedAt: selectedMarker.observedAt,
                  isDemo: selectedMarker.isDemo,
                  isSimulated: selectedMarker.isSimulated,
                  reviewState: selectedMarker.reviewState,
                  quality: selectedMarker.quality,
                }}
                variant="detailed"
              />

              {selectedMarker.stationStatus && (
                <div className="flex items-center gap-2">
                  <span className="type-body-s text-[var(--color-text-muted)]">Station state:</span>
                  <StationStatusBadge
                    status={selectedMarker.stationStatus}
                    mode={selectedMarker.deviceMode}
                    lastSeenAt={selectedMarker.observedAt}
                    size="sm"
                  />
                </div>
              )}

              {selectedMarker.latestMetric && (
                <MeasurementValue
                  variant="card"
                  parameter={selectedMarker.latestMetric.parameter}
                  value={selectedMarker.latestMetric.value}
                  unit={selectedMarker.latestMetric.unit}
                  provenance={{
                    origin: selectedMarker.origin,
                    sourceName: selectedMarker.sourceName,
                    observedAt: selectedMarker.observedAt,
                    isDemo: selectedMarker.isDemo,
                    isSimulated: selectedMarker.isSimulated,
                    reviewState: selectedMarker.reviewState,
                    quality: selectedMarker.quality,
                  }}
                />
              )}

              <dl className="space-y-1.5 type-body-s border-t border-[var(--color-border-subtle)] pt-3">
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--color-text-muted)]">Area label</dt>
                  <dd className="text-[var(--color-text-primary)] text-right">
                    {selectedMarker.location.label}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-[var(--color-text-muted)]">Location precision</dt>
                  <dd className="type-mono-s text-[var(--color-text-primary)]">
                    ±{selectedMarker.location.precisionM} m
                  </dd>
                </div>
              </dl>

              {selectedMarker.location.isApproximate && (
                <p className="type-body-s text-[var(--color-text-muted)] bg-[var(--color-bg-editorial)]/70 p-2.5 rounded-[var(--radius-s)]">
                  Shown as an approximate area to protect privacy.
                </p>
              )}

              {onOpenMarkerRecord && (
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  onClick={() => onOpenMarkerRecord(selectedMarker)}
                >
                  Open record
                </Button>
              )}
            </aside>
          )}
        </div>
      )}

      {/* SourceAttributionBar (always visible at bottom per §12.4) */}
      <footer className="px-4 py-3 md:px-6 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/55 flex flex-wrap items-center justify-between gap-2 type-body-s text-[var(--color-text-muted)]">
        <span>
          Schematic basemap: EcoSphere AI Field Atlas · Sample demonstration area only (scroll zoom
          disabled; use +/− controls).
        </span>
        <span className="type-mono-s">
          {timestampRange
            ? `Span: ${timestampRange.oldest} to ${timestampRange.newest}`
            : 'No timestamps in active view'}
        </span>
      </footer>
    </section>
  );
};
