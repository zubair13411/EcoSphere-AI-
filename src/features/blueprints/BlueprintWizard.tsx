import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileText,
  MapPin,
  Plus,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { Badge, Button, ProgressBar } from '../../components/ui';
import { BlueprintSiteMap } from './BlueprintSiteMap';
import {
  addBudgetItem,
  addInfrastructureItem,
  addMonitoringLocation,
  addMonitoringRequirement,
  addPilotObservation,
  createBlueprintPdfExport,
  deleteBudgetItem,
  deleteInfrastructureItem,
  deleteMonitoringLocation,
  deleteMonitoringRequirement,
  deletePilotObservation,
  downloadExportFile,
  fetchEcoSphereSources,
  fetchPilotBundle,
  generateBlueprint,
  linkEcoSphereSource,
  saveBudgetProfile,
  savePilotSite,
  updateBlueprintStatus,
  type EcoSphereSourceRecord,
  type PilotBundleResponse,
} from './blueprintService';

const STAGES = [
  '1. Pilot',
  '2. Site & GIS',
  '3. Baseline',
  '4. Monitoring',
  '5. Infrastructure',
  '6. Budget',
  '7. Readiness',
  '8. Generate',
  '9. Review',
  '10. Export',
];

interface BlueprintWizardProps {
  pilotId: string;
  onGoToReplication: () => void;
  onBundleChange: () => Promise<void>;
}

