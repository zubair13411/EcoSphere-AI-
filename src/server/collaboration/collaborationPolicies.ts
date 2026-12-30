import crypto from 'node:crypto';
import path from 'node:path';
import type {
  CollaborationInsight,
  EvidenceAccessLevel,
  EvidenceCapability,
  EvidenceGranteeType,
  MilestoneStatus,
  OrgRole,
  ProjectRole,
  TaskPriority,
  TaskStatus,
  WorkspaceRole,
} from './collaborationTypes';

export const ORG_ROLE_RANK: Record<OrgRole, number> = {
  VIEWER: 1,
  EXTERNAL_COLLABORATOR: 2,
  LAB_CONTRIBUTOR: 3,
  EDUCATION_COORDINATOR: 3,
  MEMBER: 3,
  ADMIN: 4,
  OWNER: 5,
};

export const WORKSPACE_ROLE_RANK: Record<WorkspaceRole, number> = {
  VIEWER: 1,
  CONTRIBUTOR: 2,
  RESEARCHER: 3,
  ADMIN: 4,
};

export const PROJECT_ROLE_RANK: Record<ProjectRole, number> = {
  VIEWER: 1,
  EXTERNAL_COLLABORATOR: 2,
  EDUCATION_COORDINATOR: 3,
  LAB_CONTRIBUTOR: 3,
  RESEARCHER: 3,
  LEAD: 4,
};

export const ALL_EVIDENCE_CAPABILITIES: readonly EvidenceCapability[] = [
  'VIEW_META',
  'VIEW',
  'DOWNLOAD',
  'COMMENT',
  'ATTACH',
  'MANAGE_SHARING',
] as const;

export function canManageOrganization(role: OrgRole | null | undefined): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function canChangeOrgRole(
  actorRole: OrgRole | null | undefined,
  targetCurrentRole: OrgRole,
  newRole: OrgRole,
): boolean {
  if (!actorRole) return false;
  if (actorRole === 'OWNER') return true;
  if (actorRole === 'ADMIN') {
    return targetCurrentRole !== 'OWNER' && newRole !== 'OWNER';
  }
  return false;
}

export function canManageWorkspace(
  wsRole: WorkspaceRole | null | undefined,
  orgRole: OrgRole | null | undefined,
): boolean {
  if (wsRole === 'ADMIN') return true;
  return canManageOrganization(orgRole);
}

export function canManageProject(
  projectRole: ProjectRole | null | undefined,
  wsRole: WorkspaceRole | null | undefined,
  orgRole: OrgRole | null | undefined,
): boolean {
  if (projectRole === 'LEAD') return true;
  if (wsRole === 'ADMIN') return true;
  return canManageOrganization(orgRole);
}

export function canContributeToProject(role: ProjectRole | null | undefined): boolean {
  return Boolean(
    role &&
      (role === 'LEAD' ||
        role === 'RESEARCHER' ||
        role === 'LAB_CONTRIBUTOR' ||
        role === 'EDUCATION_COORDINATOR' ||
        role === 'EXTERNAL_COLLABORATOR'),
  );
}

export function canAssignTasks(
  projectRole: ProjectRole | null | undefined,
  wsRole: WorkspaceRole | null | undefined,
  orgRole: OrgRole | null | undefined,
): boolean {
  if (canManageProject(projectRole, wsRole, orgRole)) return true;
  return projectRole === 'RESEARCHER' || projectRole === 'EDUCATION_COORDINATOR';
}

export function canUpdateTaskStatus(
  projectRole: ProjectRole | null | undefined,
  isPrimaryOwner: boolean,
  isCollaborator: boolean,
): boolean {
  if (projectRole === 'LEAD') return true;
  if (isPrimaryOwner || isCollaborator) return projectRole !== 'VIEWER';
  return projectRole === 'RESEARCHER';
}

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  BACKLOG: ['TODO', 'IN_PROGRESS', 'BLOCKED'],
  TODO: ['BACKLOG', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'DONE'],
  IN_PROGRESS: ['TODO', 'BLOCKED', 'IN_REVIEW', 'DONE'],
  BLOCKED: ['TODO', 'IN_PROGRESS'],
  IN_REVIEW: ['IN_PROGRESS', 'BLOCKED', 'DONE'],
  DONE: ['IN_PROGRESS', 'IN_REVIEW'],
};

