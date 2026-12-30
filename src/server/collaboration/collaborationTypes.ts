export type OrganizationType =
  | 'RESEARCH_INSTITUTION'
  | 'SCHOOL'
  | 'UNIVERSITY'
  | 'LABORATORY'
  | 'ENVIRONMENTAL_ORG'
  | 'NGO'
  | 'INDEPENDENT_GROUP'
  | 'GOVERNMENT_AGENCY'
  | 'PARTNER';

export type OrganizationStatus = 'ACTIVE' | 'ARCHIVED';
export type OrganizationVerificationStatus = 'UNVERIFIED' | 'VERIFIED';

export type MembershipStatus = 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REMOVED';

export type OrgRole =
  | 'OWNER'
  | 'ADMIN'
  | 'MEMBER'
  | 'EDUCATION_COORDINATOR'
  | 'LAB_CONTRIBUTOR'
  | 'EXTERNAL_COLLABORATOR'
  | 'VIEWER';

export type WorkspaceVisibility = 'PRIVATE' | 'ORGANIZATION' | 'SHARED';
export type WorkspaceStatus = 'ACTIVE' | 'ARCHIVED';
export type WorkspaceRole = 'ADMIN' | 'RESEARCHER' | 'CONTRIBUTOR' | 'VIEWER';

export type ProjectStatus = 'DRAFT' | 'ACTIVE' | 'ON_HOLD' | 'COMPLETED' | 'ARCHIVED';
export type ProjectRole =
  | 'LEAD'
  | 'RESEARCHER'
  | 'LAB_CONTRIBUTOR'
  | 'EDUCATION_COORDINATOR'
  | 'EXTERNAL_COLLABORATOR'
  | 'VIEWER';

export type InvitationTargetType = 'ORGANIZATION' | 'WORKSPACE' | 'PROJECT';
export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'EXPIRED' | 'REVOKED';

export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TaskStatus = 'BACKLOG' | 'TODO' | 'IN_PROGRESS' | 'BLOCKED' | 'IN_REVIEW' | 'DONE';
export type TaskAssignmentRole = 'PRIMARY_OWNER' | 'COLLABORATOR';

export type MilestoneStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'AT_RISK' | 'COMPLETED' | 'CANCELLED';

export type EvidenceSourceType = 'UPLOAD' | 'ECOSPHERE_REF';
export type EvidenceAccessLevel = 'PRIVATE' | 'PROJECT' | 'WORKSPACE' | 'ORGANIZATION' | 'SPECIFIC';
export type EvidenceAvailabilityStatus = 'ACTIVE' | 'MISSING' | 'ARCHIVED';
export type EvidenceCapability =
  | 'VIEW_META'
  | 'VIEW'
  | 'DOWNLOAD'
  | 'COMMENT'
  | 'ATTACH'
  | 'MANAGE_SHARING';

export type EvidenceGranteeType = 'USER' | 'ORGANIZATION' | 'WORKSPACE' | 'PROJECT';
export type EvidenceGrantStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED';
export type EvidencePermissionEventType =
  | 'GRANTED'
  | 'MODIFIED'
  | 'REVOKED'
  | 'EXPIRED'
  | 'VIEWED'
  | 'DOWNLOADED'
  | 'DENIED';

export type AuditOutcome = 'ALLOW' | 'DENY' | 'SUCCESS' | 'FAILURE';

export interface CollabUser {
  id: string;
  email: string;
  displayName: string;
  firebaseUid: string | null;
  authProvider: 'LOCAL_ARGON2ID' | 'FIREBASE_LINKED' | 'HYBRID';
  emailVerified: boolean;
  platformRoles: string[];
  affiliation: string;
  bio: string;
  status: 'ACTIVE' | 'SUSPENDED';
  createdAt: string;
  updatedAt: string;
}

export interface CollabPrincipal {
  userId: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  platformRoles: string[];
  authMethod: 'LOCAL_SESSION' | 'FIREBASE_JWT' | 'TEST_HARNESS';
  sessionId: string | null;
  firebaseUid: string | null;
}

export interface OrganizationRecord {
  id: string;
  slug: string;
  name: string;
  orgType: OrganizationType;
  description: string;
  country: string;
  location: string;
  website: string | null;
  contactEmail: string | null;
  logoUrl: string | null;
  status: OrganizationStatus;
  verificationStatus: OrganizationVerificationStatus;
  ownerUserId: string;
  createdAt: string;
  updatedAt: string;
  memberCount?: number;
  workspaceCount?: number;
  projectCount?: number;
  myRole?: OrgRole | null;
  myStatus?: MembershipStatus | null;
}

export interface WorkspaceRecord {
  id: string;
  organizationId: string;
  organizationName?: string;
  name: string;
  description: string;
  purpose: string;
  adminUserId: string;
  visibility: WorkspaceVisibility;
  status: WorkspaceStatus;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  memberCount?: number;
  projectCount?: number;
  myRole?: WorkspaceRole | null;
}

