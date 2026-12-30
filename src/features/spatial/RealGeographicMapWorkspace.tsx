import React, { useEffect, useState } from 'react';
import { demoAwareFetch, isShowcaseDemoTransportActive } from '../../services/demoTransport';
import { useNavigate } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import L from 'leaflet';
import { ArrowLeft, RefreshCw, BarChart3, Download } from 'lucide-react';
import { Alert, Button, Panel, Badge } from '../../components/ui';
import { apiRequest } from '../../services/apiClient';

// Fix Leaflet default icon issue in webpack/vite
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

function MapFlyTo({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.flyTo(center, 14);
  }, [center, map]);
  return null;
}

export const RealGeographicMapWorkspace: React.FC = () => {
  const navigate = useNavigate();
  const [features, setFeatures] = useState<any[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [layerFilter, setLayerFilter] = useState<string>('all');
  const [selectedFeature, setSelectedFeature] = useState<any | null>(null);
  const [analysisResult, setAnalysisResult] = useState<any | null>(null);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'map' | 'analysis'>('map');

  const center: [number, number] = [23.88, 90.40]; // Tongi-Uttara / Dhaka center

  const fetchFeatures = async () => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams();
      if (domainFilter !== 'all') query.set('domain', domainFilter);
      if (layerFilter !== 'all') query.set('layer', layerFilter);
      const res = await apiRequest<{ ok: boolean; features: any[] }>(`/spatial/features?${query.toString()}`);
      if (res.ok && res.data) {
        setFeatures(res.data.features || []);
      } else {
        setError(res.error?.message || 'Failed to load spatial features.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchFeatures();
  }, [domainFilter, layerFilter]);

  const handleRunAnalysis = async () => {
    setAnalyzing(true);
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; analysis: any }>('/spatial/hotspots/analyze', {
        method: 'POST',
        requireAuth: !isShowcaseDemoTransportActive(),
        body: {
          algorithm: 'dbscan',
          epsilonMeters: 500,
          minPoints: 2,
          domain: domainFilter !== 'all' ? domainFilter : undefined,
          layer: layerFilter !== 'all' ? layerFilter : undefined,
        },
      });
      if (res.ok && res.data) {
        setAnalysisResult(res.data.analysis);
        setActiveTab('analysis');
      } else {
        setError(res.error?.message || 'Hotspot analysis failed.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAnalyzing(false);
    }
  };

  const handleExportGeoJson = async () => {
    setError(null);
    try {
      const res = await demoAwareFetch('/api/v1/spatial/features.geojson');
      if (!res.ok) {
        throw new Error(`GeoJSON export failed (HTTP ${res.status}).`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ecosphere-spatial-features.geojson';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export GeoJSON features.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--color-border-subtle)] pb-5">
        <div>
          <span className="type-eyebrow text-[var(--color-text-accent)]">Geospatial Intelligence</span>
          <h1 className="type-display-l text-[var(--color-text-primary)] outline-none">Geospatial Pollution Intelligence Map</h1>
          <p className="type-body-m text-[var(--color-text-secondary)]">
            Explore verified monitoring locations, community reports, and reproducible spatial clusters across Dhaka &amp; Tongi-Turag corridor.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="tertiary"
            leadingIcon={<ArrowLeft className="h-4 w-4" />}
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
          >
            Back
          </Button>
          <Button variant="secondary" leadingIcon={<RefreshCw className="h-4 w-4" />} onClick={() => void fetchFeatures()}>
            Refresh
          </Button>
          <Button variant="secondary" leadingIcon={<Download className="h-4 w-4" />} onClick={handleExportGeoJson}>
            Export GeoJSON
          </Button>
          <Button
            variant="primary"
            leadingIcon={<BarChart3 className="h-4 w-4" />}
            onClick={() => void handleRunAnalysis()}
            isLoading={analyzing}
          >
            Run DBSCAN Hotspot Analysis
          </Button>
        </div>
      </div>

      {error && (
        <Alert
          tone="error"
          title="Geospatial operation notice"
          message={error}
          isUrgent
          onDismiss={() => setError(null)}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Filter & Detail Panel */}
        <div className="lg:col-span-4 space-y-6">
          <Panel title="Spatial Filters" eyebrow="Data Control">
            <div className="space-y-4">
              <div>
                <label className="block type-body-s font-medium text-[var(--color-text-primary)] mb-1">Environmental Domain</label>
                <select
                  value={domainFilter}
                  onChange={(e) => setDomainFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] type-body-m"
                >
                  <option value="all">All Domains</option>
                  <option value="water">Water Quality</option>
                  <option value="air">Air Quality</option>
                  <option value="soil">Soil Health</option>
                  <option value="waste">Waste &amp; Dumping</option>
                  <option value="trees">Trees &amp; Canopy</option>
                  <option value="noise">Noise</option>
                </select>
              </div>

              <div>
                <label className="block type-body-s font-medium text-[var(--color-text-primary)] mb-1">Layer Category</label>
                <select
                  value={layerFilter}
                  onChange={(e) => setLayerFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] type-body-m"
                >
                  <option value="all">All Layers</option>
                  <option value="reports">Community Reports</option>
                  <option value="stations">Monitoring Stations</option>
                </select>
              </div>

              <div className="pt-2 border-t border-[var(--color-border-subtle)] flex items-center justify-between type-body-s text-[var(--color-text-secondary)]">
                <span>Loaded Features:</span>
                <span className="font-semibold text-[var(--color-text-primary)]">{features.length} locations</span>
              </div>
            </div>
          </Panel>

          {selectedFeature && (
            <Panel title="Selected Location Details" eyebrow="Provenance &amp; Quality">
              <div className="space-y-3 type-body-s">
                <div>
                  <span className="text-[var(--color-text-muted)] block">Source ID / Type</span>
                  <strong className="text-[var(--color-text-primary)]">{selectedFeature.sourceType}: {selectedFeature.sourceId}</strong>
                </div>
                <div>
                  <span className="text-[var(--color-text-muted)] block">Coordinates (WGS84)</span>
                  <span className="font-mono">{selectedFeature.lat.toFixed(5)}, {selectedFeature.lng.toFixed(5)}</span>
                </div>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Badge text={selectedFeature.isDemo ? 'DEMO SAMPLE' : selectedFeature.origin} tone={selectedFeature.isDemo ? 'warning' : selectedFeature.origin === 'MEASURED' ? 'success' : 'neutral'} />
                  <Badge text={selectedFeature.quality} tone="info" />
                </div>
                <Button variant="tertiary" size="sm" onClick={() => setSelectedFeature(null)} className="w-full mt-2">
                  Clear Selection
                </Button>
              </div>
            </Panel>
          )}

          {analysisResult && (
            <Panel title="Hotspot Analysis Result" eyebrow="DBSCAN Clustering">
              <div className="space-y-3 type-body-s">
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Clusters Found:</span>
                  <strong className="text-[var(--color-text-primary)]">{analysisResult.clusterCount}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--color-text-muted)]">Noise Points:</span>
                  <strong className="text-[var(--color-text-primary)]">{analysisResult.noiseCount}</strong>
                </div>
                <p className="text-[var(--color-text-secondary)] text-xs pt-1">
                  Clusters represent geographic concentration of records within 500m epsilon radius. Not a confirmed pollution verdict.
                </p>
              </div>
            </Panel>
          )}
        </div>

        {/* Right Map Canvas */}
        <div className="lg:col-span-8">
          <Panel title="Interactive Geographic Map" eyebrow="OpenStreetMap Basemap">
            <div className="h-[650px] w-full rounded-[var(--radius-m)] overflow-hidden border border-[var(--color-border-subtle)] relative z-0">
              <MapContainer center={center} zoom={12} style={{ height: '100%', width: '100%' }}>
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                  url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                {features.map((f) => (
                  <Marker
                    key={f.id}
                    position={[f.lat, f.lng]}
                    eventHandlers={{
                      click: () => setSelectedFeature(f),
                    }}
                  >
                    <Popup>
                      <div className="p-1 space-y-1">
                        <strong className="block text-sm">{f.domain.toUpperCase()} — {f.layer}</strong>
                        <span className="text-xs text-gray-600 block">Origin: {f.origin} | Quality: {f.quality}</span>
                        <span className="text-xs font-mono block">Lat: {f.lat.toFixed(4)}, Lng: {f.lng.toFixed(4)}</span>
                      </div>
                    </Popup>
                  </Marker>
                ))}
              </MapContainer>
            </div>
            <div className="mt-3 flex items-center justify-between type-body-s text-[var(--color-text-muted)]">
              <span>Projection: WGS84 (EPSG:4326)</span>
              <span>© OpenStreetMap contributors</span>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
};