export function isValidTaskTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) return true;
  return ALLOWED_TASK_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Checks whether adding edge (taskId -> dependsOnTaskId) creates a cycle
 * or self-dependency inside the directed task dependency graph.
 */
export function wouldCreateDependencyCycle(
  taskId: string,
  dependsOnTaskId: string,
  existingEdges: Array<{ taskId: string; dependsOnTaskId: string }>,
): { cycle: boolean; reason?: string } {
  if (taskId === dependsOnTaskId) {
    return { cycle: true, reason: 'A task cannot depend on itself.' };
  }

  const adjacency = new Map<string, string[]>();
  for (const edge of existingEdges) {
    const list = adjacency.get(edge.taskId) ?? [];
    list.push(edge.dependsOnTaskId);
    adjacency.set(edge.taskId, list);
  }

  // If taskId is already reachable from dependsOnTaskId, adding taskId -> dependsOnTaskId closes a cycle.
  const stack = [dependsOnTaskId];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === taskId) {
      return {
        cycle: true,
        reason: 'Adding this dependency would create a circular dependency chain.',
      };
    }
    if (visited.has(current)) continue;
    visited.add(current);
    const neighbors = adjacency.get(current) ?? [];
    for (const next of neighbors) {
      if (!visited.has(next)) stack.push(next);
    }
  }

  return { cycle: false };
}

export interface MilestoneProgressResult {
  totalTasks: number;
  completedTasks: number;
  progressPercent: number | null;
}

export function calculateMilestoneProgress(
  tasks: Array<{ status: TaskStatus }>,
): MilestoneProgressResult {
  const totalTasks = tasks.length;
  if (totalTasks === 0) {
    return { totalTasks: 0, completedTasks: 0, progressPercent: null };
  }
  const completedTasks = tasks.filter((t) => t.status === 'DONE').length;
  return {
    totalTasks,
    completedTasks,
    progressPercent: Math.round((completedTasks / totalTasks) * 100),
  };
}

export function canCompleteMilestone(input: {
  requiresEvidence: boolean;
  linkedEvidenceCount: number;
  requiresLeadApproval: boolean;
  actorCanApprove: boolean;
  incompleteTaskCount: number;
}): { allowed: boolean; reason?: string } {
  if (input.incompleteTaskCount > 0) {
    return {
      allowed: false,
      reason: `Cannot complete milestone while ${input.incompleteTaskCount} linked task(s) remain incomplete.`,
    };
  }
  if (input.requiresEvidence && input.linkedEvidenceCount < 1) {
    return {
      allowed: false,
      reason: 'This milestone requires at least one linked evidence item before completion.',
    };
  }
  if (input.requiresLeadApproval && !input.actorCanApprove) {
    return {
      allowed: false,
      reason: 'Only a project lead, workspace admin, or organization admin may approve completion of this milestone.',
    };
  }
  return { allowed: true };
}

export interface EvidenceAccessInput {
  userId: string;
  isUploader: boolean;
  projectRole: ProjectRole | null;
  workspaceRole: WorkspaceRole | null;
  orgRole: OrgRole | null;
  orgStatusActive: boolean;
  accessLevel: EvidenceAccessLevel;
  evidenceOrgId: string;
  evidenceWorkspaceId: string;
  evidenceProjectId: string;
  userActiveOrgIds: string[];
  userActiveWorkspaceIds: string[];
  userActiveProjectIds: string[];
  grants: Array<{
    granteeType: EvidenceGranteeType;
    granteeId: string;
    capabilities: EvidenceCapability[];
    status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
    expiresAt: string | null;
  }>;
  nowMs?: number;
}

