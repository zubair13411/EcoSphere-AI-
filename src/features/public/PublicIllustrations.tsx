import React from 'react';
import { cn } from '../../utils/ui';

/**
 * Editorial SVG Earth Contour Sphere for the Public Home Hero (§9.1).
 * Strictly obeys §3.2/§3.3: monochrome/botanical cartographic contours, no neon glow or stock clip-art.
 */
export const EarthHeroIllustration: React.FC<{ className?: string }> = ({ className }) => {
  return (
    <figure className={cn('space-y-2.5', className)}>
      <div className="relative rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 sm:p-6 overflow-hidden">
        <svg
          viewBox="0 0 420 340"
          role="img"
          aria-label="Illustrative cartographic globe showing concentric contour elevation rings and sample monitoring nodes"
          className="w-full h-auto max-h-[340px]"
        >
          {/* Subtle coordinate grid */}
          {[68, 136, 204, 272].map((y) => (
            <line
              key={`gy-${y}`}
              x1="16"
              y1={y}
              x2="404"
              y2={y}
              stroke="var(--color-border-subtle)"
              strokeWidth="0.7"
              strokeDasharray="3 4"
            />
          ))}
          {[84, 168, 252, 336].map((x) => (
            <line
              key={`gx-${x}`}
              x1={x}
              y1="16"
              x2={x}
              y2="324"
              stroke="var(--color-border-subtle)"
              strokeWidth="0.7"
              strokeDasharray="3 4"
            />
          ))}

          {/* Outer atlas circle */}
          <circle
            cx="210"
            cy="170"
            r="128"
            fill="var(--color-bg-canvas)"
            stroke="var(--color-border-strong)"
            strokeWidth="1.2"
          />

          {/* Latitude ellipses */}
          <ellipse
            cx="210"
            cy="170"
            rx="128"
            ry="38"
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth="0.9"
            strokeDasharray="4 4"
          />
          <ellipse
            cx="210"
            cy="132"
            rx="116"
            ry="28"
            fill="none"
            stroke="var(--color-border-subtle)"
            strokeWidth="0.8"
          />
          <ellipse
            cx="210"
            cy="208"
            rx="116"
            ry="28"
            fill="none"
            stroke="var(--color-border-subtle)"
            strokeWidth="0.8"
          />

          {/* Offset hydrological & terrain contours inside sphere */}
          <path
            d="M 102 152 C 145 128, 188 156, 232 138 C 266 124, 294 142, 324 128"
            fill="none"
            stroke="var(--color-action-primary)"
            strokeWidth="1.8"
          />
          <path
            d="M 96 184 C 144 162, 198 192, 248 168 C 282 152, 306 168, 332 154"
            fill="none"
            stroke="var(--color-text-accent)"
            strokeWidth="1.5"
          />
          <path
            d="M 118 220 C 162 204, 208 228, 256 206 C 280 196, 302 206, 316 196"
            fill="none"
            stroke="var(--color-info)"
            strokeWidth="1.4"
            strokeDasharray="5 3"
          />

          {/* Three sample schematic nodes (non-operational editorial motif) */}
          <g>
            <circle cx="156" cy="145" r="14" fill="none" stroke="var(--color-action-primary)" strokeWidth="1" strokeDasharray="2 2" />
            <circle cx="156" cy="145" r="4.5" fill="var(--color-action-primary)" />
            <text x="166" y="139" fill="var(--color-text-secondary)" fontSize="10" fontFamily="var(--font-mono)">
              STN W1
            </text>
          </g>

          <g>
            <polygon
              points="252,158 258,168 246,168"
              fill="var(--color-text-accent)"
            />
            <text x="263" y="167" fill="var(--color-text-secondary)" fontSize="10" fontFamily="var(--font-mono)">
              SIM S1
            </text>
          </g>

          <g>
            <rect
              x="198"
              y="206"
              width="8"
              height="8"
              fill="none"
              stroke="var(--color-info)"
              strokeWidth="1.6"
            />
            <text x="212" y="214" fill="var(--color-text-secondary)" fontSize="10" fontFamily="var(--font-mono)">
              REPORT ZONE
            </text>
          </g>

          {/* Atlas scale bar motif */}
          <g transform="translate(24, 308)">
            <line x1="0" y1="0" x2="72" y2="0" stroke="var(--color-text-muted)" strokeWidth="1.2" />
            <line x1="0" y1="-4" x2="0" y2="4" stroke="var(--color-text-muted)" strokeWidth="1.2" />
            <line x1="36" y1="-3" x2="36" y2="3" stroke="var(--color-text-muted)" strokeWidth="1" />
            <line x1="72" y1="-4" x2="72" y2="4" stroke="var(--color-text-muted)" strokeWidth="1.2" />
            <text x="80" y="3" fill="var(--color-text-muted)" fontSize="10" fontFamily="var(--font-mono)">
              ILLUSTRATIVE SCALE
            </text>
          </g>
        </svg>
      </div>
      <figcaption className="type-body-s text-[var(--color-text-muted)]">
        Fig. 1 — Illustrative globe. Not live data.
      </figcaption>
    </figure>
  );
};