export interface ProjectRecord {
  id: string;
  workspaceId: string;
  workspaceName?: string;
  organizationId: string;
  organizationName?: string;
  name: string;
  description: string;
  objectives: string;
  researchQuestions: string[];
  leadUserId: string;
  leadName?: string;
  category: string;
  environmentalDomains: string[];
  startDate: string | null;
  targetEndDate: string | null;
  status: ProjectStatus;
  createdAt: string;
  updatedAt: string;
  lastActivityAt: string;
  memberCount?: number;
  taskCount?: number;
  completedTaskCount?: number;
  milestoneCount?: number;
  evidenceCount?: number;
  myRole?: ProjectRole | null;
  collaboratingInstitutions?: Array<{ id: string; name: string }>;
}

export interface TaskRecord {
  id: string;
  projectId: string;
  projectName?: string;
  workspaceId?: string;
  organizationId?: string;
  milestoneId: string | null;
  milestoneTitle?: string | null;
  title: string;
  description: string;
  creatorUserId: string;
  primaryOwnerUserId: string;
  primaryOwnerName?: string;
  priority: TaskPriority;
  status: TaskStatus;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  collaborators?: Array<{ userId: string; displayName: string; email: string }>;
  blockedBy?: Array<{ taskId: string; title: string; status: TaskStatus }>;
  blocking?: Array<{ taskId: string; title: string; status: TaskStatus }>;
}

export interface MilestoneRecord {
  id: string;
  projectId: string;
  projectName?: string;
  title: string;
  description: string;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  status: MilestoneStatus;
  ownerUserId: string;
  ownerName?: string;
  requiresEvidence: boolean;
  requiresLeadApproval: boolean;
  approvedByUserId: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  progressPercent: number | null;
  totalTasks: number;
  completedTasks: number;
  linkedEvidenceCount: number;
  dependsOnMilestoneIds?: string[];
}

export interface EvidenceItemRecord {
  id: string;
  projectId: string;
  projectName?: string;
  workspaceId: string;
  organizationId: string;
  title: string;
  description: string;
  category: string;
  sourceType: EvidenceSourceType;
  sourceModule: string | null;
  sourceRecordId: string | null;
  uploadedByUserId: string;
  uploadedByName?: string;
  accessLevel: EvidenceAccessLevel;
  currentVersion: number;
  availabilityStatus: EvidenceAvailabilityStatus;
  malwareScanStatus: string;
  createdAt: string;
  updatedAt: string;
  latestVersion?: {
    versionNumber: number;
    originalFileName: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
    sha256: string | null;
    versionNotes: string | null;
    createdAt: string;
  } | null;
  myCapabilities?: EvidenceCapability[];
}

export interface EvidenceGrantRecord {
  id: string;
  evidenceId: string;
  granteeType: EvidenceGranteeType;
  granteeId: string;
  granteeLabel?: string;
  grantedByUserId: string;
  grantedByName?: string;
  capabilities: EvidenceCapability[];
  reason: string;
  expiresAt: string | null;
  status: EvidenceGrantStatus;
  revokedAt: string | null;
  revokedByUserId: string | null;
  revocationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CollaborationInsight {
  id: string;
  category:
    | 'TASK_BOTTLENECK'
    | 'MILESTONE_RISK'
    | 'EVIDENCE_COVERAGE'
    | 'LOW_ACTIVITY'
    | 'PERMISSION_REVIEW'
    | 'WORKLOAD';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  title: string;
  explanation: string;
  ruleDescription: string;
  targetType: 'PROJECT' | 'TASK' | 'MILESTONE' | 'EVIDENCE';
  targetId: string;
  targetLabel: string;
  destinationTab: string;
  metricValue?: string;
}

export interface EcoSphereSourceSummary {
  moduleId: string;
  moduleName: string;
  status: 'AVAILABLE' | 'UNAVAILABLE';
  recordCount: number;
  note?: string;
}

export interface EcoSphereSourceCandidate {
  sourceModule: string;
  sourceRecordType: string;
  sourceRecordId: string;
  title: string;
  summary: string;
  status: string;
  updatedAt: string;
  routePath: string;
}

export interface CollaborationEngineStatus {
  postgresMode: 'pg-external' | 'pglite-embedded' | 'pglite-memory';
  postgresConnected: boolean;
  postgresVersion: string | null;
  openSourceAuthEnabled: boolean;
  passwordAlgorithm: 'argon2id';
  firebaseIdentityBridgeEnabled: boolean;
  emailDeliveryConfigured: boolean;
  emailDeliveryNote: string;
  malwareScanningAvailable: boolean;
  malwareScanningNote: string;
  maxUploadBytes: number;
  migrationVersion: string;
}
