/**
 * Provider-agnostic Repository Contract for EcoSphere AI.
 * Follows Blueprint §20.7 & §20.9: UI modules read from this interface so
 * Firebase / Firestore / REST adapters can replace DemoRepository cleanly.
 */

import type {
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
} from './types';

export interface RepositoryEnvironmentInfo {
  adapterName: 'demo' | 'firebase' | 'api';
  isDemoMode: boolean;
  bannerText: string;
}

export class RepositoryError extends Error {
  readonly code: 'NETWORK' | 'UNAVAILABLE' | 'PERMISSION_DENIED' | 'NOT_FOUND';

  constructor(
    code: 'NETWORK' | 'UNAVAILABLE' | 'PERMISSION_DENIED' | 'NOT_FOUND',
    message: string,
  ) {
    super(message);
    this.name = 'RepositoryError';
    this.code = code;
  }
}

export interface EcoSphereRepository {
  getEnvironmentInfo(): RepositoryEnvironmentInfo;

  getWaterMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]>;
  getAirMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]>;
  getSoilMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]>;
  getAllMeasurements(options?: RepositoryQueryOptions): Promise<MeasurementRecord[]>;

  getObservations(options?: RepositoryQueryOptions): Promise<ObservationRecord[]>;
  getStations(options?: RepositoryQueryOptions): Promise<StationRecord[]>;
  getDevices(options?: RepositoryQueryOptions): Promise<DeviceRecord[]>;

  getRiskAssessments(options?: RepositoryQueryOptions): Promise<RiskAssessmentRecord[]>;
  getForecasts(options?: RepositoryQueryOptions): Promise<ForecastSeriesRecord[]>;

  getCommunityReports(options?: RepositoryQueryOptions): Promise<CommunityReportRecord[]>;
  getVerificationRecords(options?: RepositoryQueryOptions): Promise<VerificationRecord[]>;

  getTrees(options?: RepositoryQueryOptions): Promise<TreeRecord[]>;
  getInterventions(options?: RepositoryQueryOptions): Promise<InterventionRecord[]>;
  getImpactRecords(options?: RepositoryQueryOptions): Promise<ImpactRecord[]>;

  getImageryScenes(options?: RepositoryQueryOptions): Promise<ImagerySceneRecord[]>;
  getResearchItems(options?: RepositoryQueryOptions): Promise<ResearchItemRecord[]>;
  getResearchItemById(
    id: string,
    options?: RepositoryQueryOptions,
  ): Promise<ResearchItemRecord | null>;
  getResearcherProfiles(options?: RepositoryQueryOptions): Promise<ResearcherProfileRecord[]>;
  getResearcherProfileById(
    id: string,
    options?: RepositoryQueryOptions,
  ): Promise<ResearcherProfileRecord | null>;
  getNotifications(options?: RepositoryQueryOptions): Promise<NotificationRecord[]>;

  getMapFeatures(options?: RepositoryQueryOptions): Promise<MapFeatureMarker[]>;
}