/**
 * Stacked terrain relief schematic for How It Works (§9.3).
 * Highlights the active stage layer cleanly without relying on animation.
 */
export const TerrainReliefSchematic: React.FC<{
  activeStageIndex: number;
  className?: string;
}> = ({ activeStageIndex, className }) => {
  const layerNames = [
    '01 · Multi-source telemetry & community layers',
    '02 · Format checks & corroboration gates',
    '03 · Gap-aware historical trend profiles',
    '04 · Risk elevation & uncertainty bands',
    '05 · Planned interventions & stewardship zones',
    '06 · Before / after transect evidence',
  ];

  return (
    <figure className={cn('space-y-3', className)}>
      <div className="rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] p-5">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--color-border-subtle)] mb-4">
          <span className="type-eyebrow text-[var(--color-text-accent)]">
            Illustrative basin stack
          </span>
          <span className="type-mono-s text-[var(--color-text-muted)]">
            Stage {activeStageIndex + 1} / 6
          </span>
        </div>

        <svg
          viewBox="0 0 360 280"
          role="img"
          aria-label={`Terrain relief schematic highlighting stage ${activeStageIndex + 1}: ${layerNames[activeStageIndex] ?? ''}`}
          className="w-full h-auto"
        >
          {/* Base contour basin */}
          <path
            d="M 28 210 L 180 255 L 332 210 L 180 165 Z"
            fill={activeStageIndex === 5 ? 'var(--color-bg-selected)' : 'var(--color-bg-sunken)'}
            stroke={activeStageIndex === 5 ? 'var(--color-action-primary)' : 'var(--color-border-strong)'}
            strokeWidth={activeStageIndex === 5 ? 2 : 1}
          />
          <text x="180" y="216" textAnchor="middle" fill="var(--color-text-muted)" fontSize="10" fontFamily="var(--font-mono)">
            06 · IMPACT BASELINE
          </text>

          {/* Mid-low layer: Intervention / Validation */}
          <path
            d="M 42 162 L 180 202 L 318 162 L 180 122 Z"
            fill={
              activeStageIndex === 4 || activeStageIndex === 1
                ? 'var(--color-bg-editorial)'
                : 'var(--color-bg-surface)'
            }
            stroke={
              activeStageIndex === 4 || activeStageIndex === 1
                ? 'var(--color-text-accent)'
                : 'var(--color-border-strong)'
            }
            strokeWidth={activeStageIndex === 4 || activeStageIndex === 1 ? 2 : 1}
            opacity="0.95"
          />
          <path
            d="M 96 156 Q 180 176 266 150"
            fill="none"
            stroke="var(--color-info)"
            strokeWidth="2"
            strokeDasharray="4 3"
          />
          <text x="180" y="167" textAnchor="middle" fill="var(--color-text-secondary)" fontSize="10" fontFamily="var(--font-mono)">
            {activeStageIndex === 1 ? '02 · VALIDATION GATES' : '05 · INTERVENTION ZONES'}
          </text>

          {/* Mid-upper layer: Understanding & Risk */}
          <path
            d="M 52 114 L 180 152 L 308 114 L 180 76 Z"
            fill={
              activeStageIndex === 2 || activeStageIndex === 3
                ? 'var(--color-bg-inferred)'
                : 'var(--color-bg-surface)'
            }
            stroke={
              activeStageIndex === 2 || activeStageIndex === 3
                ? 'var(--color-inferred)'
                : 'var(--color-border-strong)'
            }
            strokeWidth={activeStageIndex === 2 || activeStageIndex === 3 ? 2 : 1}
            strokeDasharray={activeStageIndex === 3 ? '5 3' : undefined}
            opacity="0.94"
          />
          <text x="180" y="118" textAnchor="middle" fill="var(--color-text-secondary)" fontSize="10" fontFamily="var(--font-mono)">
            {activeStageIndex === 3 ? '04 · RISK INDICATION' : '03 · CONTEXT & TRENDS'}
          </text>

          {/* Top layer: Observations */}
          <path
            d="M 64 66 L 180 100 L 296 66 L 180 32 Z"
            fill={activeStageIndex === 0 ? 'var(--color-bg-selected)' : 'var(--color-bg-surface)'}
            stroke={activeStageIndex === 0 ? 'var(--color-action-primary)' : 'var(--color-border-strong)'}
            strokeWidth={activeStageIndex === 0 ? 2 : 1}
            opacity="0.96"
          />
          <circle cx="145" cy="64" r="4" fill="var(--color-action-primary)" />
          <polygon points="215,56 221,67 209,67" fill="var(--color-warning)" />
          <text x="180" y="70" textAnchor="middle" fill="var(--color-text-primary)" fontSize="10" fontFamily="var(--font-mono)">
            01 · OBSERVATION INPUTS
          </text>
        </svg>

        <p className="mt-3 pt-3 border-t border-[var(--color-border-subtle)] type-body-s font-medium text-[var(--color-text-primary)]">
          {layerNames[activeStageIndex] ?? layerNames[0]}
        </p>
      </div>
      <figcaption className="type-body-s text-[var(--color-text-muted)]">
        Fig. 1 — Illustrative terrain-relief stack separating input layers from analysis and outcomes.
      </figcaption>
    </figure>
  );
};

