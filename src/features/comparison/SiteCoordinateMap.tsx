import React, { useMemo } from 'react';
import type { CanonicalSiteSummary, ComparisonGroupSiteRecord } from '../../server/comparison/comparisonTypes';
import { Badge } from '../../components/ui';

interface SiteCoordinateMapProps {
  sites: CanonicalSiteSummary[];
  groupSites: ComparisonGroupSiteRecord[];
  selectedSiteId: string | null;
  onSelectSite: (siteId: string) => void;
}

const ROLE_STYLES: Record<string, { color: string; label: string; shape: 'diamond' | 'circle' | 'square' | 'triangle' }> = {
  TREATMENT: { color: '#b45309', label: 'Treatment', shape: 'diamond' },
  APPROVED_COMPARISON: { color: '#047857', label: 'Approved comparison', shape: 'square' },
  CANDIDATE_COMPARISON: { color: '#0369a1', label: 'Candidate comparison', shape: 'circle' },
  REJECTED_COMPARISON: { color: '#be123c', label: 'Rejected comparison', shape: 'triangle' },
  UNASSIGNED: { color: '#64748b', label: 'Available site', shape: 'circle' },
};

export const SiteCoordinateMap: React.FC<SiteCoordinateMapProps> = ({
  sites,
  groupSites,
  selectedSiteId,
  onSelectSite,
}) => {
  const roleBySiteId = useMemo(() => {
    const map = new Map<string, string>();
    for (const gs of groupSites) map.set(gs.siteId, gs.siteRole);
    return map;
  }, [groupSites]);

  const plotted = useMemo(
    () =>
      sites.filter(
        (s): s is CanonicalSiteSummary & { lat: number; lng: number } =>
          typeof s.lat === 'number' && Number.isFinite(s.lat) && typeof s.lng === 'number' && Number.isFinite(s.lng),
      ),
    [sites],
  );
  const missingCount = sites.length - plotted.length;

  const bounds = useMemo(() => {
    if (plotted.length === 0) {
      return { minLat: 0, maxLat: 1, minLng: 0, maxLng: 1 };
    }
    const lats = plotted.map((p) => p.lat);
    const lngs = plotted.map((p) => p.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const padLat = Math.max(0.02, (maxLat - minLat) * 0.2);
    const padLng = Math.max(0.02, (maxLng - minLng) * 0.2);
    return {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
    };
  }, [plotted]);

  const W = 760;
  const H = 260;
  const padX = 48;
  const padY = 28;
  const toX = (lng: number) => padX + ((lng - bounds.minLng) / Math.max(1e-6, bounds.maxLng - bounds.minLng)) * (W - padX * 2);
  const toY = (lat: number) => H - padY - ((lat - bounds.minLat) / Math.max(1e-6, bounds.maxLat - bounds.minLat)) * (H - padY * 2);

  return (
    <div className="rounded-xl border border-[var(--color-border-subtle)] bg-[var(--color-surface-subtle)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h4 className="text-sm font-semibold text-[var(--color-text-primary)]">
            Canonical Site Coordinate Plot (EPSG:4326)
          </h4>
          <p className="text-xs text-[var(--color-text-tertiary)]">
            Plots real stored site coordinates only. Missing coordinates are never fabricated.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {Object.entries(ROLE_STYLES).map(([key, st]) => (
            <span key={key} className="inline-flex items-center gap-1.5 text-[11px] text-[var(--color-text-secondary)]">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: st.color }}
                aria-hidden="true"
              />
              {st.label}
            </span>
          ))}
        </div>
      </div>

      {plotted.length === 0 ? (
        <div className="flex flex-col items-center justify-center h-[180px] rounded-lg border border-dashed border-[var(--color-border-default)] bg-[var(--color-surface-default)] text-center px-4">
          <p className="text-sm font-medium text-[var(--color-text-secondary)]">
            No georeferenced monitoring sites available to plot.
          </p>
          <p className="text-xs text-[var(--color-text-tertiary)] mt-1">
            {missingCount > 0
              ? `${missingCount} site(s) are missing latitude/longitude coordinates.`
              : 'Register sites in BACI Evaluation, Soil Health, or Stations/Sensors to populate this map.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto min-w-[480px] rounded-lg border border-[var(--color-border-subtle)] bg-white"
            role="img"
            aria-label="Monitoring sites coordinate map by comparison role"
          >
            {/* Subtle graticule lines */}
            {[0.25, 0.5, 0.75].map((f) => (
              <React.Fragment key={f}>
                <line
                  x1={padX}
                  x2={W - padX}
                  y1={padY + f * (H - padY * 2)}
                  y2={padY + f * (H - padY * 2)}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                />
                <line
                  x1={padX + f * (W - padX * 2)}
                  x2={padX + f * (W - padX * 2)}
                  y1={padY}
                  y2={H - padY}
                  stroke="#e2e8f0"
                  strokeDasharray="3 3"
                />
              </React.Fragment>
            ))}

            {/* Axis extent labels */}
            <text x={padX} y={H - 8} fontSize="10" fill="#64748b">
              {bounds.minLng.toFixed(3)}°E
            </text>
            <text x={W - padX} y={H - 8} fontSize="10" fill="#64748b" textAnchor="end">
              {bounds.maxLng.toFixed(3)}°E
            </text>
            <text x={8} y={padY + 4} fontSize="10" fill="#64748b">
              {bounds.maxLat.toFixed(3)}°N
            </text>
            <text x={8} y={H - padY} fontSize="10" fill="#64748b">
              {bounds.minLat.toFixed(3)}°N
            </text>

            {/* Real site markers */}
            {plotted.map((s) => {
              const roleKey = roleBySiteId.get(s.siteId) || 'UNASSIGNED';
              const style = ROLE_STYLES[roleKey] || ROLE_STYLES.UNASSIGNED;
              const cx = toX(s.lng);
              const cy = toY(s.lat);
              const isSelected = selectedSiteId === s.siteId;
              const r = isSelected ? 9 : 7;

              return (
                <g
                  key={s.siteId}
                  onClick={() => onSelectSite(s.siteId)}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`${s.name} (${style.label})`}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectSite(s.siteId);
                    }
                  }}
                >
                  {isSelected && <circle cx={cx} cy={cy} r={14} fill={style.color} opacity={0.18} />}
                  {style.shape === 'diamond' ? (
                    <polygon
                      points={`${cx},${cy - r} ${cx + r},${cy} ${cx},${cy + r} ${cx - r},${cy}`}
                      fill={style.color}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  ) : style.shape === 'square' ? (
                    <rect
                      x={cx - r + 1}
                      y={cy - r + 1}
                      width={(r - 1) * 2}
                      height={(r - 1) * 2}
                      fill={style.color}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  ) : style.shape === 'triangle' ? (
                    <polygon
                      points={`${cx},${cy - r} ${cx + r},${cy + r - 1} ${cx - r},${cy + r - 1}`}
                      fill={style.color}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  ) : (
                    <circle cx={cx} cy={cy} r={r} fill={style.color} stroke="#ffffff" strokeWidth={1.5} />
                  )}
                  <text x={cx + 10} y={cy + 3} fontSize="10" fill="#0f172a" fontWeight={isSelected ? 600 : 400}>
                    {s.siteCode || s.name.slice(0, 14)}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}

      {missingCount > 0 && (
        <div className="mt-2">
          <Badge
            tone="warning"
            text={`${missingCount} site(s) omitted from plot (missing coordinates)`}
          />
        </div>
      )}
    </div>
  );
};
