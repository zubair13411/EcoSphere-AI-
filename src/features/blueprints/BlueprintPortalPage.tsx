import React, { useCallback, useEffect, useState } from 'react';
import {
  Copy,
  Download,
  FileText,
  FolderPlus,
  Layers,
  LayoutDashboard,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { Alert, Badge, Button } from '../../components/ui';
import type {
  DocumentExportRecord,
  PilotProjectRecord,
  PythonEngineHealth,
  ReplicationProjectRecord,
} from '../../server/blueprints/blueprintTypes';
import { BlueprintReplicationTab } from './BlueprintReplicationTab';
import {
  createPilot,
  downloadExportFile,
  fetchBlueprintHealth,
  fetchBlueprintOverview,
  fetchBlueprints,
  fetchExports,
  fetchPilots,
  fetchReplications,
  type BlueprintOverviewResponse,
  type BlueprintSummary,
} from './blueprintService';
import { BlueprintWizard } from './BlueprintWizard';

type TabKey = 'overview' | 'pilots' | 'wizard' | 'library' | 'replication' | 'exports';

export const BlueprintPortalPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { firebaseUid, isDemoMode, emailVerified } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);

  const [tab, setTab] = useState<TabKey>('overview');
  const [engineHealth, setEngineHealth] = useState<PythonEngineHealth | null>(null);
  const [overview, setOverview] = useState<BlueprintOverviewResponse | null>(null);
  const [pilots, setPilots] = useState<PilotProjectRecord[]>([]);
  const [blueprints, setBlueprints] = useState<BlueprintSummary[]>([]);
  const [replications, setReplications] = useState<ReplicationProjectRecord[]>([]);
  const [exportsList, setExportsList] = useState<DocumentExportRecord[]>([]);
  const [activePilotId, setActivePilotId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create pilot quick form
  const [newTitle, setNewTitle] = useState('');
  const [newDomain, setNewDomain] = useState('Water');
  const [newOrg, setNewOrg] = useState('');
  const [newDuration, setNewDuration] = useState('6');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (!isVerifiedCloud) {
        const health = await fetchBlueprintHealth();
        setEngineHealth(health);
        setOverview(null);
        setPilots([]);
        setBlueprints([]);
        setReplications([]);
        setExportsList([]);
        return;
      }
      const [ov, pList, bpList, repList, expList] = await Promise.all([
        fetchBlueprintOverview(),
        fetchPilots(),
        fetchBlueprints(),
        fetchReplications(),
        fetchExports(),
      ]);
      setOverview(ov);
      setEngineHealth(ov.engine);
      setPilots(pList);
      setBlueprints(bpList);
      setReplications(repList);
      setExportsList(expList);
      setActivePilotId((prev) => prev || pList[0]?.id || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load deployment blueprint workspace.');
    } finally {
      setLoading(false);
    }
  }, [isVerifiedCloud]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreatePilot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const created = await createPilot({
        title: newTitle.trim(),
        environmentalDomain: newDomain,
        organization: newOrg.trim(),
        description: newDesc.trim(),
        monitoringDurationMonths: Number(newDuration) || 6,
      });
      setNewTitle('');
      setNewOrg('');
      setNewDesc('');
      setActivePilotId(created.id);
      await loadAll();
      setTab('wizard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create pilot project.');
    } finally {
      setCreating(false);
    }
  };

  const openPilotWizard = (pilotId: string) => {
    setActivePilotId(pilotId);
    setTab('wizard');
  };

  const tabs: Array<{ id: TabKey; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'pilots', label: 'Pilots', icon: <FolderPlus className="h-4 w-4" /> },
    { id: 'wizard', label: '10-Stage Wizard', icon: <Sparkles className="h-4 w-4" /> },
    { id: 'library', label: 'Blueprint Library', icon: <Layers className="h-4 w-4" /> },
    { id: 'replication', label: 'Replication', icon: <Copy className="h-4 w-4" /> },
    { id: 'exports', label: 'Exports', icon: <FileText className="h-4 w-4" /> },
  ];

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-[var(--color-accent)]">
              Planning &amp; Replication Engine
            </p>
            <h2 className="mt-1 text-2xl font-semibold text-[var(--color-ink)]">
              Deployment Blueprint Generator
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-[var(--color-ink-muted)]">
              Generate localized environmental pilot blueprints, monitoring protocols, infrastructure gap plans, and multi-currency budgets using GeoPandas, Jinja2, and ReportLab — with independent cross-site replication.
            </p>
          </div>
          <Button variant="secondary" onClick={() => void loadAll()} disabled={loading}>
            <RefreshCw className="mr-1.5 h-4 w-4" /> Refresh
          </Button>
        </div>

        {/* Navigation tabs */}
        <div className="flex flex-wrap gap-2 border-b border-[var(--color-border-subtle)] pb-3">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                tab === t.id
                  ? 'bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)]'
                  : 'text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-sunken)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              {t.icon}
              {t.label}
            </button>
          ))}
        </div>

        {error && (
          <div className="rounded-xl border border-[var(--color-error)]/40 bg-[var(--color-bg-error)] px-4 py-3 text-sm text-[var(--color-text-primary)]">
            {error}
          </div>
        )}

        {!isVerifiedCloud && (
          <div className="space-y-4">
            <Alert
              tone="info"
              title="Verified cloud session required for pilot blueprint creation"
              message="Sign in with a verified Firebase account to create pilot projects, run the 10-stage GIS & budget wizard, export PDF/Markdown blueprints, and manage cross-site replications."
            />
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-[var(--color-text-accent)]" />
                  <h2 className="text-base font-semibold text-[var(--color-text-primary)]">Open-Source Python Engine</h2>
                  <Badge
                    text={engineHealth ? (engineHealth.ok ? 'READY' : 'STANDBY') : 'CHECKING'}
                    tone={engineHealth?.ok ? 'success' : 'neutral'}
                  />
                </div>
                {engineHealth?.ok ? (
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    Python {engineHealth.pythonVersion} · {engineHealth.pdfEngine} · {Object.entries(engineHealth.libraries || {}).map(([k, v]) => `${k} ${v}`).join(' · ')}
                  </p>
                ) : (
                  <p className="text-xs text-[var(--color-text-secondary)]">Initializing Python GIS &amp; PDF engine...</p>
                )}
              </div>
              <Link
                to="/sign-in?returnTo=%2Fapp%2Fdeployment-blueprints"
                className="inline-flex items-center rounded-lg bg-[var(--color-action-primary)] px-4 py-2 text-sm font-medium text-[var(--color-action-primary-text)] hover:bg-[var(--color-action-primary-hover)]"
              >
                Sign in to Cloud Account
              </Link>
            </div>
          </div>
        )}

        {tab === 'overview' && overview && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
              {[
                { label: 'Pilot Projects', value: overview.counts.pilots },
                { label: 'Blueprints', value: overview.counts.blueprints },
                { label: 'Approved (Planning)', value: overview.counts.approvedForPlanning },
                { label: 'Replications', value: overview.counts.replications },
                { label: 'Exports (MD/PDF)', value: overview.counts.exports },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                  <p className="text-xs text-[var(--color-ink-muted)]">{stat.label}</p>
                  <p className="mt-1 text-2xl font-semibold text-[var(--color-ink)]">{stat.value}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-[var(--color-accent)]" />
                    <h2 className="text-base font-semibold text-[var(--color-ink)]">Open-Source Python Engine</h2>
                  </div>
                  <Badge text={overview.engine.ok ? 'READY' : 'STANDBY'} tone={overview.engine.ok ? 'success' : 'neutral'} />
                </div>
                {overview.engine.ok ? (
                  <div className="grid grid-cols-2 gap-2 text-xs text-[var(--color-ink-muted)]">
                    <p>Python: <strong className="text-[var(--color-ink)]">{overview.engine.pythonVersion}</strong></p>
                    <p>PDF Engine: <strong className="text-[var(--color-ink)]">{overview.engine.pdfEngine}</strong></p>
                    <p>Template: <strong className="text-[var(--color-ink)]">{overview.engine.templateVersion}</strong></p>
                    <p>Generator: <strong className="text-[var(--color-ink)]">{overview.engine.generatorVersion}</strong></p>
                    <p className="col-span-2">
                      Libraries: {Object.entries(overview.engine.libraries || {}).map(([k, v]) => `${k} ${v}`).join(' · ')}
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--color-ink-muted)]">Engine standby.</p>
                )}
              </div>

              <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
                <h2 className="text-base font-semibold text-[var(--color-ink)]">EcoSphere Data Bridge (Read-Only)</h2>
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 text-xs">
                  {overview.integration.modules.map((m) => (
                    <div key={m.moduleId} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-2.5 py-1.5">
                      <span className="truncate text-[var(--color-ink)]">{m.label}</span>
                      <Badge text={m.available ? `${m.accessibleCount}` : 'N/A'} tone={m.available ? 'success' : 'warning'} />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'pilots' && (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
            <form onSubmit={handleCreatePilot} className="space-y-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
              <h2 className="text-base font-semibold text-[var(--color-ink)]">New Pilot Project</h2>
              <input
                required
                placeholder="Pilot Title *"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm"
              />
              <select value={newDomain} onChange={(e) => setNewDomain(e.target.value)} className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm">
                <option value="Water">Water</option>
                <option value="Air">Air</option>
                <option value="Soil">Soil</option>
                <option value="Wetland">Wetland</option>
                <option value="Urban">Urban</option>
                <option value="Biodiversity">Biodiversity</option>
              </select>
              <input
                placeholder="Organization / Institution"
                value={newOrg}
                onChange={(e) => setNewOrg(e.target.value)}
                className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm"
              />
              <input
                type="number"
                min="1"
                max="120"
                placeholder="Duration (months)"
                value={newDuration}
                onChange={(e) => setNewDuration(e.target.value)}
                className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm"
              />
              <textarea
                rows={3}
                placeholder="Pilot objectives & context"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm"
              />
              <Button type="submit" disabled={creating || !newTitle.trim()} className="w-full">
                {creating ? 'Creating…' : 'Create Pilot & Open Wizard'}
              </Button>
            </form>

            <div className="space-y-2 lg:col-span-2">
              {pilots.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--color-border)] p-8 text-center text-sm text-[var(--color-ink-muted)]">
                  No pilot projects yet. Create your first pilot to start the 10-stage blueprint wizard.
                </div>
              ) : (
                pilots.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                    <div>
                      <p className="font-semibold text-[var(--color-ink)]">{p.title}</p>
                      <p className="text-xs text-[var(--color-ink-muted)]">
                        {p.environmentalDomain} · {p.monitoringDurationMonths} mo · {p.organization || 'No org'} {p.sourcePilotId ? `· Replicated from ${p.sourcePilotId}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge text={p.status} tone={p.status === 'BLUEPRINT_GENERATED' ? 'success' : 'info'} />
                      <Button variant="secondary" onClick={() => openPilotWizard(p.id)}>
                        Open Wizard
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {tab === 'wizard' && (
          activePilotId ? (
            <BlueprintWizard
              pilotId={activePilotId}
              onGoToReplication={() => setTab('replication')}
              onBundleChange={loadAll}
            />
          ) : (
            <div className="rounded-2xl border border-dashed border-[var(--color-border)] p-8 text-center text-sm text-[var(--color-ink-muted)]">
              Select or create a pilot project in the Pilots tab first.
            </div>
          )
        )}

        {tab === 'library' && (
          <div className="space-y-3">
            {blueprints.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--color-border)] p-8 text-center text-sm text-[var(--color-ink-muted)]">
                No generated blueprints yet.
              </div>
            ) : (
              blueprints.map((bp) => (
                <div key={bp.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
                  <div>
                    <p className="font-semibold text-[var(--color-ink)]">{bp.pilotTitle}</p>
                    <p className="text-xs text-[var(--color-ink-muted)]">
                      Version v{bp.currentVersion} · {bp.environmentalDomain} · Updated {new Date(bp.updatedAt).toLocaleDateString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge text={bp.status} tone={bp.status === 'APPROVED_FOR_PLANNING' ? 'success' : 'info'} />
                    <Button variant="secondary" onClick={() => openPilotWizard(bp.pilotId)}>
                      Review / Export
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {tab === 'replication' && (
          <BlueprintReplicationTab
            blueprints={blueprints}
            replications={replications}
            onRefresh={loadAll}
            onOpenPilot={openPilotWizard}
          />
        )}

        {tab === 'exports' && (
          <div className="space-y-2">
            {exportsList.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--color-border)] p-8 text-center text-sm text-[var(--color-ink-muted)]">
                No Markdown or PDF exports generated yet.
              </div>
            ) : (
              exportsList.map((exp) => (
                <div key={exp.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-xs">
                  <div>
                    <p className="font-semibold text-[var(--color-ink)]">{exp.fileName}</p>
                    <p className="font-mono text-[var(--color-ink-muted)]">
                      {exp.exportType} · v{exp.version} · {(exp.sizeBytes / 1024).toFixed(1)} KB · SHA-256 {exp.sha256.slice(0, 16)}…
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => downloadExportFile(exp)}>
                    <Download className="mr-1 h-3.5 w-3.5" /> Download
                  </Button>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
};
