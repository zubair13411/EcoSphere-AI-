/**
 * Deterministic Demo Repository Adapter.
 * Implements EcoSphereRepository using fictional fixtures from demoFixtures.ts.
 */

import {
  RepositoryError,
  type EcoSphereRepository,
  type RepositoryEnvironmentInfo,
} from '../repository';
import type {
  BaseDataRecord,
  CommunityReportRecord,
  DeviceRecord,
  ForecastSeriesRecord,
  ImagerySceneRecord,
  ImpactRecord,
  InterventionRecord,
  MapFeatureMarker,
  MeasurementRecord,
  NotificationRecord,
  ObservationRecord,
  RepositoryQueryOptions,
  ResearcherProfileRecord,
  ResearchItemRecord,
  RiskAssessmentRecord,
  StationRecord,
  TreeRecord,
  VerificationRecord,
} from '../types';
import {
  DEMO_AIR_MEASUREMENTS,
  DEMO_DEVICES,
  DEMO_FORECASTS,
  DEMO_IMAGERY_SCENES,
  DEMO_IMPACT_RECORDS,
  DEMO_INTERVENTIONS,
  DEMO_NOTIFICATIONS,
  DEMO_OBSERVATIONS,
  DEMO_REPORTS,
  DEMO_RESEARCH_ITEMS,
  DEMO_RESEARCHERS,
  DEMO_RISK_ASSESSMENTS,
  DEMO_SOIL_MEASUREMENTS,
  DEMO_STATIONS,
  DEMO_TREES,
  DEMO_VERIFICATIONS,
  DEMO_WATER_MEASUREMENTS,
} from './demoFixtures';

async function applyQueryControls<T extends BaseDataRecord>(
  items: readonly T[],
  options?: RepositoryQueryOptions,
): Promise<T[]> {
  if (options?.simulateDelayMs && options.simulateDelayMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, options.simulateDelayMs));
  }

  if (options?.simulateFailure === 'network') {
    throw new RepositoryError(
      'NETWORK',
      'Could not load demo records (simulated network failure).',
    );
  }
  if (options?.simulateFailure === 'unavailable') {
    throw new RepositoryError(
      'UNAVAILABLE',
      'This data source is currently not connected in the prototype.',
    );
  }

  if (options?.forceEmpty) {
    return [];
  }

  return items.filter((item) => {
    if (options?.includeSimulated === false && item.isSimulated) {
      return false;
    }
    if (options?.origin && item.origin !== options.origin) {
      return false;
    }
    if (options?.quality && item.quality !== options.quality) {
      return false;
    }
    if (options?.reviewState && item.reviewState !== options.reviewState) {
      return false;
    }
    if (options?.areaCode && item.location?.areaCode !== options.areaCode) {
      return false;
    }
    return true;
  });
}

export class DemoRepository implements EcoSphereRepository {
  getEnvironmentInfo(): RepositoryEnvironmentInfo {
    return {
      adapterName: 'demo',
      isDemoMode: true,
      bannerText: 'Sample environmental dataset active.',
    };
  }