/**
 * Privacy-zone & community field reporting plate for /community (§9.6).
 */
export const CommunityFieldPlate: React.FC<{ className?: string }> = ({ className }) => {
  return (
    <figure className={cn('space-y-2', className)}>
      <div className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-editorial)]/55 p-5">
        <svg
          viewBox="0 0 360 240"
          role="img"
          aria-label="Schematic showing exact observation pin masked to a ±250 m approximate public zone"
          className="w-full h-auto"
        >
          {/* Grid */}
          {[60, 120, 180].map((y) => (
            <line
              key={y}
              x1="12"
              y1={y}
              x2="348"
              y2={y}
              stroke="var(--color-border-subtle)"
              strokeWidth="0.8"
            />
          ))}
          {[90, 180, 270].map((x) => (
            <line
              key={x}
              x1={x}
              y1="12"
              x2={x}
              y2="228"
              stroke="var(--color-border-subtle)"
              strokeWidth="0.8"
            />
          ))}

          {/* Approximate public privacy zone circle */}
          <circle
            cx="180"
            cy="120"
            r="68"
            fill="var(--color-bg-warning)"
            fillOpacity="0.45"
            stroke="var(--color-warning)"
            strokeWidth="1.6"
            strokeDasharray="5 4"
          />

          {/* Offset exact spot vs masked public label */}
          <circle cx="152" cy="108" r="5" fill="var(--color-action-primary)" />
          <line
            x1="152"
            y1="108"
            x2="246"
            y2="74"
            stroke="var(--color-text-secondary)"
            strokeWidth="1"
          />
          <text x="196" y="68" fill="var(--color-text-primary)" fontSize="10" fontFamily="var(--font-mono)">
            REVIEWER VIEW ONLY
          </text>

          <text x="180" y="156" textAnchor="middle" fill="var(--color-text-primary)" fontSize="11" fontWeight="600" fontFamily="var(--font-sans)">
            ±250 m public area mask
          </text>
          <text x="180" y="172" textAnchor="middle" fill="var(--color-text-secondary)" fontSize="10" fontFamily="var(--font-mono)">
            EXIF LOCATION STRIPPED
          </text>
        </svg>
      </div>
      <figcaption className="type-body-s text-[var(--color-text-muted)]">
        Fig. 1 — Illustrative public location masking. Exact report pins stay visible only to reviewers and authorised roles.
      </figcaption>
    </figure>
  );
};
