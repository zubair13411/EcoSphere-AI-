import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  CheckCircle2,
  Database,
  FileLock2,
  FolderKanban,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Mail,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
} from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { Badge, Button, ProgressBar } from '../../components/ui';
import { CollaborationAuthPanel } from './CollaborationAuthPanel';
import { CollaborationEvidenceTab } from './CollaborationEvidenceTab';
import {
  CollaborationInvitationsSection,
  CollaborationOrgsSection,
  CollaborationProjectsSection,
  CollaborationWorkspacesSection,
  type InvitationRow,
} from './CollaborationOrgTab';
import { CollaborationMilestonesTab, CollaborationTasksTab } from './CollaborationWorkTab';
import {
  collabRequest,
  setCollabSessionToken,
  type CollabStatusSummary,
  type CollabUserSummary,
} from './collaborationService';
import type {
  CollaborationInsight,
  EcoSphereSourceSummary,
  OrganizationRecord,
  ProjectRecord,
  WorkspaceRecord,
} from '../../server/collaboration/collaborationTypes';

type PortalTab =
  | 'overview'
  | 'organizations'
  | 'workspaces'
  | 'projects'
  | 'tasks'
  | 'milestones'
  | 'evidence'
  | 'invitations'
  | 'audit'
  | 'settings';

interface DashboardMetrics {
  organizationCount: number;
  workspaceCount: number;
  activeProjectsCount: number;
  projectsILeadCount: number;
  myOpenTasksCount: number;
  overdueTasksCount: number;
  upcomingMilestonesCount: number;
  completedMilestonesCount: number;
  pendingInvitationsCount: number;
  sharedEvidenceCount: number;
  expiringPermissionsCount: number;
  unreadNotificationsCount: number;
}

interface ActivityRow {
  id: string;
  actorName: string;
  action: string;
  resourceType: string;
  resourceId: string;
  summary: string;
  createdAt: string;
}

interface AuditRow {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: string;
  reason: string;
  createdAt: string;
}

interface NotificationRow {
  id: string;
  title: string;
  summary: string;
  readAt: string | null;
  createdAt: string;
}

interface SessionRow {
  id: string;
  authMethod: string;
  ipHint: string;
  userAgentHint: string;
  createdAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
}

const TABS: Array<{ id: PortalTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'organizations', label: 'Organizations', icon: Building2 },
  { id: 'workspaces', label: 'Workspaces', icon: Layers },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'tasks', label: 'Tasks', icon: ListChecks },
  { id: 'milestones', label: 'Milestones', icon: Target },
  { id: 'evidence', label: 'Evidence', icon: FileLock2 },
  { id: 'invitations', label: 'Invitations', icon: Mail },
  { id: 'audit', label: 'Activity & Audit', icon: Activity },
  { id: 'settings', label: 'Sessions & Engine', icon: Settings },
];

