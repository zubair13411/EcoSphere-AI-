import crypto from 'node:crypto';
import type { BackendDatabase } from '../db';
import {
  calculateMilestoneProgress,
  canAssignTasks,
  canChangeOrgRole,
  canCompleteMilestone,
  canContributeToProject,
  canManageOrganization,
  canManageProject,
  canManageWorkspace,
  canUpdateTaskStatus,
  computeCollaborationInsights,
  evaluateEvidenceCapabilities,
  generateOpaqueToken,
  hashOpaqueToken,
  isValidTaskTransition,
  normalizeCapabilities,
  sanitizeFileName,
  sanitizeSlug,
  validateEvidenceFile,
  wouldCreateDependencyCycle,
} from './collaborationPolicies';
import type { CollaborationPgDatabase, PgExecutor } from './pgDatabase';
import { resolveObjectStorageAdapter, type ObjectStorageAdapter } from '../storage/objectStorage';
import type {
  AuditOutcome,
  CollabPrincipal,
  EvidenceAccessLevel,
  EvidenceCapability,
  EvidenceGrantRecord,
  EvidenceGranteeType,
  EvidenceItemRecord,
  MilestoneRecord,
  MilestoneStatus,
  OrgRole,
  OrganizationRecord,
  OrganizationType,
  ProjectRecord,
  ProjectRole,
  ProjectStatus,
  TaskPriority,
  TaskRecord,
  TaskStatus,
  WorkspaceRecord,
  WorkspaceRole,
  WorkspaceVisibility,
} from './collaborationTypes';
import { EcoSphereBridge } from './ecosphereBridge';

export class CollaborationError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class CollaborationService {
  public readonly bridge: EcoSphereBridge;

  public readonly objectStorage: ObjectStorageAdapter;

  constructor(
    public readonly pgDb: CollaborationPgDatabase,
    sqliteDb: BackendDatabase,
    objectStorage?: ObjectStorageAdapter,
  ) {
    this.bridge = new EcoSphereBridge(sqliteDb);
    this.objectStorage = objectStorage ?? resolveObjectStorageAdapter({
      backend: 'local',
      localRootDir: pgDb.storageDir,
    });
  }

  public async recordActivity(
    exec: PgExecutor,
    input: {
      organizationId?: string | null;
      workspaceId?: string | null;
      projectId?: string | null;
      actorUserId?: string | null;
      actorName: string;
      action: string;
      resourceType: string;
      resourceId: string;
      summary: string;
    },
  ): Promise<void> {
    await exec.query(
      `INSERT INTO collaboration_activity
        (id, organization_id, workspace_id, project_id, actor_user_id, actor_name, action, resource_type, resource_id, summary)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        `cact-${crypto.randomUUID().slice(0, 12)}`,
        input.organizationId ?? null,
        input.workspaceId ?? null,
        input.projectId ?? null,
        input.actorUserId ?? null,
        input.actorName.slice(0, 120),
        input.action,
        input.resourceType,
        input.resourceId,
        input.summary.slice(0, 400),
      ],
    );
    if (input.projectId) {
      await exec.query(`UPDATE projects SET last_activity_at = NOW(), updated_at = NOW() WHERE id = $1`, [input.projectId]);
    }
    if (input.workspaceId) {
      await exec.query(`UPDATE workspaces SET last_activity_at = NOW(), updated_at = NOW() WHERE id = $1`, [input.workspaceId]);
    }
  }

  public async recordAudit(
    exec: PgExecutor,
    input: {
      actorUserId?: string | null;
      actorEmail?: string;
      action: string;
      resourceType: string;
      resourceId: string;
      organizationId?: string | null;
      outcome: AuditOutcome;
      reason: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    await exec.query(
      `INSERT INTO collab_audit_events
        (id, actor_user_id, actor_email, action, resource_type, resource_id, organization_id, outcome, reason, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)`,
      [
        `caud-${crypto.randomUUID().slice(0, 12)}`,
        input.actorUserId ?? null,
        (input.actorEmail ?? '').slice(0, 160),
        input.action,
        input.resourceType,
        input.resourceId,
        input.organizationId ?? null,
        input.outcome,
        input.reason.slice(0, 400),
        JSON.stringify(input.metadata ?? {}),
      ],
    );
  }

  public async notify(
    exec: PgExecutor,
    input: {
      recipientUserId: string;
      eventType: string;
      title: string;
      summary: string;
      link?: string;
      resourceType?: string;
      resourceId?: string;
    },
  ): Promise<void> {
    await exec.query(
      `INSERT INTO collab_notifications
        (id, recipient_user_id, event_type, title, summary, link, resource_type, resource_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        `cnot-${crypto.randomUUID().slice(0, 12)}`,
        input.recipientUserId,
        input.eventType,
        input.title.slice(0, 160),
        input.summary.slice(0, 400),
        input.link ?? '/app/collaboration',
        input.resourceType ?? '',
        input.resourceId ?? '',
      ],
    );
  }

  // --------------------------------------------------------------------------
  // Membership Resolution Helpers (strictly ACTIVE status only)
  // --------------------------------------------------------------------------
  public async getOrgRole(orgId: string, userId: string): Promise<OrgRole | null> {
    const res = await this.pgDb.query<{ role: OrgRole }>(
      `SELECT role FROM organization_memberships WHERE organization_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
      [orgId, userId],
    );
    return res.rows[0]?.role ?? null;
  }

  public async getWorkspaceRole(wsId: string, userId: string): Promise<WorkspaceRole | null> {
    const res = await this.pgDb.query<{ role: WorkspaceRole }>(
      `SELECT role FROM workspace_memberships WHERE workspace_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
      [wsId, userId],
    );
    return res.rows[0]?.role ?? null;
  }

  public async getProjectRole(projectId: string, userId: string): Promise<ProjectRole | null> {
    const res = await this.pgDb.query<{ role: ProjectRole }>(
      `SELECT role FROM project_memberships WHERE project_id = $1 AND user_id = $2 AND status = 'ACTIVE'`,
      [projectId, userId],
    );
    return res.rows[0]?.role ?? null;
  }

  public async getProjectContext(projectId: string, userId: string) {
    const projRes = await this.pgDb.query<{
      id: string;
      workspace_id: string;
      organization_id: string;
      name: string;
      status: ProjectStatus;
      lead_user_id: string;
    }>(`SELECT id, workspace_id, organization_id, name, status, lead_user_id FROM projects WHERE id = $1`, [projectId]);
    const proj = projRes.rows[0];
    if (!proj) throw new CollaborationError(404, 'PROJECT_NOT_FOUND', 'Research project not found.');
    const [orgRole, wsRole, projectRole] = await Promise.all([
      this.getOrgRole(proj.organization_id, userId),
      this.getWorkspaceRole(proj.workspace_id, userId),
      this.getProjectRole(proj.id, userId),
    ]);
    const hasAccess = Boolean(projectRole || wsRole === 'ADMIN' || canManageOrganization(orgRole));
    return { proj, orgRole, wsRole, projectRole, hasAccess };
  }