export const BlueprintWizard: React.FC<BlueprintWizardProps> = ({
  pilotId,
  onGoToReplication,
  onBundleChange,
}) => {
  const [stage, setStage] = useState(1);
  const [bundle, setBundle] = useState<PilotBundleResponse | null>(null);
  const [sources, setSources] = useState<EcoSphereSourceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Stage 2: Site & GIS state
  const [siteName, setSiteName] = useState('');
  const [country, setCountry] = useState('');
  const [region, setRegion] = useState('');
  const [siteCategory, setSiteCategory] = useState('RIVER');
  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [sourceCrs, setSourceCrs] = useState('EPSG:4326');
  const [geoJsonText, setGeoJsonText] = useState('');
  const [gisFile, setGisFile] = useState<{ name: string; base64: string } | null>(null);

  // Stage 3: Observation state
  const [obsParam, setObsParam] = useState('');
  const [obsValue, setObsValue] = useState('');
  const [obsUnit, setObsUnit] = useState('mg/L');
  const [obsDate, setObsDate] = useState('');
  const [obsMethod, setObsMethod] = useState('');

  // Stage 4: Station & Requirement state
  const [locName, setLocName] = useState('');
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [reqParam, setReqParam] = useState('');
  const [reqUnit, setReqUnit] = useState('mg/L');
  const [reqFreq, setReqFreq] = useState('2');
  const [reqInstrument, setReqInstrument] = useState('');
  const [reqLab, setReqLab] = useState(false);

  // Stage 5: Infrastructure state
  const [infName, setInfName] = useState('');
  const [infCategory, setInfCategory] = useState('EQUIPMENT');
  const [infAvail, setInfAvail] = useState('0');
  const [infReq, setInfReq] = useState('1');
  const [infStatus, setInfStatus] = useState('UNAVAILABLE');

  // Stage 6: Budget state
  const [bCurrency, setBCurrency] = useState('USD');
  const [bCap, setBCap] = useState('');
  const [bMonths, setBMonths] = useState('6');
  const [bContingency, setBContingency] = useState('10');
  const [bItemName, setBItemName] = useState('');
  const [bItemCat, setBItemCat] = useState('EQUIPMENT');
  const [bItemQty, setBItemQty] = useState('1');
  const [bItemPrice, setBItemPrice] = useState('');
  const [bItemCurr, setBItemCurr] = useState('USD');
  const [bItemTier, setBItemTier] = useState('STANDARD');
  const [bItemRecurrence, setBItemRecurrence] = useState('INITIAL');

  // Stage 8/9 state
  const [changeSummary, setChangeSummary] = useState('');
  const [readerTab, setReaderTab] = useState<'blueprint' | 'protocol'>('blueprint');

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [b, srcRes] = await Promise.all([
        fetchPilotBundle(pilotId),
        fetchEcoSphereSources().catch(() => ({ records: [] })),
      ]);
      setBundle(b);
      setSources(srcRes.records);
      if (b.site) {
        setSiteName(b.site.siteName);
        setCountry(b.site.country);
        setRegion(b.site.region);
        setSiteCategory(b.site.siteCategory);
        setLatitude(b.site.latitude !== null ? String(b.site.latitude) : '');
        setLongitude(b.site.longitude !== null ? String(b.site.longitude) : '');
        setSourceCrs(b.site.sourceCrs || 'EPSG:4326');
        setGeoJsonText(b.site.boundaryGeoJson ? JSON.stringify(b.site.boundaryGeoJson, null, 2) : '');
      } else {
        setSiteName(b.pilot.title);
      }
      setBCurrency(b.budgetProfile.currency);
      setBCap(b.budgetProfile.totalAvailableBudget !== null ? String(b.budgetProfile.totalAvailableBudget) : '');
      setBMonths(String(b.budgetProfile.budgetPeriodMonths));
      setBContingency(String(b.budgetProfile.contingencyPercent));
      setBItemCurr(b.budgetProfile.currency);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load pilot.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [pilotId]);

  const runAction = async (fn: () => Promise<void>, okMsg: string) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      await fn();
      await load();
      await onBundleChange();
      setMessage(okMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGisFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : '';
      setGisFile({ name: file.name, base64 });
      setMessage(`Ready to validate ${file.name} (${(file.size / 1024).toFixed(1)} KB). Click Save & Validate GIS.`);
    };
    reader.readAsDataURL(file);
  };

  if (loading || !bundle) {
    return (
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 text-sm text-[var(--color-ink-muted)]">
        {error || 'Loading pilot workspace…'}
      </div>
    );
  }

  const latestVersion = bundle.versions[0] || null;
  const spatial = bundle.site?.spatialSummary || null;
  const pricedCount = bundle.budgetItems.filter((i) => i.unitPrice !== null).length;

  return (
    <div className="space-y-5">
      {/* Stage Bar */}
      <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-[var(--color-ink)]">{bundle.pilot.title}</h2>
            <p className="text-xs text-[var(--color-ink-muted)]">
              Domain: {bundle.pilot.environmentalDomain} · Duration: {bundle.pilot.monitoringDurationMonths} mo · Status: {bundle.blueprint?.status || bundle.pilot.status}
            </p>
          </div>
          <div className="w-44">
            <ProgressBar value={stage * 10} label={`Stage ${stage}/10`} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {STAGES.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStage(idx + 1)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                stage === idx + 1
                  ? 'bg-[var(--color-accent)] text-white'
                  : 'border border-[var(--color-border)] bg-[var(--color-surface-subtle)] text-[var(--color-ink-muted)] hover:text-[var(--color-ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className="rounded-xl border border-[var(--color-ok)]/40 bg-[var(--color-ok-soft)] px-4 py-2.5 text-sm text-[var(--color-ok)]">
          {message}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-[var(--color-bad)]/40 bg-[var(--color-bad-soft)] px-4 py-2.5 text-sm text-[var(--color-bad)]">
          {error}
        </div>
      )}

      {/* Stage 1: Pilot Overview */}
      {stage === 1 && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
          <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 1 · Pilot Charter & Scope</h3>
          <p className="text-sm text-[var(--color-ink-muted)]">{bundle.pilot.description || 'No description provided yet.'}</p>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
            <div className="rounded-xl border border-[var(--color-border)] p-3">
              <p className="text-[var(--color-ink-muted)]">Organization</p>
              <p className="mt-1 font-medium text-[var(--color-ink)]">{bundle.pilot.organization || 'Unspecified'}</p>
            </div>
            <div className="rounded-xl border border-[var(--color-border)] p-3">
              <p className="text-[var(--color-ink-muted)]">Monitoring Duration</p>
              <p className="mt-1 font-medium text-[var(--color-ink)]">{bundle.pilot.monitoringDurationMonths} month(s)</p>
            </div>
            <div className="rounded-xl border border-[var(--color-border)] p-3">
              <p className="text-[var(--color-ink-muted)]">Origin</p>
              <p className="mt-1 font-medium text-[var(--color-ink)]">
                {bundle.pilot.sourcePilotId ? `Replicated from ${bundle.pilot.sourcePilotId}` : 'Original Pilot'}
              </p>
            </div>
          </div>
          <div className="flex justify-end pt-2">
            <Button onClick={() => setStage(2)}>Continue to Site & GIS →</Button>
          </div>
        </div>
      )}

      {/* Stage 2: Site & GIS Validation */}
      {stage === 2 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <MapPin className="h-5 w-5 text-[var(--color-accent)]" />
              <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 2 · Site Profile & GIS Validation</h3>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="col-span-2 text-xs font-medium text-[var(--color-ink-muted)]">
                Site Name *
                <input value={siteName} onChange={(e) => setSiteName(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Country
                <input value={country} onChange={(e) => setCountry(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Region
                <input value={region} onChange={(e) => setRegion(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Site Category
                <select value={siteCategory} onChange={(e) => setSiteCategory(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]">
                  {['RIVER', 'LAKE', 'WETLAND', 'COASTAL', 'URBAN_DRAINAGE', 'INDUSTRIAL_ADJACENT', 'AGRICULTURAL', 'FOREST', 'URBAN', 'GROUNDWATER', 'OTHER'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Source CRS
                <input value={sourceCrs} onChange={(e) => setSourceCrs(e.target.value)} placeholder="EPSG:4326" className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Latitude (optional)
                <input type="number" step="any" value={latitude} onChange={(e) => setLatitude(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">
                Longitude (optional)
                <input type="number" step="any" value={longitude} onChange={(e) => setLongitude(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm text-[var(--color-ink)]" />
              </label>
            </div>
            <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Upload GIS File (.geojson, .json, .zip Shapefile, .gpkg)
              <div className="mt-1 flex items-center gap-2 rounded-lg border border-dashed border-[var(--color-border)] p-2.5">
                <Upload className="h-4 w-4 text-[var(--color-accent)]" />
                <input type="file" accept=".geojson,.json,.zip,.gpkg" onChange={handleGisFileChange} className="text-xs" />
              </div>
            </label>
            <label className="block text-xs font-medium text-[var(--color-ink-muted)]">
              Or paste GeoJSON Boundary
              <textarea
                rows={4}
                value={geoJsonText}
                onChange={(e) => setGeoJsonText(e.target.value)}
                placeholder='{"type":"FeatureCollection","features":[...]}'
                className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2 font-mono text-xs text-[var(--color-ink)]"
              />
            </label>
            <div className="flex justify-between pt-2">
              <Button variant="secondary" onClick={() => setStage(1)}>← Back</Button>
              <Button
                disabled={busy || !siteName.trim()}
                onClick={() =>
                  runAction(async () => {
                    const parsedGeo = geoJsonText.trim() ? JSON.parse(geoJsonText) : null;
                    await savePilotSite(pilotId, {
                      siteName: siteName.trim(),
                      country,
                      region,
                      siteCategory,
                      environmentalDomain: bundle.pilot.environmentalDomain,
                      latitude: latitude ? Number(latitude) : null,
                      longitude: longitude ? Number(longitude) : null,
                      sourceCrs: sourceCrs || null,
                      boundaryGeoJson: gisFile ? null : parsedGeo,
                      gisFileName: gisFile?.name,
                      gisFileBase64: gisFile?.base64,
                    });
                    setGisFile(null);
                  }, 'Site profile saved and validated with GeoPandas.')
                }
              >
                {busy ? 'Validating…' : 'Save & Validate GIS'}
              </Button>
            </div>
          </div>

          <div className="space-y-4">
            <BlueprintSiteMap
              boundaryGeoJson={bundle.site?.boundaryGeoJson || null}
              latitude={bundle.site?.latitude ?? null}
              longitude={bundle.site?.longitude ?? null}
              locations={bundle.monitoringLocations}
              heightClassName="h-72"
            />
            {spatial && (
              <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-[var(--color-ink)]">GeoPandas Spatial Summary</span>
                  <Badge text={spatial.valid ? 'VALID' : 'INVALID'} tone={spatial.valid ? 'success' : 'error'} />
                </div>
                <p>Geometry: {Array.isArray(spatial.geometryTypes) && spatial.geometryTypes.length ? (spatial.geometryTypes as string[]).join(', ') : 'Point / None'}</p>
                <p>Projected CRS: {String(spatial.projectedCrs || '—')}</p>
                <p>Area: {spatial.areaKm2 !== null && spatial.areaKm2 !== undefined ? `${Number(spatial.areaKm2).toFixed(4)} km² (${Number(spatial.areaHa || 0).toFixed(2)} ha)` : 'Unavailable (no polygon boundary)'}</p>
                <p>Perimeter: {spatial.perimeterKm !== null && spatial.perimeterKm !== undefined ? `${Number(spatial.perimeterKm).toFixed(3)} km` : '—'}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Stage 3: Environmental Baseline */}
      {stage === 3 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
            <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 3 · Baseline Observations ({bundle.observations.length})</h3>
            <p className="text-xs text-[var(--color-ink-muted)]">
              Leave value blank to explicitly record <span className="font-mono">DATA NOT AVAILABLE</span> (never fabricated).
            </p>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Parameter (e.g., Dissolved Oxygen)" value={obsParam} onChange={(e) => setObsParam(e.target.value)} className="col-span-2 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm" />
              <input type="number" step="any" placeholder="Value (blank = unavailable)" value={obsValue} onChange={(e) => setObsValue(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm" />
              <input placeholder="Unit" value={obsUnit} onChange={(e) => setObsUnit(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm" />
              <input type="date" value={obsDate} onChange={(e) => setObsDate(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm" />
              <input placeholder="Method" value={obsMethod} onChange={(e) => setObsMethod(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm" />
            </div>
            <Button
              disabled={busy || !obsParam.trim()}
              onClick={() =>
                runAction(async () => {
                  await addPilotObservation(pilotId, {
                    parameterName: obsParam.trim(),
                    domain: bundle.pilot.environmentalDomain.toLowerCase(),
                    value: obsValue.trim() ? Number(obsValue) : null,
                    unit: obsUnit.trim(),
                    observedAt: obsDate || null,
                    measurementMethod: obsMethod.trim(),
                    qaQcStatus: obsValue.trim() ? 'UNVERIFIED' : 'UNAVAILABLE',
                  });
                  setObsParam('');
                  setObsValue('');
                  setObsMethod('');
                }, 'Observation recorded.')
              }
            >
              <Plus className="mr-1 h-4 w-4" /> Add Observation
            </Button>

            <div className="space-y-1.5 pt-2">
              {bundle.observations.map((o) => (
                <div key={o.id} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs">
                  <span>
                    <strong>{o.parameterName}:</strong> {o.value !== null ? `${o.value} ${o.unit}` : 'DATA NOT AVAILABLE'} · {o.observedAt || 'Undated'}
                  </span>
                  <button type="button" onClick={() => runAction(() => deletePilotObservation(pilotId, o.id), 'Observation removed.')} className="text-[var(--color-bad)]">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
            <h3 className="text-base font-semibold text-[var(--color-ink)]">Link Existing EcoSphere Records (Read-Only)</h3>
            <p className="text-xs text-[var(--color-ink-muted)]">
              Linked references: {bundle.sourceReferences.length}. Available authorized EcoSphere records: {sources.length}.
            </p>
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {sources.length === 0 ? (
                <p className="rounded-lg border border-dashed border-[var(--color-border)] p-4 text-xs text-[var(--color-ink-muted)]">
                  No existing EcoSphere source records accessible yet. Observations can still be added manually.
                </p>
              ) : (
                sources.map((src) => (
                  <div key={`${src.sourceModule}-${src.sourceRecordId}`} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] p-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[var(--color-ink)]">{src.title}</p>
                      <p className="text-[var(--color-ink-muted)]">{src.sourceModule} · {src.qualityStatus}</p>
                    </div>
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => runAction(() => linkEcoSphereSource(pilotId, src).then(() => undefined), `Linked ${src.sourceRecordId}.`)}
                    >
                      Link
                    </Button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage 4: Monitoring Stations & Requirements */}
      {stage === 4 && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
            <h3 className="text-base font-semibold text-[var(--color-ink)]">Monitoring Stations ({bundle.monitoringLocations.length})</h3>
            <div className="grid grid-cols-3 gap-2">
              <input placeholder="Station name" value={locName} onChange={(e) => setLocName(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <input type="number" step="any" placeholder="Lat" value={locLat} onChange={(e) => setLocLat(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <input type="number" step="any" placeholder="Lng" value={locLng} onChange={(e) => setLocLng(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
            </div>
            <Button
              disabled={busy || !locName.trim() || !locLat || !locLng}
              onClick={() =>
                runAction(async () => {
                  await addMonitoringLocation(pilotId, {
                    name: locName.trim(),
                    latitude: Number(locLat),
                    longitude: Number(locLng),
                    stationStatus: 'USER_PROPOSED',
                  });
                  setLocName('');
                  setLocLat('');
                  setLocLng('');
                }, 'Monitoring station added.')
              }
            >
              Add Station
            </Button>
            <div className="space-y-1.5">
              {bundle.monitoringLocations.map((l) => (
                <div key={l.id} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs">
                  <span><strong>{l.name}</strong> ({l.latitude.toFixed(4)}, {l.longitude.toFixed(4)})</span>
                  <button type="button" onClick={() => runAction(() => deleteMonitoringLocation(pilotId, l.id), 'Station removed.')} className="text-[var(--color-bad)]"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
            <h3 className="text-base font-semibold text-[var(--color-ink)]">Monitoring Parameters ({bundle.monitoringRequirements.length})</h3>
            <div className="grid grid-cols-2 gap-2">
              <input placeholder="Parameter name" value={reqParam} onChange={(e) => setReqParam(e.target.value)} className="col-span-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <input placeholder="Unit" value={reqUnit} onChange={(e) => setReqUnit(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <input type="number" step="any" placeholder="Events/month" value={reqFreq} onChange={(e) => setReqFreq(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <input placeholder="Instrument category" value={reqInstrument} onChange={(e) => setReqInstrument(e.target.value)} className="col-span-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <label className="col-span-2 flex items-center gap-2 text-xs text-[var(--color-ink-muted)]">
                <input type="checkbox" checked={reqLab} onChange={(e) => setReqLab(e.target.checked)} />
                Requires laboratory analysis & chain of custody
              </label>
            </div>
            <Button
              disabled={busy || !reqParam.trim()}
              onClick={() =>
                runAction(async () => {
                  await addMonitoringRequirement(pilotId, {
                    parameterName: reqParam.trim(),
                    domain: bundle.pilot.environmentalDomain.toLowerCase(),
                    unit: reqUnit.trim(),
                    frequencyPerMonth: Number(reqFreq) > 0 ? Number(reqFreq) : null,
                    instrumentCategory: reqInstrument.trim(),
                    requiresLab: reqLab,
                  });
                  setReqParam('');
                  setReqInstrument('');
                }, 'Monitoring requirement added.')
              }
            >
              Add Parameter
            </Button>
            <div className="space-y-1.5">
              {bundle.monitoringRequirements.map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs">
                  <span><strong>{r.parameterName}</strong> ({r.unit}) · {r.frequencyPerMonth ?? '?'}x/mo {r.requiresLab ? '· Lab' : ''}</span>
                  <button type="button" onClick={() => runAction(() => deleteMonitoringRequirement(pilotId, r.id), 'Parameter removed.')} className="text-[var(--color-bad)]"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Stage 5: Infrastructure Inventory */}
      {stage === 5 && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 5 · Infrastructure Inventory & Gap Inputs ({bundle.infrastructure.length})</h3>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
            <input placeholder="Resource name" value={infName} onChange={(e) => setInfName(e.target.value)} className="col-span-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
            <select value={infCategory} onChange={(e) => setInfCategory(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm">
              {['EQUIPMENT', 'LAB', 'UTILITIES', 'FACILITIES', 'LOGISTICS', 'PERSONNEL'].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input type="number" min="0" placeholder="Available" value={infAvail} onChange={(e) => setInfAvail(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
            <input type="number" min="0" placeholder="Required" value={infReq} onChange={(e) => setInfReq(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
            <select value={infStatus} onChange={(e) => setInfStatus(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm">
              {['OPERATIONAL', 'NEEDS_MAINTENANCE', 'INSUFFICIENT_CAPACITY', 'UNAVAILABLE', 'PLANNED_PROCUREMENT', 'UNKNOWN'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <Button
            disabled={busy || !infName.trim()}
            onClick={() =>
              runAction(async () => {
                await addInfrastructureItem(pilotId, {
                  name: infName.trim(),
                  category: infCategory,
                  quantityAvailable: Number(infAvail) || 0,
                  quantityRequired: Number(infReq) || 0,
                  status: infStatus,
                });
                setInfName('');
              }, 'Infrastructure item added.')
            }
          >
            Add Inventory Item
          </Button>
          <div className="space-y-1.5">
            {bundle.infrastructure.map((i) => (
              <div key={i.id} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs">
                <span><strong>{i.name}</strong> ({i.category}) — Avail {i.quantityAvailable} / Req {i.quantityRequired} · <Badge text={i.status} tone={i.status === 'OPERATIONAL' ? 'success' : 'warning'} /></span>
                <button type="button" onClick={() => runAction(() => deleteInfrastructureItem(pilotId, i.id), 'Removed.')} className="text-[var(--color-bad)]"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Stage 6: Budget Planner */}
      {stage === 6 && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
            <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 6 · Budget Profile</h3>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">Base Currency
                <input value={bCurrency} onChange={(e) => setBCurrency(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">Available Budget Cap
                <input type="number" step="any" placeholder="Blank = unknown" value={bCap} onChange={(e) => setBCap(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">Period (Months)
                <input type="number" min="1" value={bMonths} onChange={(e) => setBMonths(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              </label>
              <label className="text-xs font-medium text-[var(--color-ink-muted)]">Contingency (%)
                <input type="number" step="any" min="0" max="50" value={bContingency} onChange={(e) => setBContingency(e.target.value)} className="mt-1 w-full rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              </label>
            </div>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() =>
                runAction(
                  () =>
                    saveBudgetProfile(pilotId, {
                      currency: bCurrency.toUpperCase() || 'USD',
                      totalAvailableBudget: bCap.trim() ? Number(bCap) : null,
                      budgetPeriodMonths: Number(bMonths) || 6,
                      contingencyPercent: Number(bContingency) || 0,
                      taxPercent: 0,
                    }).then(() => undefined),
                  'Budget profile saved.',
                )
              }
            >
              Save Budget Profile
            </Button>
          </div>

          <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-3">
            <h4 className="text-sm font-semibold text-[var(--color-ink)]">Line Items ({pricedCount}/{bundle.budgetItems.length} priced — blank unit price flagged INCOMPLETE_ESTIMATE)</h4>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
              <input placeholder="Line item name" value={bItemName} onChange={(e) => setBItemName(e.target.value)} className="col-span-2 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <select value={bItemCat} onChange={(e) => setBItemCat(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm">
                {['EQUIPMENT', 'INSTALLATION', 'PERSONNEL', 'FIELDWORK', 'LABORATORY', 'TRANSPORT', 'OPERATING', 'MAINTENANCE', 'CONSUMABLES', 'TRAINING', 'OTHER'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <input type="number" step="any" min="0" placeholder="Qty" value={bItemQty} onChange={(e) => setBItemQty(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <input type="number" step="any" min="0" placeholder="Unit price (blank OK)" value={bItemPrice} onChange={(e) => setBItemPrice(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
              <input placeholder="Curr" value={bItemCurr} onChange={(e) => setBItemCurr(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-sm" />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={bItemTier} onChange={(e) => setBItemTier(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-xs">
                <option value="MINIMUM">MINIMUM Tier</option>
                <option value="STANDARD">STANDARD Tier</option>
                <option value="EXPANDED">EXPANDED Tier</option>
              </select>
              <select value={bItemRecurrence} onChange={(e) => setBItemRecurrence(e.target.value)} className="rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-xs">
                <option value="INITIAL">INITIAL (one-time)</option>
                <option value="MONTHLY">MONTHLY</option>
                <option value="ANNUAL">ANNUAL</option>
              </select>
              <Button
                disabled={busy || !bItemName.trim()}
                onClick={() =>
                  runAction(async () => {
                    await addBudgetItem(pilotId, {
                      name: bItemName.trim(),
                      category: bItemCat,
                      quantity: Number(bItemQty) || 1,
                      unitPrice: bItemPrice.trim() ? Number(bItemPrice) : null,
                      currency: bItemCurr.toUpperCase() || bCurrency.toUpperCase(),
                      scenarioTier: bItemTier,
                      recurrence: bItemRecurrence,
                      expenseType: bItemCat === 'EQUIPMENT' || bItemCat === 'INSTALLATION' ? 'CAPEX' : 'OPEX',
                    });
                    setBItemName('');
                    setBItemPrice('');
                  }, 'Budget line item added.')
                }
              >
                Add Line Item
              </Button>
            </div>
            <div className="space-y-1.5">
              {bundle.budgetItems.map((b) => (
                <div key={b.id} className="flex items-center justify-between rounded-lg border border-[var(--color-border)] px-3 py-2 text-xs">
                  <span>
                    <strong>{b.name}</strong> ({b.scenarioTier}, {b.recurrence}) — {b.quantity} × {b.unitPrice !== null ? `${b.unitPrice} ${b.currency}` : 'UNPRICED (flagged)'}
                  </span>
                  <button type="button" onClick={() => runAction(() => deleteBudgetItem(pilotId, b.id), 'Removed.')} className="text-[var(--color-bad)]"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Stage 7: Pre-Generation Readiness */}
      {stage === 7 && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 7 · Pre-Generation Readiness Summary</h3>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
            <div className="rounded-xl border border-[var(--color-border)] p-3">
              <p className="font-semibold text-[var(--color-ink)]">Spatial Profile</p>
              <p className="mt-1 text-[var(--color-ink-muted)]">{bundle.site?.boundaryGeoJson ? 'Polygon boundary validated' : bundle.site?.latitude !== null ? 'Point coordinates supplied' : 'No geometry supplied yet'}</p>
            </div>
            <div className="rounded-xl border border-[var(--color-border)] p-3">
              <p className="font-semibold text-[var(--color-ink)]">Environmental Data</p>
              <p className="mt-1 text-[var(--color-ink-muted)]">{bundle.observations.length} observation(s) · {bundle.sourceReferences.length} linked EcoSphere record(s)</p>
            </div>
            <div className="rounded-xl border border-[var(--color-border)] p-3">
              <p className="font-semibold text-[var(--color-ink)]">Budget Inputs</p>
              <p className="mt-1 text-[var(--color-ink-muted)]">{pricedCount}/{bundle.budgetItems.length} item(s) priced · Missing prices flagged, never zeroed</p>
            </div>
          </div>
          <p className="rounded-xl border border-[var(--color-warn)]/40 bg-[var(--color-warn-soft)] p-3 text-xs text-[var(--color-ink)]">
            Local regulatory approvals, landowner permissions, and ethics reviews are never assumed verified by the software and must be confirmed by humans before physical deployment.
          </p>
          <div className="flex justify-end">
            <Button onClick={() => setStage(8)}>Proceed to Generation →</Button>
          </div>
        </div>
      )}

      {/* Stage 8: Generate Blueprint */}
      {stage === 8 && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[var(--color-accent)]" />
            <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 8 · Generate Localized Blueprint</h3>
          </div>
          <p className="text-sm text-[var(--color-ink-muted)]">
            Executes the deterministic Python engine (GeoPandas spatial profiling, 3-dimension confidence scoring, monitoring protocol generation, infrastructure gap analysis, multi-currency budget scenarios, explainable risk register, and Jinja2 Markdown rendering). Creates a new immutable version and preserves all prior versions.
          </p>
          <input
            placeholder="Version change summary (optional)"
            value={changeSummary}
            onChange={(e) => setChangeSummary(e.target.value)}
            className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm"
          />
          <div className="flex justify-end gap-2">
            <Button
              disabled={busy}
              onClick={() =>
                runAction(async () => {
                  await generateBlueprint(pilotId, { changeSummary: changeSummary.trim() || undefined });
                  setChangeSummary('');
                  setStage(9);
                }, 'Blueprint generated and saved as a new immutable version.')
              }
            >
              {busy ? 'Running Python Engine…' : latestVersion ? `Generate New Version (v${latestVersion.version + 1})` : 'Generate Blueprint v1'}
            </Button>
          </div>
        </div>
      )}

      {/* Stage 9: Review & Approve */}
      {stage === 9 && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[var(--color-ink)]">
                Stage 9 · Review & Approve {latestVersion ? `(v${latestVersion.version})` : ''}
              </h3>
              {bundle.blueprint && (
                <p className="text-xs text-[var(--color-ink-muted)]">
                  Status: <Badge text={bundle.blueprint.status} tone={bundle.blueprint.status === 'APPROVED_FOR_PLANNING' ? 'success' : 'info'} /> · Template {latestVersion?.templateVersion}
                </p>
              )}
            </div>
            {bundle.blueprint && (
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" disabled={busy} onClick={() => runAction(() => updateBlueprintStatus(bundle.blueprint!.id, 'IN_REVIEW').then(() => undefined), 'Moved to IN_REVIEW.')}>
                  Mark In Review
                </Button>
                <Button disabled={busy} onClick={() => runAction(() => updateBlueprintStatus(bundle.blueprint!.id, 'APPROVED_FOR_PLANNING').then(() => undefined), 'Approved for planning use.')}>
                  <CheckCircle2 className="mr-1 h-4 w-4" /> Approve for Planning Use
                </Button>
              </div>
            )}
          </div>

          {!latestVersion ? (
            <p className="text-sm text-[var(--color-ink-muted)]">No blueprint generated yet. Go to Stage 8 first.</p>
          ) : (
            <>
              <div className="flex gap-2">
                <button type="button" onClick={() => setReaderTab('blueprint')} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${readerTab === 'blueprint' ? 'bg-[var(--color-accent)] text-white' : 'border border-[var(--color-border)]'}`}>
                  15-Section Blueprint Markdown
                </button>
                <button type="button" onClick={() => setReaderTab('protocol')} className={`rounded-lg px-3 py-1.5 text-xs font-medium ${readerTab === 'protocol' ? 'bg-[var(--color-accent)] text-white' : 'border border-[var(--color-border)]'}`}>
                  20-Section Monitoring Protocol
                </button>
              </div>
              <pre className="max-h-[32rem] overflow-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-4 font-mono text-xs leading-relaxed text-[var(--color-ink)] whitespace-pre-wrap">
                {readerTab === 'blueprint' ? latestVersion.blueprintMarkdown : latestVersion.monitoringProtocolMarkdown}
              </pre>
            </>
          )}
        </div>
      )}

      {/* Stage 10: Export & Replicate */}
      {stage === 10 && (
        <div className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-[var(--color-accent)]" />
              <h3 className="text-base font-semibold text-[var(--color-ink)]">Stage 10 · Document Exports & Replication</h3>
            </div>
            <div className="flex flex-wrap gap-2">
              {bundle.blueprint && latestVersion && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    runAction(
                      () => createBlueprintPdfExport(bundle.blueprint!.id, latestVersion.version).then(() => undefined),
                      'ReportLab PDF generated with SHA-256 checksum.',
                    )
                  }
                >
                  {busy ? 'Rendering PDF…' : `Generate PDF (v${latestVersion.version})`}
                </Button>
              )}
              <Button variant="secondary" onClick={onGoToReplication}>
                Open Replication Workspace →
              </Button>
            </div>
          </div>

          <div className="space-y-2">
            {bundle.exports.length === 0 ? (
              <p className="text-sm text-[var(--color-ink-muted)]">Generate a blueprint first to produce Markdown and PDF exports.</p>
            ) : (
              bundle.exports.map((exp) => (
                <div key={exp.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--color-border)] p-3 text-xs">
                  <div>
                    <p className="font-medium text-[var(--color-ink)]">{exp.fileName}</p>
                    <p className="font-mono text-[var(--color-ink-muted)]">
                      {exp.exportType} · v{exp.version} · {(exp.sizeBytes / 1024).toFixed(1)} KB · SHA256 {exp.sha256.slice(0, 12)}…
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => downloadExportFile(exp)}>
                    <Download className="mr-1 h-3.5 w-3.5" /> Download
                  </Button>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};
