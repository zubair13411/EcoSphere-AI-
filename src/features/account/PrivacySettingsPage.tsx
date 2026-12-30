import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock } from 'lucide-react';
import type { PrivacySettings } from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import {
  Alert,
  Badge,
  Button,
  Panel,
  RadioGroup,
  Toggle,
  useToast,
} from '../../components/ui';
import { SettingsLayout } from './SettingsLayout';

export const PrivacySettingsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { settings, updateSettings } = useAuth();
  const { pushToast } = useToast();

  const [draft, setDraft] = useState<PrivacySettings>(() => ({ ...settings.privacy }));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setDraft({ ...settings.privacy });
  }, [settings.privacy]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings.privacy),
    [draft, settings.privacy],
  );

  const handleDiscard = () => {
    setSaveError(null);
    setDraft({ ...settings.privacy });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaving(true);
    try {
      const res = await updateSettings((prev) => ({
        ...prev,
        privacy: {
          ...draft,
          stripPhotoMetadataForPublic: true,
        },
      }));
      if (!res.ok) {
        setSaveError(res.error ?? 'Could not save privacy controls.');
        return;
      }
      pushToast({
        tone: 'success',
        message: 'Privacy controls saved locally.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsLayout
      routeMeta={routeMeta}
      activeTab="privacy"
      isDirty={isDirty}
      onDiscardChanges={handleDiscard}
    >
      {saveError && (
        <Alert tone="error" isUrgent title="Unable to save privacy controls" message={saveError} />
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <Panel title="Public observation attribution & masking" eyebrow="Privacy Defaults">
          <div className="space-y-6">
            <RadioGroup
              label="Contributor name shown on public observations"
              name="publicDisplayMode"
              value={draft.publicDisplayMode}
              onChange={(val) =>
                setDraft((prev) => ({
                  ...prev,
                  publicDisplayMode: val as PrivacySettings['publicDisplayMode'],
                }))
              }
              options={[
                {
                  value: 'community_member',
                  label: 'Anonymous "Community member" label (default)',
                  description: 'Keeps your workspace display name private on public map views.',
                },
                {
                  value: 'display_name',
                  label: 'Show my workspace display name',
                  description: 'Displays your chosen display name alongside verified community observations.',
                },
              ]}
            />

            <div className="pt-4 border-t border-[var(--color-border-subtle)]">
              <RadioGroup
                label="Public report coordinate precision"
                name="publicLocationPrecision"
                value={draft.publicLocationPrecision}
                onChange={(val) =>
                  setDraft((prev) => ({
                    ...prev,
                    publicLocationPrecision: val as PrivacySettings['publicLocationPrecision'],
                  }))
                }
                options={[
                  {
                    value: 'area_only',
                    label: 'Watershed / area label only',
                    description: 'Shows only the general zone name on public feeds without pin coordinates.',
                  },
                  {
                    value: 'approximate_500m',
                    label: '±500 m approximate grid (default)',
                    description: 'Masks observation pins to an approximate ~500 m public grid.',
                  },
                  {
                    value: 'approximate_250m',
                    label: '±250 m approximate grid',
                    description: 'Recommended only for public parks or open waterways, never near homes.',
                  },
                ]}
              />
            </div>

            <div className="pt-4 border-t border-[var(--color-border-subtle)] space-y-3">
              <Toggle
                label="Make my workspace profile visible to signed-in participants"
                description="When disabled (default), only reviewers and admins reviewing your submissions see contributor context."
                isOn={draft.showProfile}
                onChange={(next) => setDraft((prev) => ({ ...prev, showProfile: next }))}
              />

              <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
                <div className="flex items-center gap-2 mb-1">
                  <Lock className="h-3.5 w-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
                  <Badge text="Mandatory privacy lock" tone="info" size="sm" />
                </div>
                <Toggle
                  label="Strip EXIF camera & GPS location metadata from public photos"
                  description="Locked ON per platform privacy policy. Photo coordinates are never published in public image files."
                  isOn={true}
                  disabled
                  onChange={() => {}}
                />
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="Data usage consent record" eyebrow="Transparency">
          <div className="space-y-3 type-body-s text-[var(--color-text-secondary)]">
            <p>
              Latest consent recorded (local workspace):{' '}
              <strong className="text-[var(--color-text-primary)]">
                {new Date(draft.dataUsageConsentAt).toLocaleString()}
              </strong>
              .
            </p>
            <div className="flex flex-wrap gap-4">
              <Link to="/privacy" className="type-label text-[var(--color-link)] hover:underline underline-offset-4">
                Read Privacy Policy
              </Link>
              <Link to="/app/onboarding" className="type-label text-[var(--color-link)] hover:underline underline-offset-4">
                Review onboarding acknowledgements
              </Link>
            </div>
          </div>
        </Panel>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button type="button" variant="secondary" onClick={handleDiscard} disabled={!isDirty || isSaving}>
            Discard
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving} disabled={!isDirty}>
            Save privacy controls
          </Button>
        </div>
      </form>
    </SettingsLayout>
  );
};
