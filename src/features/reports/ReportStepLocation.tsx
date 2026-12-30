import React, { useState } from 'react';
import { Compass, LocateFixed, MapPin, Shield } from 'lucide-react';
import { Alert, Badge, Button, RadioGroup, Select, TextField } from '../../components/ui';
import type { PublicLocationPrecisionMode, ReportLocationMethod } from '../../data/types';
import { applyGeographicPrivacyMask } from '../dashboard/dashboardLogic';
import { PUBLIC_PRECISION_OPTIONS, REPORT_AREA_PRESETS } from './reportCatalog';
import type { ReportDraftInput, ValidationIssue } from './reportLifecycle';

export interface ReportStepLocationProps {
  input: ReportDraftInput;
  profileAreaOfInterest?: string;
  issues: ValidationIssue[];
  onChange: (patch: Partial<ReportDraftInput>) => void;
}

const BASIN_BOUNDS = {
  minLat: 51.435,
  maxLat: 51.495,
  minLng: -0.965,
  maxLng: -0.885,
};

export const ReportStepLocation: React.FC<ReportStepLocationProps> = ({
  input,
  profileAreaOfInterest,
  issues,
  onChange,
}) => {
  const [geoStatus, setGeoStatus] = useState<'idle' | 'consent_prompt' | 'loading' | 'error' | 'done'>('idle');
  const [geoMessage, setGeoMessage] = useState<string | null>(null);

  const areaIssue = issues.find((i) => i.field === 'areaCode')?.message;
  const latIssue = issues.find((i) => i.field === 'lat')?.message;
  const lngIssue = issues.find((i) => i.field === 'lng')?.message;

  const maskedPreview = applyGeographicPrivacyMask(
    {
      lat: input.lat,
      lng: input.lng,
      precisionM: 25,
      label: input.locationLabel,
      areaCode: input.areaCode,
    },
    input.publicLocationPrecision,
    { isPublicStation: false },
  );

  const handleSelectArea = (areaCode: string) => {
    const preset = REPORT_AREA_PRESETS.find((a) => a.areaCode === areaCode) ?? REPORT_AREA_PRESETS[0];
    onChange({
      areaCode: preset.areaCode,
      locationLabel: preset.label,
      lat: preset.lat,
      lng: preset.lng,
      locationMethod: 'manual_area',
    });
  };

  const handleApplyProfileArea = () => {
    const matched = REPORT_AREA_PRESETS.find((a) =>
      profileAreaOfInterest?.toLowerCase().includes(a.areaCode) ||
      profileAreaOfInterest?.toLowerCase().includes(a.label.split('—')[1]?.trim().toLowerCase() ?? ''),
    );
    const chosen = matched ?? REPORT_AREA_PRESETS[0];
    onChange({
      areaCode: chosen.areaCode,
      locationLabel: profileAreaOfInterest?.trim() || chosen.label,
      lat: chosen.lat,
      lng: chosen.lng,
      locationMethod: 'profile_area' as ReportLocationMethod,
    });
  };

  const handleSchematicMapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    const nextLng = Number(
      (BASIN_BOUNDS.minLng + nx * (BASIN_BOUNDS.maxLng - BASIN_BOUNDS.minLng)).toFixed(4),
    );
    const nextLat = Number(
      (BASIN_BOUNDS.maxLat - ny * (BASIN_BOUNDS.maxLat - BASIN_BOUNDS.minLat)).toFixed(4),
    );
    onChange({
      lat: nextLat,
      lng: nextLng,
      locationMethod: 'map_pick',
    });
  };

  const requestBrowserGeolocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGeoStatus('error');
      setGeoMessage('Browser geolocation is unavailable in this environment. Use manual area or map selection instead.');
      return;
    }
    setGeoStatus('loading');
    setGeoMessage('Waiting for explicit browser permission...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onChange({
          lat: Number(pos.coords.latitude.toFixed(4)),
          lng: Number(pos.coords.longitude.toFixed(4)),
          locationMethod: 'browser_geolocation',
        });
        setGeoStatus('done');
        setGeoMessage(
          `Captured browser position (±${Math.round(pos.coords.accuracy)} m). Public output will still be masked to ${input.publicLocationPrecision.replace(/_/g, ' ')}.`,
        );
      },
      (err) => {
        setGeoStatus('error');
        setGeoMessage(
          err.code === err.PERMISSION_DENIED
            ? 'Geolocation permission was declined. Select an area or click the schematic basin map instead.'
            : 'Unable to obtain device coordinates right now. Use manual area or map selection.',
        );
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  };

  const pinPctX = Math.min(
    96,
    Math.max(
      4,
      ((input.lng - BASIN_BOUNDS.minLng) / (BASIN_BOUNDS.maxLng - BASIN_BOUNDS.minLng)) * 100,
    ),
  );
  const pinPctY = Math.min(
    94,
    Math.max(
      6,
      (1 - (input.lat - BASIN_BOUNDS.minLat) / (BASIN_BOUNDS.maxLat - BASIN_BOUNDS.minLat)) * 100,
    ),
  );

  return (
    <div className="space-y-5">
      <Alert
        tone="info"
        title="Geographic privacy protection"
        message="Street addresses are never required. Exact coordinates stay restricted to you and authorized reviewers; public views automatically snap coordinates to your chosen privacy zone."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
        <Select
          label="Monitoring area or zone"
          value={input.areaCode}
          onChange={(e) => handleSelectArea(e.target.value)}
          options={REPORT_AREA_PRESETS.map((a) => ({ value: a.areaCode, label: a.label }))}
          error={areaIssue}
          hint="Pick the general watershed or woodland area."
        />

        {profileAreaOfInterest && (
          <div className="flex flex-col gap-1.5">
            <span className="type-body-s text-[var(--color-text-muted)]">
              Saved profile area: <strong>{profileAreaOfInterest}</strong>
            </span>
            <Button
              type="button"
              variant="secondary"
              size="md"
              leadingIcon={<Compass className="h-4 w-4" />}
              onClick={handleApplyProfileArea}
            >
              Use saved profile area
            </Button>
          </div>
        )}
      </div>

      <TextField
        label="Approximate landmark or zone note"
        isOptional
        value={input.locationLabel}
        onChange={(e) => onChange({ locationLabel: e.target.value })}
        placeholder="e.g. Sample Creek downstream culvert trail"
        hint="Avoid personal street addresses, house numbers, or private driveway details."
        maxLength={120}
      />

      {/* Interactive Schematic Basin Coordinate Picker */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="type-label text-[var(--color-text-primary)] inline-flex items-center gap-1.5">
            <MapPin className="h-4 w-4 text-[var(--color-text-accent)]" aria-hidden="true" />
            Schematic zone picker (click anywhere inside the basin to move pin)
          </span>
          <Badge text={`Method: ${input.locationMethod.replace(/_/g, ' ')}`} tone="neutral" size="sm" />
        </div>

        <div className="relative rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-canvas)] overflow-hidden">
          <svg
            viewBox="0 0 600 240"
            role="img"
            aria-label="Schematic basin map coordinate picker. Click to place approximate observation pin."
            onClick={handleSchematicMapClick}
            className="w-full h-[210px] cursor-crosshair block"
          >
            {[60, 120, 180].map((y) => (
              <line
                key={y}
                x1="0"
                y1={y}
                x2="600"
                y2={y}
                stroke="var(--color-border-subtle)"
                strokeDasharray="3 4"
              />
            ))}
            {[150, 300, 450].map((x) => (
              <line
                key={x}
                x1={x}
                y1="0"
                x2={x}
                y2="240"
                stroke="var(--color-border-subtle)"
                strokeDasharray="3 4"
              />
            ))}
            <path
              d="M 35 205 C 160 155, 290 120, 560 55"
              fill="none"
              stroke="var(--color-info)"
              strokeWidth="4"
              opacity="0.35"
              strokeLinecap="round"
            />
            {REPORT_AREA_PRESETS.map((preset) => {
              const px =
                ((preset.lng - BASIN_BOUNDS.minLng) / (BASIN_BOUNDS.maxLng - BASIN_BOUNDS.minLng)) * 600;
              const py =
                (1 - (preset.lat - BASIN_BOUNDS.minLat) / (BASIN_BOUNDS.maxLat - BASIN_BOUNDS.minLat)) *
                240;
              return (
                <g key={preset.areaCode}>
                  <circle
                    cx={px}
                    cy={py}
                    r="26"
                    fill="var(--color-bg-sunken)"
                    fillOpacity="0.45"
                    stroke="var(--color-border-strong)"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={px}
                    y={py + 38}
                    textAnchor="middle"
                    fontSize="10"
                    fill="var(--color-text-muted)"
                    fontFamily="var(--font-sans)"
                  >
                    {preset.label.split('—')[0].trim()}
                  </text>
                </g>
              );
            })}
            <circle
              cx={(pinPctX / 100) * 600}
              cy={(pinPctY / 100) * 240}
              r="18"
              fill="var(--color-bg-warning)"
              fillOpacity="0.45"
              stroke="var(--color-warning)"
              strokeDasharray="3 2"
            />
            <circle
              cx={(pinPctX / 100) * 600}
              cy={(pinPctY / 100) * 240}
              r="6"
              fill="var(--color-action-primary)"
              stroke="var(--pearl-0)"
              strokeWidth="2"
            />
          </svg>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <TextField
            label="Internal latitude"
            type="number"
            step="0.0001"
            value={String(input.lat)}
            onChange={(e) => {
              const num = Number(e.target.value);
              if (!Number.isNaN(num)) onChange({ lat: num, locationMethod: 'map_pick' });
            }}
            error={latIssue}
          />
          <TextField
            label="Internal longitude"
            type="number"
            step="0.0001"
            value={String(input.lng)}
            onChange={(e) => {
              const num = Number(e.target.value);
              if (!Number.isNaN(num)) onChange({ lng: num, locationMethod: 'map_pick' });
            }}
            error={lngIssue}
          />
        </div>
      </div>

      {/* Explicit-Consent Browser Geolocation */}
      <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/45 p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="type-label text-[var(--color-text-primary)]">
              Optional device geolocation (explicit consent required)
            </p>
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Only requested if you explicitly click below. You can keep manual area selection instead.
            </p>
          </div>
          {geoStatus !== 'consent_prompt' ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<LocateFixed className="h-4 w-4" />}
              onClick={() => setGeoStatus('consent_prompt')}
              isLoading={geoStatus === 'loading'}
            >
              Use device location
            </Button>
          ) : (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={requestBrowserGeolocation}
              >
                Allow browser prompt
              </Button>
              <Button
                type="button"
                variant="tertiary"
                size="sm"
                onClick={() => setGeoStatus('idle')}
              >
                Cancel
              </Button>
            </div>
          )}
        </div>

        {geoStatus === 'consent_prompt' && (
          <p className="type-body-s text-[var(--color-info)]">
            Proceeding asks your browser for your current coordinates. Coordinates are stored only in internal report storage and snapped publicly to your privacy grid below.
          </p>
        )}

        {geoMessage && (
          <p
            role="status"
            className={`type-body-s ${
              geoStatus === 'error' ? 'text-[var(--color-warning)]' : 'text-[var(--color-text-secondary)]'
            }`}
          >
            {geoMessage}
          </p>
        )}
      </div>

      {/* Public Privacy Masking Mode + Live Preview */}
      <div className="space-y-3 pt-1">
        <RadioGroup
          label="Public location precision"
          name="public-location-precision"
          value={input.publicLocationPrecision}
          onChange={(val) =>
            onChange({ publicLocationPrecision: val as PublicLocationPrecisionMode })
          }
          options={PUBLIC_PRECISION_OPTIONS.map((opt) => ({
            value: opt.value,
            label: opt.label,
            description: opt.description,
          }))}
        />

        <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-editorial)]/70 p-3.5 space-y-1">
          <p className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            Public masked preview
          </p>
          <p className="type-body-s text-[var(--color-text-primary)]">
            {maskedPreview.label} · Precision ±{maskedPreview.precisionM} m (Approx.{' '}
            <span className="type-mono-s tabular-nums-lining">
              {maskedPreview.lat.toFixed(4)}, {maskedPreview.lng.toFixed(4)}
            </span>
            )
          </p>
        </div>
      </div>
    </div>
  );
};
