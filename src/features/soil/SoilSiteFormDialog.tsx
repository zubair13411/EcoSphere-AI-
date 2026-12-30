import React, { useState } from 'react';
import { Alert, Button, Dialog, Select, TextField, useToast } from '../../components/ui';
import type { SoilSiteRecord } from '../../server/soil/soilTypes';
import { createSoilSite } from './soilService';

export interface SoilSiteFormDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCreated: (site: SoilSiteRecord) => void;
  availableSoilDeviceIds: Array<{ deviceId: string; deviceName: string }>;
}

export const SoilSiteFormDialog: React.FC<SoilSiteFormDialogProps> = ({
  isOpen,
  onClose,
  onCreated,
  availableSoilDeviceIds,
}) => {
  const { pushToast } = useToast();
  const [name, setName] = useState('');
  const [region, setRegion] = useState('');
  const [description, setDescription] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [precisionM, setPrecisionM] = useState('50');
  const [elevationM, setElevationM] = useState('');
  const [landUse, setLandUse] = useState('');
  const [soilTexture, setSoilTexture] = useState('');
  const [privacyMode, setPrivacyMode] = useState<'public_approximate' | 'restricted_organization'>(
    'public_approximate',
  );
  const [linkedDeviceId, setLinkedDeviceId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (name.trim().length < 2) {
      setError('Site name must be at least 2 characters.');
      return;
    }
    if (region.trim().length < 2) {
      setError('Region is required.');
      return;
    }
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90 || !Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
      setError('Enter valid coordinates: latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }

    setBusy(true);
    try {
      const res = await createSoilSite({
        name: name.trim(),
        region: region.trim(),
        description: description.trim(),
        lat: latNum,
        lng: lngNum,
        precisionM: precisionM ? Number(precisionM) : 50,
        elevationM: elevationM.trim() ? Number(elevationM) : null,
        landUse: landUse.trim(),
        soilTexture: soilTexture.trim(),
        privacyMode,
        linkedDeviceId: linkedDeviceId || null,
      });
      if (!res.ok || !res.data?.site) {
        setError(res.error?.message || 'Unable to create soil monitoring site.');
        return;
      }
      pushToast({ tone: 'success', message: `Soil monitoring site "${res.data.site.name}" created.` });
      setName('');
      setRegion('');
      setDescription('');
      setLat('');
      setLng('');
      setElevationM('');
      setLandUse('');
      setSoilTexture('');
      setLinkedDeviceId('');
      onCreated(res.data.site);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Add Soil Monitoring Site"
      description="Register a sampling location with coordinates, privacy scope, and optional IoT probe link."
      size="md"
      isBusy={busy}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="soil-site-form" isLoading={busy}>
            Create site
          </Button>
        </div>
      }
    >
      <form id="soil-site-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {error && <Alert tone="error" title="Check site details" message={error} />}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TextField
            label="Site name"
            required
            placeholder="e.g., North Terrace Plot B"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <TextField
            label="Region"
            required
            placeholder="e.g., Upper Watershed"
            value={region}
            onChange={(e) => setRegion(e.target.value)}
          />
          <TextField
            label="Latitude (decimal °)"
            type="number"
            step="any"
            required
            placeholder="23.8902"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
          <TextField
            label="Longitude (decimal °)"
            type="number"
            step="any"
            required
            placeholder="90.3911"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
          />
          <TextField
            label="Location precision (m)"
            type="number"
            min={1}
            max={50000}
            value={precisionM}
            onChange={(e) => setPrecisionM(e.target.value)}
          />
          <TextField
            label="Elevation (m)"
            isOptional
            type="number"
            step="any"
            placeholder="12.5"
            value={elevationM}
            onChange={(e) => setElevationM(e.target.value)}
          />
          <TextField
            label="Land use"
            isOptional
            placeholder="e.g., Riparian grassland, cropland"
            value={landUse}
            onChange={(e) => setLandUse(e.target.value)}
          />
          <TextField
            label="Soil texture"
            isOptional
            placeholder="e.g., Silt loam, sandy clay"
            value={soilTexture}
            onChange={(e) => setSoilTexture(e.target.value)}
          />
          <Select
            label="Privacy scope"
            value={privacyMode}
            onChange={(e) =>
              setPrivacyMode(e.target.value as 'public_approximate' | 'restricted_organization')
            }
            options={[
              { value: 'public_approximate', label: 'Public approximate' },
              { value: 'restricted_organization', label: 'Restricted (researchers/admins)' },
            ]}
          />
          <Select
            label="Linked soil IoT device (optional)"
            value={linkedDeviceId}
            onChange={(e) => setLinkedDeviceId(e.target.value)}
            options={[
              { value: '', label: 'None (manual / lab sampling only)' },
              ...availableSoilDeviceIds.map((d) => ({
                value: d.deviceId,
                label: `${d.deviceName} (${d.deviceId})`,
              })),
            ]}
          />
        </div>

        <TextField
          label="Description / site notes"
          isOptional
          placeholder="Access notes, slope position, cover crop, or sampling protocol summary."
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </form>
    </Dialog>
  );
};