export const CollaborationPortalPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isShowcaseDemo, isInitializing: demoInitializing, demoRevision } = useShowcaseDemo();
  const [status, setStatus] = useState<CollabStatusSummary | null>(null);
  const [user, setUser] = useState<CollabUserSummary | null>(null);
  const [bootLoading, setBootLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<PortalTab>('overview');
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [insights, setInsights] = useState<CollaborationInsight[]>([]);
  const [intelligenceNote, setIntelligenceNote] = useState('');
  const [ecoModules, setEcoModules] = useState<EcoSphereSourceSummary[]>([]);
  const [organizations, setOrganizations] = useState<OrganizationRecord[]>([]);
  const [workspaces, setWorkspaces] = useState<WorkspaceRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);
  const [milestones, setMilestones] = useState<any[]>([]);
  const [evidence, setEvidence] = useState<any[]>([]);
  const [invitations, setInvitations] = useState<{ incoming: InvitationRow[]; sent: InvitationRow[] }>({
    incoming: [],
    sent: [],
  });
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [auditEvents, setAuditEvents] = useState<AuditRow[]>([]);
  const [auditDeniedMsg, setAuditDeniedMsg] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [showNotifs, setShowNotifs] = useState(false);
  const [sessions, setSessions] = useState<SessionRow[]>([]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    organizations: Array<{ id: string; name: string }>;
    workspaces: Array<{ id: string; name: string }>;
    projects: Array<{ id: string; name: string }>;
    tasks: Array<{ id: string; title: string }>;
    evidence: Array<{ id: string; title: string }>;
  } | null>(null);

  const pushToast = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 5000);
  }, []);

  const loadAllData = useCallback(async () => {
    const [dashRes, orgRes, wsRes, projRes, taskRes, msRes, evRes, invRes, actRes, notifRes, sessRes] =
      await Promise.all([
        collabRequest<{
          metrics: DashboardMetrics;
          insights: CollaborationInsight[];
          intelligenceMethodNote: string;
          ecoSphereModules: EcoSphereSourceSummary[];
        }>('/dashboard'),
        collabRequest<{ organizations: OrganizationRecord[] }>('/organizations'),
        collabRequest<{ workspaces: WorkspaceRecord[] }>('/workspaces'),
        collabRequest<{ projects: ProjectRecord[] }>('/projects'),
        collabRequest<{ tasks: any[] }>('/tasks'),
        collabRequest<{ milestones: any[] }>('/milestones'),
        collabRequest<{ items: any[] }>('/evidence'),
        collabRequest<{ incoming: InvitationRow[]; sent: InvitationRow[] }>('/invitations'),
        collabRequest<{ items: ActivityRow[] }>('/activity'),
        collabRequest<{ items: NotificationRow[] }>('/notifications'),
        collabRequest<{ sessions: SessionRow[] }>('/auth/sessions'),
      ]);

    if (dashRes.ok && dashRes.data) {
      setMetrics(dashRes.data.metrics);
      setInsights(dashRes.data.insights);
      setIntelligenceNote(dashRes.data.intelligenceMethodNote);
      setEcoModules(dashRes.data.ecoSphereModules);
    }
    if (orgRes.ok && orgRes.data) setOrganizations(orgRes.data.organizations);
    if (wsRes.ok && wsRes.data) setWorkspaces(wsRes.data.workspaces);
    if (projRes.ok && projRes.data) setProjects(projRes.data.projects);
    if (taskRes.ok && taskRes.data) setTasks(taskRes.data.tasks);
    if (msRes.ok && msRes.data) setMilestones(msRes.data.milestones);
    if (evRes.ok && evRes.data) setEvidence(evRes.data.items);
    if (invRes.ok && invRes.data) setInvitations({ incoming: invRes.data.incoming, sent: invRes.data.sent });
    if (actRes.ok && actRes.data) setActivity(actRes.data.items);
    if (notifRes.ok && notifRes.data) setNotifications(notifRes.data.items);
    if (sessRes.ok && sessRes.data) setSessions(sessRes.data.sessions);

    const auditRes = await collabRequest<{ events: AuditRow[] }>('/audit');
    if (auditRes.ok && auditRes.data) {
      setAuditEvents(auditRes.data.events);
      setAuditDeniedMsg(null);
    } else if (auditRes.status === 403) {
      setAuditEvents([]);
      setAuditDeniedMsg(auditRes.error?.message || 'Restricted to organization owners and administrators.');
    }
  }, []);

  const bootstrap = useCallback(async () => {
    setBootLoading(true);
    const [statusRes, meRes] = await Promise.all([
      collabRequest<{ status: CollabStatusSummary; ecoSphereModules: EcoSphereSourceSummary[] }>('/status', {
        skipAuthHeader: true,
      }),
      collabRequest<{ authenticated: boolean; user: CollabUserSummary | null }>('/auth/session'),
    ]);
    if (statusRes.ok && statusRes.data) {
      setStatus(statusRes.data.status);
      setEcoModules(statusRes.data.ecoSphereModules);
    }
    if (meRes.ok && meRes.data?.user) {
      setUser(meRes.data.user);
      await loadAllData();
    } else {
      setUser(null);
    }
    setBootLoading(false);
  }, [loadAllData]);

  useEffect(() => {
    if (demoInitializing) return;
    void bootstrap();
  }, [bootstrap, demoInitializing, isShowcaseDemo, demoRevision]);

  const handleLogout = async () => {
    await collabRequest('/auth/logout', { method: 'POST' });
    setCollabSessionToken(null);
    setUser(null);
    setOrganizations([]);
    setWorkspaces([]);
    setProjects([]);
    setTasks([]);
    setMilestones([]);
    setEvidence([]);
    pushToast('Signed out of Collaboration Portal.');
  };

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    const res = await collabRequest<{
      results: {
        organizations: Array<{ id: string; name: string }>;
        workspaces: Array<{ id: string; name: string }>;
        projects: Array<{ id: string; name: string }>;
        tasks: Array<{ id: string; title: string }>;
        evidence: Array<{ id: string; title: string }>;
      };
    }>(`/search?q=${encodeURIComponent(searchQuery.trim())}`);
    if (res.ok && res.data) {
      setSearchResults(res.data.results);
    }
  };

  const handleMarkNotifRead = async (id: string) => {
    await collabRequest(`/notifications/${id}/read`, { method: 'POST' });
    void loadAllData();
  };

  const handleRevokeSession = async (sessionId: string) => {
    const res = await collabRequest(`/auth/sessions/${sessionId}`, { method: 'DELETE' });
    if (res.ok) {
      pushToast('Session revoked.');
      void loadAllData();
    }
  };

  const unreadCount = notifications.filter((n) => !n.readAt).length;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {toast && (
          <div
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`p-3.5 rounded-[var(--radius-s)] border type-body-s flex items-center justify-between gap-3 ${
              toast.tone === 'error'
                ? 'bg-[var(--color-error-bg)] border-[var(--color-error)] text-[var(--color-error-text)]'
                : 'bg-[var(--color-success-bg)] border-[var(--color-success)] text-[var(--color-success-text)]'
            }`}
          >
            <span>{toast.msg}</span>
            <button type="button" onClick={() => setToast(null)} className="type-mono-s underline cursor-pointer">
              Dismiss
            </button>
          </div>
        )}

        {bootLoading ? (
          <div className="p-10 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
            <p className="type-body-m text-[var(--color-text-secondary)]">Connecting to PostgreSQL collaboration workspace…</p>
          </div>
        ) : !user ? (
          <CollaborationAuthPanel
            status={status}
            onAuthenticated={async (nextUser) => {
              setUser(nextUser);
              await loadAllData();
            }}
          />
        ) : (
          <>
            {/* Top Utility Bar */}
            <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="type-heading-s text-[var(--color-text-primary)]">{user.displayName}</span>
                  <Badge tone="info" text={user.authMethod === 'FIREBASE_JWT' ? 'EcoSphere Linked ID' : 'Argon2id Session'} />
                  {status && (
                    <Badge
                      tone={status.postgresConnected ? 'success' : 'error'}
                      text={status.postgresConnected ? `PostgreSQL (${status.postgresMode})` : 'DB Offline'}
                    />
                  )}
                </div>
                <p className="type-mono-s text-[var(--color-text-muted)] truncate">{user.email}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <form onSubmit={handleSearch} className="flex items-center gap-1.5">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-[var(--color-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden="true" />
                    <input
                      aria-label="Search collaboration portal"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (!e.target.value.trim()) setSearchResults(null);
                      }}
                      placeholder="Search authorized records…"
                      className="pl-8 pr-3 py-1.5 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s w-[200px]"
                    />
                  </div>
                  <Button type="submit" variant="secondary">Find</Button>
                </form>

                <div className="relative">
                  <Button variant="secondary" onClick={() => setShowNotifs((v) => !v)} aria-label="Notifications">
                    <Bell className="h-4 w-4" aria-hidden="true" />
                    {unreadCount > 0 && <span className="type-mono-s">{unreadCount}</span>}
                  </Button>
                  {showNotifs && (
                    <div className="absolute right-0 mt-2 w-[320px] max-h-[360px] overflow-y-auto z-30 bg-[var(--color-bg-raised)] border border-[var(--color-border-strong)] rounded-[var(--radius-m)] shadow-[var(--shadow-2)] p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="type-label">Notifications</span>
                        <button type="button" onClick={() => setShowNotifs(false)} className="type-mono-s underline cursor-pointer">Close</button>
                      </div>
                      {notifications.length === 0 ? (
                        <p className="type-body-s text-[var(--color-text-muted)]">No notifications yet.</p>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className={`p-2.5 rounded-[var(--radius-xs)] border ${n.readAt ? 'border-[var(--color-border-subtle)] opacity-75' : 'border-[var(--moss-600)] bg-[var(--color-bg-sunken)]/40'}`}>
                            <div className="type-label">{n.title}</div>
                            <p className="type-body-s text-[var(--color-text-secondary)]">{n.summary}</p>
                            {!n.readAt && (
                              <button type="button" onClick={() => void handleMarkNotifRead(n.id)} className="mt-1 type-mono-s text-[var(--color-link)] underline cursor-pointer">
                                Mark read
                              </button>
                            )}
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                <Button variant="secondary" onClick={() => void loadAllData()} aria-label="Refresh collaboration data">
                  <RefreshCw className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button variant="tertiary" onClick={() => void handleLogout()}>
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Sign out
                </Button>
              </div>
            </div>

            {searchResults && (
              <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-strong)] rounded-[var(--radius-m)] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="type-heading-s">Permission-Filtered Search Results</span>
                  <button type="button" onClick={() => { setSearchResults(null); setSearchQuery(''); }} className="type-mono-s underline cursor-pointer">Clear</button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 type-body-s">
                  <div>
                    <strong>Organizations ({searchResults.organizations.length})</strong>
                    <ul className="mt-1 space-y-0.5">{searchResults.organizations.map((o) => <li key={o.id}><button type="button" className="text-[var(--color-link)] underline cursor-pointer" onClick={() => { setActiveTab('organizations'); setSearchResults(null); }}>{o.name}</button></li>)}</ul>
                  </div>
                  <div>
                    <strong>Projects ({searchResults.projects.length})</strong>
                    <ul className="mt-1 space-y-0.5">{searchResults.projects.map((p) => <li key={p.id}><button type="button" className="text-[var(--color-link)] underline cursor-pointer" onClick={() => { setActiveTab('projects'); setSearchResults(null); }}>{p.name}</button></li>)}</ul>
                  </div>
                  <div>
                    <strong>Tasks ({searchResults.tasks.length}) &amp; Evidence ({searchResults.evidence.length})</strong>
                    <ul className="mt-1 space-y-0.5">
                      {searchResults.tasks.map((t) => <li key={t.id}><button type="button" className="text-[var(--color-link)] underline cursor-pointer" onClick={() => { setActiveTab('tasks'); setSearchResults(null); }}>Task: {t.title}</button></li>)}
                      {searchResults.evidence.map((ev) => <li key={ev.id}><button type="button" className="text-[var(--color-link)] underline cursor-pointer" onClick={() => { setActiveTab('evidence'); setSearchResults(null); }}>Evidence: {ev.title}</button></li>)}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {/* Tab Bar */}
            <nav aria-label="Collaboration Portal Sections" className="flex flex-wrap gap-1.5 border-b border-[var(--color-border-subtle)] pb-2">
              {TABS.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-[var(--radius-s)] type-label cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--moss-700)] text-[var(--ivory-50)]'
                        : 'bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] border border-[var(--color-border-subtle)] hover:text-[var(--color-text-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {t.label}
                  </button>
                );
              })}
            </nav>

            {/* Tab Panels */}
            {activeTab === 'overview' && (
              <div className="space-y-6">
                {metrics && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {[
                      { label: 'Organizations', value: metrics.organizationCount, tab: 'organizations' as PortalTab },
                      { label: 'Workspaces', value: metrics.workspaceCount, tab: 'workspaces' as PortalTab },
                      { label: 'Active Projects', value: metrics.activeProjectsCount, tab: 'projects' as PortalTab },
                      { label: 'My Open Tasks', value: metrics.myOpenTasksCount, tab: 'tasks' as PortalTab },
                      { label: 'Shared Evidence', value: metrics.sharedEvidenceCount, tab: 'evidence' as PortalTab },
                      { label: 'Pending Invites', value: metrics.pendingInvitationsCount, tab: 'invitations' as PortalTab },
                    ].map((card) => (
                      <button
                        key={card.label}
                        type="button"
                        onClick={() => setActiveTab(card.tab)}
                        className="text-left p-4 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] hover:border-[var(--moss-600)] cursor-pointer"
                      >
                        <div className="type-eyebrow text-[var(--color-text-muted)]">{card.label}</div>
                        <div className="type-heading-l text-[var(--color-text-primary)] mt-1 tabular-nums-lining">{card.value}</div>
                      </button>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                  <div className="lg:col-span-2 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="type-heading-m flex items-center gap-2">
                        <Sparkles className="h-4 w-4 text-[var(--bronze-700)]" aria-hidden="true" />
                        Deterministic Collaboration Intelligence
                      </h2>
                      <Badge tone="neutral" text="Rule-based · Not ML" />
                    </div>
                    {intelligenceNote && <p className="type-body-s text-[var(--color-text-muted)]">{intelligenceNote}</p>}
                    {insights.length === 0 ? (
                      <div className="p-6 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
                        <p className="type-body-s text-[var(--color-text-secondary)]">
                          No active bottlenecks, overdue dependencies, or expiring evidence grants detected across your authorized projects.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {insights.map((ins) => (
                          <div key={ins.id} className="p-4 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <span className="type-heading-s">{ins.title}</span>
                              <Badge
                                tone={ins.severity === 'CRITICAL' ? 'error' : ins.severity === 'WARNING' ? 'warning' : 'info'}
                                text={ins.severity}
                              />
                            </div>
                            <p className="type-body-s text-[var(--color-text-secondary)]">{ins.explanation}</p>
                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <span className="type-mono-s text-[var(--color-text-muted)]">Rule: {ins.ruleDescription}</span>
                              <Button variant="tertiary" onClick={() => setActiveTab((ins.destinationTab as PortalTab) || 'overview')}>
                                Open {ins.destinationTab}
                              </Button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-5">
                    <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-4 space-y-3">
                      <h2 className="type-heading-s">Upcoming Milestones</h2>
                      {milestones.filter((m) => m.status !== 'COMPLETED').slice(0, 4).length === 0 ? (
                        <p className="type-body-s text-[var(--color-text-muted)]">No open milestones scheduled.</p>
                      ) : (
                        milestones
                          .filter((m) => m.status !== 'COMPLETED')
                          .slice(0, 4)
                          .map((m) => (
                            <div key={m.id} className="space-y-1.5">
                              <div className="flex justify-between gap-2 type-body-s">
                                <span className="type-label truncate">{m.title}</span>
                                <span className="type-mono-s text-[var(--color-text-muted)]">{m.dueDate || '—'}</span>
                              </div>
                              {m.progressPercent === null ? (
                                <p className="type-mono-s text-[var(--color-text-muted)]">No linked tasks yet</p>
                              ) : (
                                <ProgressBar value={m.progressPercent} max={100} label={`${m.completedTasks}/${m.totalTasks} tasks`} />
                              )}
                            </div>
                          ))
                      )}
                    </div>

                    <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-4 space-y-2.5">
                      <h2 className="type-heading-s flex items-center gap-1.5">
                        <Database className="h-4 w-4 text-[var(--moss-700)]" aria-hidden="true" />
                        EcoSphere Module Links
                      </h2>
                      <ul className="space-y-1.5 type-body-s">
                        {ecoModules.map((mod) => (
                          <li key={mod.moduleId} className="flex items-center justify-between gap-2">
                            <span className="truncate">{mod.moduleName}</span>
                            <Badge
                              tone={mod.status === 'AVAILABLE' ? 'success' : 'neutral'}
                              text={mod.status === 'AVAILABLE' ? `${mod.recordCount}` : 'Unavailable'}
                            />
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'organizations' && (
              <CollaborationOrgsSection organizations={organizations} onRefresh={() => void loadAllData()} onToast={pushToast} />
            )}

            {activeTab === 'workspaces' && (
              <CollaborationWorkspacesSection organizations={organizations} workspaces={workspaces} onRefresh={() => void loadAllData()} onToast={pushToast} />
            )}

            {activeTab === 'projects' && (
              <CollaborationProjectsSection workspaces={workspaces} projects={projects} onRefresh={() => void loadAllData()} onToast={pushToast} />
            )}

            {activeTab === 'tasks' && (
              <CollaborationTasksTab
                projects={projects.map((p) => ({ id: p.id, name: p.name }))}
                milestones={milestones}
                tasks={tasks}
                currentUserId={user.id}
                onRefresh={() => void loadAllData()}
                onToast={pushToast}
              />
            )}

            {activeTab === 'milestones' && (
              <CollaborationMilestonesTab
                projects={projects.map((p) => ({ id: p.id, name: p.name }))}
                milestones={milestones}
                onRefresh={() => void loadAllData()}
                onToast={pushToast}
              />
            )}

            {activeTab === 'evidence' && (
              <CollaborationEvidenceTab
                projects={projects.map((p) => ({ id: p.id, name: p.name }))}
                evidence={evidence}
                onRefresh={() => void loadAllData()}
                onToast={pushToast}
              />
            )}

            {activeTab === 'invitations' && (
              <CollaborationInvitationsSection
                incoming={invitations.incoming}
                sent={invitations.sent}
                onRefresh={() => void loadAllData()}
                onToast={pushToast}
              />
            )}

            {activeTab === 'audit' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-3">
                  <h2 className="type-heading-m">Collaboration Activity Feed</h2>
                  {activity.length === 0 ? (
                    <p className="p-6 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] type-body-s text-[var(--color-text-muted)]">No activity recorded yet.</p>
                  ) : (
                    <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] divide-y divide-[var(--color-border-subtle)]">
                      {activity.map((a) => (
                        <div key={a.id} className="p-3.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="type-label">{a.summary}</span>
                            <span className="type-mono-s text-[var(--color-text-muted)] shrink-0">{new Date(a.createdAt).toLocaleString()}</span>
                          </div>
                          <div className="type-mono-s text-[var(--color-text-muted)]">{a.actorName} · {a.action}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-3">
                  <h2 className="type-heading-m flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[var(--moss-700)]" aria-hidden="true" />
                    Security Audit History
                  </h2>
                  {auditDeniedMsg ? (
                    <div className="p-6 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] type-body-s text-[var(--color-text-secondary)]">
                      {auditDeniedMsg}
                    </div>
                  ) : (
                    <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] divide-y divide-[var(--color-border-subtle)] max-h-[540px] overflow-y-auto">
                      {auditEvents.map((ev) => (
                        <div key={ev.id} className="p-3.5 space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="type-mono-s font-medium">{ev.action}</span>
                            <Badge tone={ev.outcome === 'DENY' || ev.outcome === 'FAILURE' ? 'error' : 'success'} text={ev.outcome} />
                          </div>
                          <div className="type-body-s text-[var(--color-text-secondary)]">{ev.reason || ev.resourceType}</div>
                          <div className="type-mono-s text-[var(--color-text-muted)]">{ev.actorEmail} · {new Date(ev.createdAt).toLocaleString()}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {activeTab === 'settings' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-3">
                  <h2 className="type-heading-m">Active &amp; Recent Sessions</h2>
                  {sessions.map((s) => (
                    <div key={s.id} className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="type-mono-s font-medium">{s.authMethod}</span>
                          {s.isCurrent && <Badge tone="success" text="Current" />}
                          {s.revokedAt && <Badge tone="error" text="Revoked" />}
                        </div>
                        <div className="type-mono-s text-[var(--color-text-muted)] truncate">
                          Created {new Date(s.createdAt).toLocaleString()} · Expires {new Date(s.expiresAt).toLocaleDateString()}
                        </div>
                      </div>
                      {!s.revokedAt && (
                        <Button variant="secondary" onClick={() => void handleRevokeSession(s.id)}>Revoke</Button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-3">
                  <h2 className="type-heading-m">Engine &amp; Integration Status</h2>
                  {status && (
                    <dl className="space-y-2.5 type-body-s">
                      <div className="flex justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                        <dt className="text-[var(--color-text-muted)]">PostgreSQL Mode</dt>
                        <dd className="type-mono-s">{status.postgresMode}</dd>
                      </div>
                      <div className="flex justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                        <dt className="text-[var(--color-text-muted)]">Schema Migration</dt>
                        <dd className="type-mono-s">{status.migrationVersion}</dd>
                      </div>
                      <div className="flex justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                        <dt className="text-[var(--color-text-muted)]">Local Password Hash</dt>
                        <dd className="type-mono-s">{status.passwordAlgorithm}</dd>
                      </div>
                      <div className="flex justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-2">
                        <dt className="text-[var(--color-text-muted)]">Max Upload Size</dt>
                        <dd className="type-mono-s">{Math.round(status.maxUploadBytes / (1024 * 1024))} MB</dd>
                      </div>
                      <div className="space-y-1">
                        <dt className="text-[var(--color-text-muted)]">Email Delivery</dt>
                        <dd className="type-body-s text-[var(--color-text-secondary)]">{status.emailDeliveryNote}</dd>
                      </div>
                      <div className="space-y-1">
                        <dt className="text-[var(--color-text-muted)]">Malware Scanning</dt>
                        <dd className="type-body-s text-[var(--color-text-secondary)]">{status.malwareScanningNote}</dd>
                      </div>
                      <div className="pt-1 flex items-center gap-1.5 text-[var(--moss-700)] type-body-s">
                        <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Existing EcoSphere Firebase Auth bridge remains active alongside open-source Argon2id sessions.</span>
                      </div>
                    </dl>
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
};
