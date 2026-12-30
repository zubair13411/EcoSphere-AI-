import React, { useEffect, useState } from 'react';
import {
  Archive,
  Building2,
  Check,
  Copy,
  FolderKanban,
  Layers,
  Mail,
  MessageSquare,
  Plus,
  Send,
  ShieldAlert,
  UserPlus,
  X,
} from 'lucide-react';
import { Badge, Button, Drawer } from '../../components/ui';
import { collabRequest } from './collaborationService';
import type {
  OrganizationRecord,
  ProjectRecord,
  WorkspaceRecord,
} from '../../server/collaboration/collaborationTypes';

const ORG_TYPES = [
  'RESEARCH_INSTITUTION',
  'SCHOOL',
  'UNIVERSITY',
  'LABORATORY',
  'ENVIRONMENTAL_ORG',
  'NGO',
  'INDEPENDENT_GROUP',
  'GOVERNMENT_AGENCY',
  'PARTNER',
] as const;

const ORG_ROLES = [
  'OWNER',
  'ADMIN',
  'MEMBER',
  'EDUCATION_COORDINATOR',
  'LAB_CONTRIBUTOR',
  'EXTERNAL_COLLABORATOR',
  'VIEWER',
] as const;

const WS_ROLES = ['ADMIN', 'RESEARCHER', 'CONTRIBUTOR', 'VIEWER'] as const;

const PROJECT_ROLES = [
  'LEAD',
  'RESEARCHER',
  'LAB_CONTRIBUTOR',
  'EDUCATION_COORDINATOR',
  'EXTERNAL_COLLABORATOR',
  'VIEWER',
] as const;

/* ==========================================================================
   Organizations Section
   ========================================================================== */
