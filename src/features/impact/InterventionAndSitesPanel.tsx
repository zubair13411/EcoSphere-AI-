import React, { useState } from 'react';
import { MapPin, Plus, Upload } from 'lucide-react';
import { Badge, Button, Panel, Select, useToast } from '../../components/ui';
import type {
  ImpactObservationDatasetRecord,
  ImpactSiteRecord,
  InterventionRecord,
} from '../../server/impact/impactTypes';
import { createImpactSite, createIntervention, importImpactCsvDataset } from './baciService';

interface Props {
  interventions: InterventionRecord[];
  sites: ImpactSiteRecord[];
  datasets: Array<Omit<ImpactObservationDatasetRecord, 'records'>>;
  f04Watersheds: Array<{ watershedId: string; label: string }>;
  isVerifiedCloud: boolean;
  onRefresh: () => void;
}

const SAMPLE_SYNTHETIC_CSV = `id,site_id,measured_at,value,unit,qa_status,calibration_status,uncertainty_sd
syn-1,T1,2025-01-05T06:00:00Z,28.4,mg/L,VALIDATED,VALID,0.8
syn-2,T1,2025-01-12T06:00:00Z,30.1,mg/L,VALIDATED,VALID,0.8
syn-3,T1,2025-01-19T06:00:00Z,29.5,mg/L,VALIDATED,VALID,0.8
syn-4,T1,2025-01-26T06:00:00Z,31.0,mg/L,VALIDATED,VALID,0.8
syn-5,T1,2025-03-05T06:00:00Z,17.2,mg/L,VALIDATED,VALID,0.6
syn-6,T1,2025-03-12T06:00:00Z,18.0,mg/L,VALIDATED,VALID,0.6
syn-7,T1,2025-03-19T06:00:00Z,16.8,mg/L,VALIDATED,VALID,0.6
syn-8,T1,2025-03-26T06:00:00Z,17.5,mg/L,VALIDATED,VALID,0.6
syn-9,C1,2025-01-05T06:00:00Z,27.0,mg/L,VALIDATED,VALID,0.7
syn-10,C1,2025-01-12T06:00:00Z,28.1,mg/L,VALIDATED,VALID,0.7
syn-11,C1,2025-01-19T06:00:00Z,27.6,mg/L,VALIDATED,VALID,0.7
syn-12,C1,2025-01-26T06:00:00Z,28.5,mg/L,VALIDATED,VALID,0.7
syn-13,C1,2025-03-05T06:00:00Z,26.1,mg/L,VALIDATED,VALID,0.7
syn-14,C1,2025-03-12T06:00:00Z,27.0,mg/L,VALIDATED,VALID,0.7
syn-15,C1,2025-03-19T06:00:00Z,26.4,mg/L,VALIDATED,VALID,0.7
syn-16,C1,2025-03-26T06:00:00Z,26.9,mg/L,VALIDATED,VALID,0.7`;