  async getWaterMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    return applyQueryControls(DEMO_WATER_MEASUREMENTS, options);
  }

  async getAirMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    return applyQueryControls(DEMO_AIR_MEASUREMENTS, options);
  }

  async getSoilMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    return applyQueryControls(DEMO_SOIL_MEASUREMENTS, options);
  }

  async getAllMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]> {
    const all = [
      ...DEMO_WATER_MEASUREMENTS,
      ...DEMO_AIR_MEASUREMENTS,
      ...DEMO_SOIL_MEASUREMENTS,
    ].filter((m) => (options?.domain ? m.domain === options.domain : true));
    return applyQueryControls(all, options);
  }

  async getObservations(options?: RepositoryQueryOptions): Promise<ObservationRecord[]> {
    const filtered = options?.category
      ? DEMO_OBSERVATIONS.filter((o) => o.category === options.category)
      : DEMO_OBSERVATIONS;
    return applyQueryControls(filtered, options);
  }

  async getStations(options?: RepositoryQueryOptions): Promise<StationRecord[]> {
    const filtered = options?.domain
      ? DEMO_STATIONS.filter((s) => s.domain === options.domain)
      : DEMO_STATIONS;
    return applyQueryControls(filtered, options);
  }

  async getDevices(options?: RepositoryQueryOptions): Promise<DeviceRecord[]> {
    return applyQueryControls(DEMO_DEVICES, options);
  }

  async getRiskAssessments(options?: RepositoryQueryOptions): Promise<RiskAssessmentRecord[]> {
    const filtered = options?.category
      ? DEMO_RISK_ASSESSMENTS.filter((r) => r.category === options.category)
      : DEMO_RISK_ASSESSMENTS;
    return applyQueryControls(filtered, options);
  }

  async getForecasts(options?: RepositoryQueryOptions): Promise<ForecastSeriesRecord[]> {
    return applyQueryControls(DEMO_FORECASTS, options);
  }

  async getCommunityReports(options?: RepositoryQueryOptions): Promise<CommunityReportRecord[]> {
    const filtered = options?.category
      ? DEMO_REPORTS.filter((r) => r.category === options.category)
      : DEMO_REPORTS;
    return applyQueryControls(filtered, options);
  }

  async getVerificationRecords(options?: RepositoryQueryOptions): Promise<VerificationRecord[]> {
    return applyQueryControls(DEMO_VERIFICATIONS, options);
  }

  async getTrees(options?: RepositoryQueryOptions): Promise<TreeRecord[]> {
    return applyQueryControls(DEMO_TREES, options);
  }

  async getInterventions(options?: RepositoryQueryOptions): Promise<InterventionRecord[]> {
    const filtered = options?.category
      ? DEMO_INTERVENTIONS.filter((i) => i.category === options.category)
      : DEMO_INTERVENTIONS;
    return applyQueryControls(filtered, options);
  }

  async getImpactRecords(options?: RepositoryQueryOptions): Promise<ImpactRecord[]> {
    return applyQueryControls(DEMO_IMPACT_RECORDS, options);
  }

  async getImageryScenes(options?: RepositoryQueryOptions): Promise<ImagerySceneRecord[]> {
    return applyQueryControls(DEMO_IMAGERY_SCENES, options);
  }

  async getResearchItems(options?: RepositoryQueryOptions): Promise<ResearchItemRecord[]> {
    return applyQueryControls(DEMO_RESEARCH_ITEMS, options);
  }

  async getResearchItemById(
    id: string,
    options?: RepositoryQueryOptions,
  ): Promise<ResearchItemRecord | null> {
    const items = await applyQueryControls(DEMO_RESEARCH_ITEMS, options);
    return items.find((item) => item.id === id) ?? null;
  }

  async getResearcherProfiles(options?: RepositoryQueryOptions): Promise<ResearcherProfileRecord[]> {
    if (options?.simulateFailure === 'network') {
      throw new RepositoryError('NETWORK', 'Failed to load demo researcher profiles.');
    }
    if (options?.forceEmpty) {
      return [];
    }
    return [...DEMO_RESEARCHERS];
  }

  async getResearcherProfileById(
    id: string,
    options?: RepositoryQueryOptions,
  ): Promise<ResearcherProfileRecord | null> {
    const profiles = await this.getResearcherProfiles(options);
    return profiles.find((profile) => profile.id === id) ?? null;
  }

  async getNotifications(options?: RepositoryQueryOptions): Promise<NotificationRecord[]> {
    if (options?.simulateFailure === 'network') {
      throw new RepositoryError('NETWORK', 'Failed to load demo notifications.');
    }
    if (options?.forceEmpty) {
      return [];
    }
    return [...DEMO_NOTIFICATIONS];
  }

  async getMapFeatures(options?: RepositoryQueryOptions): Promise<MapFeatureMarker[]> {
    if (options?.simulateFailure === 'network') {
      throw new RepositoryError('NETWORK', 'Failed to load demo map layers.');
    }
    if (options?.simulateFailure === 'unavailable') {
      throw new RepositoryError('UNAVAILABLE', 'Map data service is unavailable.');
    }
    if (options?.forceEmpty) {
      return [];
    }

    const features: MapFeatureMarker[] = [];

    // Stations layer
    for (const station of DEMO_STATIONS) {
      if (!station.location) continue;
      features.push({
        id: `map-${station.id}`,
        layer: 'stations',
        title: station.name,
        subtitle: `${station.domain.toUpperCase()} station`,
        location: station.location,
        origin: station.origin,
        reviewState: station.reviewState,
        quality: station.quality,
        stationStatus: station.status,
        deviceMode: station.mode,
        isDemo: station.isDemo,
        isSimulated: station.isSimulated,
        observedAt: station.observedAt,
        sourceName: station.sourceName,
        linkedRoute: `/app/monitoring/${station.domain}/${station.id}`,
      });
    }

    // Water latest point
    const waterPh = DEMO_WATER_MEASUREMENTS[0];
    if (waterPh.location) {
      features.push({
        id: `map-${waterPh.id}`,
        layer: 'water',
        title: 'Sample Creek pH & DO',
        subtitle: waterPh.sourceName ?? undefined,
        location: { ...waterPh.location, lat: 51.454, lng: -0.946 },
        origin: waterPh.origin,
        reviewState: waterPh.reviewState,
        quality: waterPh.quality,
        isDemo: waterPh.isDemo,
        isSimulated: waterPh.isSimulated,
        observedAt: waterPh.observedAt,
        sourceName: waterPh.sourceName,
        latestMetric: {
          parameter: waterPh.parameter,
          value: waterPh.value,
          unit: waterPh.unit,
        },
        linkedRoute: `/app/monitoring/water/${waterPh.stationId}`,
      });
    }

    // Air latest point (simulated)
    const airPm = DEMO_AIR_MEASUREMENTS[0];
    if (airPm.location) {
      features.push({
        id: `map-${airPm.id}`,
        layer: 'air',
        title: 'Particulate PM2.5 Reading (Simulated)',
        subtitle: airPm.sourceName ?? undefined,
        location: { ...airPm.location, lat: 51.473, lng: -0.913 },
        origin: airPm.origin,
        reviewState: airPm.reviewState,
        quality: airPm.quality,
        deviceMode: 'SIMULATED',
        isDemo: airPm.isDemo,
        isSimulated: airPm.isSimulated,
        observedAt: airPm.observedAt,
        sourceName: airPm.sourceName,
        latestMetric: {
          parameter: airPm.parameter,
          value: airPm.value,
          unit: airPm.unit,
        },
        linkedRoute: `/app/monitoring/air/${airPm.stationId}`,
      });
    }

    // Soil latest point
    const soilMoist = DEMO_SOIL_MEASUREMENTS[0];
    if (soilMoist.location) {
      features.push({
        id: `map-${soilMoist.id}`,
        layer: 'soil',
        title: 'Terrace Soil Moisture (15 cm)',
        subtitle: soilMoist.sourceName ?? undefined,
        location: soilMoist.location,
        origin: soilMoist.origin,
        reviewState: soilMoist.reviewState,
        quality: soilMoist.quality,
        isDemo: soilMoist.isDemo,
        isSimulated: soilMoist.isSimulated,
        observedAt: soilMoist.observedAt,
        sourceName: soilMoist.sourceName,
        latestMetric: {
          parameter: soilMoist.parameter,
          value: soilMoist.value,
          unit: soilMoist.unit,
        },
        linkedRoute: `/app/monitoring/soil/${soilMoist.stationId}`,
      });
    }

    // Community reports layer
    for (const report of DEMO_REPORTS) {
      if (!report.location) continue;
      features.push({
        id: `map-${report.id}`,
        layer: 'reports',
        title: report.title,
        subtitle: `${report.category} report`,
        location: report.location,
        origin: report.origin,
        reviewState: report.reviewState,
        quality: report.quality,
        isDemo: report.isDemo,
        isSimulated: report.isSimulated,
        observedAt: report.observedAt,
        sourceName: report.sourceName,
        linkedRoute: `/app/reports/${report.id}`,
      });
    }

    // Trees overlay
    for (const tree of DEMO_TREES) {
      if (!tree.location) continue;
      features.push({
        id: `map-${tree.id}`,
        layer: 'trees',
        title: `${tree.treeCode} · ${tree.speciesCommon ?? 'Unidentified species'}`,
        subtitle: 'Tree registry point',
        location: tree.location,
        origin: tree.origin,
        reviewState: tree.reviewState,
        quality: tree.quality,
        isDemo: tree.isDemo,
        isSimulated: tree.isSimulated,
        observedAt: tree.observedAt,
        sourceName: tree.sourceName,
        linkedRoute: `/app/trees/${tree.id}`,
      });
    }

    // Interventions overlay
    for (const intervention of DEMO_INTERVENTIONS) {
      if (!intervention.location) continue;
      features.push({
        id: `map-${intervention.id}`,
        layer: 'interventions',
        title: intervention.title,
        subtitle: `Stage: ${intervention.stage.replace('_', ' ')}`,
        location: intervention.location,
        origin: intervention.origin,
        reviewState:
          intervention.verificationState === 'COMMUNITY_VERIFIED'
            ? 'COMMUNITY_VERIFIED'
            : 'NOT_REVIEWED',
        quality: intervention.quality,
        isDemo: intervention.isDemo,
        isSimulated: intervention.isSimulated,
        observedAt: intervention.observedAt,
        sourceName: intervention.sourceName,
        linkedRoute: `/app/interventions/${intervention.id}`,
      });
    }

    return features.filter((f) => {
      if (options?.includeSimulated === false && f.isSimulated) return false;
      if (options?.areaCode && f.location.areaCode !== options.areaCode) return false;
      if (options?.origin && f.origin !== options.origin) return false;
      return true;
    });
  }
}

export const defaultDemoRepository: EcoSphereRepository = new DemoRepository();