export function evaluateEvidenceCapabilities(input: EvidenceAccessInput): EvidenceCapability[] {
  const nowMs = input.nowMs ?? Date.now();
  const caps = new Set<EvidenceCapability>();

  // Owner/uploader or project/org/ws admins retain management capabilities unless org membership is inactive
  const isOwner = input.isUploader;
  const isAdminOfHierarchy =
    (input.orgStatusActive && canManageOrganization(input.orgRole)) ||
    input.workspaceRole === 'ADMIN' ||
    input.projectRole === 'LEAD';

  if (isOwner || isAdminOfHierarchy) {
    for (const c of ALL_EVIDENCE_CAPABILITIES) caps.add(c);
    return Array.from(caps);
  }

  // Baseline scope-level access (least privilege: VIEW_META + VIEW + COMMENT for project/ws/org members; download only via explicit capability or non-private member role)
  if (input.accessLevel === 'PROJECT' && input.projectRole) {
    caps.add('VIEW_META');
    caps.add('VIEW');
    if (input.projectRole !== 'VIEWER') {
      caps.add('DOWNLOAD');
      caps.add('COMMENT');
      caps.add('ATTACH');
    }
  } else if (input.accessLevel === 'WORKSPACE' && input.workspaceRole) {
    caps.add('VIEW_META');
    caps.add('VIEW');
    if (input.workspaceRole !== 'VIEWER') {
      caps.add('DOWNLOAD');
      caps.add('COMMENT');
    }
  } else if (input.accessLevel === 'ORGANIZATION' && input.orgStatusActive && input.orgRole) {
    caps.add('VIEW_META');
    caps.add('VIEW');
    if (input.orgRole !== 'VIEWER') {
      caps.add('COMMENT');
    }
  }

  // Apply explicit, active, non-expired grants (never overrides revoked/expired)
  for (const grant of input.grants) {
    if (grant.status !== 'ACTIVE') continue;
    if (grant.expiresAt) {
      const expMs = Date.parse(grant.expiresAt);
      if (Number.isFinite(expMs) && expMs <= nowMs) continue;
    }

    const matches =
      (grant.granteeType === 'USER' && grant.granteeId === input.userId) ||
      (grant.granteeType === 'ORGANIZATION' && input.userActiveOrgIds.includes(grant.granteeId)) ||
      (grant.granteeType === 'WORKSPACE' && input.userActiveWorkspaceIds.includes(grant.granteeId)) ||
      (grant.granteeType === 'PROJECT' && input.userActiveProjectIds.includes(grant.granteeId));

    if (!matches) continue;

    for (const cap of grant.capabilities) {
      caps.add(cap);
    }
  }

  // VIEW implies VIEW_META; DOWNLOAD does NOT automatically imply MANAGE_SHARING
  if (caps.has('VIEW') || caps.has('DOWNLOAD') || caps.has('COMMENT') || caps.has('ATTACH') || caps.has('MANAGE_SHARING')) {
    caps.add('VIEW_META');
  }

  return Array.from(caps);
}

export function normalizeCapabilities(raw: unknown): EvidenceCapability[] {
  if (!Array.isArray(raw)) return [];
  const allowed = new Set<string>(ALL_EVIDENCE_CAPABILITIES);
  const out = new Set<EvidenceCapability>();
  for (const item of raw) {
    if (typeof item === 'string' && allowed.has(item)) {
      out.add(item as EvidenceCapability);
    }
  }
  if (out.size > 0 && !out.has('VIEW_META')) {
    out.add('VIEW_META');
  }
  return Array.from(out);
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function generateOpaqueToken(prefix: string): { rawToken: string; tokenHash: string } {
  const rawToken = `${prefix}_${crypto.randomBytes(24).toString('hex')}`;
  return { rawToken, tokenHash: hashOpaqueToken(rawToken) };
}

export function sanitizeSlug(raw: string): string {
  const base = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `org-${crypto.randomBytes(3).toString('hex')}`;
}

export function sanitizeFileName(raw: string): string {
  const base = path.basename(raw).replace(/[\r\n\0\\/:*?"<>|]/g, '_').trim();
  const clean = base.replace(/\s+/g, '_').slice(0, 120);
  return clean || 'evidence.bin';
}

export interface FileValidationResult {
  valid: boolean;
  canonicalMimeType?: string;
  safeExtension?: string;
  error?: string;
}

const MAX_DEFAULT_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

export function getConfiguredMaxUploadBytes(): number {
  const raw = Number(process.env.F19_MAX_UPLOAD_BYTES || '');
  if (Number.isInteger(raw) && raw >= 1024 && raw <= 50 * 1024 * 1024) {
    return raw;
  }
  return MAX_DEFAULT_UPLOAD_BYTES;
}

function startsWithBytes(bytes: Uint8Array, sig: number[]): boolean {
  if (bytes.length < sig.length) return false;
  return sig.every((b, i) => bytes[i] === b);
}

function isProbablyUtf8Text(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 4096);
  for (let i = 0; i < sampleLen; i++) {
    const b = bytes[i];
    if (b === 0) return false;
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, sampleLen));
    return true;
  } catch {
    return false;
  }
}

