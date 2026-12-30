import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import type { MonitoringLocationRecord } from '../../server/blueprints/blueprintTypes';

interface BlueprintSiteMapProps {
  boundaryGeoJson: Record<string, unknown> | null;
  latitude: number | null;
  longitude: number | null;
  locations?: MonitoringLocationRecord[];
  heightClassName?: string;
}

export const BlueprintSiteMap: React.FC<BlueprintSiteMapProps> = ({
  boundaryGeoJson,
  latitude,
  longitude,
  locations = [],
  heightClassName = 'h-72',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);

  const hasSpatialData =
    Boolean(boundaryGeoJson) ||
    (latitude !== null && longitude !== null) ||
    locations.length > 0;

  useEffect(() => {
    if (!containerRef.current || !hasSpatialData) return;

    if (mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
    }

    const defaultCenter: [number, number] =
      latitude !== null && longitude !== null
        ? [latitude, longitude]
        : locations.length > 0
          ? [locations[0].latitude, locations[0].longitude]
          : [0, 0];

    const map = L.map(containerRef.current, {
      center: defaultCenter,
      zoom: 12,
      scrollWheelZoom: false,
    });
    mapRef.current = map;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const bounds = L.latLngBounds([]);

    if (boundaryGeoJson) {
      try {
        const layer = L.geoJSON(boundaryGeoJson as unknown as GeoJSON.GeoJsonObject, {
          style: {
            color: '#2F6F4E',
            weight: 2.5,
            fillColor: '#2F6F4E',
            fillOpacity: 0.16,
          },
        }).addTo(map);
        const layerBounds = layer.getBounds();
        if (layerBounds.isValid()) {
          bounds.extend(layerBounds);
        }
      } catch {
        // Ignore malformed geometry preview safely
      }
    }

    if (latitude !== null && longitude !== null) {
      L.circleMarker([latitude, longitude], {
        radius: 6,
        color: '#235B6E',
        fillColor: '#235B6E',
        fillOpacity: 0.85,
        weight: 2,
      })
        .bindPopup('Site reference / centroid')
        .addTo(map);
      bounds.extend([latitude, longitude]);
    }

    for (const loc of locations) {
      L.circleMarker([loc.latitude, loc.longitude], {
        radius: 5,
        color: '#B56B1F',
        fillColor: '#B56B1F',
        fillOpacity: 0.9,
        weight: 2,
      })
        .bindPopup(`${loc.name} (${loc.stationStatus})`)
        .addTo(map);
      bounds.extend([loc.latitude, loc.longitude]);
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
    }

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [boundaryGeoJson, hasSpatialData, latitude, longitude, locations]);

  if (!hasSpatialData) {
    return (
      <div className={`flex ${heightClassName} w-full items-center justify-center rounded-xl border border-dashed border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-6 text-center text-sm text-[var(--color-ink-muted)]`}>
        No validated coordinates, monitoring stations, or GeoJSON boundary supplied yet. Map preview renders real user-supplied geometry only.
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`${heightClassName} w-full overflow-hidden rounded-xl border border-[var(--color-border)]`}
      aria-label="Site boundary and monitoring station map"
    />
  );
};
