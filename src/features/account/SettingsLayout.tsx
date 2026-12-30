import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, ConfirmDialog, Tabs, type TabItem } from '../../components/ui';

export type SettingsTabId =
  | 'account'
  | 'data'
  | 'notifications'
  | 'privacy'
  | 'security'
  | 'accessibility';

const SETTINGS_TABS: Array<TabItem & { to: string }> = [
  { id: 'account', label: 'Account', to: '/app/settings/account' },
  { id: 'data', label: 'Preferences & Data', to: '/app/settings/data' },
  { id: 'notifications', label: 'Notifications', to: '/app/settings/notifications' },
  { id: 'privacy', label: 'Privacy', to: '/app/settings/privacy' },
  { id: 'security', label: 'Security', to: '/app/settings/security' },
  { id: 'accessibility', label: 'Accessibility', to: '/app/settings/accessibility' },
];

export interface SettingsLayoutProps {
  routeMeta: RouteMeta;
  activeTab: SettingsTabId;
  isDirty?: boolean;
  onDiscardChanges?: () => void;
  children: React.ReactNode;
}

export const SettingsLayout: React.FC<SettingsLayoutProps> = ({
  routeMeta,
  activeTab,
  isDirty = false,
  onDiscardChanges,
  children,
}) => {
  const navigate = useNavigate();
  const [pendingPath, setPendingPath] = useState<string | null>(null);

  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  const handleTabChange = (nextId: string) => {
    if (nextId === activeTab) return;
    const target = SETTINGS_TABS.find((t) => t.id === nextId);
    if (!target) return;

    if (isDirty) {
      setPendingPath(target.to);
      return;
    }
    navigate(target.to);
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <Tabs
          items={SETTINGS_TABS.map(({ id, label }) => ({ id, label }))}
          activeId={activeTab}
          onChange={handleTabChange}
          ariaLabel="Account settings sections"
        />

        {isDirty && (
          <Alert
            tone="warning"
            title="You have unsaved changes on this page"
            message="Use Save changes below to store these preferences in your browser, or Discard to revert."
          />
        )}

        <div className="space-y-6 max-w-4xl">{children}</div>
      </div>

      <ConfirmDialog
        isOpen={pendingPath !== null}
        onClose={() => setPendingPath(null)}
        onConfirm={() => {
          const target = pendingPath;
          setPendingPath(null);
          onDiscardChanges?.();
          if (target) {
            navigate(target);
          }
        }}
        title="Discard unsaved settings?"
        consequence="You edited settings on this tab without saving. Leaving now discards those unsaved edits."
        confirmLabel="Discard & switch tab"
        cancelLabel="Stay here"
        tone="primary"
      />
    </AppShell>
  );
};