export const InterventionAndSitesPanel: React.FC<Props> = ({
  interventions,
  sites,
  datasets,
  f04Watersheds,
  isVerifiedCloud,
  onRefresh,
}) => {
  const { pushToast } = useToast();
  const [ivTitle, setIvTitle] = useState('');
  const [ivType, setIvType] = useState('WASTEWATER_TREATMENT');
  const [ivStatus, setIvStatus] = useState('IMPLEMENTED');
  const [ivLocation, setIvLocation] = useState('');
  const [ivWs, setIvWs] = useState('');

  const [siteCode, setSiteCode] = useState('');
  const [siteName, setSiteName] = useState('');
  const [siteRole, setSiteRole] = useState('TREATMENT');
  const [siteHydro, setSiteHydro] = useState('WITHIN_INTERVENTION_ZONE');

  const [dsName, setDsName] = useState('');
  const [dsParam, setDsParam] = useState('bod');
  const [dsUnit, setDsUnit] = useState('mg/L');
  const [dsCsv, setDsCsv] = useState('');
  const [dsSynthetic, setDsSynthetic] = useState(true);

  const handleCreateIntervention = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createIntervention({
      title: ivTitle,
      interventionType: ivType,
      status: ivStatus,
      locationLabel: ivLocation,
      f04WatershedId: ivWs || null,
    });
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to create intervention.' });
    } else {
      pushToast({ tone: 'success', message: `Created intervention "${res.data?.intervention.title}".` });
      setIvTitle('');
      onRefresh();
    }
  };

  const handleCreateSite = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await createImpactSite({
      siteCode,
      name: siteName,
      roleHint: siteRole,
      hydrologicalPosition: siteHydro,
      watershedId: ivWs || null,
    });
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to create monitoring site.' });
    } else {
      pushToast({ tone: 'success', message: `Registered site ${res.data?.site.siteCode}.` });
      setSiteCode('');
      setSiteName('');
      onRefresh();
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await importImpactCsvDataset({
      name: dsName || 'Imported CSV Dataset',
      parameterCode: dsParam,
      originalUnit: dsUnit,
      canonicalUnit: dsUnit,
      csvText: dsCsv,
      isSyntheticTestData: dsSynthetic,
    });
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'CSV import failed.' });
    } else {
      pushToast({ tone: 'success', message: `Imported ${res.data?.dataset.recordCount} rows (${dsSynthetic ? 'SYNTHETIC TEST' : 'USER CSV'}).` });
      setDsName('');
      setDsCsv('');
      onRefresh();
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Interventions */}
        <Panel title="Register Environmental Intervention">
          <form onSubmit={handleCreateIntervention} className="space-y-3">
            <input
              type="text"
              placeholder="Intervention title (e.g., Canal Decentralised Treatment Plant)"
              value={ivTitle}
              onChange={(e) => setIvTitle(e.target.value)}
              required
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Select
                label="Type"
                value={ivType}
                onChange={(e) => setIvType(e.target.value)}
                options={[
                  { value: 'WASTEWATER_TREATMENT', label: 'Wastewater Treatment' },
                  { value: 'RIPARIAN_BUFFER', label: 'Riparian Buffer' },
                  { value: 'DETENTION_BASIN', label: 'Detention Basin' },
                  { value: 'SOLID_WASTE_CLEANUP', label: 'Solid Waste Cleanup' },
                  { value: 'INDUSTRIAL_DISCHARGE_CONTROL', label: 'Industrial Discharge Control' },
                  { value: 'WETLAND_RESTORATION', label: 'Wetland Restoration' },
                  { value: 'AIR_EMISSION_CONTROL', label: 'Air Emission Control' },
                  { value: 'POLICY_REGULATION', label: 'Policy Regulation' },
                ]}
              />
              <Select
                label="Status"
                value={ivStatus}
                onChange={(e) => setIvStatus(e.target.value)}
                options={[
                  { value: 'DRAFT', label: 'Draft (Not Implemented)' },
                  { value: 'PLANNED', label: 'Planned' },
                  { value: 'IMPLEMENTED', label: 'Implemented' },
                  { value: 'MONITORING', label: 'Monitoring' },
                ]}
              />
            </div>
            <input
              type="text"
              placeholder="Location label (optional)"
              value={ivLocation}
              onChange={(e) => setIvLocation(e.target.value)}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            {f04Watersheds.length > 0 && (
              <Select
                label="Linked Watershed (optional)"
                value={ivWs}
                onChange={(e) => setIvWs(e.target.value)}
                options={[
                  { value: '', label: 'None' },
                  ...f04Watersheds.map((w) => ({ value: w.watershedId, label: w.label })),
                ]}
              />
            )}
            <Button type="submit" size="sm" leadingIcon={<Plus className="h-4 w-4" />} disabled={!isVerifiedCloud}>
              Save Intervention
            </Button>
          </form>

          <div className="mt-4 border-t border-slate-200 pt-3 space-y-2">
            <h4 className="text-xs font-semibold uppercase text-slate-500">Registered ({interventions.length})</h4>
            {interventions.length === 0 ? (
              <p className="text-xs text-slate-500">No interventions registered yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {interventions.map((iv) => (
                  <li key={iv.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span className="font-medium text-slate-800">{iv.title}</span>
                    <Badge text={iv.status} tone={iv.status === 'IMPLEMENTED' || iv.status === 'MONITORING' ? 'success' : 'info'} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

        {/* Sites */}
        <Panel title="Monitoring Sites & Hydrological Position">
          <form onSubmit={handleCreateSite} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                placeholder="Site Code (e.g., T1, C1)"
                value={siteCode}
                onChange={(e) => setSiteCode(e.target.value)}
                required
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                type="text"
                placeholder="Site Name"
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                required
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Select
                label="Group Role Hint"
                value={siteRole}
                onChange={(e) => setSiteRole(e.target.value)}
                options={[
                  { value: 'TREATMENT', label: 'Treatment' },
                  { value: 'CONTROL', label: 'Control' },
                  { value: 'REFERENCE', label: 'Reference' },
                ]}
              />
              <Select
                label="Hydrological Position"
                value={siteHydro}
                onChange={(e) => setSiteHydro(e.target.value)}
                options={[
                  { value: 'WITHIN_INTERVENTION_ZONE', label: 'Within Intervention Zone' },
                  { value: 'UPSTREAM', label: 'Upstream' },
                  { value: 'DOWNSTREAM', label: 'Downstream (spillover risk!)' },
                  { value: 'PAIRED_TRIBUTARY', label: 'Paired Tributary' },
                  { value: 'INDEPENDENT_WATERSHED', label: 'Independent Watershed' },
                ]}
              />
            </div>
            <Button type="submit" size="sm" leadingIcon={<MapPin className="h-4 w-4" />} disabled={!isVerifiedCloud}>
              Register Site
            </Button>
          </form>

          <div className="mt-4 border-t border-slate-200 pt-3 space-y-2">
            <h4 className="text-xs font-semibold uppercase text-slate-500">Registered Sites ({sites.length})</h4>
            {sites.length === 0 ? (
              <p className="text-xs text-slate-500">No monitoring sites registered yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {sites.map((s) => (
                  <li key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span><strong>{s.siteCode}</strong> — {s.name}</span>
                    <div className="flex gap-1.5">
                      <Badge text={s.roleHint} tone={s.roleHint === 'TREATMENT' ? 'info' : 'neutral'} />
                      <Badge
                        text={s.hydrologicalPosition.replace(/_/g, ' ')}
                        tone={s.hydrologicalPosition === 'DOWNSTREAM' ? 'error' : 'success'}
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
      </div>

      {/* CSV Observation Import (used alongside canonical environmental_measurements) */}
      <Panel title="Import Observation Dataset (CSV — supplements canonical records)">
        <form onSubmit={handleImportCsv} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <input
              type="text"
              placeholder="Dataset Name"
              value={dsName}
              onChange={(e) => setDsName(e.target.value)}
              required
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
            <Select
              label="Parameter"
              value={dsParam}
              onChange={(e) => setDsParam(e.target.value)}
              options={[
                { value: 'bod', label: 'BOD' },
                { value: 'cod', label: 'COD' },
                { value: 'do', label: 'Dissolved Oxygen (DO)' },
                { value: 'tss', label: 'TSS' },
                { value: 'turbidity', label: 'Turbidity' },
                { value: 'nitrate', label: 'Nitrate' },
                { value: 'ph', label: 'pH (optimal range)' },
                { value: 'pm25', label: 'PM2.5' },
              ]}
            />
            <input
              type="text"
              placeholder="Unit (e.g., mg/L, ug/L, NTU)"
              value={dsUnit}
              onChange={(e) => setDsUnit(e.target.value)}
              required
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <textarea
            rows={5}
            placeholder="CSV with headers: id,site_id,measured_at,value,unit,qa_status,calibration_status,uncertainty_sd"
            value={dsCsv}
            onChange={(e) => setDsCsv(e.target.value)}
            required
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs font-mono"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={dsSynthetic} onChange={(e) => setDsSynthetic(e.target.checked)} />
              Label dataset as <strong>SYNTHETIC TEST DATA</strong> (never cited as real field observations)
            </label>
            <div className="flex gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setDsName('Synthetic BOD Verification Fixture');
                  setDsParam('bod');
                  setDsUnit('mg/L');
                  setDsCsv(SAMPLE_SYNTHETIC_CSV);
                  setDsSynthetic(true);
                }}
              >
                Load Synthetic CSV Example
              </Button>
              <Button type="submit" size="sm" leadingIcon={<Upload className="h-4 w-4" />} disabled={!isVerifiedCloud}>
                Import CSV
              </Button>
            </div>
          </div>
        </form>

        {datasets.length > 0 && (
          <div className="mt-4 border-t border-slate-200 pt-3">
            <ul className="divide-y divide-slate-100 text-xs">
              {datasets.map((d) => (
                <li key={d.id} className="py-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span><strong>{d.name}</strong> ({d.parameterCode.toUpperCase()}, {d.recordCount} rows, {d.canonicalUnit})</span>
                  <Badge text={d.isSyntheticTestData ? 'SYNTHETIC TEST' : d.dataOriginLabel} tone={d.isSyntheticTestData ? 'warning' : 'success'} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </Panel>
    </div>
  );
};
