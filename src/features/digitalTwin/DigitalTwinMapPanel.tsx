import React, { useMemo, useState } from 'react';
import { CircleMarker, MapContainer, Polygon, Polyline, TileLayer, Tooltip as LeafletTooltip } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Layers, ShieldAlert } from 'lucide-react';
import { Badge, Checkbox, EmptyState, Panel } from '../../components/ui';
import type { DrainageNetworkBundle } from '../../server/digitalTwin/digitalTwinRepository';
import type { ModelRunRecord, ModelScenarioRecord, WatershedModelRecord } from '../../server/digitalTwin/digitalTwinTypes';

interface Props {
  model: WatershedModelRecord | null;
  drainage: DrainageNetworkBundle | null;
  activeRun: ModelRunRecord | null;
  activeScenario: ModelScenarioRecord | null;
}

export const DigitalTwinMapPanel: React.FC<Props> = ({ model, drainage, activeRun, activeScenario }) => {
  const [showBoundary, setShowBoundary] = useState(true);
  const [showConduits, setShowConduits] = useState(true);
  const [showNodes, setShowNodes] = useState(true);
  const [showFloodRisk, setShowFloodRisk] = useState(true);

  const boundaryCoords = useMemo(() => {
    if (!model?.boundaryGeoJson?.geometry) return [] as Array<[number, number]>;
    const g = model.boundaryGeoJson.geometry;
    const ring = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0]?.[0];
    if (!Array.isArray(ring)) return [];
    return ring.map((pt) => [Number(pt[1]), Number(pt[0])] as [number, number]);
  }, [model]);

  const mapCenter = useMemo<[number, number]>(() => {
    if (drainage && drainage.nodes.length > 0) {
      const avgLat = drainage.nodes.reduce((a, n) => a + n.lat, 0) / drainage.nodes.length;
      const avgLng = drainage.nodes.reduce((a, n) => a + n.lng, 0) / drainage.nodes.length;
      return [avgLat, avgLng];
    }
    if (boundaryCoords.length > 0) {
      const avgLat = boundaryCoords.reduce((a, p) => a + p[0], 0) / boundaryCoords.length;
      const avgLng = boundaryCoords.reduce((a, p) => a + p[1], 0) / boundaryCoords.length;
      return [avgLat, avgLng];
    }
    return [23.738, 90.365];
  }, [drainage, boundaryCoords]);

  if (!model || !drainage) {
    return (
      <Panel title="Spatial Digital Twin Map">
        <EmptyState
          title="Select or create a watershed model first"
          reason="Once a watershed model is active, this map renders its boundary polygon, subcatchments, drainage conduits, outfalls, surcharge hotspots, and provenance legend."
        />
      </Panel>
    );
  }

  return (
    <div className="space-y-4">
      <Panel
        title={`Spatial Digital Twin Layers — ${model.name}`}
        provenanceSummary={
          <div className="flex flex-wrap items-center gap-2">
            <Badge text={`Boundary: ${model.provenance.watershedSource}`} tone="info" size="sm" />
            <Badge text={`Drainage: ${model.provenance.drainageOrigin}`} tone="warning" size="sm" />
            {activeRun && <Badge text={`Overlay: ${activeRun.status}`} tone="simulated" size="sm" />}
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap gap-4 border-b border-slate-200 pb-3">
          <Checkbox label="Watershed Boundary" checked={showBoundary} onChange={setShowBoundary} />
          <Checkbox label="Drainage Conduits" checked={showConduits} onChange={setShowConduits} />
          <Checkbox label="Nodes & Outfalls" checked={showNodes} onChange={setShowNodes} />
          <Checkbox label="Highlight Flood / Surcharge Hotspots" checked={showFloodRisk} onChange={setShowFloodRisk} />
        </div>

        <div className="h-[420px] w-full overflow-hidden rounded-lg border border-slate-200">
          <MapContainer center={mapCenter} zoom={13} className="h-full w-full" scrollWheelZoom>
            <TileLayer
              attribution="&copy; OpenStreetMap contributors"
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            {showBoundary && boundaryCoords.length >= 3 && (
              <Polygon
                positions={boundaryCoords}
                pathOptions={{ color: '#0e7490', weight: 2.5, fillColor: '#06b6d4', fillOpacity: 0.1 }}
              >
                <LeafletTooltip sticky>
                  {model.studyArea} (CRS EPSG:{model.crsEpsg} · {model.provenance.watershedSource})
                </LeafletTooltip>
              </Polygon>
            )}

            {showConduits &&
              drainage.conduits.map((c) => {
                const nFrom = drainage.nodes.find((n) => n.nodeCode === c.fromNodeCode);
                const nTo = drainage.nodes.find((n) => n.nodeCode === c.toNodeCode);
                if (!nFrom || !nTo) return null;
                const cSum = activeRun?.results?.conduitsSummary.find((x) => x.conduitCode === c.conduitCode);
                const cap = cSum?.capacityRatio ?? 0;
                const color =
                  cap >= 0.9 ? '#dc2626' : cap >= 0.6 ? '#d97706' : '#0284c7';
                return (
                  <Polyline
                    key={c.conduitCode}
                    positions={[
                      [nFrom.lat, nFrom.lng],
                      [nTo.lat, nTo.lng],
                    ]}
                    pathOptions={{ color, weight: 4, opacity: 0.85 }}
                  >
                    <LeafletTooltip sticky>
                      <div className="text-xs">
                        <strong>{c.conduitCode}</strong> ({c.fromNodeCode} → {c.toNodeCode})<br />
                        Shape: {c.shape} · Length: {c.lengthM} m<br />
                        {cSum ? `Peak Flow: ${cSum.maxFlowCms} cms · Capacity Ratio: ${(cSum.capacityRatio * 100).toFixed(1)}%` : 'No run selected'}
                      </div>
                    </LeafletTooltip>
                  </Polyline>
                );
              })}

            {showNodes &&
              drainage.nodes.map((n) => {
                const nSum = activeRun?.results?.nodesSummary.find((x) => x.nodeCode === n.nodeCode);
                const isStorage =
                  n.nodeType === 'STORAGE' ||
                  Boolean(activeScenario?.interventions.some((iv) => iv.interventionType === 'DETENTION_STORAGE' && iv.targetId === n.nodeCode));
                const isFlooded = Boolean(nSum && (nSum.floodingVolumeM3 > 0 || nSum.surcharged));
                const fill =
                  showFloodRisk && isFlooded
                    ? '#dc2626'
                    : n.nodeType === 'OUTFALL'
                      ? '#059669'
                      : isStorage
                        ? '#334155'
                        : '#0284c7';
                return (
                  <CircleMarker
                    key={n.nodeCode}
                    center={[n.lat, n.lng]}
                    radius={n.nodeType === 'OUTFALL' || isStorage ? 9 : 7}
                    pathOptions={{ color: '#0f172a', weight: 1.5, fillColor: fill, fillOpacity: 0.9 }}
                  >
                    <LeafletTooltip>
                      <div className="text-xs">
                        <strong>{n.nodeCode}</strong> ({isStorage ? 'DETENTION/STORAGE' : n.nodeType})<br />
                        Invert: {n.invertElevM} m · Max Depth: {n.maxDepthM} m<br />
                        {nSum
                          ? `Sim Max Depth: ${nSum.maxDepthM} m · Flood Vol: ${nSum.floodingVolumeM3} m3`
                          : `Provenance: ${n.provenanceLabel}`}
                      </div>
                    </LeafletTooltip>
                  </CircleMarker>
                );
              })}
          </MapContainer>
        </div>

        {/* Scientific Provenance Legend */}
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs sm:grid-cols-4">
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-full bg-emerald-600" />
            <span>Outfall / Discharge Point</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-full bg-slate-700" />
            <span>Detention / Storage Node</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-3 w-3 rounded-full bg-red-600" />
            <span>Simulated Surcharge / Flooded</span>
          </div>
          <div className="flex items-center gap-2">
            <Layers className="h-3.5 w-3.5 text-cyan-700" />
            <span>{drainage.conduits.length} Conduits · {drainage.subcatchments.length} Subcatchments</span>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-2 text-xs text-slate-600">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
          <span>
            Map separates physical provenance ({model.provenance.drainageOrigin}) from simulated hydraulic states ({activeRun ? activeRun.status : 'No simulation active'}).
          </span>
        </div>
      </Panel>
    </div>
  );
};
