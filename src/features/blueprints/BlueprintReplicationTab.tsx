import React, { useState } from 'react';
import { Copy, CheckCircle2, ArrowRightLeft } from 'lucide-react';
import { Badge, Button } from '../../components/ui';
import type { ReplicationProjectRecord } from '../../server/blueprints/blueprintTypes';
import {
  createReplication,
  updateChecklistStatus,
  type BlueprintSummary,
} from './blueprintService';

interface BlueprintReplicationTabProps {
  blueprints: BlueprintSummary[];
  replications: ReplicationProjectRecord[];
  onRefresh: () => Promise<void>;
  onOpenPilot: (pilotId: string) => void;
}

export const BlueprintReplicationTab: React.FC<BlueprintReplicationTabProps> = ({
  blueprints,
  replications,
  onRefresh,
  onOpenPilot,
}) => {
  const [sourceBpId, setSourceBpId] = useState(blueprints[0]?.id || '');
  const [targetTitle, setTargetTitle] = useState('');
  const [targetSiteName, setTargetSiteName] = useState('');
  const [targetCountry, setTargetCountry] = useState('');
  const [targetRegion, setTargetRegion] = useState('');
  const [targetSiteCategory, setTargetSiteCategory] = useState('RIVER');
  const [targetLat, setTargetLat] = useState('');
  const [targetLng, setTargetLng] = useState('');
  const [targetCurrency, setTargetCurrency] = useState('USD');
  const [targetBudget, setTargetBudget] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRepId, setActiveRepId] = useState<string | null>(replications[0]?.id || null);

  const selectedSourceId = sourceBpId || blueprints[0]?.id || '';
  const activeRep = replications.find((r) => r.id === activeRepId) || replications[0] || null;

  const handleReplicate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSourceId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await createReplication(selectedSourceId, {
        targetTitle: targetTitle.trim(),
        targetSiteName: targetSiteName.trim(),
        targetCountry: targetCountry.trim(),
        targetRegion: targetRegion.trim(),
        targetSiteCategory,
        targetLatitude: targetLat ? Number(targetLat) : null,
        targetLongitude: targetLng ? Number(targetLng) : null,
        targetCurrency: targetCurrency.trim().toUpperCase() || 'USD',
        targetAvailableBudget: targetBudget ? Number(targetBudget) : null,
      });
      setTargetTitle('');
      setTargetSiteName('');
      setTargetCountry('');
      setTargetRegion('');
      setTargetLat('');
      setTargetLng('');
      setTargetBudget('');
      setActiveRepId(res.replication.id);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Replication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleChecklist = async (
    repId: string,
    itemId: string,
    nextStatus: 'PENDING' | 'IN_PROGRESS' | 'COMPLETE' | 'NOT_APPLICABLE',
  ) => {
    setError(null);
    try {
      await updateChecklistStatus(repId, itemId, nextStatus);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update checklist item.');
    }
  };

  const criteria = Array.isArray(activeRep?.comparisonJson?.criteria)
    ? (activeRep!.comparisonJson.criteria as Array<{ criterion: string; status: string; detail: string }>)
    : [];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 shadow-xs">
        <div className="mb-4 flex items-center gap-2">
          <Copy className="h-5 w-5 text-[var(--color-accent)]" />
          <h2 className="text-lg font-semibold text-[var(--color-ink)]">Replicate Blueprint to a New Location</h2>
        </div>
        <p className="mb-4 text-sm text-[var(--color-ink-muted)]">
          Replication creates an independent target-site pilot and blueprint. Source blueprints are never mutated, and location-specific baseline, infrastructure, budget, and permission checks must be verified separately.
        </p>

        {blueprints.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--color-border)] p-4 text-sm text-[var(--color-ink-muted)]">
            Generate at least one source blueprint before creating a replication deployment.
          </p>
        ) : (
          <form onSubmit={handleReplicate} className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Source Blueprint
              <select
                value={selectedSourceId}
                onChange={(e) => setSourceBpId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              >
                {blueprints.map((bp) => (
                  <option key={bp.id} value={bp.id}>
                    {bp.pilotTitle} (v{bp.currentVersion})
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Target Pilot Title *
              <input
                required
                value={targetTitle}
                onChange={(e) => setTargetTitle(e.target.value)}
                placeholder="e.g., Downstream Basin Replication"
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              />
            </label>
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Target Site Name *
              <input
                required
                value={targetSiteName}
                onChange={(e) => setTargetSiteName(e.target.value)}
                placeholder="e.g., Khulna Tidal Reach"
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              />
            </label>
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Country
              <input
                value={targetCountry}
                onChange={(e) => setTargetCountry(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              />
            </label>
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Region
              <input
                value={targetRegion}
                onChange={(e) => setTargetRegion(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              />
            </label>
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Site Category
              <select
                value={targetSiteCategory}
                onChange={(e) => setTargetSiteCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              >
                {['RIVER', 'LAKE', 'WETLAND', 'COASTAL', 'URBAN_DRAINAGE', 'AGRICULTURAL', 'URBAN', 'FOREST', 'GROUNDWATER', 'OTHER'].map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Target Latitude (optional)
              <input
                type="number"
                step="any"
                value={targetLat}
                onChange={(e) => setTargetLat(e.target.value)}
                placeholder="e.g., 22.8456"
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              />
            </label>
            <label className="text-xs font-medium text-[var(--color-ink-muted)]">
              Target Longitude (optional)
              <input
                type="number"
                step="any"
                value={targetLng}
                onChange={(e) => setTargetLng(e.target.value)}
                placeholder="e.g., 89.5403"
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Currency
                <input
                  value={targetCurrency}
                  onChange={(e) => setTargetCurrency(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Cap (optional)
                <input
                  type="number"
                  step="any"
                  value={targetBudget}
                  onChange={(e) => setTargetBudget(e.target.value)}
                  placeholder="Unknown"
                  className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]"
                />
              </label>
            </div>
            <div className="md:col-span-3 flex items-center justify-end gap-3 pt-1">
              <Button type="submit" disabled={submitting || !targetTitle.trim() || !targetSiteName.trim()}>
                {submitting ? 'Generating Replication…' : 'Create Independent Replication'}
              </Button>
            </div>
          </form>
        )}
        {error && <p className="mt-3 text-sm text-[var(--color-bad)]">{error}</p>}
      </div>

      {replications.length > 0 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="space-y-2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
            <h3 className="text-sm font-semibold text-[var(--color-ink)]">Replication Projects ({replications.length})</h3>
            {replications.map((rep) => (
              <button
                key={rep.id}
                type="button"
                onClick={() => setActiveRepId(rep.id)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  activeRep?.id === rep.id
                    ? 'border-[var(--color-accent)] bg-[var(--color-accent-soft)]'
                    : 'border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[var(--color-ink-muted)]">{rep.id}</span>
                  <Badge
                    text={rep.compatibilityVerdict.includes('COMPATIBLE') ? 'Compatible' : 'Check Data'}
                    tone={rep.compatibilityVerdict.includes('COMPATIBLE') ? 'success' : 'warning'}
                  />
                </div>
                <p className="mt-1 text-xs text-[var(--color-ink-muted)]">
                  Source v{rep.sourceBlueprintVersion} → Target {rep.targetPilotId}
                </p>
              </button>
            ))}
          </div>

          {activeRep && (
            <div className="space-y-4 lg:col-span-2">
              <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ArrowRightLeft className="h-5 w-5 text-[var(--color-accent)]" />
                    <h3 className="text-base font-semibold text-[var(--color-ink)]">
                      {activeRep.compatibilityVerdict}
                    </h3>
                  </div>
                  <Button variant="secondary" onClick={() => onOpenPilot(activeRep.targetPilotId)}>
                    Open Target Pilot Wizard
                  </Button>
                </div>

                {criteria.length > 0 && (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--color-border)] text-[var(--color-ink-muted)]">
                          <th className="py-2 pr-3">Criterion</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2">Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        {criteria.map((c, idx) => (
                          <tr key={idx} className="border-b border-[var(--color-border)]/60">
                            <td className="py-2 pr-3 font-medium text-[var(--color-ink)]">{c.criterion}</td>
                            <td className="py-2 pr-3">
                              <Badge
                                text={c.status}
                                tone={c.status === 'MATCH' || c.status === 'SIMILAR' || c.status === 'COMPARABLE' ? 'success' : c.status === 'INSUFFICIENT_DATA' ? 'warning' : 'info'}
                              />
                            </td>
                            <td className="py-2 text-[var(--color-ink-muted)]">{c.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5">
                <div className="mb-3 flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-[var(--color-accent)]" />
                  <h4 className="text-sm font-semibold text-[var(--color-ink)]">Replication Verification Checklist</h4>
                </div>
                <div className="space-y-2">
                  {activeRep.checklistItems.map((it) => (
                    <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] p-3 text-xs">
                      <div>
                        <p className="font-medium text-[var(--color-ink)]">{it.item}</p>
                        <p className="text-[var(--color-ink-muted)]">
                          {it.category} · Owner: {it.responsibleRole} · Evidence: {it.evidenceRequired}
                        </p>
                      </div>
                      <select
                        value={it.status}
                        onChange={(e) =>
                          handleToggleChecklist(
                            activeRep.id,
                            it.id,
                            e.target.value as 'PENDING' | 'IN_PROGRESS' | 'COMPLETE' | 'NOT_APPLICABLE',
                          )
                        }
                        className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] px-2 py-1 text-xs text-[var(--color-ink)]"
                      >
                        <option value="PENDING">PENDING</option>
                        <option value="IN_PROGRESS">IN_PROGRESS</option>
                        <option value="COMPLETE">COMPLETE</option>
                        <option value="NOT_APPLICABLE">NOT_APPLICABLE</option>
                      </select>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
