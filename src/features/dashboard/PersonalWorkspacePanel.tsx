import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bookmark, CheckCircle2, Compass, Trash2, UserCheck } from 'lucide-react';
import { Badge, Button, Panel, TextField, useToast } from '../../components/ui';
import {
  type DashboardFilterState,
  type PersonalWorkspaceSlice,
  type QuickActionLink,
} from './dashboardLogic';
import type { PersistedDashboardView } from './dashboardService';

export interface PersonalWorkspacePanelProps {
  workspace: PersonalWorkspaceSlice;
  quickActions: QuickActionLink[];
  filters: DashboardFilterState;
  savedViews: PersistedDashboardView[];
  onSaveView: (name: string) => void;
  onApplyView: (filters: DashboardFilterState) => void;
  onDeleteView: (id: string) => void;
}

export const PersonalWorkspacePanel: React.FC<PersonalWorkspacePanelProps> = ({
  workspace,
  quickActions,
  savedViews,
  onSaveView,
  onApplyView,
  onDeleteView,
}) => {
  const { pushToast } = useToast();
  const [viewName, setViewName] = useState('');

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewName.trim()) return;
    onSaveView(viewName.trim());
    setViewName('');
    pushToast({ tone: 'success', message: 'Saved dashboard filter view locally.' });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Personal Workspace Summary & Preferences */}
      <Panel
        eyebrow="Personal workspace"
        title="My Contributions & Saved Focus"
        className="lg:col-span-6"
        actions={
          <Link to="/app/profile" className="type-label text-[var(--color-link)] hover:underline">
            Edit profile
          </Link>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/45 p-3">
              <span className="type-eyebrow text-[var(--color-text-muted)]">Area of interest</span>
              <p className="type-body-m font-medium text-[var(--color-text-primary)] mt-1">
                {workspace.areaOfInterest}
              </p>
            </div>

            <div className="rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/45 p-3">
              <span className="type-eyebrow text-[var(--color-text-muted)]">My saved reports</span>
              <p className="type-metric-m tabular-nums-lining text-[var(--color-text-primary)] mt-1">
                {workspace.personalReportsCount}
              </p>
              <p className="type-body-s text-[var(--color-text-muted)] mt-0.5">
                {workspace.personalReportsNote}
              </p>
            </div>
          </div>

          {/* Saved environmental interests */}
          <div className="space-y-2">
            <span className="type-eyebrow text-[var(--color-text-accent)]">
              Environmental focus topics
            </span>
            {workspace.environmentalInterests.length === 0 ? (
              <p className="type-body-s text-[var(--color-text-muted)]">
                No topics selected yet — choose topics in{' '}
                <Link to="/app/profile" className="text-[var(--color-link)] hover:underline">
                  Profile
                </Link>{' '}
                or{' '}
                <Link to="/app/onboarding" className="text-[var(--color-link)] hover:underline">
                  Onboarding
                </Link>
                .
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {workspace.environmentalInterests.map((topic) => (
                  <Badge key={topic.id} text={topic.label} tone="neutral" size="sm" />
                ))}
              </div>
            )}
          </div>

          {/* Onboarding & local role access request notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[var(--color-border-subtle)] type-body-s">
            <div className="inline-flex items-center gap-1.5 text-[var(--color-text-secondary)]">
              {workspace.onboardingStatus === 'completed' ? (
                <CheckCircle2 className="h-4 w-4 text-[var(--color-success)]" aria-hidden="true" />
              ) : (
                <Compass className="h-4 w-4 text-[var(--color-info)]" aria-hidden="true" />
              )}
              <span>
                Onboarding: <strong className="text-[var(--color-text-primary)]">{workspace.onboardingStatus.replace('_', ' ')}</strong>
              </span>
            </div>

            {workspace.roleAccessRequest && (
              <span className="inline-flex items-center gap-1.5 text-[var(--color-text-secondary)]">
                <UserCheck className="h-4 w-4 text-[var(--color-text-accent)]" aria-hidden="true" />
                <span>
                  Role request ({workspace.roleAccessRequest.requestedRole}): local note recorded
                </span>
              </span>
            )}
          </div>

          {workspace.verificationDecisionsNotice && (
            <p className="type-body-s text-[var(--color-text-muted)] border-t border-[var(--color-border-subtle)] pt-2">
              {workspace.verificationDecisionsNotice}
            </p>
          )}

          {/* Saved Filter Views */}
          <div className="border-t border-[var(--color-border-subtle)] pt-3 space-y-2.5">
            <span className="type-eyebrow text-[var(--color-text-accent)] inline-flex items-center gap-1.5">
              <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
              Saved filter views (local browser)
            </span>
            <form onSubmit={handleSave} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-end">
              <TextField
                label="View preset name"
                value={viewName}
                onChange={(e) => setViewName(e.target.value)}
                placeholder="e.g. Creek Basin 7d"
                maxLength={60}
                className="flex-1"
              />
              <Button type="submit" variant="secondary" size="md" disabled={!viewName.trim()}>
                Save view
              </Button>
            </form>

            {savedViews.length > 0 && (
              <ul className="space-y-1.5">
                {savedViews.map((view) => (
                  <li
                    key={view.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/50 border border-[var(--color-border-subtle)] type-body-s"
                  >
                    <button
                      type="button"
                      onClick={() => onApplyView(view.filters)}
                      className="text-left font-medium text-[var(--color-link)] hover:underline truncate"
                    >
                      {view.name}
                    </button>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="type-mono-s text-[var(--color-text-muted)]">
                        {view.filters.areaCode} · {view.filters.timeRange}
                      </span>
                      <button
                        type="button"
                        aria-label={`Delete saved view ${view.name}`}
                        onClick={() => onDeleteView(view.id)}
                        className="p-1.5 text-[var(--color-text-muted)] hover:text-[var(--color-error)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Panel>

      {/* Role-Specific Quick Actions */}
      <Panel
        eyebrow="Quick actions"
        title="Role-Specific Shortcuts"
        className="lg:col-span-6"
        footer={
          <span>
            Shortcuts reflect your assigned role permissions; upcoming phase routes are labelled honestly as route shells.
          </span>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {quickActions.map((action) => (
            <Link
              key={action.id}
              to={action.to}
              className="group rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] hover:bg-[var(--color-bg-sunken)]/60 p-3.5 flex flex-col justify-between gap-2 transition-colors duration-[var(--motion-fast)]"
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="type-label text-[var(--color-text-primary)] group-hover:text-[var(--color-link)]">
                    {action.label}
                  </span>
                  <ArrowRight
                    className="h-4 w-4 text-[var(--color-text-muted)] group-hover:text-[var(--color-link)] shrink-0"
                    aria-hidden="true"
                  />
                </div>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  {action.description}
                </p>
              </div>
              {action.isPlaceholderRoute && action.availabilityNote && (
                <p className="type-mono-s text-[var(--color-text-muted)] pt-1 border-t border-[var(--color-border-subtle)]">
                  {action.availabilityNote}
                </p>
              )}
            </Link>
          ))}
        </div>
      </Panel>
    </div>
  );
};
