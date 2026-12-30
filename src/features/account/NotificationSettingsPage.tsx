import React, { useEffect, useMemo, useState } from 'react';
import type { NotificationSettings } from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { Alert, Badge, Button, Panel, Toggle, useToast } from '../../components/ui';
import { SettingsLayout } from './SettingsLayout';

interface NotificationRowMeta {
  key: keyof NotificationSettings;
  title: string;
  description: string;
  defaultNote: string;
}

const NOTIFICATION_ROWS: NotificationRowMeta[] = [
  {
    key: 'reportStatus',
    title: 'Updates on my own observation reports',
    description: 'Status transitions such as Needs Information, Under Review, or Community Verified.',
    defaultNote: 'On by default',
  },
  {
    key: 'reviewRequests',
    title: 'Community review queue alerts',
    description: 'Notifications when new reports enter verification queues in your area of interest.',
    defaultNote: 'Off by default',
  },
  {
    key: 'interventionMilestones',
    title: 'Intervention milestone updates',
    description: 'Scheduled cleanups, follow-up plantings, and milestone verifications you follow.',
    defaultNote: 'Off by default',
  },
  {
    key: 'followedStations',
    title: 'Followed monitoring station notices',
    description: 'Offline sensor notices or reference-range exceedances at saved stations.',
    defaultNote: 'Off by default',
  },
  {
    key: 'researchUpdates',
    title: 'Research Hub items & open dataset releases',
    description: 'New open datasets or methodologies matching your environmental topics.',
    defaultNote: 'Off by default',
  },
];

export const NotificationSettingsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { settings, updateSettings } = useAuth();
  const { pushToast } = useToast();

  const [draft, setDraft] = useState<NotificationSettings>(() => ({ ...settings.notifications }));
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    setDraft({ ...settings.notifications });
  }, [settings.notifications]);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(settings.notifications),
    [draft, settings.notifications],
  );

  const handleToggleInApp = (key: keyof NotificationSettings, nextValue: boolean) => {
    setDraft((prev) => ({
      ...prev,
      [key]: {
        ...prev[key],
        inApp: nextValue,
      },
    }));
  };

  const handleDiscard = () => {
    setSaveError(null);
    setDraft({ ...settings.notifications });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    setIsSaving(true);
    try {
      const res = await updateSettings((prev) => ({
        ...prev,
        notifications: draft,
      }));
      if (!res.ok) {
        setSaveError(res.error ?? 'Could not save notification preferences.');
        return;
      }
      pushToast({
        tone: 'success',
        message: 'Notification preferences saved locally.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <SettingsLayout
      routeMeta={routeMeta}
      activeTab="notifications"
      isDirty={isDirty}
      onDiscardChanges={handleDiscard}
    >
      {saveError && (
        <Alert tone="error" isUrgent title="Unable to save notification settings" message={saveError} />
      )}

      <Alert
        tone="info"
        title="Calm defaults & email delivery status"
        message="Updates on your own reports start enabled inside the workspace; all other channels default to off. Email delivery toggles are disabled because an outbound email provider is not connected in this prototype."
      />

      <form onSubmit={handleSave} className="space-y-6">
        <Panel
          title="Event notification channels"
          eyebrow="Quiet Workspace"
          actions={<Badge text="Email service disconnected" tone="warning" size="sm" />}
        >
          <div className="divide-y divide-[var(--color-border-subtle)]">
            {NOTIFICATION_ROWS.map((row) => (
              <div key={row.key} className="py-4 first:pt-0 last:pb-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="type-heading-s text-[var(--color-text-primary)]">{row.title}</p>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{row.description}</p>
                  </div>
                  <Badge text={row.defaultNote} tone="neutral" size="sm" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="px-3 py-1 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/50 border border-[var(--color-border-subtle)]">
                    <Toggle
                      label="In-app feed"
                      isOn={draft[row.key].inApp}
                      onChange={(next) => handleToggleInApp(row.key, next)}
                    />
                  </div>
                  <div className="px-3 py-1 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/50 border border-[var(--color-border-subtle)]">
                    <Toggle
                      label="Email delivery (unavailable)"
                      description="Requires connected email service."
                      isOn={false}
                      disabled
                      onChange={() => {}}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Panel>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Button type="button" variant="secondary" onClick={handleDiscard} disabled={!isDirty || isSaving}>
            Discard
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving} disabled={!isDirty}>
            Save notification settings
          </Button>
        </div>
      </form>
    </SettingsLayout>
  );
};
