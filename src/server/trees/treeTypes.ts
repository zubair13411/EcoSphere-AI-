export type TreeCondition = 'Healthy-looking' | 'Stressed' | 'Damaged' | 'Dead' | 'Not found';

export type IdentificationConfidence = 'Certain' | 'Probable' | 'Unknown';

export type TreeProvenance = 'COMMUNITY-REPORTED' | 'MEASURED';

export type MaintenanceActivity = 'watering' | 'mulching' | 'protection' | 'pruning' | 'other';

export interface TreeRecordServer {
  id: string;
  systemId: string;
  commonName: string;
  scientificName: string;
  identificationConfidence: IdentificationConfidence;
  physicalTag: string | null;
  plantingDate: string; // YYYY-MM-DD or 'Existing tree'
  plantingCampaign: string | null;
  planterDisplay: string;
  ownerUid: string;
  latitude: number;
  longitude: number;
  siteNote: string;
  condition: TreeCondition;
  provenance: TreeProvenance;
  photoUrl: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TreeObservationRecord {
  id: string;
  treeId: string;
  observerUid: string;
  observationDate: string;
  condition: TreeCondition;
  heightM: number | null;
  stemDiameterCm: number | null;
  notes: string;
  photoUrl: string | null;
  createdAt: string;
}

export interface TreeMaintenanceRecord {
  id: string;
  treeId: string;
  maintainerUid: string;
  maintenanceDate: string;
  activity: MaintenanceActivity;
  notes: string;
  createdAt: string;
}

export interface TreeSummaryStats {
  registeredCount: number;
  dueForCheckCount: number;
  aliveCount: number;
  notFoundCount: number;
  checkedCount: number;
  survivalSentence: string;
}