  public async requireProjectAccess(projectId: string, principal: CollabPrincipal) {
    const ctx = await this.getProjectContext(projectId, principal.userId);
    if (!ctx.hasAccess) {
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'PROJECT_ACCESS_DENIED',
        resourceType: 'project',
        resourceId: projectId,
        organizationId: ctx.proj.organization_id,
        outcome: 'DENY',
        reason: 'User is not an authorized member of this project or its parent hierarchy.',
      });
      throw new CollaborationError(403, 'FORBIDDEN_PROJECT', 'You do not have access to this research project.');
    }
    return ctx;
  }

  // --------------------------------------------------------------------------
  // Organizations
  // --------------------------------------------------------------------------
  public async createOrganization(
    principal: CollabPrincipal,
    input: {
      name: string;
      orgType: OrganizationType;
      description?: string;
      country?: string;
      location?: string;
      website?: string | null;
      contactEmail?: string | null;
    },
  ): Promise<OrganizationRecord> {
    const id = `org-${crypto.randomUUID().slice(0, 10)}`;
    const baseSlug = sanitizeSlug(input.name);
    const slug = `${baseSlug}-${crypto.randomBytes(2).toString('hex')}`;
    return this.pgDb.transaction(async (tx) => {
      const ins = await tx.query<Record<string, unknown>>(
        `INSERT INTO organizations (id, slug, name, org_type, description, country, location, website, contact_email, owner_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         RETURNING *`,
        [
          id,
          slug,
          input.name.trim(),
          input.orgType,
          (input.description ?? '').trim(),
          (input.country ?? '').trim(),
          (input.location ?? '').trim(),
          input.website?.trim() || null,
          input.contactEmail?.trim() || null,
          principal.userId,
        ],
      );
      await tx.query(
        `INSERT INTO organization_memberships (id, organization_id, user_id, role, status)
         VALUES ($1,$2,$3,'OWNER','ACTIVE')`,
        [`omem-${crypto.randomUUID().slice(0, 10)}`, id, principal.userId],
      );
      await this.recordActivity(tx, {
        organizationId: id,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'ORGANIZATION_CREATED',
        resourceType: 'organization',
        resourceId: id,
        summary: `Created organization "${input.name.trim()}" (${input.orgType}).`,
      });
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'ORGANIZATION_CREATED',
        resourceType: 'organization',
        resourceId: id,
        organizationId: id,
        outcome: 'SUCCESS',
        reason: 'Organization created and caller assigned OWNER.',
      });
      return this.mapOrg(ins.rows[0], 'OWNER', 'ACTIVE');
    });
  }

  public async listMyOrganizations(principal: CollabPrincipal): Promise<OrganizationRecord[]> {
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT o.*, om.role AS my_role, om.status AS my_status,
        (SELECT COUNT(*) FROM organization_memberships m WHERE m.organization_id = o.id AND m.status = 'ACTIVE')::int AS member_count,
        (SELECT COUNT(*) FROM workspaces w WHERE w.organization_id = o.id AND w.status = 'ACTIVE')::int AS workspace_count,
        (SELECT COUNT(*) FROM projects p WHERE p.organization_id = o.id AND p.status <> 'ARCHIVED')::int AS project_count
       FROM organizations o
       JOIN organization_memberships om ON om.organization_id = o.id
       WHERE om.user_id = $1 AND om.status = 'ACTIVE'
       ORDER BY o.created_at DESC`,
      [principal.userId],
    );
    return res.rows.map((r) => this.mapOrg(r, r.my_role as OrgRole, r.my_status as 'ACTIVE'));
  }

  public async getOrganizationDetail(orgId: string, principal: CollabPrincipal) {
    const role = await this.getOrgRole(orgId, principal.userId);
    if (!role) {
      throw new CollaborationError(403, 'FORBIDDEN_ORG', 'You are not an active member of this organization.');
    }
    const orgRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT o.*,
        (SELECT COUNT(*) FROM organization_memberships m WHERE m.organization_id = o.id AND m.status = 'ACTIVE')::int AS member_count,
        (SELECT COUNT(*) FROM workspaces w WHERE w.organization_id = o.id AND w.status = 'ACTIVE')::int AS workspace_count,
        (SELECT COUNT(*) FROM projects p WHERE p.organization_id = o.id AND p.status <> 'ARCHIVED')::int AS project_count
       FROM organizations o WHERE o.id = $1`,
      [orgId],
    );
    if (!orgRes.rows[0]) throw new CollaborationError(404, 'ORG_NOT_FOUND', 'Organization not found.');
    const membersRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT om.id, om.user_id, om.role, om.status, om.joined_at, om.updated_at,
              u.display_name, u.email, u.affiliation
       FROM organization_memberships om
       JOIN collab_users u ON u.id = om.user_id
       WHERE om.organization_id = $1
       ORDER BY om.joined_at ASC`,
      [orgId],
    );
    const invRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT id, invited_email, assigned_role, status, expires_at, created_at
       FROM invitations WHERE target_type = 'ORGANIZATION' AND target_id = $1 AND status = 'PENDING'
       ORDER BY created_at DESC`,
      [orgId],
    );
    return {
      organization: this.mapOrg(orgRes.rows[0], role, 'ACTIVE'),
      members: membersRes.rows.map((m) => ({
        id: String(m.id),
        userId: String(m.user_id),
        displayName: String(m.display_name),
        email: String(m.email),
        affiliation: String(m.affiliation ?? ''),
        role: m.role as OrgRole,
        status: String(m.status),
        joinedAt: new Date(String(m.joined_at)).toISOString(),
      })),
      pendingInvitations: invRes.rows.map((i) => ({
        id: String(i.id),
        invitedEmail: String(i.invited_email),
        assignedRole: String(i.assigned_role),
        status: String(i.status),
        expiresAt: new Date(String(i.expires_at)).toISOString(),
        createdAt: new Date(String(i.created_at)).toISOString(),
      })),
    };
  }

  public async updateOrganization(
    orgId: string,
    principal: CollabPrincipal,
    patch: {
      name?: string;
      description?: string;
      country?: string;
      location?: string;
      website?: string | null;
      contactEmail?: string | null;
    },
  ): Promise<OrganizationRecord> {
    const role = await this.getOrgRole(orgId, principal.userId);
    if (!canManageOrganization(role)) {
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'ORGANIZATION_UPDATE_DENIED',
        resourceType: 'organization',
        resourceId: orgId,
        organizationId: orgId,
        outcome: 'DENY',
        reason: `Role ${role ?? 'NONE'} cannot update organization profile.`,
      });
      throw new CollaborationError(403, 'FORBIDDEN_ORG_EDIT', 'Only organization owners or administrators may edit this organization.');
    }
    const res = await this.pgDb.query<Record<string, unknown>>(
      `UPDATE organizations
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           country = COALESCE($3, country),
           location = COALESCE($4, location),
           website = COALESCE($5, website),
           contact_email = COALESCE($6, contact_email),
           updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [
        patch.name?.trim() ?? null,
        patch.description?.trim() ?? null,
        patch.country?.trim() ?? null,
        patch.location?.trim() ?? null,
        patch.website !== undefined ? patch.website?.trim() || null : null,
        patch.contactEmail !== undefined ? patch.contactEmail?.trim() || null : null,
        orgId,
      ],
    );
    if (!res.rows[0]) throw new CollaborationError(404, 'ORG_NOT_FOUND', 'Organization not found.');
    await this.recordActivity(this.pgDb, {
      organizationId: orgId,
      actorUserId: principal.userId,
      actorName: principal.displayName,
      action: 'ORGANIZATION_UPDATED',
      resourceType: 'organization',
      resourceId: orgId,
      summary: `Updated organization profile for "${String(res.rows[0].name)}".`,
    });
    return this.mapOrg(res.rows[0], role, 'ACTIVE');
  }

  public async updateOrgMember(
    orgId: string,
    targetUserId: string,
    principal: CollabPrincipal,
    input: { role?: OrgRole; status?: 'ACTIVE' | 'SUSPENDED' | 'REMOVED' },
  ) {
    const actorRole = await this.getOrgRole(orgId, principal.userId);
    if (!canManageOrganization(actorRole)) {
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'ORG_MEMBER_UPDATE_DENIED',
        resourceType: 'organization_membership',
        resourceId: `${orgId}:${targetUserId}`,
        organizationId: orgId,
        outcome: 'DENY',
        reason: 'Insufficient organization permissions.',
      });
      throw new CollaborationError(403, 'FORBIDDEN_ORG_MEMBER_EDIT', 'Only organization owners or administrators may manage members.');
    }

    const existing = await this.pgDb.query<{ id: string; role: OrgRole; status: string }>(
      `SELECT id, role, status FROM organization_memberships WHERE organization_id = $1 AND user_id = $2`,
      [orgId, targetUserId],
    );
    const target = existing.rows[0];
    if (!target) throw new CollaborationError(404, 'MEMBER_NOT_FOUND', 'Organization member not found.');

    const nextRole = input.role ?? target.role;
    if (!canChangeOrgRole(actorRole, target.role, nextRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_ROLE_CHANGE', 'You cannot modify an owner role or grant owner privileges.');
    }
    if (target.role === 'OWNER' && (input.status === 'REMOVED' || input.status === 'SUSPENDED')) {
      throw new CollaborationError(409, 'CANNOT_REMOVE_OWNER', 'Transfer ownership before suspending or removing the organization owner.');
    }

    const nextStatus = input.status ?? target.status;
    await this.pgDb.transaction(async (tx) => {
      await tx.query(
        `UPDATE organization_memberships SET role = $1, status = $2, updated_at = NOW() WHERE id = $3`,
        [nextRole, nextStatus, target.id],
      );
      if (nextStatus === 'SUSPENDED' || nextStatus === 'REMOVED') {
        // Also deactivate workspace/project memberships inside the SAME org so suspended/removed users lose permissions immediately
        await tx.query(
          `UPDATE workspace_memberships wm
           SET status = $1, updated_at = NOW()
           FROM workspaces w
           WHERE wm.workspace_id = w.id AND w.organization_id = $2 AND wm.user_id = $3 AND wm.status = 'ACTIVE'`,
          [nextStatus, orgId, targetUserId],
        );
        await tx.query(
          `UPDATE project_memberships pm
           SET status = $1, updated_at = NOW()
           FROM projects p
           WHERE pm.project_id = p.id AND p.organization_id = $2 AND pm.user_id = $3 AND pm.status = 'ACTIVE'`,
          [nextStatus, orgId, targetUserId],
        );
      }
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'ORG_MEMBER_UPDATED',
        resourceType: 'organization_membership',
        resourceId: target.id,
        organizationId: orgId,
        outcome: 'SUCCESS',
        reason: `Changed member ${targetUserId} to role=${nextRole}, status=${nextStatus}.`,
        metadata: { targetUserId, previousRole: target.role, nextRole, previousStatus: target.status, nextStatus },
      });
      await this.recordActivity(tx, {
        organizationId: orgId,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'ORG_MEMBER_UPDATED',
        resourceType: 'organization',
        resourceId: orgId,
        summary: `Updated member access (${nextRole}, ${nextStatus}).`,
      });
    });

    return { userId: targetUserId, role: nextRole, status: nextStatus };
  }

  // --------------------------------------------------------------------------
  // Workspaces
  // --------------------------------------------------------------------------
  public async createWorkspace(
    principal: CollabPrincipal,
    input: {
      organizationId: string;
      name: string;
      description?: string;
      purpose?: string;
      visibility?: WorkspaceVisibility;
    },
  ): Promise<WorkspaceRecord> {
    const orgRole = await this.getOrgRole(input.organizationId, principal.userId);
    if (!orgRole || orgRole === 'VIEWER' || orgRole === 'EXTERNAL_COLLABORATOR') {
      throw new CollaborationError(403, 'FORBIDDEN_WORKSPACE_CREATE', 'You do not have permission to create workspaces in this organization.');
    }
    const id = `ws-${crypto.randomUUID().slice(0, 10)}`;
    const vis: WorkspaceVisibility = input.visibility ?? 'ORGANIZATION';
    return this.pgDb.transaction(async (tx) => {
      const ins = await tx.query<Record<string, unknown>>(
        `INSERT INTO workspaces (id, organization_id, name, description, purpose, admin_user_id, visibility)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [
          id,
          input.organizationId,
          input.name.trim(),
          (input.description ?? '').trim(),
          (input.purpose ?? '').trim(),
          principal.userId,
          vis,
        ],
      );
      await tx.query(
        `INSERT INTO workspace_memberships (id, workspace_id, user_id, role, status)
         VALUES ($1,$2,$3,'ADMIN','ACTIVE')`,
        [`wmem-${crypto.randomUUID().slice(0, 10)}`, id, principal.userId],
      );
      await this.recordActivity(tx, {
        organizationId: input.organizationId,
        workspaceId: id,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'WORKSPACE_CREATED',
        resourceType: 'workspace',
        resourceId: id,
        summary: `Created workspace "${input.name.trim()}" (${vis}).`,
      });
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'WORKSPACE_CREATED',
        resourceType: 'workspace',
        resourceId: id,
        organizationId: input.organizationId,
        outcome: 'SUCCESS',
        reason: `Created ${vis} workspace.`,
      });
      return this.mapWorkspace(ins.rows[0], 'ADMIN');
    });
  }

  public async listMyWorkspaces(principal: CollabPrincipal): Promise<WorkspaceRecord[]> {
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT DISTINCT w.*, o.name AS organization_name,
        wm.role AS my_role,
        (SELECT COUNT(*) FROM workspace_memberships m WHERE m.workspace_id = w.id AND m.status = 'ACTIVE')::int AS member_count,
        (SELECT COUNT(*) FROM projects p WHERE p.workspace_id = w.id AND p.status <> 'ARCHIVED')::int AS project_count
       FROM workspaces w
       JOIN organizations o ON o.id = w.organization_id
       LEFT JOIN workspace_memberships wm ON wm.workspace_id = w.id AND wm.user_id = $1 AND wm.status = 'ACTIVE'
       LEFT JOIN organization_memberships om ON om.organization_id = w.organization_id AND om.user_id = $1 AND om.status = 'ACTIVE'
       WHERE wm.id IS NOT NULL
          OR (om.role IN ('OWNER','ADMIN'))
          OR (w.visibility = 'ORGANIZATION' AND om.id IS NOT NULL)
       ORDER BY w.last_activity_at DESC`,
      [principal.userId],
    );
    return res.rows.map((r) => this.mapWorkspace(r, (r.my_role as WorkspaceRole) ?? null));
  }

  public async getWorkspaceDetail(wsId: string, principal: CollabPrincipal) {
    const wsRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT w.*, o.name AS organization_name FROM workspaces w
       JOIN organizations o ON o.id = w.organization_id WHERE w.id = $1`,
      [wsId],
    );
    const ws = wsRes.rows[0];
    if (!ws) throw new CollaborationError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found.');
    const [wsRole, orgRole] = await Promise.all([
      this.getWorkspaceRole(wsId, principal.userId),
      this.getOrgRole(String(ws.organization_id), principal.userId),
    ]);
    const allowed =
      Boolean(wsRole) ||
      canManageOrganization(orgRole) ||
      (ws.visibility === 'ORGANIZATION' && Boolean(orgRole));
    if (!allowed) {
      throw new CollaborationError(403, 'FORBIDDEN_WORKSPACE', 'You do not have access to this workspace.');
    }
    const membersRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT wm.id, wm.user_id, wm.role, wm.status, wm.joined_at, u.display_name, u.email, u.affiliation
       FROM workspace_memberships wm JOIN collab_users u ON u.id = wm.user_id
       WHERE wm.workspace_id = $1 AND wm.status = 'ACTIVE'
       ORDER BY wm.joined_at ASC`,
      [wsId],
    );
    const projectsRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT p.*, u.display_name AS lead_name FROM projects p
       JOIN collab_users u ON u.id = p.lead_user_id
       WHERE p.workspace_id = $1 ORDER BY p.last_activity_at DESC`,
      [wsId],
    );
    return {
      workspace: this.mapWorkspace(ws, wsRole),
      members: membersRes.rows.map((m) => ({
        id: String(m.id),
        userId: String(m.user_id),
        displayName: String(m.display_name),
        email: String(m.email),
        affiliation: String(m.affiliation ?? ''),
        role: m.role as WorkspaceRole,
        status: String(m.status),
        joinedAt: new Date(String(m.joined_at)).toISOString(),
      })),
      projects: projectsRes.rows.map((p) => this.mapProject(p, null)),
    };
  }

  public async updateWorkspace(
    wsId: string,
    principal: CollabPrincipal,
    patch: { name?: string; description?: string; purpose?: string; visibility?: WorkspaceVisibility; status?: 'ACTIVE' | 'ARCHIVED' },
  ): Promise<WorkspaceRecord> {
    const wsRes = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM workspaces WHERE id = $1`, [wsId]);
    const ws = wsRes.rows[0];
    if (!ws) throw new CollaborationError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found.');
    const [wsRole, orgRole] = await Promise.all([
      this.getWorkspaceRole(wsId, principal.userId),
      this.getOrgRole(String(ws.organization_id), principal.userId),
    ]);
    if (!canManageWorkspace(wsRole, orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_WORKSPACE_EDIT', 'Only workspace or organization administrators may modify this workspace.');
    }
    const upd = await this.pgDb.query<Record<string, unknown>>(
      `UPDATE workspaces
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           purpose = COALESCE($3, purpose),
           visibility = COALESCE($4, visibility),
           status = COALESCE($5, status),
           updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [
        patch.name?.trim() ?? null,
        patch.description?.trim() ?? null,
        patch.purpose?.trim() ?? null,
        patch.visibility ?? null,
        patch.status ?? null,
        wsId,
      ],
    );
    await this.recordActivity(this.pgDb, {
      organizationId: String(ws.organization_id),
      workspaceId: wsId,
      actorUserId: principal.userId,
      actorName: principal.displayName,
      action: patch.status === 'ARCHIVED' ? 'WORKSPACE_ARCHIVED' : 'WORKSPACE_UPDATED',
      resourceType: 'workspace',
      resourceId: wsId,
      summary: patch.status === 'ARCHIVED' ? `Archived workspace "${String(ws.name)}" (research history retained).` : `Updated workspace "${String(upd.rows[0].name)}".`,
    });
    return this.mapWorkspace(upd.rows[0], wsRole);
  }

  public async upsertWorkspaceMember(
    wsId: string,
    principal: CollabPrincipal,
    targetUserId: string,
    role: WorkspaceRole,
    remove = false,
  ) {
    const wsRes = await this.pgDb.query<{ organization_id: string }>(`SELECT organization_id FROM workspaces WHERE id = $1`, [wsId]);
    if (!wsRes.rows[0]) throw new CollaborationError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found.');
    const orgId = wsRes.rows[0].organization_id;
    const [actorWsRole, actorOrgRole] = await Promise.all([
      this.getWorkspaceRole(wsId, principal.userId),
      this.getOrgRole(orgId, principal.userId),
    ]);
    if (!canManageWorkspace(actorWsRole, actorOrgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_WORKSPACE_MEMBER', 'Only workspace or organization administrators may manage workspace members.');
    }
    if (remove) {
      await this.pgDb.query(
        `UPDATE workspace_memberships SET status = 'REMOVED', updated_at = NOW() WHERE workspace_id = $1 AND user_id = $2`,
        [wsId, targetUserId],
      );
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'WORKSPACE_MEMBER_REMOVED',
        resourceType: 'workspace_membership',
        resourceId: `${wsId}:${targetUserId}`,
        organizationId: orgId,
        outcome: 'SUCCESS',
        reason: `Removed user ${targetUserId} from workspace.`,
      });
      return { userId: targetUserId, status: 'REMOVED' };
    }
    const targetUser = await this.pgDb.query<{ id: string }>(`SELECT id FROM collab_users WHERE id = $1`, [targetUserId]);
    if (!targetUser.rows[0]) throw new CollaborationError(404, 'USER_NOT_FOUND', 'User not found.');
    await this.pgDb.query(
      `INSERT INTO workspace_memberships (id, workspace_id, user_id, role, status)
       VALUES ($1,$2,$3,$4,'ACTIVE')
       ON CONFLICT (workspace_id, user_id)
       DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', updated_at = NOW()`,
      [`wmem-${crypto.randomUUID().slice(0, 10)}`, wsId, targetUserId, role],
    );
    await this.recordAudit(this.pgDb, {
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'WORKSPACE_MEMBER_SET',
      resourceType: 'workspace_membership',
      resourceId: `${wsId}:${targetUserId}`,
      organizationId: orgId,
      outcome: 'SUCCESS',
      reason: `Assigned workspace role ${role} to user ${targetUserId}.`,
    });
    return { userId: targetUserId, role, status: 'ACTIVE' };
  }

  // --------------------------------------------------------------------------
  // Research Projects
  // --------------------------------------------------------------------------
  public async createProject(
    principal: CollabPrincipal,
    input: {
      workspaceId: string;
      name: string;
      description?: string;
      objectives?: string;
      researchQuestions?: string[];
      category?: string;
      environmentalDomains?: string[];
      startDate?: string | null;
      targetEndDate?: string | null;
      status?: ProjectStatus;
    },
  ): Promise<ProjectRecord> {
    const wsRes = await this.pgDb.query<{ id: string; organization_id: string; status: string }>(
      `SELECT id, organization_id, status FROM workspaces WHERE id = $1`,
      [input.workspaceId],
    );
    const ws = wsRes.rows[0];
    if (!ws) throw new CollaborationError(404, 'WORKSPACE_NOT_FOUND', 'Parent workspace not found.');
    if (ws.status === 'ARCHIVED') {
      throw new CollaborationError(409, 'WORKSPACE_ARCHIVED', 'Cannot create projects inside an archived workspace.');
    }
    const [wsRole, orgRole] = await Promise.all([
      this.getWorkspaceRole(ws.id, principal.userId),
      this.getOrgRole(ws.organization_id, principal.userId),
    ]);
    if (
      (!wsRole || wsRole === 'VIEWER') &&
      !canManageOrganization(orgRole)
    ) {
      throw new CollaborationError(403, 'FORBIDDEN_PROJECT_CREATE', 'You do not have permission to create projects in this workspace.');
    }

    if (input.startDate && input.targetEndDate && input.targetEndDate < input.startDate) {
      throw new CollaborationError(400, 'INVALID_DATES', 'Target completion date cannot precede project start date.');
    }

    const id = `proj-${crypto.randomUUID().slice(0, 10)}`;
    return this.pgDb.transaction(async (tx) => {
      const ins = await tx.query<Record<string, unknown>>(
        `INSERT INTO projects
          (id, workspace_id, organization_id, name, description, objectives, research_questions,
           lead_user_id, category, environmental_domains, start_date, target_end_date, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10::jsonb,$11,$12,$13)
         RETURNING *`,
        [
          id,
          ws.id,
          ws.organization_id,
          input.name.trim(),
          (input.description ?? '').trim(),
          (input.objectives ?? '').trim(),
          JSON.stringify((input.researchQuestions ?? []).map((q) => q.trim()).filter(Boolean).slice(0, 20)),
          principal.userId,
          (input.category ?? 'General Environmental Research').trim(),
          JSON.stringify((input.environmentalDomains ?? []).map((d) => d.trim()).filter(Boolean).slice(0, 15)),
          input.startDate || null,
          input.targetEndDate || null,
          input.status ?? 'ACTIVE',
        ],
      );
      await tx.query(
        `INSERT INTO project_memberships (id, project_id, user_id, source_organization_id, role, status)
         VALUES ($1,$2,$3,$4,'LEAD','ACTIVE')`,
        [`pmem-${crypto.randomUUID().slice(0, 10)}`, id, principal.userId, ws.organization_id],
      );
      await this.recordActivity(tx, {
        organizationId: ws.organization_id,
        workspaceId: ws.id,
        projectId: id,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'PROJECT_CREATED',
        resourceType: 'project',
        resourceId: id,
        summary: `Created research project "${input.name.trim()}".`,
      });
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'PROJECT_CREATED',
        resourceType: 'project',
        resourceId: id,
        organizationId: ws.organization_id,
        outcome: 'SUCCESS',
        reason: 'Created research project and assigned caller as LEAD.',
      });
      return this.mapProject(ins.rows[0], 'LEAD');
    });
  }

  public async listMyProjects(principal: CollabPrincipal, filters: { workspaceId?: string; organizationId?: string; status?: string } = {}): Promise<ProjectRecord[]> {
    const conds: string[] = [
      `(pm.id IS NOT NULL OR wm.role = 'ADMIN' OR om.role IN ('OWNER','ADMIN'))`,
    ];
    const params: unknown[] = [principal.userId];
    if (filters.workspaceId) {
      params.push(filters.workspaceId);
      conds.push(`p.workspace_id = $${params.length}`);
    }
    if (filters.organizationId) {
      params.push(filters.organizationId);
      conds.push(`p.organization_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conds.push(`p.status = $${params.length}`);
    }
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT DISTINCT p.*, w.name AS workspace_name, o.name AS organization_name, u.display_name AS lead_name,
        pm.role AS my_role,
        (SELECT COUNT(*) FROM project_memberships m WHERE m.project_id = p.id AND m.status = 'ACTIVE')::int AS member_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id)::int AS task_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'DONE')::int AS completed_task_count,
        (SELECT COUNT(*) FROM milestones ms WHERE ms.project_id = p.id)::int AS milestone_count,
        (SELECT COUNT(*) FROM evidence_items ev WHERE ev.project_id = p.id)::int AS evidence_count
       FROM projects p
       JOIN workspaces w ON w.id = p.workspace_id
       JOIN organizations o ON o.id = p.organization_id
       JOIN collab_users u ON u.id = p.lead_user_id
       LEFT JOIN project_memberships pm ON pm.project_id = p.id AND pm.user_id = $1 AND pm.status = 'ACTIVE'
       LEFT JOIN workspace_memberships wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $1 AND wm.status = 'ACTIVE'
       LEFT JOIN organization_memberships om ON om.organization_id = p.organization_id AND om.user_id = $1 AND om.status = 'ACTIVE'
       WHERE ${conds.join(' AND ')}
       ORDER BY p.last_activity_at DESC`,
      params,
    );
    return res.rows.map((r) => this.mapProject(r, (r.my_role as ProjectRole) ?? null));
  }

  public async getProjectDetail(projectId: string, principal: CollabPrincipal) {
    const ctx = await this.requireProjectAccess(projectId, principal);
    const projRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT p.*, w.name AS workspace_name, o.name AS organization_name, u.display_name AS lead_name,
        (SELECT COUNT(*) FROM project_memberships m WHERE m.project_id = p.id AND m.status = 'ACTIVE')::int AS member_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id)::int AS task_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'DONE')::int AS completed_task_count,
        (SELECT COUNT(*) FROM milestones ms WHERE ms.project_id = p.id)::int AS milestone_count,
        (SELECT COUNT(*) FROM evidence_items ev WHERE ev.project_id = p.id)::int AS evidence_count
       FROM projects p
       JOIN workspaces w ON w.id = p.workspace_id
       JOIN organizations o ON o.id = p.organization_id
       JOIN collab_users u ON u.id = p.lead_user_id
       WHERE p.id = $1`,
      [projectId],
    );
    const membersRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT pm.id, pm.user_id, pm.role, pm.status, pm.source_organization_id, pm.joined_at,
              u.display_name, u.email, u.affiliation, so.name AS source_org_name
       FROM project_memberships pm
       JOIN collab_users u ON u.id = pm.user_id
       LEFT JOIN organizations so ON so.id = pm.source_organization_id
       WHERE pm.project_id = $1 AND pm.status = 'ACTIVE'
       ORDER BY pm.joined_at ASC`,
      [projectId],
    );
    const refsRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT r.*, u.display_name AS linked_by_name
       FROM source_module_references r
       JOIN collab_users u ON u.id = r.linked_by_user_id
       WHERE r.project_id = $1 ORDER BY r.created_at DESC`,
      [projectId],
    );
    const commentsRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT c.id, c.task_id, c.evidence_id, c.body, c.created_at, u.display_name AS author_name, c.author_user_id
       FROM project_comments c JOIN collab_users u ON u.id = c.author_user_id
       WHERE c.project_id = $1 ORDER BY c.created_at DESC LIMIT 100`,
      [projectId],
    );
    const collaboratingOrgs = new Map<string, string>();
    for (const m of membersRes.rows) {
      if (m.source_organization_id && m.source_org_name) {
        collaboratingOrgs.set(String(m.source_organization_id), String(m.source_org_name));
      }
    }
    const project = this.mapProject(projRes.rows[0], ctx.projectRole);
    project.collaboratingInstitutions = Array.from(collaboratingOrgs.entries()).map(([id, name]) => ({ id, name }));
    return {
      project,
      canManage: canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole),
      members: membersRes.rows.map((m) => ({
        id: String(m.id),
        userId: String(m.user_id),
        displayName: String(m.display_name),
        email: String(m.email),
        affiliation: String(m.affiliation ?? ''),
        role: m.role as ProjectRole,
        sourceOrganizationId: m.source_organization_id ? String(m.source_organization_id) : null,
        sourceOrganizationName: m.source_org_name ? String(m.source_org_name) : null,
        joinedAt: new Date(String(m.joined_at)).toISOString(),
      })),
      sourceReferences: refsRes.rows.map((r) => ({
        id: String(r.id),
        sourceModule: String(r.source_module),
        sourceRecordId: String(r.source_record_id),
        sourceRecordType: String(r.source_record_type),
        sourceVersion: String(r.source_version ?? ''),
        linkedByName: String(r.linked_by_name),
        accessNotes: String(r.access_notes ?? ''),
        createdAt: new Date(String(r.created_at)).toISOString(),
      })),
      comments: commentsRes.rows.map((c) => ({
        id: String(c.id),
        taskId: c.task_id ? String(c.task_id) : null,
        evidenceId: c.evidence_id ? String(c.evidence_id) : null,
        body: String(c.body),
        authorUserId: String(c.author_user_id),
        authorName: String(c.author_name),
        createdAt: new Date(String(c.created_at)).toISOString(),
      })),
    };
  }

  public async updateProject(
    projectId: string,
    principal: CollabPrincipal,
    patch: {
      name?: string;
      description?: string;
      objectives?: string;
      category?: string;
      status?: ProjectStatus;
      startDate?: string | null;
      targetEndDate?: string | null;
    },
  ): Promise<ProjectRecord> {
    const ctx = await this.requireProjectAccess(projectId, principal);
    if (!canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'PROJECT_UPDATE_DENIED',
        resourceType: 'project',
        resourceId: projectId,
        organizationId: ctx.proj.organization_id,
        outcome: 'DENY',
        reason: 'Only project lead, workspace admin, or organization admin may edit project.',
      });
      throw new CollaborationError(403, 'FORBIDDEN_PROJECT_EDIT', 'You do not have permission to modify this project.');
    }
    const upd = await this.pgDb.query<Record<string, unknown>>(
      `UPDATE projects
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           objectives = COALESCE($3, objectives),
           category = COALESCE($4, category),
           status = COALESCE($5, status),
           start_date = COALESCE($6, start_date),
           target_end_date = COALESCE($7, target_end_date),
           updated_at = NOW(),
           last_activity_at = NOW()
       WHERE id = $8 RETURNING *`,
      [
        patch.name?.trim() ?? null,
        patch.description?.trim() ?? null,
        patch.objectives?.trim() ?? null,
        patch.category?.trim() ?? null,
        patch.status ?? null,
        patch.startDate ?? null,
        patch.targetEndDate ?? null,
        projectId,
      ],
    );
    await this.recordActivity(this.pgDb, {
      organizationId: ctx.proj.organization_id,
      workspaceId: ctx.proj.workspace_id,
      projectId,
      actorUserId: principal.userId,
      actorName: principal.displayName,
      action: 'PROJECT_UPDATED',
      resourceType: 'project',
      resourceId: projectId,
      summary: `Updated project "${String(upd.rows[0].name)}"${patch.status ? ` (status: ${patch.status})` : ''}.`,
    });
    return this.mapProject(upd.rows[0], ctx.projectRole);
  }

  public async upsertProjectMember(
    projectId: string,
    principal: CollabPrincipal,
    targetUserId: string,
    role: ProjectRole,
    remove = false,
  ) {
    const ctx = await this.requireProjectAccess(projectId, principal);
    if (!canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_PROJECT_MEMBER', 'Only project leads or administrators may manage participants.');
    }
    if (remove) {
      if (targetUserId === ctx.proj.lead_user_id) {
        throw new CollaborationError(409, 'CANNOT_REMOVE_LEAD', 'Cannot remove the project lead directly.');
      }
      await this.pgDb.query(
        `UPDATE project_memberships SET status = 'REMOVED', updated_at = NOW() WHERE project_id = $1 AND user_id = $2`,
        [projectId, targetUserId],
      );
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'PROJECT_MEMBER_REMOVED',
        resourceType: 'project_membership',
        resourceId: `${projectId}:${targetUserId}`,
        organizationId: ctx.proj.organization_id,
        outcome: 'SUCCESS',
        reason: `Removed user ${targetUserId} from project.`,
      });
      return { userId: targetUserId, status: 'REMOVED' };
    }
    const targetUser = await this.pgDb.query<{ id: string }>(`SELECT id FROM collab_users WHERE id = $1`, [targetUserId]);
    if (!targetUser.rows[0]) throw new CollaborationError(404, 'USER_NOT_FOUND', 'User not found.');
    const srcOrg = await this.pgDb.query<{ organization_id: string }>(
      `SELECT organization_id FROM organization_memberships WHERE user_id = $1 AND status = 'ACTIVE' ORDER BY joined_at ASC LIMIT 1`,
      [targetUserId],
    );
    await this.pgDb.query(
      `INSERT INTO project_memberships (id, project_id, user_id, source_organization_id, role, status)
       VALUES ($1,$2,$3,$4,$5,'ACTIVE')
       ON CONFLICT (project_id, user_id)
       DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', updated_at = NOW()`,
      [`pmem-${crypto.randomUUID().slice(0, 10)}`, projectId, targetUserId, srcOrg.rows[0]?.organization_id ?? null, role],
    );
    await this.recordAudit(this.pgDb, {
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'PROJECT_MEMBER_SET',
      resourceType: 'project_membership',
      resourceId: `${projectId}:${targetUserId}`,
      organizationId: ctx.proj.organization_id,
      outcome: 'SUCCESS',
      reason: `Set project role ${role} for user ${targetUserId}.`,
    });
    return { userId: targetUserId, role, status: 'ACTIVE' };
  }

  public async addComment(
    projectId: string,
    principal: CollabPrincipal,
    input: { body: string; taskId?: string | null; evidenceId?: string | null },
  ) {
    const ctx = await this.requireProjectAccess(projectId, principal);
    if (!canContributeToProject(ctx.projectRole) && !canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_COMMENT', 'Viewers cannot post collaboration comments.');
    }
    const id = `ccmt-${crypto.randomUUID().slice(0, 12)}`;
    const ins = await this.pgDb.query<Record<string, unknown>>(
      `INSERT INTO project_comments (id, project_id, task_id, evidence_id, author_user_id, body)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [id, projectId, input.taskId ?? null, input.evidenceId ?? null, principal.userId, input.body.trim()],
    );
    await this.recordActivity(this.pgDb, {
      organizationId: ctx.proj.organization_id,
      workspaceId: ctx.proj.workspace_id,
      projectId,
      actorUserId: principal.userId,
      actorName: principal.displayName,
      action: 'COMMENT_ADDED',
      resourceType: input.taskId ? 'task' : input.evidenceId ? 'evidence' : 'project',
      resourceId: input.taskId ?? input.evidenceId ?? projectId,
      summary: `Commented on ${input.taskId ? 'task' : input.evidenceId ? 'evidence' : 'project'} "${ctx.proj.name}".`,
    });
    return {
      id: String(ins.rows[0].id),
      projectId,
      taskId: input.taskId ?? null,
      evidenceId: input.evidenceId ?? null,
      authorUserId: principal.userId,
      authorName: principal.displayName,
      body: input.body.trim(),
      createdAt: new Date(String(ins.rows[0].created_at)).toISOString(),
    };
  }

  // --------------------------------------------------------------------------
  // Invitations (SHA-256 hashed tokens, replay protection, strict scope)
  // --------------------------------------------------------------------------
  public async createInvitation(
    principal: CollabPrincipal,
    input: {
      targetType: 'ORGANIZATION' | 'WORKSPACE' | 'PROJECT';
      targetId: string;
      invitedEmail: string;
      assignedRole: string;
      message?: string;
      expiresInDays?: number;
    },
  ) {
    const email = input.invitedEmail.trim().toLowerCase();
    let orgId: string | null = null;
    let wsId: string | null = null;
    let projectId: string | null = null;
    let targetLabel = '';

    if (input.targetType === 'ORGANIZATION') {
      const r = await this.getOrgRole(input.targetId, principal.userId);
      if (!canManageOrganization(r)) {
        throw new CollaborationError(403, 'FORBIDDEN_INVITE', 'Only organization owners/admins may invite members.');
      }
      const org = await this.pgDb.query<{ name: string }>(`SELECT name FROM organizations WHERE id = $1`, [input.targetId]);
      if (!org.rows[0]) throw new CollaborationError(404, 'ORG_NOT_FOUND', 'Organization not found.');
      orgId = input.targetId;
      targetLabel = org.rows[0].name;
      // Check if already active member
      const dup = await this.pgDb.query(
        `SELECT 1 FROM organization_memberships om JOIN collab_users u ON u.id = om.user_id
         WHERE om.organization_id = $1 AND LOWER(u.email) = $2 AND om.status = 'ACTIVE'`,
        [orgId, email],
      );
      if (dup.rowCount > 0) throw new CollaborationError(409, 'ALREADY_MEMBER', 'This user is already an active member of this organization.');
    } else if (input.targetType === 'WORKSPACE') {
      const ws = await this.pgDb.query<{ organization_id: string; name: string }>(
        `SELECT organization_id, name FROM workspaces WHERE id = $1`,
        [input.targetId],
      );
      if (!ws.rows[0]) throw new CollaborationError(404, 'WORKSPACE_NOT_FOUND', 'Workspace not found.');
      const [wr, or] = await Promise.all([
        this.getWorkspaceRole(input.targetId, principal.userId),
        this.getOrgRole(ws.rows[0].organization_id, principal.userId),
      ]);
      if (!canManageWorkspace(wr, or)) {
        throw new CollaborationError(403, 'FORBIDDEN_INVITE', 'Only workspace or organization admins may invite workspace members.');
      }
      orgId = ws.rows[0].organization_id;
      wsId = input.targetId;
      targetLabel = ws.rows[0].name;
    } else {
      const ctx = await this.requireProjectAccess(input.targetId, principal);
      if (!canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
        throw new CollaborationError(403, 'FORBIDDEN_INVITE', 'Only project leads or administrators may invite project collaborators.');
      }
      orgId = ctx.proj.organization_id;
      wsId = ctx.proj.workspace_id;
      projectId = ctx.proj.id;
      targetLabel = ctx.proj.name;
      const dup = await this.pgDb.query(
        `SELECT 1 FROM project_memberships pm JOIN collab_users u ON u.id = pm.user_id
         WHERE pm.project_id = $1 AND LOWER(u.email) = $2 AND pm.status = 'ACTIVE'`,
        [projectId, email],
      );
      if (dup.rowCount > 0) throw new CollaborationError(409, 'ALREADY_MEMBER', 'This user is already an active collaborator on this project.');
    }

    // Prevent duplicate pending invitation for exact same target & email
    const existingPending = await this.pgDb.query(
      `SELECT id FROM invitations
       WHERE target_type = $1 AND target_id = $2 AND LOWER(invited_email) = $3 AND status = 'PENDING' AND expires_at > NOW()`,
      [input.targetType, input.targetId, email],
    );
    if (existingPending.rowCount > 0) {
      throw new CollaborationError(409, 'DUPLICATE_INVITATION', 'A pending invitation already exists for this email and resource.');
    }

    const existingUser = await this.pgDb.query<{ id: string }>(`SELECT id FROM collab_users WHERE LOWER(email) = $1`, [email]);
    const { rawToken, tokenHash } = generateOpaqueToken('f19_inv');
    const id = `inv-${crypto.randomUUID().slice(0, 12)}`;
    const days = Math.min(30, Math.max(1, input.expiresInDays ?? 7));
    const expiresAt = new Date(Date.now() + days * 86_400_000).toISOString();

    await this.pgDb.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO invitations
          (id, target_type, target_id, organization_id, workspace_id, project_id, invited_email,
           invited_user_id, invited_by_user_id, assigned_role, message, token_hash, status, expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'PENDING',$13)`,
        [
          id,
          input.targetType,
          input.targetId,
          orgId,
          wsId,
          projectId,
          email,
          existingUser.rows[0]?.id ?? null,
          principal.userId,
          input.assignedRole,
          (input.message ?? '').trim().slice(0, 500),
          tokenHash,
          expiresAt,
        ],
      );
      if (existingUser.rows[0]) {
        await this.notify(tx, {
          recipientUserId: existingUser.rows[0].id,
          eventType: 'INVITATION_RECEIVED',
          title: `Invitation to ${targetLabel}`,
          summary: `${principal.displayName} invited you as ${input.assignedRole} (${input.targetType}).`,
          link: '/app/collaboration?tab=invitations',
          resourceType: input.targetType.toLowerCase(),
          resourceId: input.targetId,
        });
      }
      await this.recordActivity(tx, {
        organizationId: orgId,
        workspaceId: wsId,
        projectId,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'INVITATION_CREATED',
        resourceType: 'invitation',
        resourceId: id,
        summary: `Invited ${email} to ${input.targetType.toLowerCase()} "${targetLabel}" as ${input.assignedRole}.`,
      });
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'INVITATION_CREATED',
        resourceType: 'invitation',
        resourceId: id,
        organizationId: orgId,
        outcome: 'SUCCESS',
        reason: `Created ${input.targetType} invitation for ${email}.`,
      });
    });

    return {
      id,
      targetType: input.targetType,
      targetId: input.targetId,
      targetLabel,
      invitedEmail: email,
      assignedRole: input.assignedRole,
      status: 'PENDING',
      expiresAt,
      /** Returned ONCE upon creation so admins can share securely while email delivery is unconfigured */
      inviteToken: rawToken,
      emailDelivered: false,
      emailDeliveryNote: 'Email provider is not configured. Share the one-time invitation token securely.',
    };
  }

  public async listInvitations(principal: CollabPrincipal) {
    const incoming = await this.pgDb.query<Record<string, unknown>>(
      `SELECT i.id, i.target_type, i.target_id, i.invited_email, i.assigned_role, i.message,
              i.status, i.expires_at, i.created_at, i.responded_at,
              u.display_name AS invited_by_name,
              o.name AS org_name, w.name AS ws_name, p.name AS project_name
       FROM invitations i
       JOIN collab_users u ON u.id = i.invited_by_user_id
       LEFT JOIN organizations o ON o.id = i.organization_id
       LEFT JOIN workspaces w ON w.id = i.workspace_id
       LEFT JOIN projects p ON p.id = i.project_id
       WHERE LOWER(i.invited_email) = $1 OR i.invited_user_id = $2
       ORDER BY i.created_at DESC`,
      [principal.email.toLowerCase(), principal.userId],
    );
    const sent = await this.pgDb.query<Record<string, unknown>>(
      `SELECT i.id, i.target_type, i.target_id, i.invited_email, i.assigned_role, i.message,
              i.status, i.expires_at, i.created_at, i.responded_at,
              o.name AS org_name, w.name AS ws_name, p.name AS project_name
       FROM invitations i
       LEFT JOIN organizations o ON o.id = i.organization_id
       LEFT JOIN workspaces w ON w.id = i.workspace_id
       LEFT JOIN projects p ON p.id = i.project_id
       WHERE i.invited_by_user_id = $1
       ORDER BY i.created_at DESC`,
      [principal.userId],
    );
    const mapRow = (r: Record<string, unknown>) => ({
      id: String(r.id),
      targetType: String(r.target_type),
      targetId: String(r.target_id),
      targetName:
        r.target_type === 'PROJECT'
          ? String(r.project_name ?? r.target_id)
          : r.target_type === 'WORKSPACE'
            ? String(r.ws_name ?? r.target_id)
            : String(r.org_name ?? r.target_id),
      invitedEmail: String(r.invited_email),
      invitedByName: r.invited_by_name ? String(r.invited_by_name) : undefined,
      assignedRole: String(r.assigned_role),
      message: String(r.message ?? ''),
      status:
        r.status === 'PENDING' && new Date(String(r.expires_at)).getTime() <= Date.now()
          ? 'EXPIRED'
          : String(r.status),
      expiresAt: new Date(String(r.expires_at)).toISOString(),
      respondedAt: r.responded_at ? new Date(String(r.responded_at)).toISOString() : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
    });
    return {
      incoming: incoming.rows.map(mapRow),
      sent: sent.rows.map(mapRow),
    };
  }

  public async respondToInvitation(
    principal: CollabPrincipal,
    input: { invitationId?: string; rawToken?: string; action: 'ACCEPT' | 'REJECT' },
  ) {
    let invRow: Record<string, unknown> | undefined;
    if (input.rawToken) {
      const hash = hashOpaqueToken(input.rawToken.trim());
      const res = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM invitations WHERE token_hash = $1`, [hash]);
      invRow = res.rows[0];
    } else if (input.invitationId) {
      const res = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM invitations WHERE id = $1`, [input.invitationId]);
      invRow = res.rows[0];
    }
    if (!invRow) {
      throw new CollaborationError(404, 'INVITATION_NOT_FOUND', 'Invitation token or record is invalid.');
    }
    if (String(invRow.invited_email).toLowerCase() !== principal.email.toLowerCase()) {
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'INVITATION_UNAUTHORIZED_RESPONSE',
        resourceType: 'invitation',
        resourceId: String(invRow.id),
        organizationId: invRow.organization_id ? String(invRow.organization_id) : null,
        outcome: 'DENY',
        reason: 'Caller email does not match invitation recipient.',
      });
      throw new CollaborationError(403, 'INVITATION_EMAIL_MISMATCH', 'This invitation was issued to a different email address.');
    }
    if (invRow.status !== 'PENDING') {
      throw new CollaborationError(409, 'INVITATION_ALREADY_RESOLVED', `Invitation is already ${String(invRow.status).toLowerCase()}.`);
    }
    if (new Date(String(invRow.expires_at)).getTime() <= Date.now()) {
      await this.pgDb.query(`UPDATE invitations SET status = 'EXPIRED' WHERE id = $1`, [invRow.id]);
      throw new CollaborationError(410, 'INVITATION_EXPIRED', 'This invitation has expired.');
    }

    const invId = String(invRow.id);
    if (input.action === 'REJECT') {
      await this.pgDb.query(
        `UPDATE invitations SET status = 'REJECTED', responded_at = NOW(), invited_user_id = $1 WHERE id = $2`,
        [principal.userId, invId],
      );
      return { id: invId, status: 'REJECTED' };
    }

    // ACCEPT: strictly grant ONLY the targeted resource membership (never parent org-wide access!)
    return this.pgDb.transaction(async (tx) => {
      await tx.query(
        `UPDATE invitations SET status = 'ACCEPTED', responded_at = NOW(), invited_user_id = $1 WHERE id = $2`,
        [principal.userId, invId],
      );
      const tType = String(invRow!.target_type);
      const tId = String(invRow!.target_id);
      const assignedRole = String(invRow!.assigned_role);

      if (tType === 'ORGANIZATION') {
        await tx.query(
          `INSERT INTO organization_memberships (id, organization_id, user_id, role, status)
           VALUES ($1,$2,$3,$4,'ACTIVE')
           ON CONFLICT (organization_id, user_id)
           DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', updated_at = NOW()`,
          [`omem-${crypto.randomUUID().slice(0, 10)}`, tId, principal.userId, assignedRole],
        );
      } else if (tType === 'WORKSPACE') {
        await tx.query(
          `INSERT INTO workspace_memberships (id, workspace_id, user_id, role, status)
           VALUES ($1,$2,$3,$4,'ACTIVE')
           ON CONFLICT (workspace_id, user_id)
           DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', updated_at = NOW()`,
          [`wmem-${crypto.randomUUID().slice(0, 10)}`, tId, principal.userId, assignedRole],
        );
      } else {
        const srcOrg = await tx.query<{ organization_id: string }>(
          `SELECT organization_id FROM organization_memberships WHERE user_id = $1 AND status = 'ACTIVE' ORDER BY joined_at ASC LIMIT 1`,
          [principal.userId],
        );
        await tx.query(
          `INSERT INTO project_memberships (id, project_id, user_id, source_organization_id, role, status)
           VALUES ($1,$2,$3,$4,$5,'ACTIVE')
           ON CONFLICT (project_id, user_id)
           DO UPDATE SET role = EXCLUDED.role, status = 'ACTIVE', updated_at = NOW()`,
          [`pmem-${crypto.randomUUID().slice(0, 10)}`, tId, principal.userId, srcOrg.rows[0]?.organization_id ?? null, assignedRole],
        );
      }

      await this.notify(tx, {
        recipientUserId: String(invRow!.invited_by_user_id),
        eventType: 'INVITATION_ACCEPTED',
        title: `Invitation accepted`,
        summary: `${principal.displayName} accepted your ${tType.toLowerCase()} invitation as ${assignedRole}.`,
        link: '/app/collaboration?tab=invitations',
        resourceType: tType.toLowerCase(),
        resourceId: tId,
      });
      await this.recordActivity(tx, {
        organizationId: invRow!.organization_id ? String(invRow!.organization_id) : null,
        workspaceId: invRow!.workspace_id ? String(invRow!.workspace_id) : null,
        projectId: invRow!.project_id ? String(invRow!.project_id) : null,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'INVITATION_ACCEPTED',
        resourceType: tType.toLowerCase(),
        resourceId: tId,
        summary: `${principal.displayName} joined ${tType.toLowerCase()} (${assignedRole}) via invitation.`,
      });
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'INVITATION_ACCEPTED',
        resourceType: 'invitation',
        resourceId: invId,
        organizationId: invRow!.organization_id ? String(invRow!.organization_id) : null,
        outcome: 'SUCCESS',
        reason: `Granted ${tType} role ${assignedRole} on ${tId}.`,
      });
      return { id: invId, status: 'ACCEPTED', targetType: tType, targetId: tId, assignedRole };
    });
  }

  public async revokeInvitation(invId: string, principal: CollabPrincipal) {
    const res = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM invitations WHERE id = $1`, [invId]);
    const inv = res.rows[0];
    if (!inv) throw new CollaborationError(404, 'INVITATION_NOT_FOUND', 'Invitation not found.');
    let allowed = inv.invited_by_user_id === principal.userId;
    if (!allowed && inv.organization_id) {
      allowed = canManageOrganization(await this.getOrgRole(String(inv.organization_id), principal.userId));
    }
    if (!allowed) throw new CollaborationError(403, 'FORBIDDEN_REVOKE', 'You cannot revoke this invitation.');
    if (inv.status !== 'PENDING') {
      throw new CollaborationError(409, 'INVITATION_NOT_PENDING', 'Only pending invitations can be revoked.');
    }
    await this.pgDb.query(`UPDATE invitations SET status = 'REVOKED', responded_at = NOW() WHERE id = $1`, [invId]);
    await this.recordAudit(this.pgDb, {
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'INVITATION_REVOKED',
      resourceType: 'invitation',
      resourceId: invId,
      organizationId: inv.organization_id ? String(inv.organization_id) : null,
      outcome: 'SUCCESS',
      reason: 'Invitation revoked before acceptance.',
    });
    return { id: invId, status: 'REVOKED' };
  }

  // --------------------------------------------------------------------------
  // Tasks & Dependencies
  // --------------------------------------------------------------------------
  public async createTask(
    principal: CollabPrincipal,
    input: {
      projectId: string;
      milestoneId?: string | null;
      title: string;
      description?: string;
      primaryOwnerUserId?: string;
      priority?: TaskPriority;
      status?: TaskStatus;
      startDate?: string | null;
      dueDate?: string | null;
    },
  ): Promise<TaskRecord> {
    const ctx = await this.requireProjectAccess(input.projectId, principal);
    if (!canContributeToProject(ctx.projectRole) && !canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_TASK_CREATE', 'Viewers cannot create tasks.');
    }
    if (input.startDate && input.dueDate && input.dueDate < input.startDate) {
      throw new CollaborationError(400, 'INVALID_DATES', 'Task due date cannot precede start date.');
    }
    const ownerId = input.primaryOwnerUserId || principal.userId;
    if (ownerId !== principal.userId) {
      if (!canAssignTasks(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
        throw new CollaborationError(403, 'FORBIDDEN_TASK_ASSIGN', 'You do not have permission to assign tasks to other participants.');
      }
      const eligible = await this.isEligibleProjectParticipant(input.projectId, ownerId);
      if (!eligible) {
        throw new CollaborationError(400, 'INELIGIBLE_ASSIGNEE', 'Primary owner must be an active participant of this project.');
      }
    }
    if (input.milestoneId) {
      const ms = await this.pgDb.query(`SELECT id FROM milestones WHERE id = $1 AND project_id = $2`, [input.milestoneId, input.projectId]);
      if (ms.rowCount === 0) throw new CollaborationError(400, 'INVALID_MILESTONE', 'Selected milestone does not belong to this project.');
    }

    const id = `tsk-${crypto.randomUUID().slice(0, 10)}`;
    const status: TaskStatus = input.status ?? 'TODO';
    const priority: TaskPriority = input.priority ?? 'MEDIUM';

    return this.pgDb.transaction(async (tx) => {
      const ins = await tx.query<Record<string, unknown>>(
        `INSERT INTO tasks
          (id, project_id, milestone_id, title, description, creator_user_id, primary_owner_user_id, priority, status, start_date, due_date, completed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [
          id,
          input.projectId,
          input.milestoneId || null,
          input.title.trim(),
          (input.description ?? '').trim(),
          principal.userId,
          ownerId,
          priority,
          status,
          input.startDate || null,
          input.dueDate || null,
          status === 'DONE' ? new Date().toISOString() : null,
        ],
      );
      await tx.query(
        `INSERT INTO task_assignments (id, task_id, user_id, assignment_role, assigned_by_user_id)
         VALUES ($1,$2,$3,'PRIMARY_OWNER',$4)`,
        [`tasg-${crypto.randomUUID().slice(0, 10)}`, id, ownerId, principal.userId],
      );
      if (ownerId !== principal.userId) {
        await this.notify(tx, {
          recipientUserId: ownerId,
          eventType: 'TASK_ASSIGNED',
          title: `Task assigned: ${input.title.trim()}`,
          summary: `${principal.displayName} assigned you as primary owner on "${ctx.proj.name}".`,
          link: '/app/collaboration?tab=tasks',
          resourceType: 'task',
          resourceId: id,
        });
      }
      await this.recordActivity(tx, {
        organizationId: ctx.proj.organization_id,
        workspaceId: ctx.proj.workspace_id,
        projectId: input.projectId,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'TASK_CREATED',
        resourceType: 'task',
        resourceId: id,
        summary: `Created task "${input.title.trim()}" (${priority}).`,
      });
      return this.mapTask(ins.rows[0]);
    });
  }

  private async isEligibleProjectParticipant(projectId: string, userId: string): Promise<boolean> {
    const res = await this.pgDb.query(
      `SELECT 1 FROM projects p
       LEFT JOIN project_memberships pm ON pm.project_id = p.id AND pm.user_id = $2 AND pm.status = 'ACTIVE'
       LEFT JOIN workspace_memberships wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $2 AND wm.status = 'ACTIVE'
       LEFT JOIN organization_memberships om ON om.organization_id = p.organization_id AND om.user_id = $2 AND om.status = 'ACTIVE'
       WHERE p.id = $1 AND (pm.id IS NOT NULL OR wm.role = 'ADMIN' OR om.role IN ('OWNER','ADMIN'))`,
      [projectId, userId],
    );
    return res.rowCount > 0;
  }

  public async listTasks(
    principal: CollabPrincipal,
    filters: {
      projectId?: string;
      workspaceId?: string;
      organizationId?: string;
      ownerUserId?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      milestoneId?: string;
      mineOnly?: boolean;
      search?: string;
      limit?: number;
    } = {},
  ): Promise<TaskRecord[]> {
    const params: unknown[] = [principal.userId];
    const conds: string[] = [
      `(pm.id IS NOT NULL OR wm.role = 'ADMIN' OR om.role IN ('OWNER','ADMIN'))`,
    ];
    if (filters.projectId) {
      params.push(filters.projectId);
      conds.push(`t.project_id = $${params.length}`);
    }
    if (filters.workspaceId) {
      params.push(filters.workspaceId);
      conds.push(`p.workspace_id = $${params.length}`);
    }
    if (filters.organizationId) {
      params.push(filters.organizationId);
      conds.push(`p.organization_id = $${params.length}`);
    }
    if (filters.mineOnly) {
      conds.push(`t.primary_owner_user_id = $1`);
    } else if (filters.ownerUserId) {
      params.push(filters.ownerUserId);
      conds.push(`t.primary_owner_user_id = $${params.length}`);
    }
    if (filters.status) {
      params.push(filters.status);
      conds.push(`t.status = $${params.length}`);
    }
    if (filters.priority) {
      params.push(filters.priority);
      conds.push(`t.priority = $${params.length}`);
    }
    if (filters.milestoneId) {
      params.push(filters.milestoneId);
      conds.push(`t.milestone_id = $${params.length}`);
    }
    if (filters.search?.trim()) {
      params.push(`%${filters.search.trim().toLowerCase()}%`);
      conds.push(`LOWER(t.title) LIKE $${params.length}`);
    }
    const safeLimit = Math.min(200, Math.max(1, filters.limit ?? 100));
    params.push(safeLimit);

    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT DISTINCT t.*, p.name AS project_name, p.workspace_id, p.organization_id,
              ms.title AS milestone_title, u.display_name AS primary_owner_name
       FROM tasks t
       JOIN projects p ON p.id = t.project_id
       LEFT JOIN milestones ms ON ms.id = t.milestone_id
       JOIN collab_users u ON u.id = t.primary_owner_user_id
       LEFT JOIN project_memberships pm ON pm.project_id = p.id AND pm.user_id = $1 AND pm.status = 'ACTIVE'
       LEFT JOIN workspace_memberships wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $1 AND wm.status = 'ACTIVE'
       LEFT JOIN organization_memberships om ON om.organization_id = p.organization_id AND om.user_id = $1 AND om.status = 'ACTIVE'
       WHERE ${conds.join(' AND ')}
       ORDER BY t.updated_at DESC
       LIMIT $${params.length}`,
      params,
    );

    const taskIds = res.rows.map((r) => String(r.id));
    const depsMap = new Map<string, Array<{ taskId: string; title: string; status: TaskStatus }>>();
    const blockingMap = new Map<string, Array<{ taskId: string; title: string; status: TaskStatus }>>();
    if (taskIds.length > 0) {
      const depsRes = await this.pgDb.query<{
        task_id: string;
        depends_on_task_id: string;
        dep_title: string;
        dep_status: TaskStatus;
        src_title: string;
        src_status: TaskStatus;
      }>(
        `SELECT td.task_id, td.depends_on_task_id,
                d.title AS dep_title, d.status AS dep_status,
                s.title AS src_title, s.status AS src_status
         FROM task_dependencies td
         JOIN tasks d ON d.id = td.depends_on_task_id
         JOIN tasks s ON s.id = td.task_id
         WHERE td.task_id = ANY($1::text[]) OR td.depends_on_task_id = ANY($1::text[])`,
        [taskIds],
      );
      for (const d of depsRes.rows) {
        const list = depsMap.get(d.task_id) ?? [];
        list.push({ taskId: d.depends_on_task_id, title: d.dep_title, status: d.dep_status });
        depsMap.set(d.task_id, list);

        const bl = blockingMap.get(d.depends_on_task_id) ?? [];
        bl.push({ taskId: d.task_id, title: d.src_title, status: d.src_status });
        blockingMap.set(d.depends_on_task_id, bl);
      }
    }

    return res.rows.map((r) => {
      const t = this.mapTask(r);
      t.blockedBy = depsMap.get(t.id) ?? [];
      t.blocking = blockingMap.get(t.id) ?? [];
      return t;
    });
  }

  public async updateTask(
    taskId: string,
    principal: CollabPrincipal,
    patch: {
      title?: string;
      description?: string;
      status?: TaskStatus;
      priority?: TaskPriority;
      primaryOwnerUserId?: string;
      milestoneId?: string | null;
      dueDate?: string | null;
    },
  ): Promise<TaskRecord> {
    const tRes = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM tasks WHERE id = $1`, [taskId]);
    const task = tRes.rows[0];
    if (!task) throw new CollaborationError(404, 'TASK_NOT_FOUND', 'Task not found.');
    const ctx = await this.requireProjectAccess(String(task.project_id), principal);
    const isOwner = String(task.primary_owner_user_id) === principal.userId;

    if (patch.primaryOwnerUserId && patch.primaryOwnerUserId !== String(task.primary_owner_user_id)) {
      if (!canAssignTasks(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
        throw new CollaborationError(403, 'FORBIDDEN_TASK_REASSIGN', 'You do not have permission to reassign this task.');
      }
      const eligible = await this.isEligibleProjectParticipant(String(task.project_id), patch.primaryOwnerUserId);
      if (!eligible) {
        throw new CollaborationError(400, 'INELIGIBLE_ASSIGNEE', 'Assignee must be an active participant of this project.');
      }
    }

    if (patch.status) {
      if (!canUpdateTaskStatus(ctx.projectRole, isOwner, false) && !canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
        throw new CollaborationError(403, 'FORBIDDEN_TASK_UPDATE', 'You do not have permission to update this task status.');
      }
      if (!isValidTaskTransition(task.status as TaskStatus, patch.status)) {
        throw new CollaborationError(400, 'INVALID_TASK_TRANSITION', `Cannot move task from ${String(task.status)} to ${patch.status}.`);
      }
      if (patch.status === 'DONE') {
        const blockers = await this.pgDb.query<{ title: string; status: string }>(
          `SELECT d.title, d.status FROM task_dependencies td JOIN tasks d ON d.id = td.depends_on_task_id
           WHERE td.task_id = $1 AND d.status <> 'DONE'`,
          [taskId],
        );
        if (blockers.rowCount > 0) {
          throw new CollaborationError(
            409,
            'TASK_BLOCKED_BY_DEPENDENCIES',
            `Task cannot be marked DONE while upstream dependency "${blockers.rows[0].title}" is still ${blockers.rows[0].status}.`,
          );
        }
      }
    } else if (!canContributeToProject(ctx.projectRole) && !canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_TASK_UPDATE', 'Viewers cannot modify tasks.');
    }

    return this.pgDb.transaction(async (tx) => {
      const completedAt =
        patch.status === 'DONE'
          ? new Date().toISOString()
          : patch.status
            ? null
            : task.completed_at;
      const upd = await tx.query<Record<string, unknown>>(
        `UPDATE tasks
         SET title = COALESCE($1, title),
             description = COALESCE($2, description),
             status = COALESCE($3, status),
             priority = COALESCE($4, priority),
             primary_owner_user_id = COALESCE($5, primary_owner_user_id),
             milestone_id = CASE WHEN $6::boolean THEN $7 ELSE milestone_id END,
             due_date = CASE WHEN $8::boolean THEN $9 ELSE due_date END,
             completed_at = $10,
             updated_at = NOW()
         WHERE id = $11 RETURNING *`,
        [
          patch.title?.trim() ?? null,
          patch.description?.trim() ?? null,
          patch.status ?? null,
          patch.priority ?? null,
          patch.primaryOwnerUserId ?? null,
          patch.milestoneId !== undefined,
          patch.milestoneId || null,
          patch.dueDate !== undefined,
          patch.dueDate || null,
          completedAt,
          taskId,
        ],
      );
      if (patch.primaryOwnerUserId && patch.primaryOwnerUserId !== String(task.primary_owner_user_id)) {
        await tx.query(
          `UPDATE task_assignments SET removed_at = NOW() WHERE task_id = $1 AND assignment_role = 'PRIMARY_OWNER' AND removed_at IS NULL`,
          [taskId],
        );
        await tx.query(
          `INSERT INTO task_assignments (id, task_id, user_id, assignment_role, assigned_by_user_id)
           VALUES ($1,$2,$3,'PRIMARY_OWNER',$4)`,
          [`tasg-${crypto.randomUUID().slice(0, 10)}`, taskId, patch.primaryOwnerUserId, principal.userId],
        );
        await this.notify(tx, {
          recipientUserId: patch.primaryOwnerUserId,
          eventType: 'TASK_REASSIGNED',
          title: `Task assigned: ${String(upd.rows[0].title)}`,
          summary: `${principal.displayName} reassigned this task to you.`,
          link: '/app/collaboration?tab=tasks',
          resourceType: 'task',
          resourceId: taskId,
        });
      }
      await this.recordActivity(tx, {
        organizationId: ctx.proj.organization_id,
        workspaceId: ctx.proj.workspace_id,
        projectId: ctx.proj.id,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: patch.status ? 'TASK_STATUS_CHANGED' : 'TASK_UPDATED',
        resourceType: 'task',
        resourceId: taskId,
        summary: patch.status
          ? `Moved task "${String(upd.rows[0].title)}" to ${patch.status}.`
          : `Updated task "${String(upd.rows[0].title)}".`,
      });
      return this.mapTask(upd.rows[0]);
    });
  }

  public async addTaskDependency(taskId: string, dependsOnTaskId: string, principal: CollabPrincipal) {
    const tRes = await this.pgDb.query<{ id: string; project_id: string }>(`SELECT id, project_id FROM tasks WHERE id IN ($1, $2)`, [taskId, dependsOnTaskId]);
    const t = tRes.rows.find((r) => r.id === taskId);
    const d = tRes.rows.find((r) => r.id === dependsOnTaskId);
    if (!t || !d) throw new CollaborationError(404, 'TASK_NOT_FOUND', 'One or both tasks do not exist.');
    if (t.project_id !== d.project_id) {
      throw new CollaborationError(400, 'CROSS_PROJECT_DEPENDENCY', 'Task dependencies must remain within the same research project.');
    }
    const ctx = await this.requireProjectAccess(t.project_id, principal);
    if (!canContributeToProject(ctx.projectRole) && !canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_DEPENDENCY', 'Viewers cannot modify task dependencies.');
    }
    const edgesRes = await this.pgDb.query<{ task_id: string; depends_on_task_id: string }>(
      `SELECT td.task_id, td.depends_on_task_id FROM task_dependencies td
       JOIN tasks tk ON tk.id = td.task_id WHERE tk.project_id = $1`,
      [t.project_id],
    );
    const cycleCheck = wouldCreateDependencyCycle(
      taskId,
      dependsOnTaskId,
      edgesRes.rows.map((e) => ({ taskId: e.task_id, dependsOnTaskId: e.depends_on_task_id })),
    );
    if (cycleCheck.cycle) {
      throw new CollaborationError(400, 'CIRCULAR_DEPENDENCY', cycleCheck.reason ?? 'Invalid dependency.');
    }
    await this.pgDb.query(
      `INSERT INTO task_dependencies (task_id, depends_on_task_id, created_by_user_id)
       VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [taskId, dependsOnTaskId, principal.userId],
    );
    return { taskId, dependsOnTaskId };
  }

  public async getTaskHistory(taskId: string, principal: CollabPrincipal) {
    const tRes = await this.pgDb.query<{ project_id: string }>(`SELECT project_id FROM tasks WHERE id = $1`, [taskId]);
    if (!tRes.rows[0]) throw new CollaborationError(404, 'TASK_NOT_FOUND', 'Task not found.');
    await this.requireProjectAccess(tRes.rows[0].project_id, principal);
    const assigns = await this.pgDb.query<Record<string, unknown>>(
      `SELECT ta.*, u.display_name AS user_name, ab.display_name AS assigned_by_name
       FROM task_assignments ta
       JOIN collab_users u ON u.id = ta.user_id
       JOIN collab_users ab ON ab.id = ta.assigned_by_user_id
       WHERE ta.task_id = $1 ORDER BY ta.assigned_at DESC`,
      [taskId],
    );
    const activity = await this.pgDb.query<Record<string, unknown>>(
      `SELECT id, actor_name, action, summary, created_at FROM collaboration_activity
       WHERE resource_type = 'task' AND resource_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [taskId],
    );
    return {
      assignments: assigns.rows.map((a) => ({
        id: String(a.id),
        userName: String(a.user_name),
        assignmentRole: String(a.assignment_role),
        assignedByName: String(a.assigned_by_name),
        assignedAt: new Date(String(a.assigned_at)).toISOString(),
        removedAt: a.removed_at ? new Date(String(a.removed_at)).toISOString() : null,
      })),
      activity: activity.rows.map((a) => ({
        id: String(a.id),
        actorName: String(a.actor_name),
        action: String(a.action),
        summary: String(a.summary),
        createdAt: new Date(String(a.created_at)).toISOString(),
      })),
    };
  }

  // --------------------------------------------------------------------------
  // Milestones (real task-driven progress + evidence/approval gating)
  // --------------------------------------------------------------------------
  public async createMilestone(
    principal: CollabPrincipal,
    input: {
      projectId: string;
      title: string;
      description?: string;
      startDate?: string | null;
      dueDate?: string | null;
      requiresEvidence?: boolean;
      requiresLeadApproval?: boolean;
    },
  ): Promise<MilestoneRecord> {
    const ctx = await this.requireProjectAccess(input.projectId, principal);
    if (!canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole) && ctx.projectRole !== 'RESEARCHER') {
      throw new CollaborationError(403, 'FORBIDDEN_MILESTONE_CREATE', 'You do not have permission to create milestones.');
    }
    if (input.startDate && input.dueDate && input.dueDate < input.startDate) {
      throw new CollaborationError(400, 'INVALID_DATES', 'Milestone due date cannot precede start date.');
    }
    const id = `ms-${crypto.randomUUID().slice(0, 10)}`;
    const ins = await this.pgDb.query<Record<string, unknown>>(
      `INSERT INTO milestones
        (id, project_id, title, description, start_date, due_date, owner_user_id, requires_evidence, requires_lead_approval)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        id,
        input.projectId,
        input.title.trim(),
        (input.description ?? '').trim(),
        input.startDate || null,
        input.dueDate || null,
        principal.userId,
        Boolean(input.requiresEvidence),
        Boolean(input.requiresLeadApproval),
      ],
    );
    await this.recordActivity(this.pgDb, {
      organizationId: ctx.proj.organization_id,
      workspaceId: ctx.proj.workspace_id,
      projectId: input.projectId,
      actorUserId: principal.userId,
      actorName: principal.displayName,
      action: 'MILESTONE_CREATED',
      resourceType: 'milestone',
      resourceId: id,
      summary: `Created milestone "${input.title.trim()}".`,
    });
    return {
      ...this.mapMilestoneBase(ins.rows[0]),
      progressPercent: null,
      totalTasks: 0,
      completedTasks: 0,
      linkedEvidenceCount: 0,
    };
  }

  public async listMilestones(principal: CollabPrincipal, projectId?: string): Promise<MilestoneRecord[]> {
    const params: unknown[] = [principal.userId];
    let projectCond = '';
    if (projectId) {
      params.push(projectId);
      projectCond = `AND m.project_id = $2`;
    }
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT DISTINCT m.*, p.name AS project_name, u.display_name AS owner_name,
        (SELECT COUNT(*) FROM source_module_references r WHERE r.milestone_id = m.id)::int AS ref_ev_count,
        (SELECT COUNT(*) FROM evidence_items ev WHERE ev.project_id = m.project_id)::int AS proj_ev_count
       FROM milestones m
       JOIN projects p ON p.id = m.project_id
       JOIN collab_users u ON u.id = m.owner_user_id
       LEFT JOIN project_memberships pm ON pm.project_id = p.id AND pm.user_id = $1 AND pm.status = 'ACTIVE'
       LEFT JOIN workspace_memberships wm ON wm.workspace_id = p.workspace_id AND wm.user_id = $1 AND wm.status = 'ACTIVE'
       LEFT JOIN organization_memberships om ON om.organization_id = p.organization_id AND om.user_id = $1 AND om.status = 'ACTIVE'
       WHERE (pm.id IS NOT NULL OR wm.role = 'ADMIN' OR om.role IN ('OWNER','ADMIN')) ${projectCond}
       ORDER BY m.due_date ASC NULLS LAST, m.created_at DESC`,
      params,
    );
    const msIds = res.rows.map((r) => String(r.id));
    const tasksByMs = new Map<string, Array<{ status: TaskStatus }>>();
    if (msIds.length > 0) {
      const tRes = await this.pgDb.query<{ milestone_id: string; status: TaskStatus }>(
        `SELECT milestone_id, status FROM tasks WHERE milestone_id = ANY($1::text[])`,
        [msIds],
      );
      for (const t of tRes.rows) {
        const list = tasksByMs.get(t.milestone_id) ?? [];
        list.push({ status: t.status });
        tasksByMs.set(t.milestone_id, list);
      }
    }
    return res.rows.map((r) => {
      const base = this.mapMilestoneBase(r);
      const prog = calculateMilestoneProgress(tasksByMs.get(base.id) ?? []);
      return {
        ...base,
        progressPercent: prog.progressPercent,
        totalTasks: prog.totalTasks,
        completedTasks: prog.completedTasks,
        linkedEvidenceCount: Number(r.ref_ev_count ?? 0) + Number(r.proj_ev_count ?? 0),
      };
    });
  }

  public async updateMilestone(
    msId: string,
    principal: CollabPrincipal,
    patch: { title?: string; description?: string; dueDate?: string | null; status?: MilestoneStatus },
  ): Promise<MilestoneRecord> {
    const msRes = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM milestones WHERE id = $1`, [msId]);
    const ms = msRes.rows[0];
    if (!ms) throw new CollaborationError(404, 'MILESTONE_NOT_FOUND', 'Milestone not found.');
    const ctx = await this.requireProjectAccess(String(ms.project_id), principal);
    const canManage = canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole);
    if (!canManage && ctx.projectRole !== 'RESEARCHER') {
      throw new CollaborationError(403, 'FORBIDDEN_MILESTONE_EDIT', 'You do not have permission to modify this milestone.');
    }
    if (patch.dueDate && ms.start_date && patch.dueDate < String(ms.start_date).slice(0, 10)) {
      throw new CollaborationError(400, 'INVALID_DATES', 'Milestone due date cannot precede start date.');
    }
    if (patch.status === 'COMPLETED') {
      const tRes = await this.pgDb.query<{ status: TaskStatus }>(`SELECT status FROM tasks WHERE milestone_id = $1`, [msId]);
      const evRes = await this.pgDb.query<{ cnt: number }>(
        `SELECT (
           (SELECT COUNT(*) FROM source_module_references WHERE milestone_id = $1) +
           (SELECT COUNT(*) FROM evidence_items WHERE project_id = $2)
         )::int AS cnt`,
        [msId, ms.project_id],
      );
      const gate = canCompleteMilestone({
        requiresEvidence: Boolean(ms.requires_evidence),
        linkedEvidenceCount: Number(evRes.rows[0]?.cnt ?? 0),
        requiresLeadApproval: Boolean(ms.requires_lead_approval),
        actorCanApprove: canManage,
        incompleteTaskCount: tRes.rows.filter((t) => t.status !== 'DONE').length,
      });
      if (!gate.allowed) {
        throw new CollaborationError(409, 'MILESTONE_COMPLETION_BLOCKED', gate.reason ?? 'Milestone completion requirements are not met.');
      }
    }

    const completedAt = patch.status === 'COMPLETED' ? new Date().toISOString() : patch.status ? null : ms.completed_at;
    const approvedBy = patch.status === 'COMPLETED' && Boolean(ms.requires_lead_approval) ? principal.userId : ms.approved_by_user_id;
    const approvedAt = patch.status === 'COMPLETED' && Boolean(ms.requires_lead_approval) ? new Date().toISOString() : ms.approved_at;

    const upd = await this.pgDb.query<Record<string, unknown>>(
      `UPDATE milestones
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           due_date = CASE WHEN $3::boolean THEN $4 ELSE due_date END,
           status = COALESCE($5, status),
           completed_at = $6,
           approved_by_user_id = $7,
           approved_at = $8,
           updated_at = NOW()
       WHERE id = $9 RETURNING *`,
      [
        patch.title?.trim() ?? null,
        patch.description?.trim() ?? null,
        patch.dueDate !== undefined,
        patch.dueDate || null,
        patch.status ?? null,
        completedAt,
        approvedBy,
        approvedAt,
        msId,
      ],
    );
    await this.recordActivity(this.pgDb, {
      organizationId: ctx.proj.organization_id,
      workspaceId: ctx.proj.workspace_id,
      projectId: ctx.proj.id,
      actorUserId: principal.userId,
      actorName: principal.displayName,
      action: patch.status === 'COMPLETED' ? 'MILESTONE_COMPLETED' : 'MILESTONE_UPDATED',
      resourceType: 'milestone',
      resourceId: msId,
      summary: `Updated milestone "${String(upd.rows[0].title)}"${patch.status ? ` → ${patch.status}` : ''}.`,
    });
    const refreshed = await this.listMilestones(principal, ctx.proj.id);
    return refreshed.find((m) => m.id === msId)!;
  }

  // --------------------------------------------------------------------------
  // Evidence Sharing, Versioning, Explicit Grants & Immediate Revocation
  // --------------------------------------------------------------------------
  public async getUserActiveHierarchyIds(userId: string) {
    const [o, w, p] = await Promise.all([
      this.pgDb.query<{ organization_id: string }>(`SELECT organization_id FROM organization_memberships WHERE user_id = $1 AND status = 'ACTIVE'`, [userId]),
      this.pgDb.query<{ workspace_id: string }>(`SELECT workspace_id FROM workspace_memberships WHERE user_id = $1 AND status = 'ACTIVE'`, [userId]),
      this.pgDb.query<{ project_id: string }>(`SELECT project_id FROM project_memberships WHERE user_id = $1 AND status = 'ACTIVE'`, [userId]),
    ]);
    return {
      orgIds: o.rows.map((r) => r.organization_id),
      wsIds: w.rows.map((r) => r.workspace_id),
      projIds: p.rows.map((r) => r.project_id),
    };
  }

  public async evaluateUserCapabilitiesForEvidence(evidenceRow: Record<string, unknown>, userId: string): Promise<EvidenceCapability[]> {
    const [orgRole, wsRole, projRole, hierarchy, grantsRes] = await Promise.all([
      this.getOrgRole(String(evidenceRow.organization_id), userId),
      this.getWorkspaceRole(String(evidenceRow.workspace_id), userId),
      this.getProjectRole(String(evidenceRow.project_id), userId),
      this.getUserActiveHierarchyIds(userId),
      this.pgDb.query<{
        grantee_type: EvidenceGranteeType;
        grantee_id: string;
        capabilities: EvidenceCapability[];
        status: 'ACTIVE' | 'REVOKED' | 'EXPIRED';
        expires_at: string | null;
      }>(`SELECT grantee_type, grantee_id, capabilities, status, expires_at FROM evidence_access_grants WHERE evidence_id = $1`, [evidenceRow.id]),
    ]);
    return evaluateEvidenceCapabilities({
      userId,
      isUploader: String(evidenceRow.uploaded_by_user_id) === userId,
      projectRole: projRole,
      workspaceRole: wsRole,
      orgRole,
      orgStatusActive: Boolean(orgRole),
      accessLevel: evidenceRow.access_level as EvidenceAccessLevel,
      evidenceOrgId: String(evidenceRow.organization_id),
      evidenceWorkspaceId: String(evidenceRow.workspace_id),
      evidenceProjectId: String(evidenceRow.project_id),
      userActiveOrgIds: hierarchy.orgIds,
      userActiveWorkspaceIds: hierarchy.wsIds,
      userActiveProjectIds: hierarchy.projIds,
      grants: grantsRes.rows.map((g) => ({
        granteeType: g.grantee_type,
        granteeId: g.grantee_id,
        capabilities: Array.isArray(g.capabilities) ? g.capabilities : [],
        status: g.status,
        expiresAt: g.expires_at ? new Date(g.expires_at).toISOString() : null,
      })),
    });
  }

  public async uploadEvidenceFile(
    principal: CollabPrincipal,
    input: {
      projectId: string;
      title: string;
      description?: string;
      category?: string;
      accessLevel?: EvidenceAccessLevel;
      fileName: string;
      declaredMimeType: string;
      base64Data: string;
      versionNotes?: string;
    },
  ): Promise<EvidenceItemRecord> {
    const ctx = await this.requireProjectAccess(input.projectId, principal);
    if (!canContributeToProject(ctx.projectRole) && !canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_EVIDENCE_UPLOAD', 'Viewers cannot upload evidence.');
    }
    const rawBytes = new Uint8Array(Buffer.from(input.base64Data, 'base64'));
    const validation = validateEvidenceFile({
      fileName: input.fileName,
      declaredMimeType: input.declaredMimeType,
      bytes: rawBytes,
    });
    if (!validation.valid || !validation.canonicalMimeType || !validation.safeExtension) {
      throw new CollaborationError(400, 'INVALID_EVIDENCE_FILE', validation.error ?? 'File failed security validation.');
    }

    const evId = `fev-${crypto.randomUUID().slice(0, 12)}`;
    const safeOrigName = sanitizeFileName(input.fileName);
    const storageFileName = `${evId}_v1${validation.safeExtension}`;
    const sha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');

    const storageKey = `collaboration/${evId}/${storageFileName}`;
    let objectStored = false;
    const objectInfo = await this.objectStorage.putObject({
      key: storageKey,
      body: Buffer.from(rawBytes),
      contentType: validation.canonicalMimeType,
      privacyClass: 'private',
      metadata: { evidenceId: evId, projectId: input.projectId, ownerUid: principal.userId, sha256 },
    });
    objectStored = true;

    try {
      return await this.pgDb.transaction(async (tx) => {
        const accessLevel: EvidenceAccessLevel = input.accessLevel ?? 'PRIVATE';
        const ins = await tx.query<Record<string, unknown>>(
          `INSERT INTO evidence_items
            (id, project_id, workspace_id, organization_id, title, description, category, source_type,
             uploaded_by_user_id, access_level, current_version, availability_status, malware_scan_status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,'UPLOAD',$8,$9,1,'ACTIVE','NOT_SCANNED_UNAVAILABLE')
           RETURNING *`,
          [
            evId,
            ctx.proj.id,
            ctx.proj.workspace_id,
            ctx.proj.organization_id,
            input.title.trim(),
            (input.description ?? '').trim(),
            (input.category ?? 'Research Document').trim(),
            principal.userId,
            accessLevel,
          ],
        );
        await tx.query(
          `INSERT INTO evidence_versions
            (id, evidence_id, version_number, storage_rel_path, original_file_name, mime_type, size_bytes, sha256, version_notes, uploaded_by_user_id)
           VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8,$9)`,
          [
            `fevv-${crypto.randomUUID().slice(0, 12)}`,
            evId,
            storageKey,
            safeOrigName,
            validation.canonicalMimeType,
            rawBytes.byteLength,
            sha256,
            (input.versionNotes ?? 'Initial upload').trim(),
            principal.userId,
          ],
        );
        await tx.query(
          `INSERT INTO storage_object_manifest
            (id, backend, bucket_name, object_key, privacy_class, content_type, size_bytes, sha256, entity_type, entity_id, owner_uid, metadata_json)
           VALUES ($1,$2,$3,$4,'private',$5,$6,$7,'collaboration_evidence',$8,$9,$10::jsonb)
           ON CONFLICT (backend, object_key) DO UPDATE SET
             sha256 = EXCLUDED.sha256, size_bytes = EXCLUDED.size_bytes,
             content_type = EXCLUDED.content_type, metadata_json = EXCLUDED.metadata_json`,
          [
            `fobj-${crypto.randomUUID().slice(0, 12)}`,
            objectInfo.backend,
            objectInfo.bucketName,
            objectInfo.objectKey,
            objectInfo.contentType,
            objectInfo.sizeBytes,
            objectInfo.sha256,
            evId,
            principal.userId,
            JSON.stringify({ projectId: input.projectId, accessLevel: input.accessLevel ?? 'PRIVATE' }),
          ],
        );
        await tx.query(
          `INSERT INTO evidence_permission_events
            (id, evidence_id, actor_user_id, event_type, target_summary, capabilities, reason)
           VALUES ($1,$2,$3,'GRANTED',$4,'["VIEW_META","VIEW","DOWNLOAD","COMMENT","ATTACH","MANAGE_SHARING"]'::jsonb,$5)`,
          [
            `fpe-${crypto.randomUUID().slice(0, 12)}`,
            evId,
            principal.userId,
            `Owner (${principal.email})`,
            `Evidence created with access policy ${accessLevel}.`,
          ],
        );
        await this.recordActivity(tx, {
          organizationId: ctx.proj.organization_id,
          workspaceId: ctx.proj.workspace_id,
          projectId: ctx.proj.id,
          actorUserId: principal.userId,
          actorName: principal.displayName,
          action: 'EVIDENCE_UPLOADED',
          resourceType: 'evidence',
          resourceId: evId,
          summary: `Uploaded evidence "${input.title.trim()}" (${safeOrigName}, ${accessLevel}).`,
        });
        await this.recordAudit(tx, {
          actorUserId: principal.userId,
          actorEmail: principal.email,
          action: 'EVIDENCE_UPLOADED',
          resourceType: 'evidence',
          resourceId: evId,
          organizationId: ctx.proj.organization_id,
          outcome: 'SUCCESS',
          reason: `Stored ${validation.canonicalMimeType} (${rawBytes.byteLength} bytes, sha256=${sha256.slice(0, 16)}...).`,
        });
        return {
          ...this.mapEvidenceBase(ins.rows[0]),
          latestVersion: {
            versionNumber: 1,
            originalFileName: safeOrigName,
            mimeType: validation.canonicalMimeType ?? null,
            sizeBytes: rawBytes.byteLength,
            sha256,
            versionNotes: (input.versionNotes ?? 'Initial upload').trim(),
            createdAt: new Date().toISOString(),
          },
          myCapabilities: ['VIEW_META', 'VIEW', 'DOWNLOAD', 'COMMENT', 'ATTACH', 'MANAGE_SHARING'],
        };
      });
    } catch (err) {
      if (objectStored) await this.objectStorage.deleteObject(storageKey).catch(() => false);
      throw err;
    }
  }

  public async addEvidenceVersion(
    evidenceId: string,
    principal: CollabPrincipal,
    input: { fileName: string; declaredMimeType: string; base64Data: string; versionNotes?: string },
  ) {
    const evRes = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM evidence_items WHERE id = $1`, [evidenceId]);
    const ev = evRes.rows[0];
    if (!ev) throw new CollaborationError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found.');
    const caps = await this.evaluateUserCapabilitiesForEvidence(ev, principal.userId);
    if (!caps.includes('MANAGE_SHARING') && String(ev.uploaded_by_user_id) !== principal.userId) {
      throw new CollaborationError(403, 'FORBIDDEN_VERSION_UPLOAD', 'Only the owner or sharing managers may upload a new evidence version.');
    }
    const rawBytes = new Uint8Array(Buffer.from(input.base64Data, 'base64'));
    const validation = validateEvidenceFile({
      fileName: input.fileName,
      declaredMimeType: input.declaredMimeType,
      bytes: rawBytes,
    });
    if (!validation.valid || !validation.canonicalMimeType || !validation.safeExtension) {
      throw new CollaborationError(400, 'INVALID_EVIDENCE_FILE', validation.error ?? 'File failed security validation.');
    }
    const nextVersion = Number(ev.current_version) + 1;
    const safeOrigName = sanitizeFileName(input.fileName);
    const storageFileName = `${evidenceId}_v${nextVersion}${validation.safeExtension}`;
    const sha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');

    const storageKey = `collaboration/${evidenceId}/${storageFileName}`;
    let objectStored = false;
    const objectInfo = await this.objectStorage.putObject({
      key: storageKey,
      body: Buffer.from(rawBytes),
      contentType: validation.canonicalMimeType,
      privacyClass: 'private',
      metadata: { evidenceId, ownerUid: principal.userId, sha256, version: String(nextVersion) },
    });
    objectStored = true;

    try {
      await this.pgDb.transaction(async (tx) => {
        await tx.query(
          `INSERT INTO storage_object_manifest
            (id, backend, bucket_name, object_key, privacy_class, content_type, size_bytes, sha256, entity_type, entity_id, owner_uid, metadata_json)
           VALUES ($1,$2,$3,$4,'private',$5,$6,$7,'collaboration_evidence',$8,$9,$10::jsonb)
           ON CONFLICT (backend, object_key) DO UPDATE SET
             sha256 = EXCLUDED.sha256, size_bytes = EXCLUDED.size_bytes,
             content_type = EXCLUDED.content_type, metadata_json = EXCLUDED.metadata_json`,
          [
            `fobj-${crypto.randomUUID().slice(0, 12)}`,
            objectInfo.backend,
            objectInfo.bucketName,
            objectInfo.objectKey,
            objectInfo.contentType,
            objectInfo.sizeBytes,
            objectInfo.sha256,
            evidenceId,
            principal.userId,
            JSON.stringify({ version: nextVersion }),
          ],
        );
        await tx.query(
          `INSERT INTO evidence_versions
            (id, evidence_id, version_number, storage_rel_path, original_file_name, mime_type, size_bytes, sha256, version_notes, uploaded_by_user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [
            `fevv-${crypto.randomUUID().slice(0, 12)}`,
            evidenceId,
            nextVersion,
            storageKey,
            safeOrigName,
            validation.canonicalMimeType,
            rawBytes.byteLength,
            sha256,
            (input.versionNotes ?? `Version ${nextVersion}`).trim(),
            principal.userId,
          ],
        );
        await tx.query(`UPDATE evidence_items SET current_version = $1, updated_at = NOW() WHERE id = $2`, [nextVersion, evidenceId]);
        await this.recordActivity(tx, {
          organizationId: String(ev.organization_id),
          workspaceId: String(ev.workspace_id),
          projectId: String(ev.project_id),
          actorUserId: principal.userId,
          actorName: principal.displayName,
          action: 'EVIDENCE_VERSION_ADDED',
          resourceType: 'evidence',
          resourceId: evidenceId,
          summary: `Uploaded version v${nextVersion} of "${String(ev.title)}" (${safeOrigName}).`,
        });
      });
    } catch (err) {
      if (objectStored) await this.objectStorage.deleteObject(storageKey).catch(() => false);
      throw err;
    }

    return { evidenceId, versionNumber: nextVersion, originalFileName: safeOrigName, sha256, sizeBytes: rawBytes.byteLength };
  }

  public async linkEcoSphereSource(
    principal: CollabPrincipal,
    input: {
      projectId: string;
      milestoneId?: string | null;
      sourceModule: string;
      sourceRecordId: string;
      title?: string;
      description?: string;
      accessLevel?: EvidenceAccessLevel;
      accessNotes?: string;
    },
  ) {
    const ctx = await this.requireProjectAccess(input.projectId, principal);
    if (!canContributeToProject(ctx.projectRole) && !canManageProject(ctx.projectRole, ctx.wsRole, ctx.orgRole)) {
      throw new CollaborationError(403, 'FORBIDDEN_LINK', 'Viewers cannot link external EcoSphere records.');
    }
    const resolved = this.bridge.resolveRecordForLink(principal, input.sourceModule, input.sourceRecordId);
    if (!resolved.found) {
      throw new CollaborationError(404, 'SOURCE_RECORD_NOT_FOUND', `EcoSphere record ${input.sourceModule}:${input.sourceRecordId} was not found.`);
    }
    if (!resolved.authorized || !resolved.candidate) {
      throw new CollaborationError(403, 'FORBIDDEN_SOURCE_RECORD', 'You do not have permission to link this record from its source module.');
    }

    const cand = resolved.candidate;
    const evId = `fev-${crypto.randomUUID().slice(0, 12)}`;
    const refId = `sref-${crypto.randomUUID().slice(0, 12)}`;
    return this.pgDb.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO evidence_items
          (id, project_id, workspace_id, organization_id, title, description, category, source_type,
           source_module, source_record_id, uploaded_by_user_id, access_level, current_version, availability_status, malware_scan_status)
         VALUES ($1,$2,$3,$4,$5,$6,'EcoSphere Module Reference','ECOSPHERE_REF',$7,$8,$9,$10,1,'ACTIVE','NOT_APPLICABLE_REFERENCE')`,
        [
          evId,
          ctx.proj.id,
          ctx.proj.workspace_id,
          ctx.proj.organization_id,
          (input.title?.trim() || cand.title).slice(0, 180),
          (input.description?.trim() || cand.summary).slice(0, 600),
          cand.sourceModule,
          cand.sourceRecordId,
          principal.userId,
          input.accessLevel ?? 'PROJECT',
        ],
      );
      await tx.query(
        `INSERT INTO source_module_references
          (id, project_id, milestone_id, evidence_id, source_module, source_record_id, source_record_type, source_version, linked_by_user_id, access_notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (project_id, source_module, source_record_id)
         DO UPDATE SET access_notes = EXCLUDED.access_notes`,
        [
          refId,
          ctx.proj.id,
          input.milestoneId || null,
          evId,
          cand.sourceModule,
          cand.sourceRecordId,
          cand.sourceRecordType,
          cand.status,
          principal.userId,
          (input.accessNotes ?? 'Linked by reference (original record remains in canonical EcoSphere store).').slice(0, 300),
        ],
      );
      await this.recordActivity(tx, {
        organizationId: ctx.proj.organization_id,
        workspaceId: ctx.proj.workspace_id,
        projectId: ctx.proj.id,
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'ECOSPHERE_SOURCE_LINKED',
        resourceType: 'evidence',
        resourceId: evId,
        summary: `Linked EcoSphere ${cand.sourceModule} record "${cand.title}" by reference.`,
      });
      return {
        evidenceId: evId,
        referenceId: refId,
        sourceModule: cand.sourceModule,
        sourceRecordId: cand.sourceRecordId,
        title: cand.title,
        routePath: cand.routePath,
      };
    });
  }

  public async listAuthorizedEvidence(principal: CollabPrincipal, projectId?: string, category?: string): Promise<EvidenceItemRecord[]> {
    const params: unknown[] = [];
    const conds: string[] = [];
    if (projectId) {
      params.push(projectId);
      conds.push(`e.project_id = $${params.length}`);
    }
    if (category) {
      params.push(category);
      conds.push(`e.category = $${params.length}`);
    }
    const whereClause = conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '';
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT e.*, p.name AS project_name, u.display_name AS uploaded_by_name,
        v.version_number, v.original_file_name, v.mime_type, v.size_bytes, v.sha256, v.version_notes, v.created_at AS version_created_at
       FROM evidence_items e
       JOIN projects p ON p.id = e.project_id
       JOIN collab_users u ON u.id = e.uploaded_by_user_id
       LEFT JOIN evidence_versions v ON v.evidence_id = e.id AND v.version_number = e.current_version
       ${whereClause}
       ORDER BY e.updated_at DESC
       LIMIT 150`,
      params,
    );
    const out: EvidenceItemRecord[] = [];
    for (const row of res.rows) {
      const caps = await this.evaluateUserCapabilitiesForEvidence(row, principal.userId);
      if (caps.length === 0) continue;
      out.push({
        ...this.mapEvidenceBase(row),
        latestVersion: row.version_number
          ? {
              versionNumber: Number(row.version_number),
              originalFileName: row.original_file_name ? String(row.original_file_name) : null,
              mimeType: row.mime_type ? String(row.mime_type) : null,
              sizeBytes: row.size_bytes !== null ? Number(row.size_bytes) : null,
              sha256: row.sha256 ? String(row.sha256) : null,
              versionNotes: row.version_notes ? String(row.version_notes) : null,
              createdAt: new Date(String(row.version_created_at)).toISOString(),
            }
          : null,
        myCapabilities: caps,
      });
    }
    return out;
  }

  public async getEvidenceDetail(evidenceId: string, principal: CollabPrincipal) {
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT e.*, p.name AS project_name, u.display_name AS uploaded_by_name
       FROM evidence_items e
       JOIN projects p ON p.id = e.project_id
       JOIN collab_users u ON u.id = e.uploaded_by_user_id
       WHERE e.id = $1`,
      [evidenceId],
    );
    const row = res.rows[0];
    if (!row) throw new CollaborationError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found.');
    const caps = await this.evaluateUserCapabilitiesForEvidence(row, principal.userId);
    if (!caps.includes('VIEW_META')) {
      await this.pgDb.query(
        `INSERT INTO evidence_permission_events (id, evidence_id, actor_user_id, event_type, target_summary, capabilities, reason)
         VALUES ($1,$2,$3,'DENIED',$4,'[]'::jsonb,'Unauthorized metadata read attempt.')`,
        [`fpe-${crypto.randomUUID().slice(0, 12)}`, evidenceId, principal.userId, principal.email],
      );
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'EVIDENCE_ACCESS_DENIED',
        resourceType: 'evidence',
        resourceId: evidenceId,
        organizationId: String(row.organization_id),
        outcome: 'DENY',
        reason: 'Caller lacks effective permission to view this evidence.',
      });
      throw new CollaborationError(403, 'FORBIDDEN_EVIDENCE', 'You do not have permission to access this evidence item.');
    }

    const versionsRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT v.*, u.display_name AS uploaded_by_name
       FROM evidence_versions v JOIN collab_users u ON u.id = v.uploaded_by_user_id
       WHERE v.evidence_id = $1 ORDER BY v.version_number DESC`,
      [evidenceId],
    );
    const canManageSharing = caps.includes('MANAGE_SHARING');
    const grantsRes = canManageSharing
      ? await this.pgDb.query<Record<string, unknown>>(
          `SELECT g.*, gb.display_name AS granted_by_name, u.display_name AS grantee_user_name, u.email AS grantee_user_email
           FROM evidence_access_grants g
           JOIN collab_users gb ON gb.id = g.granted_by_user_id
           LEFT JOIN collab_users u ON g.grantee_type = 'USER' AND u.id = g.grantee_id
           WHERE g.evidence_id = $1 ORDER BY g.created_at DESC`,
          [evidenceId],
        )
      : { rows: [] };
    const eventsRes = canManageSharing
      ? await this.pgDb.query<Record<string, unknown>>(
          `SELECT pe.*, u.display_name AS actor_name
           FROM evidence_permission_events pe JOIN collab_users u ON u.id = pe.actor_user_id
           WHERE pe.evidence_id = $1 ORDER BY pe.created_at DESC LIMIT 80`,
          [evidenceId],
        )
      : { rows: [] };

    return {
      evidence: {
        ...this.mapEvidenceBase(row),
        myCapabilities: caps,
      },
      versions: versionsRes.rows.map((v) => ({
        id: String(v.id),
        versionNumber: Number(v.version_number),
        originalFileName: v.original_file_name ? String(v.original_file_name) : null,
        mimeType: v.mime_type ? String(v.mime_type) : null,
        sizeBytes: v.size_bytes !== null ? Number(v.size_bytes) : null,
        sha256: v.sha256 ? String(v.sha256) : null,
        versionNotes: String(v.version_notes ?? ''),
        uploadedByName: String(v.uploaded_by_name),
        createdAt: new Date(String(v.created_at)).toISOString(),
      })),
      grants: grantsRes.rows.map((g) => this.mapGrant(g)),
      permissionHistory: eventsRes.rows.map((pe) => ({
        id: String(pe.id),
        eventType: String(pe.event_type),
        actorName: String(pe.actor_name),
        targetSummary: String(pe.target_summary),
        capabilities: Array.isArray(pe.capabilities) ? pe.capabilities : [],
        reason: String(pe.reason ?? ''),
        createdAt: new Date(String(pe.created_at)).toISOString(),
      })),
    };
  }

  public async resolveAuthorizedDownload(evidenceId: string, principal: CollabPrincipal, versionNumber?: number) {
    const res = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM evidence_items WHERE id = $1`, [evidenceId]);
    const row = res.rows[0];
    if (!row) throw new CollaborationError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found.');
    const caps = await this.evaluateUserCapabilitiesForEvidence(row, principal.userId);
    if (!caps.includes('DOWNLOAD')) {
      await this.pgDb.query(
        `INSERT INTO evidence_permission_events (id, evidence_id, actor_user_id, event_type, target_summary, capabilities, reason)
         VALUES ($1,$2,$3,'DENIED',$4,$5::jsonb,'Download denied — caller lacks DOWNLOAD capability.')`,
        [`fpe-${crypto.randomUUID().slice(0, 12)}`, evidenceId, principal.userId, principal.email, JSON.stringify(caps)],
      );
      await this.recordAudit(this.pgDb, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'EVIDENCE_DOWNLOAD_DENIED',
        resourceType: 'evidence',
        resourceId: evidenceId,
        organizationId: String(row.organization_id),
        outcome: 'DENY',
        reason: 'Caller lacks DOWNLOAD permission (or grant was revoked/expired).',
      });
      throw new CollaborationError(403, 'FORBIDDEN_DOWNLOAD', 'You do not have download permission for this evidence item.');
    }

    const verNum = versionNumber ?? Number(row.current_version);
    const verRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT * FROM evidence_versions WHERE evidence_id = $1 AND version_number = $2`,
      [evidenceId, verNum],
    );
    const ver = verRes.rows[0];
    if (!ver || !ver.storage_rel_path) {
      throw new CollaborationError(404, 'FILE_NOT_AVAILABLE', 'No downloadable file exists for this evidence version.');
    }
    const objectKey = String(ver.storage_rel_path);
    const objectInfo = await this.objectStorage.headObject(objectKey);
    if (!objectInfo) {
      throw new CollaborationError(404, 'BLOB_MISSING', 'Evidence file could not be found in durable storage.');
    }
    const bytes = await this.objectStorage.getObject(objectKey);
    const actualSha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    if (objectInfo.sha256 && actualSha256 !== objectInfo.sha256) {
      throw new CollaborationError(500, 'EVIDENCE_INTEGRITY_FAILED', 'Evidence file failed its stored SHA-256 integrity check.');
    }
    if (ver.sha256 && actualSha256 !== String(ver.sha256)) {
      throw new CollaborationError(500, 'EVIDENCE_INTEGRITY_FAILED', 'Evidence file does not match its version SHA-256 checksum.');
    }

    await this.pgDb.query(
      `INSERT INTO evidence_permission_events (id, evidence_id, actor_user_id, event_type, target_summary, capabilities, reason)
       VALUES ($1,$2,$3,'DOWNLOADED',$4,'["DOWNLOAD"]'::jsonb,$5)`,
      [`fpe-${crypto.randomUUID().slice(0, 12)}`, evidenceId, principal.userId, principal.email, `Downloaded version v${verNum}.`],
    );
    await this.recordAudit(this.pgDb, {
      actorUserId: principal.userId,
      actorEmail: principal.email,
      action: 'EVIDENCE_DOWNLOADED',
      resourceType: 'evidence',
      resourceId: evidenceId,
      organizationId: String(row.organization_id),
      outcome: 'ALLOW',
      reason: `Authorized download v${verNum}.`,
    });

    return {
      bytes,
      fileName: sanitizeFileName(String(ver.original_file_name ?? 'evidence.bin')),
      mimeType: String(ver.mime_type ?? 'application/octet-stream'),
      sha256: String(ver.sha256 ?? ''),
    };
  }

  public async grantEvidenceAccess(
    evidenceId: string,
    principal: CollabPrincipal,
    input: {
      granteeType: EvidenceGranteeType;
      granteeId: string;
      capabilities: EvidenceCapability[];
      reason?: string;
      expiresAt?: string | null;
    },
  ): Promise<EvidenceGrantRecord> {
    const evRes = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM evidence_items WHERE id = $1`, [evidenceId]);
    const ev = evRes.rows[0];
    if (!ev) throw new CollaborationError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found.');
    const caps = await this.evaluateUserCapabilitiesForEvidence(ev, principal.userId);
    if (!caps.includes('MANAGE_SHARING')) {
      throw new CollaborationError(403, 'FORBIDDEN_SHARE', 'You do not have permission to manage sharing for this evidence.');
    }

    const grantedCaps = normalizeCapabilities(input.capabilities);
    if (grantedCaps.length === 0) {
      throw new CollaborationError(400, 'EMPTY_CAPABILITIES', 'Select at least one permission capability.');
    }
    if (input.expiresAt && Number.isNaN(Date.parse(input.expiresAt))) {
      throw new CollaborationError(400, 'INVALID_EXPIRY', 'Expiration timestamp is invalid.');
    }

    // Resolve grantee email if caller passed an email for USER
    let resolvedGranteeId = input.granteeId.trim();
    let targetSummary = `${input.granteeType}:${resolvedGranteeId}`;
    if (input.granteeType === 'USER') {
      const uRes = await this.pgDb.query<{ id: string; email: string; display_name: string }>(
        `SELECT id, email, display_name FROM collab_users WHERE id = $1 OR LOWER(email) = $2 LIMIT 1`,
        [resolvedGranteeId, resolvedGranteeId.toLowerCase()],
      );
      if (!uRes.rows[0]) {
        throw new CollaborationError(404, 'GRANTEE_NOT_FOUND', 'Target user account was not found.');
      }
      resolvedGranteeId = uRes.rows[0].id;
      targetSummary = `${uRes.rows[0].display_name} (${uRes.rows[0].email})`;
    }

    const id = `egrt-${crypto.randomUUID().slice(0, 12)}`;
    return this.pgDb.transaction(async (tx) => {
      const ins = await tx.query<Record<string, unknown>>(
        `INSERT INTO evidence_access_grants
          (id, evidence_id, grantee_type, grantee_id, granted_by_user_id, capabilities, reason, expires_at, status)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,'ACTIVE') RETURNING *`,
        [
          id,
          evidenceId,
          input.granteeType,
          resolvedGranteeId,
          principal.userId,
          JSON.stringify(grantedCaps),
          (input.reason ?? '').trim().slice(0, 400),
          input.expiresAt ? new Date(input.expiresAt).toISOString() : null,
        ],
      );
      await tx.query(
        `INSERT INTO evidence_permission_events
          (id, evidence_id, grant_id, actor_user_id, event_type, target_summary, capabilities, reason)
         VALUES ($1,$2,$3,$4,'GRANTED',$5,$6::jsonb,$7)`,
        [
          `fpe-${crypto.randomUUID().slice(0, 12)}`,
          evidenceId,
          id,
          principal.userId,
          targetSummary,
          JSON.stringify(grantedCaps),
          (input.reason ?? '').trim().slice(0, 400),
        ],
      );
      if (input.granteeType === 'USER') {
        await this.notify(tx, {
          recipientUserId: resolvedGranteeId,
          eventType: 'EVIDENCE_SHARED',
          title: `Evidence shared: ${String(ev.title)}`,
          summary: `${principal.displayName} granted [${grantedCaps.join(', ')}] access.`,
          link: '/app/collaboration?tab=evidence',
          resourceType: 'evidence',
          resourceId: evidenceId,
        });
      }
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'EVIDENCE_PERMISSION_GRANTED',
        resourceType: 'evidence_access_grant',
        resourceId: id,
        organizationId: String(ev.organization_id),
        outcome: 'SUCCESS',
        reason: `Granted ${grantedCaps.join(', ')} to ${targetSummary}.`,
      });
      await this.recordActivity(tx, {
        organizationId: String(ev.organization_id),
        workspaceId: String(ev.workspace_id),
        projectId: String(ev.project_id),
        actorUserId: principal.userId,
        actorName: principal.displayName,
        action: 'EVIDENCE_SHARED',
        resourceType: 'evidence',
        resourceId: evidenceId,
        summary: `Shared "${String(ev.title)}" with ${targetSummary} (${grantedCaps.join(', ')}).`,
      });
      return this.mapGrant(ins.rows[0]);
    });
  }

  public async revokeEvidenceGrant(
    evidenceId: string,
    grantId: string,
    principal: CollabPrincipal,
    reason = 'Access revoked by evidence manager.',
  ) {
    const evRes = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM evidence_items WHERE id = $1`, [evidenceId]);
    const ev = evRes.rows[0];
    if (!ev) throw new CollaborationError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found.');
    const caps = await this.evaluateUserCapabilitiesForEvidence(ev, principal.userId);
    if (!caps.includes('MANAGE_SHARING')) {
      throw new CollaborationError(403, 'FORBIDDEN_REVOKE', 'You do not have permission to revoke evidence access.');
    }
    const gRes = await this.pgDb.query<Record<string, unknown>>(
      `SELECT * FROM evidence_access_grants WHERE id = $1 AND evidence_id = $2`,
      [grantId, evidenceId],
    );
    const grant = gRes.rows[0];
    if (!grant) throw new CollaborationError(404, 'GRANT_NOT_FOUND', 'Permission grant not found.');

    await this.pgDb.transaction(async (tx) => {
      await tx.query(
        `UPDATE evidence_access_grants
         SET status = 'REVOKED', revoked_at = NOW(), revoked_by_user_id = $1, revocation_reason = $2, updated_at = NOW()
         WHERE id = $3`,
        [principal.userId, reason.slice(0, 400), grantId],
      );
      await tx.query(
        `INSERT INTO evidence_permission_events
          (id, evidence_id, grant_id, actor_user_id, event_type, target_summary, capabilities, reason)
         VALUES ($1,$2,$3,$4,'REVOKED',$5,$6::jsonb,$7)`,
        [
          `fpe-${crypto.randomUUID().slice(0, 12)}`,
          evidenceId,
          grantId,
          principal.userId,
          `${String(grant.grantee_type)}:${String(grant.grantee_id)}`,
          JSON.stringify(grant.capabilities ?? []),
          reason.slice(0, 400),
        ],
      );
      if (grant.grantee_type === 'USER') {
        await this.notify(tx, {
          recipientUserId: String(grant.grantee_id),
          eventType: 'PERMISSION_REVOKED',
          title: `Access revoked: ${String(ev.title)}`,
          summary: reason.slice(0, 200),
          link: '/app/collaboration?tab=evidence',
          resourceType: 'evidence',
          resourceId: evidenceId,
        });
      }
      await this.recordAudit(tx, {
        actorUserId: principal.userId,
        actorEmail: principal.email,
        action: 'EVIDENCE_PERMISSION_REVOKED',
        resourceType: 'evidence_access_grant',
        resourceId: grantId,
        organizationId: String(ev.organization_id),
        outcome: 'SUCCESS',
        reason,
      });
    });
    return { id: grantId, status: 'REVOKED' };
  }

  public async updateEvidenceAccessLevel(evidenceId: string, principal: CollabPrincipal, accessLevel: EvidenceAccessLevel) {
    const evRes = await this.pgDb.query<Record<string, unknown>>(`SELECT * FROM evidence_items WHERE id = $1`, [evidenceId]);
    const ev = evRes.rows[0];
    if (!ev) throw new CollaborationError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found.');
    const caps = await this.evaluateUserCapabilitiesForEvidence(ev, principal.userId);
    if (!caps.includes('MANAGE_SHARING')) {
      throw new CollaborationError(403, 'FORBIDDEN_SHARE', 'Only sharing managers may change the evidence access policy.');
    }
    await this.pgDb.query(`UPDATE evidence_items SET access_level = $1, updated_at = NOW() WHERE id = $2`, [accessLevel, evidenceId]);
    await this.pgDb.query(
      `INSERT INTO evidence_permission_events (id, evidence_id, actor_user_id, event_type, target_summary, capabilities, reason)
       VALUES ($1,$2,$3,'MODIFIED',$4,'[]'::jsonb,$5)`,
      [`fpe-${crypto.randomUUID().slice(0, 12)}`, evidenceId, principal.userId, 'Policy update', `Changed access level from ${String(ev.access_level)} to ${accessLevel}.`],
    );
    return { id: evidenceId, accessLevel };
  }

  // --------------------------------------------------------------------------
  // Dashboard, Deterministic Intelligence, Search, Activity, Audit, Notifications
  // --------------------------------------------------------------------------
  public async getDashboard(principal: CollabPrincipal) {
    const [orgs, workspaces, projects, tasks, milestones, evidence, invitations, notifs] = await Promise.all([
      this.listMyOrganizations(principal),
      this.listMyWorkspaces(principal),
      this.listMyProjects(principal),
      this.listTasks(principal, { limit: 200 }),
      this.listMilestones(principal),
      this.listAuthorizedEvidence(principal),
      this.listInvitations(principal),
      this.listNotifications(principal, 20),
    ]);

    const nowMs = Date.now();
    const myTasks = tasks.filter((t) => t.primaryOwnerUserId === principal.userId && t.status !== 'DONE');
    const overdueTasks = tasks.filter((t) => t.status !== 'DONE' && t.dueDate && Date.parse(t.dueDate) < nowMs);
    const upcomingMilestones = milestones.filter(
      (m) => m.status !== 'COMPLETED' && m.status !== 'CANCELLED' && m.dueDate && Date.parse(m.dueDate) >= nowMs,
    );
    const completedMilestones = milestones.filter((m) => m.status === 'COMPLETED');
    const pendingIncoming = invitations.incoming.filter((i) => i.status === 'PENDING');

    const projIds = projects.map((p) => p.id);
    const expiringGrants =
      projIds.length > 0
        ? await this.pgDb.query<{ id: string; evidence_id: string; evidence_title: string; expires_at: string }>(
            `SELECT g.id, g.evidence_id, e.title AS evidence_title, g.expires_at
             FROM evidence_access_grants g
             JOIN evidence_items e ON e.id = g.evidence_id
             WHERE g.status = 'ACTIVE' AND g.expires_at IS NOT NULL
               AND g.expires_at > NOW() AND g.expires_at <= NOW() + INTERVAL '14 days'
               AND e.project_id = ANY($1::text[])`,
            [projIds],
          )
        : { rows: [] };

    const insights = computeCollaborationInsights({
      nowMs,
      projects: projects.map((p) => ({
        id: p.id,
        name: p.name,
        status: p.status,
        objectives: p.objectives,
        lastActivityAt: p.lastActivityAt,
        evidenceCount: p.evidenceCount ?? 0,
        taskCount: p.taskCount ?? 0,
      })),
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        projectId: t.projectId,
        projectName: t.projectName ?? '',
        status: t.status,
        priority: t.priority,
        dueDate: t.dueDate,
        primaryOwnerUserId: t.primaryOwnerUserId,
        incompleteDependencyCount: (t.blockedBy ?? []).filter((b) => b.status !== 'DONE').length,
      })),
      milestones: milestones.map((m) => ({
        id: m.id,
        title: m.title,
        projectId: m.projectId,
        projectName: m.projectName ?? '',
        status: m.status,
        dueDate: m.dueDate,
        incompleteTaskCount: Math.max(0, m.totalTasks - m.completedTasks),
        requiresEvidence: m.requiresEvidence,
        linkedEvidenceCount: m.linkedEvidenceCount,
      })),
      expiringGrants: expiringGrants.rows.map((g) => ({
        id: g.id,
        evidenceId: g.evidence_id,
        evidenceTitle: g.evidence_title,
        expiresAt: new Date(g.expires_at).toISOString(),
      })),
      pendingInvitationsCount: pendingIncoming.length,
    });

    const recentActivity = await this.listActivity(principal, 20);

    return {
      metrics: {
        organizationCount: orgs.length,
        workspaceCount: workspaces.length,
        activeProjectsCount: projects.filter((p) => p.status === 'ACTIVE').length,
        projectsILeadCount: projects.filter((p) => p.leadUserId === principal.userId).length,
        myOpenTasksCount: myTasks.length,
        overdueTasksCount: overdueTasks.length,
        upcomingMilestonesCount: upcomingMilestones.length,
        completedMilestonesCount: completedMilestones.length,
        pendingInvitationsCount: pendingIncoming.length,
        sharedEvidenceCount: evidence.length,
        expiringPermissionsCount: expiringGrants.rows.length,
        unreadNotificationsCount: notifs.filter((n) => !n.readAt).length,
      },
      insights,
      intelligenceMethodNote: 'All insights use deterministic, explainable PostgreSQL rules (no machine learning or simulated scores).',
      recentActivity,
      recentlySharedEvidence: evidence.slice(0, 6),
      upcomingMilestones: upcomingMilestones.slice(0, 6),
      ecoSphereModules: this.bridge.listModuleSummaries(),
    };
  }

  public async searchAuthorized(principal: CollabPrincipal, query: string) {
    const q = query.trim().toLowerCase();
    if (!q) return { organizations: [], workspaces: [], projects: [], tasks: [], evidence: [] };
    const [orgs, workspaces, projects, tasks, evidence] = await Promise.all([
      this.listMyOrganizations(principal),
      this.listMyWorkspaces(principal),
      this.listMyProjects(principal),
      this.listTasks(principal, { search: q, limit: 25 }),
      this.listAuthorizedEvidence(principal),
    ]);
    return {
      organizations: orgs.filter((o) => o.name.toLowerCase().includes(q) || o.orgType.toLowerCase().includes(q)).slice(0, 10),
      workspaces: workspaces.filter((w) => w.name.toLowerCase().includes(q)).slice(0, 10),
      projects: projects.filter((p) => p.name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)).slice(0, 15),
      tasks: tasks.slice(0, 15),
      evidence: evidence.filter((e) => e.title.toLowerCase().includes(q) || e.category.toLowerCase().includes(q)).slice(0, 15),
    };
  }

  public async listActivity(principal: CollabPrincipal, limit = 40) {
    const hierarchy = await this.getUserActiveHierarchyIds(principal.userId);
    if (hierarchy.orgIds.length === 0 && hierarchy.wsIds.length === 0 && hierarchy.projIds.length === 0) {
      return [];
    }
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT id, organization_id, workspace_id, project_id, actor_name, action, resource_type, resource_id, summary, created_at
       FROM collaboration_activity
       WHERE (project_id IS NOT NULL AND project_id = ANY($1::text[]))
          OR (workspace_id IS NOT NULL AND workspace_id = ANY($2::text[]))
          OR (organization_id IS NOT NULL AND organization_id = ANY($3::text[]))
       ORDER BY created_at DESC
       LIMIT $4`,
      [hierarchy.projIds, hierarchy.wsIds, hierarchy.orgIds, Math.min(100, Math.max(1, limit))],
    );
    return res.rows.map((a) => ({
      id: String(a.id),
      actorName: String(a.actor_name),
      action: String(a.action),
      resourceType: String(a.resource_type),
      resourceId: String(a.resource_id),
      summary: String(a.summary),
      createdAt: new Date(String(a.created_at)).toISOString(),
    }));
  }

  public async listSecurityAudit(principal: CollabPrincipal, limit = 80) {
    const adminOrgs = await this.pgDb.query<{ organization_id: string }>(
      `SELECT organization_id FROM organization_memberships WHERE user_id = $1 AND role IN ('OWNER','ADMIN') AND status = 'ACTIVE'`,
      [principal.userId],
    );
    const orgIds = adminOrgs.rows.map((r) => r.organization_id);
    const isPlatformAdmin = principal.platformRoles.includes('admin');
    if (!isPlatformAdmin && orgIds.length === 0) {
      throw new CollaborationError(403, 'FORBIDDEN_AUDIT', 'Security audit logs are restricted to organization owners/administrators.');
    }
    const res = isPlatformAdmin
      ? await this.pgDb.query<Record<string, unknown>>(
          `SELECT * FROM collab_audit_events ORDER BY created_at DESC LIMIT $1`,
          [Math.min(200, Math.max(1, limit))],
        )
      : await this.pgDb.query<Record<string, unknown>>(
          `SELECT * FROM collab_audit_events WHERE organization_id = ANY($1::text[]) ORDER BY created_at DESC LIMIT $2`,
          [orgIds, Math.min(200, Math.max(1, limit))],
        );
    return res.rows.map((r) => ({
      id: String(r.id),
      actorEmail: String(r.actor_email ?? ''),
      action: String(r.action),
      resourceType: String(r.resource_type),
      resourceId: String(r.resource_id),
      outcome: String(r.outcome),
      reason: String(r.reason ?? ''),
      createdAt: new Date(String(r.created_at)).toISOString(),
    }));
  }

  public async listNotifications(principal: CollabPrincipal, limit = 40) {
    const res = await this.pgDb.query<Record<string, unknown>>(
      `SELECT * FROM collab_notifications WHERE recipient_user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [principal.userId, Math.min(100, Math.max(1, limit))],
    );
    return res.rows.map((n) => ({
      id: String(n.id),
      eventType: String(n.event_type),
      title: String(n.title),
      summary: String(n.summary),
      link: String(n.link),
      resourceType: String(n.resource_type),
      resourceId: String(n.resource_id),
      readAt: n.read_at ? new Date(String(n.read_at)).toISOString() : null,
      createdAt: new Date(String(n.created_at)).toISOString(),
    }));
  }

  public async markNotificationRead(notifId: string, principal: CollabPrincipal) {
    await this.pgDb.query(
      `UPDATE collab_notifications SET read_at = NOW() WHERE id = $1 AND recipient_user_id = $2`,
      [notifId, principal.userId],
    );
    return { id: notifId, read: true };
  }

  // --------------------------------------------------------------------------
  // Mappers
  // --------------------------------------------------------------------------
  private mapOrg(r: Record<string, unknown>, myRole: OrgRole | null, myStatus: 'INVITED' | 'ACTIVE' | 'SUSPENDED' | 'REMOVED' | null): OrganizationRecord {
    return {
      id: String(r.id),
      slug: String(r.slug),
      name: String(r.name),
      orgType: r.org_type as OrganizationType,
      description: String(r.description ?? ''),
      country: String(r.country ?? ''),
      location: String(r.location ?? ''),
      website: r.website ? String(r.website) : null,
      contactEmail: r.contact_email ? String(r.contact_email) : null,
      logoUrl: r.logo_url ? String(r.logo_url) : null,
      status: r.status as 'ACTIVE' | 'ARCHIVED',
      verificationStatus: r.verification_status as 'UNVERIFIED' | 'VERIFIED',
      ownerUserId: String(r.owner_user_id),
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
      memberCount: r.member_count !== undefined ? Number(r.member_count) : undefined,
      workspaceCount: r.workspace_count !== undefined ? Number(r.workspace_count) : undefined,
      projectCount: r.project_count !== undefined ? Number(r.project_count) : undefined,
      myRole,
      myStatus,
    };
  }

  private mapWorkspace(r: Record<string, unknown>, myRole: WorkspaceRole | null): WorkspaceRecord {
    return {
      id: String(r.id),
      organizationId: String(r.organization_id),
      organizationName: r.organization_name ? String(r.organization_name) : undefined,
      name: String(r.name),
      description: String(r.description ?? ''),
      purpose: String(r.purpose ?? ''),
      adminUserId: String(r.admin_user_id),
      visibility: r.visibility as WorkspaceVisibility,
      status: r.status as 'ACTIVE' | 'ARCHIVED',
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
      lastActivityAt: new Date(String(r.last_activity_at)).toISOString(),
      memberCount: r.member_count !== undefined ? Number(r.member_count) : undefined,
      projectCount: r.project_count !== undefined ? Number(r.project_count) : undefined,
      myRole,
    };
  }

  private mapProject(r: Record<string, unknown>, myRole: ProjectRole | null): ProjectRecord {
    return {
      id: String(r.id),
      workspaceId: String(r.workspace_id),
      workspaceName: r.workspace_name ? String(r.workspace_name) : undefined,
      organizationId: String(r.organization_id),
      organizationName: r.organization_name ? String(r.organization_name) : undefined,
      name: String(r.name),
      description: String(r.description ?? ''),
      objectives: String(r.objectives ?? ''),
      researchQuestions: Array.isArray(r.research_questions) ? (r.research_questions as string[]) : [],
      leadUserId: String(r.lead_user_id),
      leadName: r.lead_name ? String(r.lead_name) : undefined,
      category: String(r.category ?? ''),
      environmentalDomains: Array.isArray(r.environmental_domains) ? (r.environmental_domains as string[]) : [],
      startDate: r.start_date ? String(r.start_date).slice(0, 10) : null,
      targetEndDate: r.target_end_date ? String(r.target_end_date).slice(0, 10) : null,
      status: r.status as ProjectStatus,
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
      lastActivityAt: new Date(String(r.last_activity_at)).toISOString(),
      memberCount: r.member_count !== undefined ? Number(r.member_count) : undefined,
      taskCount: r.task_count !== undefined ? Number(r.task_count) : undefined,
      completedTaskCount: r.completed_task_count !== undefined ? Number(r.completed_task_count) : undefined,
      milestoneCount: r.milestone_count !== undefined ? Number(r.milestone_count) : undefined,
      evidenceCount: r.evidence_count !== undefined ? Number(r.evidence_count) : undefined,
      myRole,
    };
  }

  private mapTask(r: Record<string, unknown>): TaskRecord {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      projectName: r.project_name ? String(r.project_name) : undefined,
      workspaceId: r.workspace_id ? String(r.workspace_id) : undefined,
      organizationId: r.organization_id ? String(r.organization_id) : undefined,
      milestoneId: r.milestone_id ? String(r.milestone_id) : null,
      milestoneTitle: r.milestone_title ? String(r.milestone_title) : null,
      title: String(r.title),
      description: String(r.description ?? ''),
      creatorUserId: String(r.creator_user_id),
      primaryOwnerUserId: String(r.primary_owner_user_id),
      primaryOwnerName: r.primary_owner_name ? String(r.primary_owner_name) : undefined,
      priority: r.priority as TaskPriority,
      status: r.status as TaskStatus,
      startDate: r.start_date ? String(r.start_date).slice(0, 10) : null,
      dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
      completedAt: r.completed_at ? new Date(String(r.completed_at)).toISOString() : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
    };
  }

  private mapMilestoneBase(r: Record<string, unknown>) {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      projectName: r.project_name ? String(r.project_name) : undefined,
      title: String(r.title),
      description: String(r.description ?? ''),
      startDate: r.start_date ? String(r.start_date).slice(0, 10) : null,
      dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
      completedAt: r.completed_at ? new Date(String(r.completed_at)).toISOString() : null,
      status: r.status as MilestoneStatus,
      ownerUserId: String(r.owner_user_id),
      ownerName: r.owner_name ? String(r.owner_name) : undefined,
      requiresEvidence: Boolean(r.requires_evidence),
      requiresLeadApproval: Boolean(r.requires_lead_approval),
      approvedByUserId: r.approved_by_user_id ? String(r.approved_by_user_id) : null,
      approvedAt: r.approved_at ? new Date(String(r.approved_at)).toISOString() : null,
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
    };
  }

  private mapEvidenceBase(r: Record<string, unknown>): EvidenceItemRecord {
    return {
      id: String(r.id),
      projectId: String(r.project_id),
      projectName: r.project_name ? String(r.project_name) : undefined,
      workspaceId: String(r.workspace_id),
      organizationId: String(r.organization_id),
      title: String(r.title),
      description: String(r.description ?? ''),
      category: String(r.category ?? ''),
      sourceType: r.source_type as 'UPLOAD' | 'ECOSPHERE_REF',
      sourceModule: r.source_module ? String(r.source_module) : null,
      sourceRecordId: r.source_record_id ? String(r.source_record_id) : null,
      uploadedByUserId: String(r.uploaded_by_user_id),
      uploadedByName: r.uploaded_by_name ? String(r.uploaded_by_name) : undefined,
      accessLevel: r.access_level as EvidenceAccessLevel,
      currentVersion: Number(r.current_version ?? 1),
      availabilityStatus: r.availability_status as 'ACTIVE' | 'MISSING' | 'ARCHIVED',
      malwareScanStatus: String(r.malware_scan_status ?? 'NOT_SCANNED_UNAVAILABLE'),
      createdAt: new Date(String(r.created_at)).toISOString(),
      updatedAt: new Date(String(r.updated_at)).toISOString(),
    };
  }

  private mapGrant(g: Record<string, unknown>): EvidenceGrantRecord {
    const expIso = g.expires_at ? new Date(String(g.expires_at)).toISOString() : null;
    const isExpired = g.status === 'ACTIVE' && expIso && Date.parse(expIso) <= Date.now();
    return {
      id: String(g.id),
      evidenceId: String(g.evidence_id),
      granteeType: g.grantee_type as EvidenceGranteeType,
      granteeId: String(g.grantee_id),
      granteeLabel: g.grantee_user_name
        ? `${String(g.grantee_user_name)} (${String(g.grantee_user_email ?? '')})`
        : `${String(g.grantee_type)}:${String(g.grantee_id)}`,
      grantedByUserId: String(g.granted_by_user_id),
      grantedByName: g.granted_by_name ? String(g.granted_by_name) : undefined,
      capabilities: Array.isArray(g.capabilities) ? (g.capabilities as EvidenceCapability[]) : [],
      reason: String(g.reason ?? ''),
      expiresAt: expIso,
      status: isExpired ? 'EXPIRED' : (g.status as 'ACTIVE' | 'REVOKED' | 'EXPIRED'),
      revokedAt: g.revoked_at ? new Date(String(g.revoked_at)).toISOString() : null,
      revokedByUserId: g.revoked_by_user_id ? String(g.revoked_by_user_id) : null,
      revocationReason: g.revocation_reason ? String(g.revocation_reason) : null,
      createdAt: new Date(String(g.created_at)).toISOString(),
      updatedAt: new Date(String(g.updated_at)).toISOString(),
    };
  }
}
