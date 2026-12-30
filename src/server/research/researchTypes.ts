export type ResearchType = 'article' | 'report' | 'dataset' | 'project' | 'publication';

export type PeerReviewStatus =
  | 'Peer-reviewed'
  | 'Preprint'
  | 'Platform sample — not peer-reviewed';

export type ResearchAvailability = 'Metadata only' | 'Open sample' | 'Request required';

export type SubmissionStatus = 'DRAFT' | 'SUBMITTED' | 'PUBLISHED' | 'REJECTED';

export interface ResearchVariableDefinition {
  name: string;
  description: string;
  unit: string;
  type: 'number' | 'string' | 'timestamp' | 'code';
  missingCode: string;
}

export interface ResearchFileAsset {
  name: string;
  format: string;
  sizeLabel: string;
  isAvailable: boolean;
}

export interface ResearchItemRecordServer {
  id: string;
  type: ResearchType;
  title: string;
  authors: string[];
  publishedOn?: string;
  peerReviewStatus: PeerReviewStatus;
  licence: string;
  abstract: string;
  researchCategory?: string;
  region?: string;
  year?: number;
  availability?: ResearchAvailability;
  sourceUrl?: string | null;
  hasBrokenSourceLink?: boolean;
  doi?: string | null;
  collectionMethod?: string;
  updateFrequency?: string;
  lastUpdated?: string;
  limitations?: string;
  variableDictionary?: ResearchVariableDefinition[];
  previewRows?: Array<Record<string, string | number | null>>;
  files?: ResearchFileAsset[];
  bodySections?: Array<{ id: string; heading: string; paragraphs: string[] }>;
  figures?: Array<{ caption: string; description: string; isIllustrative: boolean }>;
  references?: string[];
  relatedDatasetIds?: string[];
  relatedInterventionIds?: string[];
  researcherIds?: string[];
  projectAim?: string;
  projectStatus?: 'Planned' | 'Active' | 'Paused' | 'Completed';
  projectTeam?: Array<{ name: string; role: string; affiliation: string }>;
  projectMilestones?: Array<{ date: string; title: string; state: 'done' | 'in_progress' | 'planned' }>;
  projectOutputs?: Array<{ title: string; type: string; route: string }>;
  versions?: Array<{ version: string; date: string; summary: string }>;
  variables?: string[];
  coverage?: string;
  origin: 'MEASURED' | 'IMPORTED' | 'COMMUNITY_REPORTED' | 'CALCULATED' | 'INFERRED' | 'UNAVAILABLE';
  sourceName: string | null;
  observedAt: string;
  isSimulated: boolean;
  quality: 'GOOD' | 'SUSPECT' | 'POOR' | 'MISSING' | 'NOT_ASSESSED';
  isDemo: boolean;
  status: SubmissionStatus;
  submitterUid: string | null;
  reviewerNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ResearcherProfileRecordServer {
  id: string;
  userUid?: string;
  name: string;
  selfDeclaredAffiliation: string;
  expertise: string[];
  bio: string;
  regionFocus: string;
  authoredItemIds: string[];
  isDemo: boolean;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserSavedItemRecord {
  id: string;
  userUid: string;
  itemId: string;
  createdAt: string;
  item?: ResearchItemRecordServer;
}

export interface UserSavedSearchRecord {
  id: string;
  userUid: string;
  title: string;
  query: Record<string, any>;
  createdAt: string;
}

export interface ResearchSubmissionInput {
  type: ResearchType;
  title: string;
  authors: string[];
  abstract: string;
  licence: string;
  sourceUrl?: string | null;
  coverage?: string;
  researchCategory?: string;
  region?: string;
  year?: number;
  availability?: ResearchAvailability;
  doi?: string | null;
  collectionMethod?: string;
  updateFrequency?: string;
  limitations?: string;
  rightsConfirmed: boolean;
  variableDictionary?: ResearchVariableDefinition[];
  previewRows?: Array<Record<string, string | number | null>>;
  files?: ResearchFileAsset[];
}

export interface ResearchFacetsSummary {
  types: Record<string, number>;
  categories: Record<string, number>;
  regions: Record<string, number>;
  years: Record<string, number>;
  licences: Record<string, number>;
  availabilities: Record<string, number>;
  peerReviewStatuses: Record<string, number>;
  totalPublished: number;
}
