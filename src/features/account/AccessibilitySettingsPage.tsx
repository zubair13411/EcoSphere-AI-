import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import type { AccessibilitySettings } from '../../app/auth/authLogic';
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

export const AccessibilitySettingsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { settings, effectiveReducedMotion, updateSettings } = useAuth();
  const { pushToast } = useToast();

  const [draft, setDraft] = useState<AccessibilitySettings>(() => ({ ...settings.accessibility }));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setDraft({ ...settings.accessibility });
  }, [settings.accessibility]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings.accessibility),
    [draft, settings.accessibility],
  );

  const handleDiscard = () => {
    setSaveError(null);
    setDraft({ ...settings.accessibility });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaving(true);
    try {
      const res = await updateSettings((prev) => ({
        ...prev,
        accessibility: draft,
      }));
      if (!res.ok) {
        setSaveError(res.error ?? 'Could not save accessibility settings.');
        return;
      }
      pushToast({
        tone: 'success',
        message: 'Accessibility settings applied across the workspace.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsLayout
      routeMeta={routeMeta}
      activeTab="accessibility"
      isDirty={isDirty}
      onDiscardChanges={handleDiscard}
    >
      {saveError && (
        <Alert tone="error" isUrgent title="Unable to save accessibility settings" message={saveError} />
      )}

      <form onSubmit={handleSave} className="space-y-6">
        <Panel
          title="Motion, focus & low-bandwidth preferences"
          eyebrow="WCAG 2.2 AA"
          actions={
            <Badge
              text={effectiveReducedMotion ? 'Reduced motion active' : 'Standard motion'}
              tone={effectiveReducedMotion ? 'info' : 'neutral'}
              size="sm"
            />
          }
        >
          <div className="space-y-6">
            <RadioGroup
              label="Reduced motion behaviour"
              name="reducedMotionOverride"
              value={draft.reducedMotionOverride}
              onChange={(val) =>
                setDraft((prev) => ({
                  ...prev,
                  reducedMotionOverride: val as AccessibilitySettings['reducedMotionOverride'],
                }))
              }
              options={[
                {
                  value: 'system',
                  label: 'Follow system / OS setting (default)',
                  description: 'Honours your browser or operating system prefers-reduced-motion preference.',
                },
                {
                  value: 'reduce',
                  label: 'Always reduce motion',
                  description: 'Sets CSS transition durations to 0 ms and disables non-essential motion.',
                },
                {
                  value: 'standard',
                  label: 'Standard calibrated motion',
                  description: 'Uses subtle, purposeful transitions regardless of OS defaults.',
                },
              ]}
            />

            <div className="divide-y divide-[var(--color-border-subtle)] pt-2 border-t border-[var(--color-border-subtle)]">
              <Toggle
                label="Data-saver mode"
                description="Turns off 3D spatial scenes, imagery preloading, and heavy media transfers on constrained connections."
                isOn={draft.dataSaverMode}
                onChange={(next) => setDraft((prev) => ({ ...prev, dataSaverMode: next }))}
              />

              <Toggle
                label="High-visibility focus outlines"
                description="Enlarges keyboard focus rings to a thicker 3 px outline across buttons, inputs, and links."
                isOn={draft.highContrastFocus}
                onChange={(next) => setDraft((prev) => ({ ...prev, highContrastFocus: next }))}
              />

              <Toggle
                label="Disable single-key workspace shortcuts"
                description="Disables the '[' sidebar collapse key and ⌘K / Ctrl+K global search chord when using assistive speech tools."
                isOn={draft.disableKeyboardShortcuts}
                onChange={(next) =>
                  setDraft((prev) => ({ ...prev, disableKeyboardShortcuts: next }))
                }
              />
            </div>
          </div>
        </Panel>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button type="button" variant="secondary" onClick={handleDiscard} disabled={!isDirty || isSaving}>
            Discard
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving} disabled={!isDirty}>
            Save accessibility settings
          </Button>
        </div>
      </form>

      <Panel title="Keyboard navigation reference" eyebrow="Assistive Reference">
        <div className="space-y-3 type-body-s text-[var(--color-text-secondary)]">
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <li className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] flex items-center justify-between">
              <span>Toggle sidebar rail</span>
              <kbd className="type-mono-s px-2 py-0.5 rounded-[var(--radius-xs)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
                [
              </kbd>
            </li>
            <li className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] flex items-center justify-between">
              <span>Open module search</span>
              <kbd className="type-mono-s px-2 py-0.5 rounded-[var(--radius-xs)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]">
                ⌘K / Ctrl+K
              </kbd>
            </li>
          </ul>
          <Link
            to="/accessibility"
            className="inline-block type-label text-[var(--color-link)] hover:underline underline-offset-4"
          >
            Read EcoSphere AI Accessibility Statement
          </Link>
        </div>
      </Panel>
    </SettingsLayout>
  );
};
