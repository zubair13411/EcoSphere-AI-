import React, { useEffect, useMemo, useState } from 'react';
import { Download, Globe, Moon, Sun } from 'lucide-react';
import {
  type AppearanceAndDataPreferences,
  buildPersonalDataExportPayload,
} from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import type { MapLayerId } from '../../data/types';
import {
  Alert,
  Badge,
  Button,
  Checkbox,
  ChoiceTiles,
  Panel,
  RadioGroup,
  Select,
  useToast,
} from '../../components/ui';
import { LocalToCloudMigrationPanel } from '../migration/LocalToCloudMigrationPanel';
import { SettingsLayout } from './SettingsLayout';

const TIME_ZONE_OPTIONS = [
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (Pacific)' },
  { value: 'America/New_York', label: 'America/New_York (Eastern)' },
  { value: 'Europe/London', label: 'Europe/London (GMT / BST)' },
  { value: 'Europe/Berlin', label: 'Europe/Berlin (Central European)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (Japan Standard)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (Australian Eastern)' },
];

const MAP_LAYER_OPTIONS: Array<{ id: MapLayerId; label: string; description: string }> = [
  { id: 'water', label: 'Water quality', description: 'Surface water stations and watershed overlays' },
  { id: 'air', label: 'Air quality', description: 'PM2.5, NO2, and ozone monitoring stations' },
  { id: 'soil', label: 'Soil health', description: 'Moisture, pH, and conductivity sites' },
  { id: 'reports', label: 'Community reports', description: 'Approximate observation pins (±500 m)' },
  { id: 'stations', label: 'Monitoring stations', description: 'Fixed IoT & manual station markers' },
  { id: 'trees', label: 'Tracked trees', description: 'Registered urban canopy and planting checks' },
  { id: 'interventions', label: 'Interventions', description: 'Active community restoration zones' },
  { id: 'satellite', label: 'Satellite imagery', description: 'Derived vegetation & turbidity layers' },
];

