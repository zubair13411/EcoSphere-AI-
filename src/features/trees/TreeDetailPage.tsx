import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Trees,
  ArrowLeft,
  MapPin,
  Activity,
  Wrench,
  Plus,
  Tag,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { useToast } from '../../components/ui';
import { AppShell } from '../../components/layout';
import { Alert, Button, Badge } from '../../components/ui';
import type { RouteMeta } from '../../app/routeCatalog';
import type {
  TreeRecordServer,
  TreeObservationRecord,
  TreeMaintenanceRecord,
  TreeCondition,
  MaintenanceActivity,
} from '../../server/trees/treeTypes';
import { fetchTreeDetail, addTreeObservation, addTreeMaintenance } from './treesService';

export const TreeDetailPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { treeId } = useParams<{ treeId: string }>();
  const navigate = useNavigate();
  const { firebaseUid, isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);

  const [data, setData] = useState<{
    tree: TreeRecordServer;
    observations: TreeObservationRecord[];
    maintenance: TreeMaintenanceRecord[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  // Modals
  const [showObsModal, setShowObsModal] = useState(false);
  const [obsDate, setObsDate] = useState(new Date().toISOString().split('T')[0]);
  const [obsCondition, setObsCondition] = useState<TreeCondition>('Healthy-looking');
  const [obsHeight, setObsHeight] = useState<string>('');
  const [obsDiameter, setObsDiameter] = useState<string>('');
  const [obsNotes, setObsNotes] = useState('');
  const [submittingObs, setSubmittingObs] = useState(false);

  const [showMaintModal, setShowMaintModal] = useState(false);
  const [maintDate, setMaintDate] = useState(new Date().toISOString().split('T')[0]);
  const [maintActivity, setMaintActivity] = useState<MaintenanceActivity>('watering');
  const [maintNotes, setMaintNotes] = useState('');
  const [submittingMaint, setSubmittingMaint] = useState(false);

  const loadTree = async () => {
    if (!treeId || !isVerifiedCloud) {
      setData(null);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const res = await fetchTreeDetail(treeId);
      setData(res);
    } catch (err: any) {
      pushToast({ tone: 'error', message: err.message || 'Failed to load tree record detail' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTree();
  }, [treeId, isVerifiedCloud]);

  const handleAddObservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!treeId) return;
    try {
      setSubmittingObs(true);
      await addTreeObservation(treeId, {
        observationDate: obsDate,
        condition: obsCondition,
        heightM: obsHeight ? Number(obsHeight) : undefined,
        stemDiameterCm: obsDiameter ? Number(obsDiameter) : undefined,
        notes: obsNotes,
      });
      pushToast({ tone: 'success', message: 'Health observation added successfully' });
      setShowObsModal(false);
      setObsNotes('');
      setObsHeight('');
      setObsDiameter('');
      loadTree();
    } catch (err: any) {
      pushToast({ tone: 'error', message: err.message || 'Failed to add observation' });
    } finally {
      setSubmittingObs(false);
    }
  };

  const handleAddMaintenance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!treeId) return;
    try {
      setSubmittingMaint(true);
      await addTreeMaintenance(treeId, {
        maintenanceDate: maintDate,
        activity: maintActivity,
        notes: maintNotes,
      });
      pushToast({ tone: 'success', message: 'Maintenance record added successfully' });
      setShowMaintModal(false);
      setMaintNotes('');
      loadTree();
    } catch (err: any) {
      pushToast({ tone: 'error', message: err.message || 'Failed to add maintenance' });
    } finally {
      setSubmittingMaint(false);
    }
  };

  const getConditionBadge = (cond: TreeCondition) => {
    switch (cond) {
      case 'Healthy-looking':
        return <Badge tone="success" text="Healthy" />;
      case 'Stressed':
        return <Badge tone="warning" text="Stressed" />;
      case 'Damaged':
        return <Badge tone="warning" text="Damaged" />;
      case 'Dead':
        return <Badge tone="error" text="Dead" />;
      case 'Not found':
        return <Badge tone="error" text="Not found" />;
      default:
        return <Badge tone="neutral" text={cond} />;
    }
  };

  if (loading) {
    return (
      <AppShell routeMeta={routeMeta}>
        <div className="p-12 text-center text-[var(--color-muted)]">Loading tree record detail...</div>
      </AppShell>
    );
  }

  if (!isVerifiedCloud) {
    return (
      <AppShell routeMeta={routeMeta}>
        <div className="space-y-4">
          <Button variant="secondary" onClick={() => navigate('/app/trees')} className="flex items-center gap-2">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Registry</span>
          </Button>
          <Alert
            tone="info"
            title="Verified cloud session required"
            message="Sign in with a verified Firebase account to inspect individual tree records, health observations, and maintenance logs."
            action={{ label: 'Sign in', onClick: () => navigate(`/sign-in?returnTo=/app/trees/${treeId || ''}`) }}
          />
        </div>
      </AppShell>
    );
  }

  if (!data) {
    return (
      <AppShell routeMeta={routeMeta}>
        <div className="p-12 text-center text-[var(--color-muted)]">Tree record not found.</div>
      </AppShell>
    );
  }

  const { tree, observations, maintenance } = data;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {/* Navigation & Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <Button variant="secondary" onClick={() => navigate('/app/trees')} className="flex items-center gap-2">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Registry</span>
          </Button>

          <div className="flex items-center gap-3">
            <Button
              variant="secondary"
              onClick={() => setShowMaintModal(true)}
              className="flex items-center gap-2"
            >
              <Wrench className="w-4 h-4" />
              <span>Log Maintenance</span>
            </Button>
            <Button
              variant="primary"
              onClick={() => setShowObsModal(true)}
              className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Plus className="w-4 h-4" />
              <span>Add Observation</span>
            </Button>
          </div>
        </div>

        {/* Tree Profile Hero */}
        <div className="p-6 md:p-8 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl shadow-sm space-y-6">
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <span className="text-sm font-mono font-bold px-2.5 py-1 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 rounded-md">
                  {tree.systemId}
                </span>
                {getConditionBadge(tree.condition)}
                <span className="text-xs text-[var(--color-muted)] px-2 py-0.5 bg-[var(--color-bg-sunken)] rounded">
                  {tree.provenance}
                </span>
              </div>
              <h2 className="text-2xl md:text-3xl font-bold text-[var(--color-text)]">{tree.commonName}</h2>
              <p className="text-sm italic text-[var(--color-muted)] mt-0.5">{tree.scientificName}</p>
            </div>

            <div className="text-right flex flex-col gap-1 text-xs text-[var(--color-muted)]">
              {tree.physicalTag && (
                <div className="flex items-center justify-end gap-1.5 font-mono">
                  <Tag className="w-3.5 h-3.5" /> Tag: {tree.physicalTag}
                </div>
              )}
              <div className="flex items-center justify-end gap-1.5 font-mono">
                <MapPin className="w-3.5 h-3.5" /> {tree.latitude.toFixed(4)}, {tree.longitude.toFixed(4)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-[var(--color-border)] text-sm">
            <div>
              <span className="text-xs text-[var(--color-muted)] uppercase block">Planting Date</span>
              <span className="font-semibold text-[var(--color-text)] mt-0.5 block">{tree.plantingDate}</span>
            </div>
            <div>
              <span className="text-xs text-[var(--color-muted)] uppercase block">Planter / Campaign</span>
              <span className="font-semibold text-[var(--color-text)] mt-0.5 block">
                {tree.planterDisplay} {tree.plantingCampaign ? `(${tree.plantingCampaign})` : ''}
              </span>
            </div>
            <div>
              <span className="text-xs text-[var(--color-muted)] uppercase block">Confidence</span>
              <span className="font-semibold text-[var(--color-text)] mt-0.5 block">{tree.identificationConfidence}</span>
            </div>
          </div>

          {tree.siteNote && (
            <div className="bg-[var(--color-bg-sunken)] p-4 rounded-lg text-sm text-[var(--color-text)]">
              <span className="font-semibold text-xs text-[var(--color-muted)] uppercase block mb-1">Site Landmark Note</span>
              {tree.siteNote}
            </div>
          )}
        </div>

        {/* Observations & Growth Timeline */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-6 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[var(--color-text)] flex items-center gap-2">
                <Activity className="w-5 h-5 text-emerald-600" />
                <span>Health Observations ({observations.length})</span>
              </h2>
            </div>

            {observations.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)] py-6 text-center">No observations recorded yet.</p>
            ) : (
              <div className="space-y-4">
                {observations.map((obs) => (
                  <div key={obs.id} className="p-4 bg-[var(--color-bg-sunken)] rounded-lg border border-[var(--color-border)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-[var(--color-muted)]">{obs.observationDate}</span>
                      {getConditionBadge(obs.condition)}
                    </div>
                    <div className="text-sm text-[var(--color-text)]">{obs.notes}</div>
                    {(obs.heightM !== null || obs.stemDiameterCm !== null) && (
                      <div className="flex gap-4 text-xs font-mono text-[var(--color-muted)] pt-1 border-t border-[var(--color-border)]">
                        {obs.heightM !== null && <span>Height: {obs.heightM}m</span>}
                        {obs.stemDiameterCm !== null && <span>Stem Dia: {obs.stemDiameterCm}cm</span>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Maintenance Log */}
          <div className="p-6 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-xl shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[var(--color-text)] flex items-center gap-2">
                <Wrench className="w-5 h-5 text-blue-600" />
                <span>Maintenance Log ({maintenance.length})</span>
              </h2>
            </div>

            {maintenance.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)] py-6 text-center">No maintenance activities recorded yet.</p>
            ) : (
              <div className="space-y-4">
                {maintenance.map((m) => (
                  <div key={m.id} className="p-4 bg-[var(--color-bg-sunken)] rounded-lg border border-[var(--color-border)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono text-[var(--color-muted)]">{m.maintenanceDate}</span>
                      <Badge tone="info" text={m.activity} />
                    </div>
                    <div className="text-sm text-[var(--color-text)]">{m.notes}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Observation Modal */}
        {showObsModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="max-w-md w-full p-6 rounded-xl border border-[var(--color-border)] shadow-xl space-y-4 bg-[var(--color-surface)]">
              <h3 className="text-lg font-bold text-[var(--color-text)]">Add Tree Health Observation</h3>
              <form onSubmit={handleAddObservation} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={obsDate}
                    onChange={(e) => setObsDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Condition</label>
                  <select
                    value={obsCondition}
                    onChange={(e) => setObsCondition(e.target.value as TreeCondition)}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                  >
                    <option value="Healthy-looking">Healthy-looking</option>
                    <option value="Stressed">Stressed</option>
                    <option value="Damaged">Damaged</option>
                    <option value="Dead">Dead</option>
                    <option value="Not found">Not found</option>
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Height (m)</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="e.g. 3.2"
                      value={obsHeight}
                      onChange={(e) => setObsHeight(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Stem Dia (cm)</label>
                    <input
                      type="number"
                      step="0.1"
                      placeholder="e.g. 12.5"
                      value={obsDiameter}
                      onChange={(e) => setObsDiameter(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Observation Notes</label>
                  <textarea
                    rows={3}
                    required
                    placeholder="Describe canopy fullness, pest presence, or damage..."
                    value={obsNotes}
                    onChange={(e) => setObsNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="secondary" onClick={() => setShowObsModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" disabled={submittingObs} className="bg-emerald-600 text-white">
                    {submittingObs ? 'Saving...' : 'Save Observation'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Maintenance Modal */}
        {showMaintModal && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="max-w-md w-full p-6 rounded-xl border border-[var(--color-border)] shadow-xl space-y-4 bg-[var(--color-surface)]">
              <h3 className="text-lg font-bold text-[var(--color-text)]">Log Tree Maintenance</h3>
              <form onSubmit={handleAddMaintenance} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={maintDate}
                    onChange={(e) => setMaintDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Activity</label>
                  <select
                    value={maintActivity}
                    onChange={(e) => setMaintActivity(e.target.value as MaintenanceActivity)}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                  >
                    <option value="watering">Watering</option>
                    <option value="mulching">Mulching</option>
                    <option value="protection">Protection / Guard</option>
                    <option value="pruning">Pruning</option>
                    <option value="other">Other Care</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">Maintenance Notes</label>
                  <textarea
                    rows={3}
                    required
                    placeholder="Describe volume of water, mulch type, or pruning work..."
                    value={maintNotes}
                    onChange={(e) => setMaintNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="secondary" onClick={() => setShowMaintModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" variant="primary" disabled={submittingMaint} className="bg-blue-600 text-white">
                    {submittingMaint ? 'Saving...' : 'Save Maintenance'}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
};