export const CollaborationOrgsSection: React.FC<{
  organizations: OrganizationRecord[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}> = ({ organizations, onRefresh, onToast }) => {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [orgType, setOrgType] = useState<string>('RESEARCH_INSTITUTION');
  const [description, setDescription] = useState('');
  const [country, setCountry] = useState('');
  const [location, setLocation] = useState('');
  const [website, setWebsite] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [orgDetail, setOrgDetail] = useState<{
    organization: OrganizationRecord;
    members: Array<{
      id: string;
      userId: string;
      displayName: string;
      email: string;
      affiliation: string;
      role: string;
      status: string;
      joinedAt: string;
    }>;
    pendingInvitations: Array<{
      id: string;
      invitedEmail: string;
      assignedRole: string;
      status: string;
      expiresAt: string;
    }>;
  } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('MEMBER');
  const [lastToken, setLastToken] = useState<string | null>(null);

  const openOrg = async (id: string) => {
    setSelectedOrgId(id);
    setDetailLoading(true);
    setLastToken(null);
    const res = await collabRequest<{
      organization: OrganizationRecord;
      members: Array<{
        id: string;
        userId: string;
        displayName: string;
        email: string;
        affiliation: string;
        role: string;
        status: string;
        joinedAt: string;
      }>;
      pendingInvitations: Array<{
        id: string;
        invitedEmail: string;
        assignedRole: string;
        status: string;
        expiresAt: string;
      }>;
    }>(`/organizations/${id}`);
    setDetailLoading(false);
    if (res.ok && res.data) {
      setOrgDetail(res.data);
      setEditName(res.data.organization.name);
      setEditDesc(res.data.organization.description);
    } else {
      onToast(res.error?.message || 'Unable to load organization details.', 'error');
      setSelectedOrgId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    setSubmitting(true);
    const res = await collabRequest<{ organization: OrganizationRecord }>('/organizations', {
      method: 'POST',
      body: {
        name,
        orgType,
        description,
        country,
        location,
        website: website.trim() || null,
        contactEmail: contactEmail.trim() || null,
      },
    });
    setSubmitting(false);
    if (!res.ok) {
      setFormErr(res.error?.message || 'Unable to create organization.');
      return;
    }
    onToast(`Organization "${name}" created.`);
    setName('');
    setDescription('');
    setCountry('');
    setLocation('');
    setWebsite('');
    setContactEmail('');
    setShowCreate(false);
    onRefresh();
  };

  const handleUpdateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId) return;
    const res = await collabRequest(`/organizations/${selectedOrgId}`, {
      method: 'PATCH',
      body: { name: editName, description: editDesc },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Update denied.', 'error');
      return;
    }
    onToast('Organization profile updated.');
    void openOrg(selectedOrgId);
    onRefresh();
  };

  const handleMemberChange = async (userId: string, patch: { role?: string; status?: string }) => {
    if (!selectedOrgId) return;
    const res = await collabRequest(`/organizations/${selectedOrgId}/members/${userId}`, {
      method: 'PATCH',
      body: patch,
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Member update denied.', 'error');
      return;
    }
    onToast('Member record updated.');
    void openOrg(selectedOrgId);
    onRefresh();
  };

  const handleOrgInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedOrgId || !inviteEmail.trim()) return;
    const res = await collabRequest<{ invitation: { inviteToken: string } }>('/invitations', {
      method: 'POST',
      body: {
        targetType: 'ORGANIZATION',
        targetId: selectedOrgId,
        invitedEmail: inviteEmail.trim(),
        assignedRole: inviteRole,
      },
    });
    if (!res.ok || !res.data) {
      onToast(res.error?.message || 'Invitation failed.', 'error');
      return;
    }
    setLastToken(res.data.invitation.inviteToken);
    setInviteEmail('');
    onToast('Invitation created. Share the one-time token securely (SMTP unconfigured).');
    void openOrg(selectedOrgId);
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-body-s text-[var(--color-text-secondary)]">
          Manage universities, schools, laboratories, NGOs, and partner teams with explicit role-scoped memberships.
        </p>
        <Button variant="primary" onClick={() => setShowCreate((v) => !v)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Organization
        </Button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="type-heading-s">Register Organization</h3>
            <button type="button" onClick={() => setShowCreate(false)} aria-label="Close form" className="p-1 text-[var(--color-text-muted)] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          {formErr && <p role="alert" className="type-body-s text-[var(--color-error)]">{formErr}</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Organization name</span>
              <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Delta River Basin Observatory" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Institution type</span>
              <select value={orgType} onChange={(e) => setOrgType(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {ORG_TYPES.map((t) => <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Country</span>
              <input value={country} onChange={(e) => setCountry(e.target.value)} placeholder="Bangladesh" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Location / City</span>
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Dhaka" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Website (optional)</span>
              <input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://observatory.example.org" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Contact email (optional)</span>
              <input type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} placeholder="contact@observatory.example.org" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="type-label">Description</span>
            <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Environmental monitoring scope, research focus, or partner role" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={submitting}>{submitting ? 'Creating…' : 'Create Organization'}</Button>
          </div>
        </form>
      )}

      {organizations.length === 0 ? (
        <div className="p-10 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
          <Building2 className="h-6 w-6 text-[var(--color-text-muted)] mx-auto mb-2" aria-hidden="true" />
          <p className="type-heading-s">No organizations yet</p>
          <p className="type-body-s text-[var(--color-text-muted)] mt-1">Create an organization or accept a pending invitation to start collaborating.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {organizations.map((o) => (
            <div key={o.id} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <button type="button" onClick={() => void openOrg(o.id)} className="type-heading-s text-[var(--color-link)] hover:underline text-left cursor-pointer">
                    {o.name}
                  </button>
                  <p className="type-body-s text-[var(--color-text-muted)]">
                    {o.orgType.replace(/_/g, ' ')}{o.location || o.country ? ` · ${[o.location, o.country].filter(Boolean).join(', ')}` : ''}
                  </p>
                </div>
                <Badge tone="info" text={o.myRole || 'MEMBER'} />
              </div>
              {o.description && <p className="type-body-s text-[var(--color-text-secondary)]">{o.description}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--color-border-subtle)]">
                <span className="type-mono-s text-[var(--color-text-muted)]">
                  {o.memberCount ?? 0} members · {o.workspaceCount ?? 0} workspaces · {o.projectCount ?? 0} projects
                </span>
                <Button variant="tertiary" onClick={() => void openOrg(o.id)}>Manage</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Drawer
        isOpen={Boolean(selectedOrgId)}
        onClose={() => { setSelectedOrgId(null); setOrgDetail(null); }}
        title={orgDetail?.organization.name || 'Organization Details'}
      >
        {detailLoading || !orgDetail ? (
          <p className="type-body-s text-[var(--color-text-muted)]">Loading organization members and profile…</p>
        ) : (
          <div className="space-y-6">
            <div className="space-y-1">
              <div className="flex flex-wrap gap-2">
                <Badge tone="neutral" text={orgDetail.organization.orgType.replace(/_/g, ' ')} />
                <Badge tone="info" text={orgDetail.organization.myRole || 'MEMBER'} />
                <Badge tone={orgDetail.organization.status === 'ACTIVE' ? 'success' : 'warning'} text={orgDetail.organization.status} />
              </div>
              <p className="type-mono-s text-[var(--color-text-muted)]">ID: {orgDetail.organization.id}</p>
            </div>

            {['OWNER', 'ADMIN'].includes(orgDetail.organization.myRole || '') && (
              <form onSubmit={handleUpdateOrg} className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
                <h4 className="type-heading-s">Edit Profile</h4>
                <input value={editName} onChange={(e) => setEditName(e.target.value)} required className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                <textarea rows={2} value={editDesc} onChange={(e) => setEditDesc(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                <Button type="submit" variant="secondary">Save Organization Profile</Button>
              </form>
            )}

            <div className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
              <h4 className="type-heading-s">Members ({orgDetail.members.length})</h4>
              {orgDetail.members.map((m) => (
                <div key={m.id} className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="type-label text-[var(--color-text-primary)]">{m.displayName}</div>
                      <div className="type-mono-s text-[var(--color-text-muted)] truncate">{m.email}</div>
                    </div>
                    <Badge tone={m.status === 'ACTIVE' ? 'success' : 'error'} text={m.status} />
                  </div>
                  {['OWNER', 'ADMIN'].includes(orgDetail.organization.myRole || '') && m.role !== 'OWNER' ? (
                    <div className="flex flex-wrap gap-2">
                      <select
                        aria-label={`Role for ${m.displayName}`}
                        value={m.role}
                        onChange={(e) => void handleMemberChange(m.userId, { role: e.target.value })}
                        className="px-2 py-1 rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-mono-s"
                      >
                        {ORG_ROLES.filter((r) => r !== 'OWNER').map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                      {m.status === 'ACTIVE' ? (
                        <Button variant="secondary" onClick={() => void handleMemberChange(m.userId, { status: 'SUSPENDED' })}>Suspend</Button>
                      ) : (
                        <Button variant="secondary" onClick={() => void handleMemberChange(m.userId, { status: 'ACTIVE' })}>Restore</Button>
                      )}
                      {m.status !== 'REMOVED' && (
                        <Button variant="tertiary" onClick={() => void handleMemberChange(m.userId, { status: 'REMOVED' })}>Remove</Button>
                      )}
                    </div>
                  ) : (
                    <span className="type-mono-s text-[var(--color-text-muted)]">Role: {m.role}</span>
                  )}
                </div>
              ))}
            </div>

            {['OWNER', 'ADMIN'].includes(orgDetail.organization.myRole || '') && (
              <form onSubmit={handleOrgInvite} className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
                <h4 className="type-heading-s flex items-center gap-1.5">
                  <UserPlus className="h-4 w-4 text-[var(--moss-700)]" aria-hidden="true" />
                  Invite Member
                </h4>
                <input required type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="researcher@partner.edu" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                  {ORG_ROLES.filter((r) => r !== 'OWNER').map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <Button type="submit" variant="primary">Create Invitation Token</Button>
                {lastToken && (
                  <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-editorial)] border border-[var(--ivory-200)] space-y-1">
                    <p className="type-body-s text-[var(--color-text-secondary)]">One-time invite token (email delivery unconfigured):</p>
                    <div className="flex items-center gap-2">
                      <code className="type-mono-s break-all flex-1">{lastToken}</code>
                      <Button type="button" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(lastToken); onToast('Token copied.'); }}>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </form>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};

/* ==========================================================================
   Workspaces Section
   ========================================================================== */
export const CollaborationWorkspacesSection: React.FC<{
  organizations: OrganizationRecord[];
  workspaces: WorkspaceRecord[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}> = ({ organizations, workspaces, onRefresh, onToast }) => {
  const [showCreate, setShowCreate] = useState(false);
  const [orgId, setOrgId] = useState(organizations[0]?.id ?? '');
  const [name, setName] = useState('');
  const [purpose, setPurpose] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<'PRIVATE' | 'ORGANIZATION' | 'SHARED'>('ORGANIZATION');
  const [formErr, setFormErr] = useState<string | null>(null);

  useEffect(() => {
    if (!orgId && organizations[0]) setOrgId(organizations[0].id);
  }, [organizations, orgId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    const res = await collabRequest('/workspaces', {
      method: 'POST',
      body: { organizationId: orgId || organizations[0]?.id, name, purpose, description, visibility },
    });
    if (!res.ok) {
      setFormErr(res.error?.message || 'Unable to create workspace.');
      return;
    }
    onToast(`Workspace "${name}" created.`);
    setName('');
    setPurpose('');
    setDescription('');
    setShowCreate(false);
    onRefresh();
  };

  const handleToggleArchive = async (ws: WorkspaceRecord) => {
    const nextStatus = ws.status === 'ACTIVE' ? 'ARCHIVED' : 'ACTIVE';
    const res = await collabRequest(`/workspaces/${ws.id}`, {
      method: 'PATCH',
      body: { status: nextStatus },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Archive action denied.', 'error');
      return;
    }
    onToast(`Workspace marked ${nextStatus}. History preserved.`);
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-body-s text-[var(--color-text-secondary)]">
          Organize research efforts into Private, Organization, or Shared workspaces. Archiving preserves all history.
        </p>
        <Button variant="primary" onClick={() => setShowCreate((v) => !v)} disabled={organizations.length === 0}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Workspace
        </Button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-4">
          <h3 className="type-heading-s">Create Research Workspace</h3>
          {formErr && <p role="alert" className="type-body-s text-[var(--color-error)]">{formErr}</p>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Organization</span>
              <select required value={orgId || organizations[0]?.id || ''} onChange={(e) => setOrgId(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {organizations.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Workspace name</span>
              <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Hydrology Field Campaign 2026" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Visibility scope</span>
              <select value={visibility} onChange={(e) => setVisibility(e.target.value as 'PRIVATE' | 'ORGANIZATION' | 'SHARED')} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                <option value="PRIVATE">Private (explicit members only)</option>
                <option value="ORGANIZATION">Organization (all active org members)</option>
                <option value="SHARED">Shared (cross-institution enabled)</option>
              </select>
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <input value={purpose} onChange={(e) => setPurpose(e.target.value)} placeholder="Primary research purpose" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short workspace summary" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Workspace</Button>
          </div>
        </form>
      )}

      {workspaces.length === 0 ? (
        <div className="p-10 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
          <Layers className="h-6 w-6 text-[var(--color-text-muted)] mx-auto mb-2" aria-hidden="true" />
          <p className="type-heading-s">No workspaces yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {workspaces.map((w) => (
            <div key={w.id} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="type-heading-s text-[var(--color-text-primary)]">{w.name}</h4>
                  <p className="type-body-s text-[var(--color-text-muted)]">{w.organizationName} · ID: {w.id}</p>
                </div>
                <div className="flex gap-1.5">
                  <Badge tone={w.visibility === 'PRIVATE' ? 'warning' : 'info'} text={w.visibility} />
                  <Badge tone={w.status === 'ACTIVE' ? 'success' : 'neutral'} text={w.status} />
                </div>
              </div>
              {(w.purpose || w.description) && (
                <p className="type-body-s text-[var(--color-text-secondary)]">{w.purpose || w.description}</p>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--color-border-subtle)]">
                <span className="type-mono-s text-[var(--color-text-muted)]">
                  {w.memberCount ?? 0} members · {w.projectCount ?? 0} projects
                </span>
                <Button variant="tertiary" onClick={() => void handleToggleArchive(w)}>
                  <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                  {w.status === 'ACTIVE' ? 'Archive' : 'Restore'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ==========================================================================
   Projects Section (with Cross-Institution Members & Discussion Comments)
   ========================================================================== */
export const CollaborationProjectsSection: React.FC<{
  workspaces: WorkspaceRecord[];
  projects: ProjectRecord[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}> = ({ workspaces, projects, onRefresh, onToast }) => {
  const [showCreate, setShowCreate] = useState(false);
  const [wsId, setWsId] = useState(workspaces[0]?.id ?? '');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Water Quality');
  const [objectives, setObjectives] = useState('');
  const [description, setDescription] = useState('');
  const [targetEndDate, setTargetEndDate] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<{
    project: ProjectRecord;
    canManage: boolean;
    members: Array<{
      id: string;
      userId: string;
      displayName: string;
      email: string;
      role: string;
      sourceOrganizationName: string | null;
    }>;
    sourceReferences: Array<{
      id: string;
      sourceModule: string;
      sourceRecordId: string;
      linkedByName: string;
      createdAt: string;
    }>;
    comments: Array<{
      id: string;
      body: string;
      authorName: string;
      createdAt: string;
    }>;
  } | null>(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('EXTERNAL_COLLABORATOR');
  const [lastToken, setLastToken] = useState<string | null>(null);
  const [commentBody, setCommentBody] = useState('');

  useEffect(() => {
    if (!wsId && workspaces[0]) setWsId(workspaces[0].id);
  }, [workspaces, wsId]);

  const openProject = async (id: string) => {
    setSelectedProjectId(id);
    setDetailLoading(true);
    setLastToken(null);
    const res = await collabRequest<{
      project: ProjectRecord;
      canManage: boolean;
      members: Array<{
        id: string;
        userId: string;
        displayName: string;
        email: string;
        role: string;
        sourceOrganizationName: string | null;
      }>;
      sourceReferences: Array<{
        id: string;
        sourceModule: string;
        sourceRecordId: string;
        linkedByName: string;
        createdAt: string;
      }>;
      comments: Array<{
        id: string;
        body: string;
        authorName: string;
        createdAt: string;
      }>;
    }>(`/projects/${id}`);
    setDetailLoading(false);
    if (res.ok && res.data) {
      setDetail(res.data);
    } else {
      onToast(res.error?.message || 'Unable to load project details.', 'error');
      setSelectedProjectId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    const res = await collabRequest('/projects', {
      method: 'POST',
      body: {
        workspaceId: wsId || workspaces[0]?.id,
        name,
        category,
        objectives,
        description,
        targetEndDate: targetEndDate || null,
        status: 'ACTIVE',
      },
    });
    if (!res.ok) {
      setFormErr(res.error?.message || 'Unable to create project.');
      return;
    }
    onToast(`Project "${name}" created.`);
    setName('');
    setObjectives('');
    setDescription('');
    setTargetEndDate('');
    setShowCreate(false);
    onRefresh();
  };

  const handleProjectInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId || !inviteEmail.trim()) return;
    const res = await collabRequest<{ invitation: { inviteToken: string } }>('/invitations', {
      method: 'POST',
      body: {
        targetType: 'PROJECT',
        targetId: selectedProjectId,
        invitedEmail: inviteEmail.trim(),
        assignedRole: inviteRole,
      },
    });
    if (!res.ok || !res.data) {
      onToast(res.error?.message || 'Project invitation denied.', 'error');
      return;
    }
    setLastToken(res.data.invitation.inviteToken);
    setInviteEmail('');
    onToast('Project-scoped invitation token issued.');
    onRefresh();
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId || !commentBody.trim()) return;
    const res = await collabRequest(`/projects/${selectedProjectId}/comments`, {
      method: 'POST',
      body: { body: commentBody.trim() },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Comment failed.', 'error');
      return;
    }
    setCommentBody('');
    void openProject(selectedProjectId);
  };

  const activeWorkspaces = workspaces.filter((w) => w.status === 'ACTIVE');

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="type-body-s text-[var(--color-text-secondary)]">
          Cross-institution projects isolate external collaborators to the invited project without exposing your wider organization.
        </p>
        <Button variant="primary" onClick={() => setShowCreate((v) => !v)} disabled={activeWorkspaces.length === 0}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Project
        </Button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-4">
          <h3 className="type-heading-s">Create Research Project</h3>
          {formErr && <p role="alert" className="type-body-s text-[var(--color-error)]">{formErr}</p>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Workspace</span>
              <select required value={wsId || activeWorkspaces[0]?.id || ''} onChange={(e) => setWsId(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {activeWorkspaces.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.organizationName})</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Project name</span>
              <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} placeholder="Turag Dissolved Oxygen Audit" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Category</span>
              <input value={category} onChange={(e) => setCategory(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Objectives</span>
              <textarea rows={2} value={objectives} onChange={(e) => setObjectives(e.target.value)} placeholder="Quantify dry-season DO anomalies across 6 stations" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Target end date (optional)</span>
              <input type="date" value={targetEndDate} onChange={(e) => setTargetEndDate(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
          </div>
          <textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Project background, methodology, or collaborating institutions" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Project</Button>
          </div>
        </form>
      )}

      {projects.length === 0 ? (
        <div className="p-10 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
          <FolderKanban className="h-6 w-6 text-[var(--color-text-muted)] mx-auto mb-2" aria-hidden="true" />
          <p className="type-heading-s">No accessible projects</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => (
            <div key={p.id} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <button type="button" onClick={() => void openProject(p.id)} className="type-heading-s text-[var(--color-link)] hover:underline text-left cursor-pointer">
                    {p.name}
                  </button>
                  <p className="type-body-s text-[var(--color-text-muted)]">{p.organizationName} / {p.workspaceName}</p>
                </div>
                <Badge tone={p.status === 'ACTIVE' ? 'success' : 'neutral'} text={p.status} />
              </div>
              {p.objectives && <p className="type-body-s text-[var(--color-text-secondary)]">{p.objectives}</p>}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--color-border-subtle)]">
                <span className="type-mono-s text-[var(--color-text-muted)]">
                  {p.completedTaskCount ?? 0}/{p.taskCount ?? 0} tasks · {p.milestoneCount ?? 0} milestones · {p.evidenceCount ?? 0} evidence
                </span>
                <Button variant="tertiary" onClick={() => void openProject(p.id)}>Open</Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Drawer
        isOpen={Boolean(selectedProjectId)}
        onClose={() => { setSelectedProjectId(null); setDetail(null); }}
        title={detail?.project.name || 'Project Details'}
      >
        {detailLoading || !detail ? (
          <p className="type-body-s text-[var(--color-text-muted)]">Loading project workspace…</p>
        ) : (
          <div className="space-y-6">
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Badge tone="success" text={detail.project.status} />
                <Badge tone="info" text={detail.project.myRole || 'PARTICIPANT'} />
                <Badge tone="neutral" text={detail.project.category} />
              </div>
              <p className="type-body-s text-[var(--color-text-secondary)]">{detail.project.objectives || detail.project.description}</p>
              <p className="type-mono-s text-[var(--color-text-muted)]">
                Host org: {detail.project.organizationName} · ID: {detail.project.id}
              </p>
              {(detail.project.collaboratingInstitutions ?? []).length > 0 && (
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  Collaborating institutions: {detail.project.collaboratingInstitutions!.map((c) => c.name).join(', ')}
                </p>
              )}
            </div>

            <div className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
              <h4 className="type-heading-s">Participants ({detail.members.length})</h4>
              {detail.members.map((m) => (
                <div key={m.id} className="p-2.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="type-label truncate">{m.displayName}</div>
                    <div className="type-mono-s text-[var(--color-text-muted)] truncate">
                      {m.email}{m.sourceOrganizationName ? ` · ${m.sourceOrganizationName}` : ''}
                    </div>
                  </div>
                  <Badge tone="neutral" text={m.role} />
                </div>
              ))}
            </div>

            {detail.canManage && (
              <form onSubmit={handleProjectInvite} className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
                <h4 className="type-heading-s flex items-center gap-1.5">
                  <UserPlus className="h-4 w-4 text-[var(--moss-700)]" aria-hidden="true" />
                  Invite External or Internal Collaborator
                </h4>
                <input required type="email" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="partner@school.edu" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                  {PROJECT_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <Button type="submit" variant="primary">Issue Project-Scoped Invite</Button>
                {lastToken && (
                  <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-editorial)] border border-[var(--ivory-200)] space-y-1">
                    <p className="type-body-s text-[var(--color-text-secondary)]">One-time invite token (SMTP unconfigured):</p>
                    <div className="flex items-center gap-2">
                      <code className="type-mono-s break-all flex-1">{lastToken}</code>
                      <Button type="button" variant="secondary" onClick={() => { void navigator.clipboard?.writeText(lastToken); onToast('Token copied.'); }}>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </form>
            )}

            {detail.sourceReferences.length > 0 && (
              <div className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
                <h4 className="type-heading-s">Linked EcoSphere Records ({detail.sourceReferences.length})</h4>
                {detail.sourceReferences.map((r) => (
                  <div key={r.id} className="p-2.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/50 type-body-s">
                    <span className="type-mono-s">{r.sourceModule}</span> / {r.sourceRecordId}
                    <div className="text-[var(--color-text-muted)]">Linked by {r.linkedByName}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-3 border-t border-[var(--color-border-subtle)] pt-4">
              <h4 className="type-heading-s flex items-center gap-1.5">
                <MessageSquare className="h-4 w-4 text-[var(--moss-700)]" aria-hidden="true" />
                Discussion Notes ({detail.comments.length})
              </h4>
              <form onSubmit={handleAddComment} className="flex gap-2">
                <input value={commentBody} onChange={(e) => setCommentBody(e.target.value)} required placeholder="Share a field update or review note…" className="flex-1 px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                <Button type="submit" variant="secondary">
                  <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  Post
                </Button>
              </form>
              <div className="space-y-2">
                {detail.comments.map((c) => (
                  <div key={c.id} className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/40 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="type-label">{c.authorName}</span>
                      <span className="type-mono-s text-[var(--color-text-muted)]">{new Date(c.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="type-body-s text-[var(--color-text-secondary)]">{c.body}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Drawer>
    </div>
  );
};

/* ==========================================================================
   Invitations Section
   ========================================================================== */
export interface InvitationRow {
  id: string;
  targetType: string;
  targetId: string;
  targetName: string;
  invitedEmail: string;
  invitedByName?: string;
  assignedRole: string;
  message: string;
  status: string;
  expiresAt: string;
}

export const CollaborationInvitationsSection: React.FC<{
  incoming: InvitationRow[];
  sent: InvitationRow[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}> = ({ incoming, sent, onRefresh, onToast }) => {
  const [rawToken, setRawToken] = useState('');

  const handleRespond = async (action: 'accept' | 'reject', payload: { invitationId?: string; token?: string }) => {
    const res = await collabRequest(`/invitations/${action}`, { method: 'POST', body: payload });
    if (!res.ok) {
      onToast(res.error?.message || `Unable to ${action} invitation.`, 'error');
      return;
    }
    onToast(action === 'accept' ? 'Invitation accepted.' : 'Invitation declined.');
    setRawToken('');
    onRefresh();
  };

  const handleRevoke = async (id: string) => {
    const res = await collabRequest(`/invitations/${id}/revoke`, { method: 'POST' });
    if (!res.ok) {
      onToast(res.error?.message || 'Unable to revoke invitation.', 'error');
      return;
    }
    onToast('Invitation revoked.');
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-editorial)] border border-[var(--ivory-200)] type-body-s text-[var(--color-text-secondary)] flex items-start gap-2.5">
        <ShieldAlert className="h-4 w-4 text-[var(--bronze-700)] shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          <strong>Email delivery notice:</strong> No SMTP provider is configured. Invitations persist securely in PostgreSQL as SHA-256 hashed one-time tokens; emails are not dispatched automatically.
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (rawToken.trim()) void handleRespond('accept', { token: rawToken.trim() });
        }}
        className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-4 flex flex-wrap items-center gap-3"
      >
        <Mail className="h-4 w-4 text-[var(--moss-700)] shrink-0" aria-hidden="true" />
        <input
          value={rawToken}
          onChange={(e) => setRawToken(e.target.value)}
          placeholder="Paste a one-time invitation token (f19_inv_…)"
          className="flex-1 min-w-[220px] px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-mono-s"
        />
        <Button type="submit" variant="primary" disabled={!rawToken.trim()}>
          <Check className="h-4 w-4" aria-hidden="true" />
          Accept Token
        </Button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="space-y-3">
          <h3 className="type-heading-s">Incoming Invitations ({incoming.length})</h3>
          {incoming.length === 0 ? (
            <p className="p-6 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] type-body-s text-[var(--color-text-muted)]">
              No incoming invitations.
            </p>
          ) : (
            incoming.map((inv) => (
              <div key={inv.id} className="p-4 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="type-label">{inv.targetName}</div>
                    <div className="type-body-s text-[var(--color-text-muted)]">
                      {inv.targetType} · Role: {inv.assignedRole}
                      {inv.invitedByName ? ` · From ${inv.invitedByName}` : ''}
                    </div>
                  </div>
                  <Badge tone={inv.status === 'PENDING' ? 'warning' : inv.status === 'ACCEPTED' ? 'success' : 'neutral'} text={inv.status} />
                </div>
                {inv.status === 'PENDING' && (
                  <div className="flex gap-2 pt-1">
                    <Button variant="primary" onClick={() => void handleRespond('accept', { invitationId: inv.id })}>Accept</Button>
                    <Button variant="secondary" onClick={() => void handleRespond('reject', { invitationId: inv.id })}>Decline</Button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <div className="space-y-3">
          <h3 className="type-heading-s">Sent Invitations ({sent.length})</h3>
          {sent.length === 0 ? (
            <p className="p-6 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] type-body-s text-[var(--color-text-muted)]">
              No invitations sent yet.
            </p>
          ) : (
            sent.map((inv) => (
              <div key={inv.id} className="p-4 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="type-label">{inv.invitedEmail}</div>
                    <div className="type-body-s text-[var(--color-text-muted)]">{inv.targetType}: {inv.targetName} · {inv.assignedRole}</div>
                  </div>
                  <Badge tone={inv.status === 'PENDING' ? 'warning' : inv.status === 'ACCEPTED' ? 'success' : 'neutral'} text={inv.status} />
                </div>
                {inv.status === 'PENDING' && (
                  <Button variant="tertiary" onClick={() => void handleRevoke(inv.id)}>Revoke Invitation</Button>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
