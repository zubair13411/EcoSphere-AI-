import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trees, AlertTriangle, ArrowLeft } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { Alert, useToast, Button } from '../../components/ui';
import { AppShell } from '../../components/layout';
import type { RouteMeta } from '../../app/routeCatalog';
import type { TreeCondition, IdentificationConfidence, TreeProvenance, TreeRecordServer } from '../../server/trees/treeTypes';
import { registerTree } from './treesService';

export const TreeRegisterPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const navigate = useNavigate();
  const { profile, firebaseUid, isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);

  const [commonName, setCommonName] = useState('');
  const [scientificName, setScientificName] = useState('');
  const [confidence, setConfidence] = useState<IdentificationConfidence>('Probable');
  const [physicalTag, setPhysicalTag] = useState('');
  const [plantingDate, setPlantingDate] = useState(new Date().toISOString().split('T')[0]);
  const [plantingCampaign, setPlantingCampaign] = useState('');
  const [planterDisplay, setPlanterDisplay] = useState(profile?.displayName || profile?.email || 'Community Member');
  const [latitude, setLatitude] = useState<number>(12.9716);
  const [longitude, setLongitude] = useState<number>(77.5946);
  const [siteNote, setSiteNote] = useState('');
  const [condition, setCondition] = useState<TreeCondition>('Healthy-looking');
  const [provenance, setProvenance] = useState<TreeProvenance>('COMMUNITY-REPORTED');
  const [photoUrl, setPhotoUrl] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [duplicateWarning, setDuplicateWarning] = useState<{ nearbyTrees: TreeRecordServer[] } | null>(null);

  const handleSubmit = async (e: React.FormEvent, allowOverride = false) => {
    e.preventDefault();
    if (!commonName.trim() || latitude === undefined || longitude === undefined || !plantingDate.trim()) {
      pushToast({ tone: 'error', message: 'Please fill in required fields: Common Name, Planting Date, and Location.' });
      return;
    }

    try {
      setSubmitting(true);
      const res = await registerTree({
        commonName: commonName.trim(),
        scientificName: scientificName.trim() || 'Unidentified',
        identificationConfidence: confidence,
        physicalTag: physicalTag.trim() || undefined,
        plantingDate: plantingDate.trim(),
        plantingCampaign: plantingCampaign.trim() || undefined,
        planterDisplay: planterDisplay.trim() || 'Community Member',
        latitude: Number(latitude),
        longitude: Number(longitude),
        siteNote: siteNote.trim(),
        condition,
        provenance,
        photoUrl: photoUrl.trim() || undefined,
        allowDuplicateOverride: allowOverride,
      });

      if (res.duplicateError) {
        setDuplicateWarning({ nearbyTrees: res.nearbyTrees || [] });
        setSubmitting(false);
        return;
      }

      if (res.tree) {
        pushToast({ tone: 'success', message: `Tree registered successfully as ${res.tree.systemId}` });
        navigate(`/app/trees/${res.tree.id}`);
      }
    } catch (err: any) {
      pushToast({ tone: 'error', message: err.message || 'Failed to register tree' });
      setSubmitting(false);
    }
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="max-w-3xl mx-auto space-y-6 pb-12">
        <div className="flex items-center justify-between">
          <Button variant="secondary" onClick={() => navigate('/app/trees')} className="flex items-center gap-2">
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Registry</span>
          </Button>
          <div className="flex items-center gap-2 text-xs font-semibold text-[var(--color-muted)]">
            <Trees className="w-4 h-4 text-emerald-600" />
            <span>Tree Registration</span>
          </div>
        </div>

        {!isVerifiedCloud && (
          <Alert
            tone="info"
            title="Verified cloud sign-in required to save tree records"
            message="Submitting a new tree persists directly to the EcoSphere cloud registry. Sign in with a verified Firebase account before submitting."
            action={{ label: 'Sign in', onClick: () => navigate('/sign-in?returnTo=/app/trees/new') }}
          />
        )}

        <div className="bg-[var(--color-surface)] p-6 md:p-8 border border-[var(--color-border)] rounded-xl shadow-sm space-y-6">
          <div>
            <h2 className="text-xl font-bold text-[var(--color-text)]">Register a Tree</h2>
            <p className="text-sm text-[var(--color-muted)] mt-1">
              Record a newly planted sapling or an existing urban canopy tree with location and verification confidence.
            </p>
          </div>

          {duplicateWarning && (
            <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 p-4 rounded-xl space-y-3">
              <div className="flex items-center gap-2 text-amber-800 dark:text-amber-200 font-semibold">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <span>Potential Duplicate Warning</span>
              </div>
              <p className="text-sm text-amber-700 dark:text-amber-300">
                Another registered tree exists within 15 meters of these coordinates ({duplicateWarning.nearbyTrees[0]?.systemId} - {duplicateWarning.nearbyTrees[0]?.commonName}). Please confirm this is a distinct tree or proceed with override.
              </p>
              <div className="flex items-center gap-3 pt-2">
                <Button
                  variant="primary"
                  className="bg-amber-600 hover:bg-amber-700 text-white"
                  onClick={(e) => handleSubmit(e, true)}
                >
                  Proceed Anyway (Distinct Tree)
                </Button>
                <Button variant="secondary" onClick={() => setDuplicateWarning(null)}>
                  Cancel & Review Coordinates
                </Button>
              </div>
            </div>
          )}

          <form onSubmit={(e) => handleSubmit(e, false)} className="space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Common Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Mango, Neem, Silver Oak"
                  value={commonName}
                  onChange={(e) => setCommonName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Scientific Name
                </label>
                <input
                  type="text"
                  placeholder="e.g. Mangifera indica (optional)"
                  value={scientificName}
                  onChange={(e) => setScientificName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Identification Confidence
                </label>
                <select
                  value={confidence}
                  onChange={(e) => setConfidence(e.target.value as IdentificationConfidence)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="Certain">Certain</option>
                  <option value="Probable">Probable</option>
                  <option value="Unknown">Unknown</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Physical Tag (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. TAG-9021"
                  value={physicalTag}
                  onChange={(e) => setPhysicalTag(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Planting Date *
                </label>
                <input
                  type="date"
                  required
                  value={plantingDate}
                  onChange={(e) => setPlantingDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Planting Campaign
                </label>
                <input
                  type="text"
                  placeholder="e.g. Urban Canopy Drive 2026"
                  value={plantingCampaign}
                  onChange={(e) => setPlantingCampaign(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Planter Display Name
                </label>
                <input
                  type="text"
                  value={planterDisplay}
                  onChange={(e) => setPlanterDisplay(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Latitude *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={latitude}
                  onChange={(e) => setLatitude(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Longitude *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={longitude}
                  onChange={(e) => setLongitude(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Initial Condition
                </label>
                <select
                  value={condition}
                  onChange={(e) => setCondition(e.target.value as TreeCondition)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="Healthy-looking">Healthy-looking</option>
                  <option value="Stressed">Stressed</option>
                  <option value="Damaged">Damaged</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                  Provenance
                </label>
                <select
                  value={provenance}
                  onChange={(e) => setProvenance(e.target.value as TreeProvenance)}
                  className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="COMMUNITY-REPORTED">Community-Reported</option>
                  <option value="MEASURED">Measured (Researcher)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-[var(--color-muted)] mb-1">
                Site Note & Landmark Description
              </label>
              <textarea
                rows={3}
                placeholder="e.g. Planted near the North park gate beside bench #4."
                value={siteNote}
                onChange={(e) => setSiteNote(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[var(--color-bg-sunken)] border border-[var(--color-border)] rounded-lg focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex justify-end gap-3 pt-4 border-t border-[var(--color-border)]">
              <Button type="button" variant="secondary" onClick={() => navigate('/app/trees')}>
                Cancel
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={submitting}
                className="bg-emerald-600 hover:bg-emerald-700 text-white px-6"
              >
                {submitting ? 'Saving Tree...' : 'Save Tree Record'}
              </Button>
            </div>
          </form>
        </div>
      </div>
    </AppShell>
  );
};