export const PreferencesSettingsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { profile, settings, onboarding, updateSettings } = useAuth();
  const { pushToast } = useToast();

  const [draft, setDraft] = useState<AppearanceAndDataPreferences>(() => ({
    ...settings.preferences,
    defaultMapLayers: [...settings.preferences.defaultMapLayers],
  }));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const detectedTimeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);

  const zoneOptions = useMemo(() => {
    const exists = TIME_ZONE_OPTIONS.some((o) => o.value === detectedTimeZone);
    const list = exists
      ? TIME_ZONE_OPTIONS
      : [{ value: detectedTimeZone, label: `${detectedTimeZone} (Detected)` }, ...TIME_ZONE_OPTIONS];
    if (draft.timeZone && !list.some((o) => o.value === draft.timeZone)) {
      return [{ value: draft.timeZone, label: draft.timeZone }, ...list];
    }
    return list;
  }, [detectedTimeZone, draft.timeZone]);

  useEffect(() => {
    setDraft({
      ...settings.preferences,
      defaultMapLayers: [...settings.preferences.defaultMapLayers],
    });
  }, [settings.preferences]);

  const isDirty = useMemo(() => {
    return JSON.stringify(draft) !== JSON.stringify(settings.preferences);
  }, [draft, settings.preferences]);

  const handleToggleLayer = (layerId: MapLayerId) => {
    setDraft((prev) => ({
      ...prev,
      defaultMapLayers: prev.defaultMapLayers.includes(layerId)
        ? prev.defaultMapLayers.filter((id) => id !== layerId)
        : [...prev.defaultMapLayers, layerId],
    }));
  };

  const handleDiscard = () => {
    setSaveError(null);
    setDraft({
      ...settings.preferences,
      defaultMapLayers: [...settings.preferences.defaultMapLayers],
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaving(true);
    try {
      const res = await updateSettings((prev) => ({
        ...prev,
        preferences: {
          ...draft,
          units: 'metric',
        },
      }));
      if (!res.ok) {
        setSaveError(res.error ?? 'Could not save preferences.');
        return;
      }
      pushToast({
        tone: 'success',
        message: 'Workspace appearance and data preferences saved.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDownloadExport = () => {
    const jsonText = buildPersonalDataExportPayload(profile, settings, onboarding);
    const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'ecosphere_local_profile.json';
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    pushToast({
      tone: 'info',
      message: 'Downloaded local browser profile & preferences JSON.',
    });
  };

  return (
    <SettingsLayout
      routeMeta={routeMeta}
      activeTab="data"
      isDirty={isDirty}
      onDiscardChanges={handleDiscard}
    >
      {saveError && (
        <Alert tone="error" isUrgent title="Unable to save preferences" message={saveError} />
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <Panel
          title="Workspace appearance & time conventions"
          eyebrow="Display & Units"
          actions={<Badge text="Metric / SI enforced" tone="neutral" size="sm" />}
        >
          <div className="space-y-6">
            <ChoiceTiles
              label="Workspace surface appearance"
              name="workspaceTheme"
              columns={2}
              value={draft.theme}
              onChange={(val) =>
                setDraft((prev) => ({ ...prev, theme: val as 'light' | 'dark' }))
              }
              options={[
                {
                  value: 'light',
                  title: 'Daylight paper (Default)',
                  example: 'Warm mineral alabaster surfaces calibrated for outdoor daylight reading.',
                  icon: <Sun className="h-5 w-5" />,
                },
                {
                  value: 'dark',
                  title: 'Dark analytical surface',
                  example: 'Deep charcoal workspace with calibrated contrast for low-light review.',
                  icon: <Moon className="h-5 w-5" />,
                },
              ]}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[var(--color-border-subtle)]">
              <div className="space-y-2">
                <Select
                  label="Time zone"
                  value={draft.timeZone}
                  onChange={(e) => setDraft((prev) => ({ ...prev, timeZone: e.target.value }))}
                  options={zoneOptions}
                  hint="Measurements always retain their UTC source timestamp."
                />
                <Button
                  type="button"
                  variant="tertiary"
                  size="sm"
                  leadingIcon={<Globe className="h-3.5 w-3.5" />}
                  onClick={() => setDraft((prev) => ({ ...prev, timeZone: detectedTimeZone }))}
                >
                  Use detected ({detectedTimeZone})
                </Button>
              </div>

              <div className="space-y-2">
                <RadioGroup
                  label="Date format"
                  name="dateFormat"
                  value={draft.dateFormat}
                  onChange={(val) =>
                    setDraft((prev) => ({
                      ...prev,
                      dateFormat: val as AppearanceAndDataPreferences['dateFormat'],
                    }))
                  }
                  options={[
                    { value: 'iso', label: 'ISO 8601 (2026-12-11)' },
                    { value: 'dmy', label: 'Day-first (11 Dec 2026)' },
                    { value: 'mdy', label: 'Month-first (Dec 11, 2026)' },
                  ]}
                />
              </div>
            </div>

            <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
              <p className="type-label text-[var(--color-text-primary)]">Measurement units: Metric / SI (Fixed)</p>
              <p className="type-body-s text-[var(--color-text-secondary)] mt-0.5">
                EcoSphere AI standardises all sensor and observation displays in Metric / SI units (°C,
                µg/m³, mg/L, µS/cm, m) to prevent unit-conversion ambiguity across scientific records.
              </p>
            </div>
          </div>
        </Panel>

        <Panel
          title="Default map layers"
          eyebrow="Spatial Workspace"
        >
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Select which environmental layers are enabled by default when opening the Live Environmental Map.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {MAP_LAYER_OPTIONS.map((layer) => (
                <Checkbox
                  key={layer.id}
                  label={layer.label}
                  description={layer.description}
                  checked={draft.defaultMapLayers.includes(layer.id)}
                  onChange={() => handleToggleLayer(layer.id)}
                />
              ))}
            </div>
          </div>
        </Panel>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button type="button" variant="secondary" onClick={handleDiscard} disabled={!isDirty || isSaving}>
            Discard
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving} disabled={!isDirty}>
            Save preferences
          </Button>
        </div>
      </form>

      <Panel
        title="Personal data export (local browser copy)"
        eyebrow="Portability"
        actions={<Badge text="LOCAL JSON" tone="neutral" size="sm" />}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Download a structured JSON file containing your locally stored profile, onboarding choices,
              and account settings from this browser.
            </p>
            <p className="type-body-s text-[var(--color-text-muted)]">
              Authenticated Firebase accounts persist profile, reports, and evidence to the remote server; local JSON export captures browser-cached workspace preferences.
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            leadingIcon={<Download className="h-4 w-4" />}
            onClick={handleDownloadExport}
            className="shrink-0"
          >
            Download local profile JSON
          </Button>
        </div>
      </Panel>

      <LocalToCloudMigrationPanel />
    </SettingsLayout>
  );
};
