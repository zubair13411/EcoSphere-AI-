import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { hasAnyRole } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  Dialog,
  EmptyState,
  Panel,
  Select,
  TextArea,
  TextField,
  useToast,
} from '../../components/ui';
import { apiRequest } from '../../services/apiClient';
import type { MonitoringStationDto } from '../monitoring/monitoringTypes';

export const AdminStationsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { roles, isDemoMode, emailVerified } = useAuth();
  const { pushToast } = useToast();
  const isAdmin = !isDemoMode && emailVerified && hasAnyRole(roles, ['admin']);

  const [stations, setStations] = useState<MonitoringStationDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [region, setRegion] = useState('');
  const [lat, setLat] = useState('23.8103');
  const [lng, setLng] = useState('90.4125');
  const [privacyMode, setPrivacyMode] = useState<'public_approximate' | 'public_exact' | 'restricted_organization'>('public_approximate');
  const [organization, setOrganization] = useState('Community Monitoring Network');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);

  const loadStations = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await apiRequest<{ stations: MonitoringStationDto[] }>('/monitoring/stations');
    if (!res.ok) setError(res.error?.message || 'Failed to load stations.');
    else setStations(res.data?.stations ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadStations();
  }, [loadStations]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const res = await apiRequest<{ station: MonitoringStationDto }>('/monitoring/stations', {
      method: 'POST',
      requireAuth: true,
      body: {
        name: name.trim(),
        code: code.trim(),
        region: region.trim(),
        lat: Number(lat),
        lng: Number(lng),
        privacyMode,
        organization: organization.trim(),
        description: description.trim(),
      },
    });
    setBusy(false);
    if (!res.ok) {
      pushToast({ tone: 'error', message: res.error?.message || 'Failed to create station.' });
      return;
    }
    setDialogOpen(false);
    setName('');
    setCode('');
    setRegion('');
    setDescription('');
    pushToast({ tone: 'success', message: `Station "${res.data?.station.name}" created.` });
    void loadStations();
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6 pb-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/app/monitoring/sensors">
            <Button type="button" variant="tertiary" size="sm" leadingIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to Sensors Registry
            </Button>
          </Link>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" leadingIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void loadStations()}>
              Refresh
            </Button>
            {isAdmin && (
              <Button type="button" variant="primary" size="sm" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => setDialogOpen(true)}>
                Create station
              </Button>
            )}
          </div>
        </div>

        <Panel eyebrow="Admin Station Registry" title={`Monitoring Stations (${stations.length})`}>
          {!isAdmin && (
            <div className="mb-4">
              <Alert tone="info" title="Administrator access required for changes" message="Stations group physical and simulated monitoring devices by location." />
            </div>
          )}
          {error ? (
            <Alert tone="error" title="Error loading stations" message={error} isUrgent />
          ) : loading ? (
            <p className="type-body-s text-[var(--color-text-muted)] py-6">Loading stations...</p>
          ) : stations.length === 0 ? (
            <EmptyState
              title="No monitoring stations yet."
              reason="Create a station to group co-located air, water, and soil sensors."
              action={isAdmin ? { label: 'Create station', onClick: () => setDialogOpen(true) } : undefined}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse type-body-s">
                <thead>
                  <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                    <th className="py-2 pr-3 font-medium">Station / Code</th>
                    <th className="py-2 pr-3 font-medium">Region</th>
                    <th className="py-2 pr-3 font-medium">Coordinates</th>
                    <th className="py-2 pr-3 font-medium">Devices</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--color-border-subtle)]">
                  {stations.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-[var(--color-text-primary)]">{s.name}</div>
                        <div className="font-mono text-[11px] text-[var(--color-text-muted)]">{s.code} · {s.id}</div>
                      </td>
                      <td className="py-2.5 pr-3">{s.region}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{s.lat.toFixed(4)}, {s.lng.toFixed(4)}</td>
                      <td className="py-2.5 pr-3 font-mono text-xs">{s.deviceCount ?? 0}</td>
                      <td className="py-2.5 pr-3">
                        <Badge text={s.status} tone={s.status === 'ACTIVE' ? 'success' : 'warning'} size="sm" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <Dialog isOpen={dialogOpen} onClose={() => setDialogOpen(false)} title="Create Monitoring Station" size="md">
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextField label="Station name" value={name} onChange={(e) => setName(e.target.value)} required />
            <TextField label="Code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g., TURAG-N1" required />
            <TextField label="Region" value={region} onChange={(e) => setRegion(e.target.value)} required />
            <Select
              label="Privacy mode"
              value={privacyMode}
              onChange={(e) => setPrivacyMode(e.target.value as 'public_approximate' | 'public_exact' | 'restricted_organization')}
              options={[
                { value: 'public_approximate', label: 'Public approximate (~250m)' },
                { value: 'public_exact', label: 'Public exact' },
                { value: 'restricted_organization', label: 'Restricted organization' },
              ]}
            />
            <TextField label="Latitude" value={lat} onChange={(e) => setLat(e.target.value)} required />
            <TextField label="Longitude" value={lng} onChange={(e) => setLng(e.target.value)} required />
          </div>
          <TextField label="Organization" value={organization} onChange={(e) => setOrganization(e.target.value)} />
          <TextArea label="Description" isOptional value={description} onChange={(e) => setDescription(e.target.value)} maxLength={400} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button type="submit" variant="primary" isLoading={busy}>Create station</Button>
          </div>
        </form>
      </Dialog>
    </AppShell>
  );
};
