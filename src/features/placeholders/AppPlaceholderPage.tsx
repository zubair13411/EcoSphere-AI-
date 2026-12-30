import React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Compass, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { ROLE_LABELS } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Badge, Button, Panel, Tabs } from '../../components/ui';

interface ChildLink {
  label: string;
  to: string;
  note?: string;
}

function getRelatedLinks(routeId: string): ChildLink[] {
  switch (routeId) {
    case 'app-water':
      return [{ label: 'Station A (detail)', to: '/app/monitoring/water/demo-station-a' }];
    case 'app-air':
      return [{ label: 'Air Station 01 (detail)', to: '/app/monitoring/air/demo-air-01' }];
    case 'app-soil':
      return [{ label: 'Soil Site North (detail)', to: '/app/monitoring/soil/demo-soil-north' }];
    case 'app-sensors':
      return [
        { label: 'Device Profile', to: '/app/monitoring/sensors/demo-device-1' },
        { label: 'Register Device (Admin only)', to: '/app/monitoring/sensors/new', note: 'Triggers access denied for Researcher' },
      ];
    case 'app-risk':
      return [{ label: 'Risk Analysis Detail', to: '/app/intelligence/risk/demo-analysis-1' }];
    case 'app-recommendations':
      return [{ label: 'Recommendation Detail', to: '/app/intelligence/recommendations/demo-rec-1' }];
    case 'app-reports':
      return [
        { label: 'New Observation Report', to: '/app/reports/new' },
        { label: 'Report Detail', to: '/app/reports/demo-report-1' },
      ];
    case 'app-verification':
      return [
        { label: 'Review Queue (Reviewer / Admin)', to: '/app/verification/queue' },
        { label: 'Observation Review', to: '/app/verification/demo-obs-1' },
      ];
    case 'app-verification-queue':
      return [{ label: 'Inspect Observation', to: '/app/verification/demo-obs-1' }];
    case 'app-trees':
      return [
        { label: 'Register Tree', to: '/app/trees/new' },
        { label: 'Tree Record', to: '/app/trees/demo-tree-1' },
      ];
    case 'app-interventions':
      return [
        { label: 'New Intervention Proposal', to: '/app/interventions/new' },
        { label: 'Intervention Detail', to: '/app/interventions/demo-int-1' },
      ];
    case 'app-impact':
      return [{ label: 'Impact Record Detail', to: '/app/impact/demo-impact-1' }];
    case 'app-admin-users':
    case 'app-admin-stations':
    case 'app-admin-content':
    case 'app-admin-audit':
      return [
        { label: 'Users & Roles', to: '/app/admin/users' },
        { label: 'Stations', to: '/app/admin/stations' },
        { label: 'Content', to: '/app/admin/content' },
        { label: 'Audit Log', to: '/app/admin/audit' },
      ];
    default:
      return [];
  }
}

const SETTINGS_TABS = [
  { id: 'app-settings-account', label: 'Account', to: '/app/settings/account' },
  { id: 'app-settings-notifications', label: 'Notifications', to: '/app/settings/notifications' },
  { id: 'app-settings-privacy', label: 'Privacy', to: '/app/settings/privacy' },
  { id: 'app-settings-data', label: 'Data', to: '/app/settings/data' },
];