/**
 * Magic-byte and extension allowlist validator for F19 research evidence files.
 * Rejects executables, scripts, HTML, and SVG to prevent active content delivery.
 */
export function validateEvidenceFile(input: {
  fileName: string;
  declaredMimeType: string;
  bytes: Uint8Array;
  maxBytes?: number;
}): FileValidationResult {
  const maxBytes = input.maxBytes ?? getConfiguredMaxUploadBytes();
  if (!input.bytes || input.bytes.byteLength === 0) {
    return { valid: false, error: 'Uploaded file is empty.' };
  }
  if (input.bytes.byteLength > maxBytes) {
    return {
      valid: false,
      error: `File exceeds the maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    };
  }

  const cleanName = sanitizeFileName(input.fileName);
  const ext = path.extname(cleanName).toLowerCase();
  const forbiddenExt = new Set(['.exe', '.sh', '.bat', '.cmd', '.js', '.mjs', '.ts', '.html', '.htm', '.svg', '.php', '.py', '.rb', '.jar', '.dll', '.so']);
  if (forbiddenExt.has(ext)) {
    return { valid: false, error: `File type "${ext}" is disallowed for security reasons.` };
  }

  // Reject executable magic bytes (ELF, MZ, Mach-O, shebang)
  if (
    startsWithBytes(input.bytes, [0x7f, 0x45, 0x4c, 0x46]) ||
    startsWithBytes(input.bytes, [0x4d, 0x5a]) ||
    startsWithBytes(input.bytes, [0x23, 0x21])
  ) {
    return { valid: false, error: 'Executable or script content is not permitted.' };
  }

  // PDF
  if (startsWithBytes(input.bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    if (ext && ext !== '.pdf') {
      return { valid: false, error: 'File extension does not match PDF file signature.' };
    }
    return { valid: true, canonicalMimeType: 'application/pdf', safeExtension: '.pdf' };
  }

  // PNG
  if (startsWithBytes(input.bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { valid: true, canonicalMimeType: 'image/png', safeExtension: '.png' };
  }

  // JPEG
  if (startsWithBytes(input.bytes, [0xff, 0xd8, 0xff])) {
    return { valid: true, canonicalMimeType: 'image/jpeg', safeExtension: '.jpg' };
  }

  // WEBP
  if (
    startsWithBytes(input.bytes, [0x52, 0x49, 0x46, 0x46]) &&
    input.bytes.length >= 12 &&
    input.bytes[8] === 0x57 &&
    input.bytes[9] === 0x45 &&
    input.bytes[10] === 0x42 &&
    input.bytes[11] === 0x50
  ) {
    return { valid: true, canonicalMimeType: 'image/webp', safeExtension: '.webp' };
  }

  // CSV / TXT / JSON text formats
  const declared = (input.declaredMimeType || '').toLowerCase();
  const isTextCandidate = ['.csv', '.txt', '.json', '.md'].includes(ext);
  if (isTextCandidate && isProbablyUtf8Text(input.bytes)) {
    const snippet = new TextDecoder('utf-8').decode(input.bytes.subarray(0, 512)).toLowerCase();
    if (snippet.includes('<script') || snippet.includes('<!doctype html') || snippet.includes('<svg')) {
      return { valid: false, error: 'Active markup content (HTML/SVG/script) is not permitted.' };
    }
    if (ext === '.json') {
      try {
        JSON.parse(new TextDecoder('utf-8').decode(input.bytes));
      } catch {
        return { valid: false, error: 'Invalid JSON file contents.' };
      }
      return { valid: true, canonicalMimeType: 'application/json', safeExtension: '.json' };
    }
    if (ext === '.csv' || declared === 'text/csv') {
      return { valid: true, canonicalMimeType: 'text/csv', safeExtension: '.csv' };
    }
    return { valid: true, canonicalMimeType: 'text/plain', safeExtension: ext === '.md' ? '.md' : '.txt' };
  }

  return {
    valid: false,
    error: 'Unsupported file format. Allowed formats: PDF, PNG, JPEG, WEBP, CSV, TXT, MD, and valid JSON.',
  };
}

export interface IntelligenceInput {
  nowMs?: number;
  projects: Array<{
    id: string;
    name: string;
    status: string;
    objectives: string;
    lastActivityAt: string;
    evidenceCount: number;
    taskCount: number;
  }>;
  tasks: Array<{
    id: string;
    title: string;
    projectId: string;
    projectName: string;
    status: TaskStatus;
    priority: TaskPriority;
    dueDate: string | null;
    primaryOwnerUserId: string | null;
    incompleteDependencyCount: number;
  }>;
  milestones: Array<{
    id: string;
    title: string;
    projectId: string;
    projectName: string;
    status: MilestoneStatus;
    dueDate: string | null;
    incompleteTaskCount: number;
    requiresEvidence: boolean;
    linkedEvidenceCount: number;
  }>;
  expiringGrants: Array<{
    id: string;
    evidenceId: string;
    evidenceTitle: string;
    expiresAt: string;
  }>;
  pendingInvitationsCount: number;
}

/**
 * Deterministic, explainable Collaboration Intelligence engine.
 * Explicitly rule-based (not machine learning). Every insight cites the rule used.
 */
export function computeCollaborationInsights(input: IntelligenceInput): CollaborationInsight[] {
  const nowMs = input.nowMs ?? Date.now();
  const dayMs = 86_400_000;
  const insights: CollaborationInsight[] = [];

  // 1. Task bottlenecks (overdue or blocked by unresolved dependencies)
  for (const t of input.tasks) {
    if (t.status === 'DONE') continue;
    const dueMs = t.dueDate ? Date.parse(t.dueDate) : NaN;
    if (Number.isFinite(dueMs) && dueMs < nowMs) {
      const daysOverdue = Math.max(1, Math.floor((nowMs - dueMs) / dayMs));
      insights.push({
        id: `ins-overdue-${t.id}`,
        category: 'TASK_BOTTLENECK',
        severity: daysOverdue >= 7 || t.priority === 'URGENT' ? 'CRITICAL' : 'WARNING',
        title: `Overdue task: ${t.title}`,
        explanation: `${t.projectName} has an incomplete task that is ${daysOverdue} day(s) past its due date.`,
        ruleDescription: 'Deterministic rule: status != DONE AND due_date < current UTC date.',
        targetType: 'TASK',
        targetId: t.id,
        targetLabel: t.title,
        destinationTab: 'tasks',
        metricValue: `${daysOverdue}d overdue`,
      });
    } else if (t.status === 'BLOCKED' || t.incompleteDependencyCount > 0) {
      insights.push({
        id: `ins-blocked-${t.id}`,
        category: 'TASK_BOTTLENECK',
        severity: 'WARNING',
        title: `Blocked task: ${t.title}`,
        explanation: `Waiting on ${t.incompleteDependencyCount} incomplete upstream dependency task(s) in ${t.projectName}.`,
        ruleDescription: 'Deterministic rule: status == BLOCKED OR count(incomplete upstream dependencies) > 0.',
        targetType: 'TASK',
        targetId: t.id,
        targetLabel: t.title,
        destinationTab: 'tasks',
        metricValue: `${t.incompleteDependencyCount} blocker(s)`,
      });
    }
  }

  // 2. Milestone risk indicators (approaching within 14 days with incomplete tasks or missing required evidence)
  for (const m of input.milestones) {
    if (m.status === 'COMPLETED' || m.status === 'CANCELLED') continue;
    const dueMs = m.dueDate ? Date.parse(m.dueDate) : NaN;
    if (!Number.isFinite(dueMs)) continue;
    const daysLeft = Math.ceil((dueMs - nowMs) / dayMs);
    if (daysLeft <= 14 && (m.incompleteTaskCount > 0 || (m.requiresEvidence && m.linkedEvidenceCount === 0))) {
      insights.push({
        id: `ins-ms-risk-${m.id}`,
        category: 'MILESTONE_RISK',
        severity: daysLeft <= 3 ? 'CRITICAL' : 'WARNING',
        title: `Milestone at risk: ${m.title}`,
        explanation: `${m.projectName}: due ${daysLeft < 0 ? `${Math.abs(daysLeft)}d ago` : `in ${daysLeft}d`} with ${m.incompleteTaskCount} incomplete task(s)${m.requiresEvidence && m.linkedEvidenceCount === 0 ? ' and missing required evidence' : ''}.`,
        ruleDescription: 'Deterministic rule: status not in (COMPLETED, CANCELLED) AND due_date within 14 days AND (incomplete tasks > 0 OR required evidence missing).',
        targetType: 'MILESTONE',
        targetId: m.id,
        targetLabel: m.title,
        destinationTab: 'milestones',
        metricValue: daysLeft < 0 ? `${Math.abs(daysLeft)}d late` : `${daysLeft}d left`,
      });
    }
  }

  // 3. Evidence coverage on active projects
  for (const p of input.projects) {
    if (p.status !== 'ACTIVE') continue;
    if (p.objectives.trim().length > 0 && p.evidenceCount === 0) {
      insights.push({
        id: `ins-ev-cov-${p.id}`,
        category: 'EVIDENCE_COVERAGE',
        severity: 'INFO',
        title: `No linked evidence: ${p.name}`,
        explanation: 'This active project documents research objectives but has zero uploaded files or linked EcoSphere source records.',
        ruleDescription: 'Deterministic rule: project.status == ACTIVE AND objectives non-empty AND count(evidence_items) == 0.',
        targetType: 'PROJECT',
        targetId: p.id,
        targetLabel: p.name,
        destinationTab: 'evidence',
        metricValue: '0 items',
      });
    }
  }

  // 4. Low collaboration activity (> 14 days inactive on active project)
  for (const p of input.projects) {
    if (p.status !== 'ACTIVE') continue;
    const lastMs = Date.parse(p.lastActivityAt);
    if (!Number.isFinite(lastMs)) continue;
    const idleDays = Math.floor((nowMs - lastMs) / dayMs);
    if (idleDays >= 14) {
      insights.push({
        id: `ins-idle-${p.id}`,
        category: 'LOW_ACTIVITY',
        severity: idleDays >= 30 ? 'WARNING' : 'INFO',
        title: `Low recent activity: ${p.name}`,
        explanation: `No recorded project activity for ${idleDays} day(s).`,
        ruleDescription: 'Deterministic rule: project.status == ACTIVE AND days since last_activity_at >= 14.',
        targetType: 'PROJECT',
        targetId: p.id,
        targetLabel: p.name,
        destinationTab: 'projects',
        metricValue: `${idleDays}d idle`,
      });
    }
  }

  // 5. Permission review indicators (expiring within 14 days)
  for (const g of input.expiringGrants) {
    const expMs = Date.parse(g.expiresAt);
    if (!Number.isFinite(expMs)) continue;
    const daysLeft = Math.ceil((expMs - nowMs) / dayMs);
    if (daysLeft >= 0 && daysLeft <= 14) {
      insights.push({
        id: `ins-perm-${g.id}`,
        category: 'PERMISSION_REVIEW',
        severity: daysLeft <= 3 ? 'WARNING' : 'INFO',
        title: `Permission expiring: ${g.evidenceTitle}`,
        explanation: `An active evidence access grant expires in ${daysLeft} day(s). Review whether renewal or revocation is required.`,
        ruleDescription: 'Deterministic rule: grant.status == ACTIVE AND expires_at within next 14 days.',
        targetType: 'EVIDENCE',
        targetId: g.evidenceId,
        targetLabel: g.evidenceTitle,
        destinationTab: 'evidence',
        metricValue: `${daysLeft}d left`,
      });
    }
  }

  // 6. Workload visibility (unassigned active tasks)
  const unassignedCount = input.tasks.filter((t) => t.status !== 'DONE' && !t.primaryOwnerUserId).length;
  if (unassignedCount > 0) {
    const first = input.tasks.find((t) => t.status !== 'DONE' && !t.primaryOwnerUserId)!;
    insights.push({
      id: `ins-workload-unassigned`,
      category: 'WORKLOAD',
      severity: 'INFO',
      title: `${unassignedCount} unassigned active task(s)`,
      explanation: 'Assign primary owners so responsibility remains traceable across participating teams.',
      ruleDescription: 'Deterministic rule: count(tasks where status != DONE AND primary_owner_user_id IS NULL) > 0.',
      targetType: 'TASK',
      targetId: first.id,
      targetLabel: first.title,
      destinationTab: 'tasks',
      metricValue: `${unassignedCount} unassigned`,
    });
  }

  // Sort Critical -> Warning -> Info
  const sevRank = { CRITICAL: 0, WARNING: 1, INFO: 2 };
  return insights.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]).slice(0, 24);
}
