import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Flag, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import { EnvironmentalMap } from '../../components/map';
import { Badge, Button, EmptyState, Panel, Select, TextField } from '../../components/ui';
import type { MapFeatureMarker } from '../../data/types';
import { apiRequest } from '../../services/apiClient';
import type { EnvironmentalDeviceDto } from '../monitoring/monitoringTypes';
import type { SoilSiteRecord } from '../../server/soil/soilTypes';
import { fetchSoilSites } from './soilService';
import { SoilSiteFormDialog } from './SoilSiteFormDialog';

export interface SoilHealthPageProps {
  routeMeta: RouteMeta;
}

export const SoilHealthPage: React.FC<SoilHealthPageProps> = ({ routeMeta }) => {
  const navigate = useNavigate();
  const { firebaseUid, isDemoMode, emailVerified, roles } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const isVerifiedCloud = isShowcaseDemo || (Boolean(firebaseUid) && !isDemoMode && emailVerified);
  const canManageSites = isVerifiedCloud && (roles.includes('researcher') || roles.includes('admin'));

  const [sites, setSites] = useState<SoilSiteRecord[]>([]);
  const [regions, setRegions] = useState<string[]>([]);
  const [soilDevices, setSoilDevices] = useState<EnvironmentalDeviceDto[]>([]);
  const [regionFilter, setRegionFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sitesRes, devRes] = await Promise.all([
        fetchSoilSites({
          region: regionFilter || undefined,
          search: searchQuery.trim() || undefined,
        }),
        apiRequest<{ devices: EnvironmentalDeviceDto[] }>('/monitoring/devices'),
      ]);
      if (sitesRes.ok && sitesRes.data) {
        setSites(sitesRes.data.sites);
        setRegions(sitesRes.data.regions);
      }
      if (devRes.ok && devRes.data) {
        setSoilDevices((devRes.data.devices ?? []).filter((d) => d.category === 'soil'));
      }
    } finally {
      setLoading(false);
    }
  }, [regionFilter, searchQuery]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const mapMarkers: MapFeatureMarker[] = useMemo(
    () =>
      sites.map((s) => ({
        id: s.id,
        layer: 'soil',
        title: s.name,
        subtitle: `${s.region} · ${s.sampleCount ?? 0} sample(s)`,
        location: {
          lat: s.lat,
          lng: s.lng,
          label: `${s.name} (${s.region})`,
          precisionM: s.precisionM,
          isApproximate: s.privacyMode === 'public_approximate',
        },
        origin: 'MEASURED',
        reviewState: 'NOT_VERIFIED',
        quality: 'NOT_ASSESSED',
        isDemo: s.isDemo,
        isSimulated: false,
        observedAt: s.latestSampledAt ?? s.updatedAt,
        sourceName: 'Soil Health Registry',
        linkedRoute: `/app/monitoring/soil/${s.id}`,
      })),
    [sites],
  );

  const totalSamples = sites.reduce((acc, s) => acc + (s.sampleCount ?? 0), 0);
  const nutrientSites = sites.filter((s) => s.hasNutrients).length;

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        {/* Summary actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge text="Depth-indexed sampling" tone="neutral" size="md" />
            <Badge text="No composite score (v1)" tone="info" size="md" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/app/reports/new?category=soil">
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Flag className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Report soil concern
              </Button>
            </Link>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void loadAll()}
              isLoading={loading}
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
            >
              Refresh
            </Button>
            {canManageSites && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => setCreateOpen(true)}
                leadingIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              >
                Add soil site
              </Button>
            )}
          </div>
        </div>

        {/* KPI row */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Soil Monitoring Sites', value: sites.length },
            { label: 'Total Sample Records', value: totalSamples },
            { label: 'Sites with Nutrients', value: nutrientSites },
            { label: 'Linked Soil Sensors', value: soilDevices.length },
          ].map((k) => (
            <div
              key={k.label}
              className="p-4 rounded-[var(--radius-s)] bg-[var(--color-bg-elevated)] border border-[var(--color-border-subtle)]"
            >
              <div className="text-xs uppercase tracking-wide text-[var(--color-text-muted)]">{k.label}</div>
              <div className="text-2xl font-serif font-semibold text-[var(--color-text-primary)] mt-1 tabular-nums-lining">
                {k.value}
              </div>
            </div>
          ))}
        </div>

        {/* Context filter bar */}
        <Panel
          title="Filter Soil Monitoring Sites"
          provenanceSummary="Select a region or search by site name to inspect depth-indexed moisture, pH, temperature, EC, and optional nutrients."
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Select
              label="Region"
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              options={[
                { value: '', label: 'All regions' },
                ...regions.map((r) => ({ value: r, label: r })),
              ]}
            />
            <TextField
              label="Search site name or ID"
              placeholder="e.g., Terrace Plot B"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <div className="flex gap-2">
              <Link to="/app/monitoring/satellite">
                <Button variant="secondary" size="sm">
                  Satellite context
                </Button>
              </Link>
              <Link to="/app/monitoring/hydrology">
                <Button variant="secondary" size="sm">
                  Watershed context
                </Button>
              </Link>
            </div>
          </div>
        </Panel>

        {/* Map + Site list */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5">
            <EnvironmentalMap
              title="Soil Site Map"
              areaLabel={sites.length > 0 ? `${sites.length} registered soil site(s)` : 'No soil monitoring sites yet.'}
              markers={mapMarkers}
              initialActiveLayers={['soil']}
              status={loading ? 'loading' : sites.length === 0 ? 'empty' : 'ready'}
              onOpenMarkerRecord={(m) => navigate(`/app/monitoring/soil/${encodeURIComponent(m.id)}`)}
            />
          </div>

          <div className="lg:col-span-7">
            <Panel
              title={`Soil Monitoring Sites (${sites.length})`}
              provenanceSummary="Open any site to compare depths, methods, discrete trends, quality flags, and lab CSV imports."
              isLoading={loading}
            >
              {sites.length === 0 ? (
                <EmptyState
                  title="No soil monitoring sites yet."
                  reason={
                    canManageSites
                      ? 'Add your first monitoring site to record depth-indexed moisture, pH, temperature, electrical conductivity, or lab nutrient assays.'
                      : 'Researchers and administrators can register soil monitoring sites. Members can report soil concerns through Citizen Reporting.'
                  }
                  action={
                    canManageSites
                      ? { label: 'Add soil site', onClick: () => setCreateOpen(true) }
                      : { label: 'Report soil concern', onClick: () => navigate('/app/reports/new?category=soil') }
                  }
                />
              ) : (
                <div className="divide-y divide-[var(--color-border-subtle)]">
                  {sites.map((site) => (
                    <div key={site.id} className="py-3.5 first:pt-0 last:pb-0 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            to={`/app/monitoring/soil/${encodeURIComponent(site.id)}`}
                            className="font-medium text-[var(--color-text-primary)] hover:underline"
                          >
                            {site.name}
                          </Link>
                          <Badge text={site.region} tone="neutral" size="sm" />
                          {site.privacyMode === 'restricted_organization' && (
                            <Badge text="Restricted" tone="warning" size="sm" />
                          )}
                        </div>
                        <p className="text-xs text-[var(--color-text-muted)] mt-1 font-mono">
                          {site.lat.toFixed(4)}, {site.lng.toFixed(4)} · {site.sampleCount ?? 0} sample(s)
                          {site.depthsCm && site.depthsCm.length > 0
                            ? ` · Depths: ${site.depthsCm.join(', ')} cm`
                            : ''}
                        </p>
                      </div>
                      <Link to={`/app/monitoring/soil/${encodeURIComponent(site.id)}`}>
                        <Button
                          variant="secondary"
                          size="sm"
                          trailingIcon={<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />}
                        >
                          Open site
                        </Button>
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </Panel>
          </div>
        </div>

        {/* Linked soil sensors */}
        <Panel
          eyebrow="Sensors Registry Integration"
          title="Registered Soil IoT Probes"
          provenanceSummary="Live probe hardware linked through the EcoSphere IoT Multi-Sensor Registry."
          actions={
            <Link to="/app/monitoring/sensors">
              <Button variant="secondary" size="sm">
                Open Sensors Registry
              </Button>
            </Link>
          }
        >
          {soilDevices.length === 0 ? (
            <p className="text-sm text-[var(--color-text-secondary)]">
              No custom soil hardware probes registered yet. Manual and laboratory soil samples can still be tracked per site above.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {soilDevices.map((d) => (
                <Link
                  key={d.deviceId}
                  to={`/app/monitoring/sensors/${d.deviceId}`}
                  className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] hover:border-[var(--color-border-strong)] flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="font-medium text-sm">{d.deviceName}</div>
                    <div className="text-xs text-[var(--color-text-muted)]">{d.location.label} · {d.protocol}</div>
                  </div>
                  <Badge
                    text={d.operationalStatus}
                    tone={d.operationalStatus === 'ONLINE' ? 'success' : 'neutral'}
                    size="sm"
                  />
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <SoilSiteFormDialog
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        availableSoilDeviceIds={soilDevices.map((d) => ({ deviceId: d.deviceId, deviceName: d.deviceName }))}
        onCreated={(site) => navigate(`/app/monitoring/soil/${encodeURIComponent(site.id)}`)}
      />
    </AppShell>
  );
};