export const AppPlaceholderPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const params = useParams();
  const navigate = useNavigate();
  const { persona, roles } = useAuth();
  const paramEntries = Object.entries(params).filter(([, val]) => Boolean(val));
  const relatedLinks = getRelatedLinks(routeMeta.id);

  // Full-bleed Map Workspace placeholder (§7.4 /app/map)
  if (routeMeta.id === 'app-map') {
    return (
      <AppShell routeMeta={routeMeta}>
        <section
          aria-label="Live environmental map workspace placeholder"
          className="min-h-[calc(100vh-140px)] bg-[var(--color-bg-sunken)] p-4 md:p-6 flex flex-col justify-between gap-6"
        >
          <div className="max-w-xl">
            <Panel
              eyebrow="Full-bleed Workspace"
              title="Map Shell Ready"
            >
              <div className="space-y-4">
                <h1 tabIndex={-1} className="type-display-s text-[var(--color-text-primary)] outline-none">
                  {routeMeta.title}
                </h1>
                <p className="type-body-m text-[var(--color-text-secondary)]">
                  {routeMeta.purpose} Bottom mobile navigation is intentionally hidden on this
                  full-bleed map canvas.
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <Link to="/app">
                    <Button variant="secondary">Back to Dashboard</Button>
                  </Link>
                  <Link to="/app/reports/new">
                    <Button variant="primary">Report observation</Button>
                  </Link>
                </div>
              </div>
            </Panel>
          </div>

          <div className="rounded-[var(--radius-m)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]/85 p-5 flex items-center gap-3 type-body-s text-[var(--color-text-secondary)]">
            <Compass className="h-5 w-5 text-[var(--color-action-primary)] shrink-0" aria-hidden="true" />
            <span>
              Interactive EnvironmentalMap layers, basemap picker, and station/report drawers are
              implemented in Phases 3 &amp; 4.
            </span>
          </div>
        </section>
      </AppShell>
    );
  }

  const isSettings = routeMeta.id.startsWith('app-settings-');

  return (
    <AppShell routeMeta={routeMeta}>
      {isSettings && (
        <Tabs
          ariaLabel="Settings sections"
          items={SETTINGS_TABS.map((t) => ({ id: t.id, label: t.label }))}
          activeId={routeMeta.id}
          onChange={(id) => {
            const target = SETTINGS_TABS.find((t) => t.id === id);
            if (target) navigate(target.to);
          }}
        />
      )}

      {routeMeta.id === 'app-dashboard' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Panel
            eyebrow="Workspace shell"
            title="Signed-in role context"
            className="lg:col-span-7"
          >
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="type-body-m text-[var(--color-text-secondary)]">Active persona:</span>
                <strong className="type-label text-[var(--color-text-primary)]">{persona.label}</strong>
                {roles.map((r) => (
                  <Badge key={r} text={ROLE_LABELS[r]} tone="neutral" size="sm" />
                ))}
              </div>
              <p className="type-body-s text-[var(--color-text-secondary)]">
                Sidebar items, top-bar search results, mobile bottom navigation tabs, and route
                guards adapt dynamically to your active role. Try opening restricted routes below to
                verify access control:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Link
                  to="/app/monitoring/sensors"
                  className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="type-label text-[var(--color-text-primary)]">Sensors Registry</p>
                    <p className="type-body-s text-[var(--color-text-muted)]">Researcher &amp; Admin</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                </Link>
                <Link
                  to="/app/monitoring/sensors/new"
                  className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="type-label text-[var(--color-text-primary)]">Register Device</p>
                    <p className="type-body-s text-[var(--color-text-muted)]">Administrator only</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                </Link>
                <Link
                  to="/app/verification/queue"
                  className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="type-label text-[var(--color-text-primary)]">Review Queue</p>
                    <p className="type-body-s text-[var(--color-text-muted)]">Reviewer &amp; Admin</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                </Link>
                <Link
                  to="/app/admin/users"
                  className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:bg-[var(--color-bg-sunken)] flex items-center justify-between gap-2"
                >
                  <div>
                    <p className="type-label text-[var(--color-text-primary)]">Administration</p>
                    <p className="type-body-s text-[var(--color-text-muted)]">Administrator only</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </Panel>


        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Panel
            eyebrow={`Route ${routeMeta.path}`}
            title="Phase 2 module route shell"
            className="lg:col-span-8"
          >
            <div className="space-y-4">
              <p className="type-body-m text-[var(--color-text-secondary)]">
                This screen is the registered placeholder for{' '}
                <strong className="text-[var(--color-text-primary)]">{routeMeta.title}</strong>.
                Full module data tables, provenance indicators, charts, and interactive workflows
                are implemented in Phases 3–11.
              </p>

              {paramEntries.length > 0 && (
                <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] space-y-1.5">
                  <p className="type-eyebrow text-[var(--color-text-muted)]">Resolved route parameters</p>
                  <div className="flex flex-wrap gap-2">
                    {paramEntries.map(([key, value]) => (
                      <Badge key={key} text={`${key}: ${value}`} tone="neutral" size="sm" />
                    ))}
                  </div>
                </div>
              )}

              {relatedLinks.length > 0 && (
                <div className="space-y-2 pt-2">
                  <p className="type-eyebrow text-[var(--color-text-muted)]">Connected sub-routes</p>
                  <div className="flex flex-wrap gap-2.5">
                    {relatedLinks.map((item) => (
                      <Link key={item.to} to={item.to}>
                        <Button variant="secondary" size="sm">
                          {item.label}
                        </Button>
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Panel>

          <Panel eyebrow="Route metadata" title="Role & workflow details" variant="editorial" className="lg:col-span-4">
            <dl className="space-y-3 type-body-s">
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Required access</dt>
                <dd className="text-[var(--color-text-primary)] mt-0.5">{routeMeta.accessLabel}</dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Primary action</dt>
                <dd className="text-[var(--color-text-primary)] mt-0.5">{routeMeta.primaryAction}</dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Current persona</dt>
                <dd className="text-[var(--color-text-primary)] mt-0.5 flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--color-text-muted)]" aria-hidden="true" />
                  <span>{persona.label}</span>
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      )}
    </AppShell>
  );
};
