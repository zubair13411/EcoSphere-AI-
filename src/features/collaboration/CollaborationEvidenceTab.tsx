import React, { useEffect, useState } from 'react';
import { Download, FileUp, Link2, Lock, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { Badge, Button, Drawer } from '../../components/ui';
import { collabRequest, downloadCollabEvidence, fileToBase64 } from './collaborationService';

interface ProjectOption {
  id: string;
  name: string;
}

interface EvidenceRow {
  id: string;
  projectId: string;
  projectName?: string;
  title: string;
  description: string;
  category: string;
  sourceType: 'UPLOAD' | 'ECOSPHERE_REF';
  sourceModule: string | null;
  sourceRecordId: string | null;
  uploadedByName?: string;
  accessLevel: string;
  currentVersion: number;
  malwareScanStatus: string;
  updatedAt: string;
  latestVersion?: {
    versionNumber: number;
    originalFileName: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
    sha256: string | null;
  } | null;
  myCapabilities?: string[];
}

interface GrantRow {
  id: string;
  granteeType: string;
  granteeId: string;
  granteeLabel?: string;
  capabilities: string[];
  reason: string;
  expiresAt: string | null;
  status: string;
  revokedAt: string | null;
  revocationReason: string | null;
  createdAt: string;
}

interface PermissionEventRow {
  id: string;
  eventType: string;
  actorName: string;
  targetSummary: string;
  capabilities: string[];
  reason: string;
  createdAt: string;
}

interface SourceModuleSummary {
  moduleId: string;
  moduleName: string;
  status: 'AVAILABLE' | 'UNAVAILABLE';
  recordCount: number;
}

interface SourceCandidate {
  sourceModule: string;
  sourceRecordId: string;
  title: string;
  summary: string;
  status: string;
}

const ALL_CAPS = ['VIEW_META', 'VIEW', 'DOWNLOAD', 'COMMENT', 'ATTACH', 'MANAGE_SHARING'] as const;

export const CollaborationEvidenceTab: React.FC<{
  projects: ProjectOption[];
  evidence: EvidenceRow[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}> = ({ projects, evidence, onRefresh, onToast }) => {
  const [projectFilter, setProjectFilter] = useState('');
  const [showUpload, setShowUpload] = useState(false);
  const [showLink, setShowLink] = useState(false);

  // Upload form
  const [upProjectId, setUpProjectId] = useState(projects[0]?.id ?? '');
  const [upTitle, setUpTitle] = useState('');
  const [upDesc, setUpDesc] = useState('');
  const [upCategory, setUpCategory] = useState('Research Document');
  const [upAccess, setUpAccess] = useState('PRIVATE');
  const [upFile, setUpFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Link EcoSphere form
  const [modules, setModules] = useState<SourceModuleSummary[]>([]);
  const [linkModule, setLinkModule] = useState('reports');
  const [candidates, setCandidates] = useState<SourceCandidate[]>([]);
  const [linkProjectId, setLinkProjectId] = useState(projects[0]?.id ?? '');
  const [linkRecordId, setLinkRecordId] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  // Detail & sharing drawer
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<{
    evidence: EvidenceRow;
    versions: Array<{ id: string; versionNumber: number; originalFileName: string | null; mimeType: string | null; sizeBytes: number | null; sha256: string | null; versionNotes: string; uploadedByName: string; createdAt: string }>;
    grants: GrantRow[];
    permissionHistory: PermissionEventRow[];
  } | null>(null);

  const [granteeType, setGranteeType] = useState<'USER' | 'ORGANIZATION' | 'WORKSPACE' | 'PROJECT'>('USER');
  const [granteeId, setGranteeId] = useState('');
  const [selectedCaps, setSelectedCaps] = useState<string[]>(['VIEW_META', 'VIEW']);
  const [grantReason, setGrantReason] = useState('');
  const [grantExpiresAt, setGrantExpiresAt] = useState('');
  const [newVerFile, setNewVerFile] = useState<File | null>(null);
  const [newVerNotes, setNewVerNotes] = useState('');

  useEffect(() => {
    if (!upProjectId && projects[0]) setUpProjectId(projects[0].id);
    if (!linkProjectId && projects[0]) setLinkProjectId(projects[0].id);
  }, [projects, upProjectId, linkProjectId]);

  const loadModules = async () => {
    const res = await collabRequest<{ modules: SourceModuleSummary[] }>('/ecosphere-sources');
    if (res.ok && res.data) {
      setModules(res.data.modules);
      const avail = res.data.modules.find((m) => m.status === 'AVAILABLE');
      if (avail) setLinkModule(avail.moduleId);
    }
  };

  useEffect(() => {
    if (showLink) {
      void loadModules();
    }
  }, [showLink]);

  useEffect(() => {
    if (!showLink || !linkModule) return;
    void (async () => {
      const res = await collabRequest<{ items: SourceCandidate[] }>(`/ecosphere-sources/${linkModule}`);
      if (res.ok && res.data) {
        setCandidates(res.data.items);
        setLinkRecordId(res.data.items[0]?.sourceRecordId ?? '');
      }
    })();
  }, [showLink, linkModule]);

  const openDetail = async (id: string) => {
    setSelectedId(id);
    setDetailLoading(true);
    const res = await collabRequest<{
      evidence: EvidenceRow;
      versions: Array<{ id: string; versionNumber: number; originalFileName: string | null; mimeType: string | null; sizeBytes: number | null; sha256: string | null; versionNotes: string; uploadedByName: string; createdAt: string }>;
      grants: GrantRow[];
      permissionHistory: PermissionEventRow[];
    }>(`/evidence/${id}`);
    setDetailLoading(false);
    if (res.ok && res.data) {
      setDetail(res.data);
    } else {
      onToast(res.error?.message || 'Unable to load evidence details.', 'error');
      setSelectedId(null);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!upFile || !upProjectId) {
      setUploadError('Select a project and choose a file to upload.');
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const base64Data = await fileToBase64(upFile);
      const res = await collabRequest('/evidence/upload', {
        method: 'POST',
        body: {
          projectId: upProjectId,
          title: upTitle,
          description: upDesc,
          category: upCategory,
          accessLevel: upAccess,
          fileName: upFile.name,
          mimeType: upFile.type || 'application/octet-stream',
          base64Data,
        },
      });
      if (!res.ok) {
        setUploadError(res.error?.message || 'Upload failed.');
        return;
      }
      onToast('Evidence uploaded and SHA-256 verified.');
      setUpTitle('');
      setUpDesc('');
      setUpFile(null);
      setShowUpload(false);
      onRefresh();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to encode file.');
    } finally {
      setUploading(false);
    }
  };

  const handleLinkSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkProjectId || !linkRecordId) {
      setLinkError('Choose a project and an EcoSphere source record.');
      return;
    }
    setLinkError(null);
    setLinking(true);
    const res = await collabRequest('/evidence/link-source', {
      method: 'POST',
      body: { projectId: linkProjectId, sourceModule: linkModule, sourceRecordId: linkRecordId, accessLevel: 'PROJECT' },
    });
    setLinking(false);
    if (!res.ok) {
      setLinkError(res.error?.message || 'Failed to link EcoSphere record.');
      return;
    }
    onToast('EcoSphere source record linked by reference.');
    setShowLink(false);
    onRefresh();
  };

  const handleGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !granteeId.trim()) return;
    const res = await collabRequest(`/evidence/${selectedId}/grants`, {
      method: 'POST',
      body: {
        granteeType,
        granteeId: granteeId.trim(),
        capabilities: selectedCaps,
        reason: grantReason,
        expiresAt: grantExpiresAt ? new Date(grantExpiresAt).toISOString() : null,
      },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Failed to grant permission.', 'error');
      return;
    }
    onToast('Permission grant recorded.');
    setGranteeId('');
    setGrantReason('');
    setGrantExpiresAt('');
    void openDetail(selectedId);
    onRefresh();
  };

  const handleRevoke = async (grantId: string) => {
    if (!selectedId) return;
    const res = await collabRequest(`/evidence/${selectedId}/grants/${grantId}/revoke`, {
      method: 'POST',
      body: { reason: 'Revoked from Evidence Sharing console.' },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Failed to revoke grant.', 'error');
      return;
    }
    onToast('Access revoked immediately.');
    void openDetail(selectedId);
    onRefresh();
  };

  const handleAccessLevelChange = async (nextLevel: string) => {
    if (!selectedId) return;
    const res = await collabRequest(`/evidence/${selectedId}/access-level`, {
      method: 'PATCH',
      body: { accessLevel: nextLevel },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Failed to update access policy.', 'error');
      return;
    }
    onToast(`Access policy updated to ${nextLevel}.`);
    void openDetail(selectedId);
    onRefresh();
  };

  const handleAddVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !newVerFile) return;
    const base64Data = await fileToBase64(newVerFile);
    const res = await collabRequest(`/evidence/${selectedId}/versions`, {
      method: 'POST',
      body: {
        fileName: newVerFile.name,
        mimeType: newVerFile.type || 'application/octet-stream',
        base64Data,
        versionNotes: newVerNotes,
      },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Version upload failed.', 'error');
      return;
    }
    onToast('New evidence version saved.');
    setNewVerFile(null);
    setNewVerNotes('');
    void openDetail(selectedId);
    onRefresh();
  };

  const visibleEvidence = projectFilter ? evidence.filter((e) => e.projectId === projectFilter) : evidence;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter evidence by project"
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s"
          >
            <option value="">All authorized projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => { setShowLink((v) => !v); setShowUpload(false); }} disabled={projects.length === 0}>
            <Link2 className="h-4 w-4" aria-hidden="true" />
            Link EcoSphere Record
          </Button>
          <Button variant="primary" onClick={() => { setShowUpload((v) => !v); setShowLink(false); }} disabled={projects.length === 0}>
            <FileUp className="h-4 w-4" aria-hidden="true" />
            Upload Evidence
          </Button>
        </div>
      </div>

      <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-editorial)] border border-[var(--ivory-200)] type-body-s text-[var(--color-text-secondary)] flex items-start gap-2.5">
        <ShieldAlert className="h-4 w-4 text-[var(--bronze-700)] shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          <strong>File security note:</strong> Uploads are validated by magic-byte signature, size limit, filename sanitization, and SHA-256 hashing. Executable/script/HTML/SVG files are blocked. Automated antivirus scanning is not configured in this environment.
        </span>
      </div>

      {showUpload && (
        <form onSubmit={handleUpload} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="type-heading-s">Upload Research Evidence</h3>
            <button type="button" onClick={() => setShowUpload(false)} aria-label="Close upload form" className="p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          {uploadError && <p role="alert" className="type-body-s text-[var(--color-error)]">{uploadError}</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Project</span>
              <select value={upProjectId} onChange={(e) => setUpProjectId(e.target.value)} required className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Title</span>
              <input value={upTitle} onChange={(e) => setUpTitle(e.target.value)} required minLength={2} placeholder="Turag lab sample summary Q4" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Category</span>
              <select value={upCategory} onChange={(e) => setUpCategory(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                <option>Research Document</option>
                <option>CSV Dataset</option>
                <option>Laboratory Report</option>
                <option>Field Photograph</option>
                <option>Observation Record</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Initial access level (least privilege)</span>
              <select value={upAccess} onChange={(e) => setUpAccess(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                <option value="PRIVATE">Private (owner &amp; explicit grants only)</option>
                <option value="SPECIFIC">Specific collaborators only</option>
                <option value="PROJECT">Project participants</option>
                <option value="WORKSPACE">Workspace members</option>
                <option value="ORGANIZATION">Organization members</option>
              </select>
            </label>
          </div>
          <label className="block space-y-1">
            <span className="type-label">Description</span>
            <textarea value={upDesc} onChange={(e) => setUpDesc(e.target.value)} rows={2} placeholder="Sampling method, context, or provenance notes" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
          </label>
          <label className="block space-y-1">
            <span className="type-label">File (PDF, PNG, JPEG, WEBP, CSV, TXT, MD, JSON — max 10 MB)</span>
            <input type="file" required onChange={(e) => setUpFile(e.target.files?.[0] ?? null)} className="block w-full type-body-s" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowUpload(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={uploading}>{uploading ? 'Uploading…' : 'Upload & Hash Evidence'}</Button>
          </div>
        </form>
      )}

      {showLink && (
        <form onSubmit={handleLinkSource} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="type-heading-s">Link Existing EcoSphere Source Record (By Reference)</h3>
            <button type="button" onClick={() => setShowLink(false)} aria-label="Close source linker" className="p-1 text-[var(--color-text-muted)] cursor-pointer"><X className="h-4 w-4" /></button>
          </div>
          {linkError && <p role="alert" className="type-body-s text-[var(--color-error)]">{linkError}</p>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Target project</span>
              <select value={linkProjectId} onChange={(e) => setLinkProjectId(e.target.value)} required className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Source module</span>
              <select value={linkModule} onChange={(e) => setLinkModule(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {modules.map((m) => (
                  <option key={m.moduleId} value={m.moduleId} disabled={m.status !== 'AVAILABLE'}>
                    {m.moduleName} ({m.status === 'AVAILABLE' ? `${m.recordCount} records` : 'Unavailable'})
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Authorized record</span>
              <select value={linkRecordId} onChange={(e) => setLinkRecordId(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {candidates.length === 0 ? (
                  <option value="">No authorized records in this module</option>
                ) : (
                  candidates.map((c) => <option key={c.sourceRecordId} value={c.sourceRecordId}>{c.title}</option>)
                )}
              </select>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowLink(false)}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={linking || !linkRecordId}>{linking ? 'Linking…' : 'Link Reference'}</Button>
          </div>
        </form>
      )}

      {visibleEvidence.length === 0 ? (
        <div className="p-10 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
          <Lock className="h-6 w-6 text-[var(--color-text-muted)] mx-auto mb-2" aria-hidden="true" />
          <p className="type-heading-s text-[var(--color-text-primary)]">No accessible evidence items yet</p>
          <p className="type-body-s text-[var(--color-text-muted)] mt-1">
            Upload a research file or link an existing EcoSphere source record into a project.
          </p>
        </div>
      ) : (
        <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/60">
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Evidence</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Project</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Source</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Access</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Version / SHA</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)] text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleEvidence.map((item) => {
                const canDl = item.sourceType === 'UPLOAD' && item.myCapabilities?.includes('DOWNLOAD');
                return (
                  <tr key={item.id} className="border-b border-[var(--color-border-subtle)] last:border-b-0 hover:bg-[var(--color-bg-sunken)]/30">
                    <td className="py-3 px-4">
                      <button type="button" onClick={() => void openDetail(item.id)} className="text-left type-label text-[var(--color-link)] hover:underline cursor-pointer">
                        {item.title}
                      </button>
                      <div className="type-body-s text-[var(--color-text-muted)]">{item.category}</div>
                    </td>
                    <td className="py-3 px-4 type-body-s">{item.projectName || item.projectId}</td>
                    <td className="py-3 px-4">
                      <Badge
                        tone={item.sourceType === 'UPLOAD' ? 'neutral' : 'info'}
                        text={item.sourceType === 'UPLOAD' ? 'Upload' : `Ref: ${item.sourceModule}`}
                      />
                    </td>
                    <td className="py-3 px-4">
                      <Badge
                        tone={item.accessLevel === 'PRIVATE' ? 'warning' : 'success'}
                        text={item.accessLevel}
                      />
                    </td>
                    <td className="py-3 px-4 type-mono-s text-[var(--color-text-muted)]">
                      v{item.currentVersion}
                      {item.latestVersion?.sha256 ? ` · ${item.latestVersion.sha256.slice(0, 10)}…` : ''}
                    </td>
                    <td className="py-3 px-4 text-right space-x-2 whitespace-nowrap">
                      <Button variant="tertiary" onClick={() => void openDetail(item.id)}>
                        Permissions
                      </Button>
                      {canDl && (
                        <Button
                          variant="secondary"
                          onClick={async () => {
                            const r = await downloadCollabEvidence(item.id, item.latestVersion?.originalFileName || `${item.id}.bin`);
                            if (!r.ok) onToast(r.error || 'Download denied.', 'error');
                          }}
                        >
                          <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          Download
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <Drawer
        isOpen={Boolean(selectedId)}
        onClose={() => { setSelectedId(null); setDetail(null); }}
        title={detail?.evidence.title || 'Evidence Details & Permissions'}
      >
        {detailLoading || !detail ? (
          <p className="type-body-s text-[var(--color-text-muted)]">Loading evidence provenance and grants…</p>
        ) : (
          <div className="space-y-6">
            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                <Badge tone="neutral" text={detail.evidence.sourceType} />
                <Badge tone={detail.evidence.accessLevel === 'PRIVATE' ? 'warning' : 'success'} text={detail.evidence.accessLevel} />
                <Badge tone="info" text={`v${detail.evidence.currentVersion}`} />
              </div>
              <p className="type-body-s text-[var(--color-text-secondary)]">{detail.evidence.description || 'No description provided.'}</p>
              <p className="type-mono-s text-[var(--color-text-muted)]">
                My effective capabilities: {(detail.evidence.myCapabilities ?? []).join(', ')}
              </p>
              {detail.evidence.myCapabilities?.includes('MANAGE_SHARING') && (
                <label className="block pt-2 space-y-1">
                  <span className="type-label">Base access level</span>
                  <select
                    value={detail.evidence.accessLevel}
                    onChange={(e) => void handleAccessLevelChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s"
                  >
                    <option value="PRIVATE">PRIVATE</option>
                    <option value="SPECIFIC">SPECIFIC</option>
                    <option value="PROJECT">PROJECT</option>
                    <option value="WORKSPACE">WORKSPACE</option>
                    <option value="ORGANIZATION">ORGANIZATION</option>
                  </select>
                </label>
              )}
            </div>

            {detail.versions.length > 0 && (
              <div className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
                <h4 className="type-heading-s">Version History</h4>
                {detail.versions.map((v) => (
                  <div key={v.id} className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/50 border border-[var(--color-border-subtle)] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="type-label">v{v.versionNumber} — {v.originalFileName}</div>
                      <div className="type-mono-s text-[var(--color-text-muted)] truncate">SHA-256: {v.sha256}</div>
                      <div className="type-body-s text-[var(--color-text-muted)]">{v.versionNotes} · {v.uploadedByName}</div>
                    </div>
                    {detail.evidence.myCapabilities?.includes('DOWNLOAD') && (
                      <Button variant="secondary" onClick={async () => {
                        const r = await downloadCollabEvidence(detail.evidence.id, v.originalFileName || 'file', v.versionNumber);
                        if (!r.ok) onToast(r.error || 'Download failed.', 'error');
                      }}>
                        <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                ))}
                {detail.evidence.myCapabilities?.includes('MANAGE_SHARING') && detail.evidence.sourceType === 'UPLOAD' && (
                  <form onSubmit={handleAddVersion} className="pt-2 space-y-2">
                    <input type="file" required onChange={(e) => setNewVerFile(e.target.files?.[0] ?? null)} className="block w-full type-body-s" />
                    <input type="text" value={newVerNotes} onChange={(e) => setNewVerNotes(e.target.value)} placeholder="Version notes (e.g., QA-corrected dataset)" className="w-full px-3 py-1.5 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                    <Button type="submit" variant="secondary" disabled={!newVerFile}>Upload new version</Button>
                  </form>
                )}
              </div>
            )}

            {detail.evidence.myCapabilities?.includes('MANAGE_SHARING') && (
              <>
                <form onSubmit={handleGrant} className="space-y-3 border-t border-[var(--color-border-subtle)] pt-4">
                  <h4 className="type-heading-s flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-[var(--moss-700)]" aria-hidden="true" />
                    Grant Explicit Access
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <select value={granteeType} onChange={(e) => setGranteeType(e.target.value as 'USER' | 'ORGANIZATION' | 'WORKSPACE' | 'PROJECT')} className="px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                      <option value="USER">User (email or ID)</option>
                      <option value="PROJECT">Project ID</option>
                      <option value="WORKSPACE">Workspace ID</option>
                      <option value="ORGANIZATION">Organization ID</option>
                    </select>
                    <input required value={granteeId} onChange={(e) => setGranteeId(e.target.value)} placeholder={granteeType === 'USER' ? 'collaborator@org.edu' : 'Resource ID'} className="px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {ALL_CAPS.map((cap) => (
                      <label key={cap} className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] type-mono-s cursor-pointer">
                        <input
                          type="checkbox"
                          checked={selectedCaps.includes(cap)}
                          onChange={(e) =>
                            setSelectedCaps((prev) => (e.target.checked ? [...prev, cap] : prev.filter((c) => c !== cap)))
                          }
                        />
                        {cap}
                      </label>
                    ))}
                  </div>
                  <input value={grantReason} onChange={(e) => setGrantReason(e.target.value)} placeholder="Reason for access grant (traceable)" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                  <label className="block space-y-1">
                    <span className="type-label">Expiration (optional)</span>
                    <input type="datetime-local" value={grantExpiresAt} onChange={(e) => setGrantExpiresAt(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
                  </label>
                  <Button type="submit" variant="primary">Confirm Permission Grant</Button>
                </form>

                <div className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
                  <h4 className="type-heading-s">Permission Grants ({detail.grants.length})</h4>
                  {detail.grants.length === 0 ? (
                    <p className="type-body-s text-[var(--color-text-muted)]">No explicit grants yet.</p>
                  ) : (
                    detail.grants.map((g) => (
                      <div key={g.id} className="p-3 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="type-label">{g.granteeLabel || g.granteeId}</span>
                          <Badge tone={g.status === 'ACTIVE' ? 'success' : 'error'} text={g.status} />
                        </div>
                        <div className="type-mono-s text-[var(--color-text-muted)]">{g.capabilities.join(', ')}</div>
                        {g.reason && <div className="type-body-s text-[var(--color-text-secondary)]">{g.reason}</div>}
                        {g.expiresAt && <div className="type-mono-s text-[var(--color-text-muted)]">Expires: {new Date(g.expiresAt).toLocaleString()}</div>}
                        {g.status === 'ACTIVE' && (
                          <div className="pt-1">
                            <Button variant="secondary" onClick={() => void handleRevoke(g.id)}>Revoke immediately</Button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <div className="space-y-2 border-t border-[var(--color-border-subtle)] pt-4">
                  <h4 className="type-heading-s">Immutable Permission History</h4>
                  <ul className="space-y-2">
                    {detail.permissionHistory.map((pe) => (
                      <li key={pe.id} className="p-2.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)]/40 type-body-s">
                        <div className="flex items-center justify-between gap-2">
                          <span className="type-mono-s font-medium">{pe.eventType}</span>
                          <span className="type-mono-s text-[var(--color-text-muted)]">{new Date(pe.createdAt).toLocaleString()}</span>
                        </div>
                        <div className="text-[var(--color-text-secondary)]">{pe.actorName} → {pe.targetSummary}</div>
                        {pe.reason && <div className="text-[var(--color-text-muted)]">{pe.reason}</div>}
                      </li>
                    ))}
                  </ul>
                </div>
              </>
            )}
          </div>
        )}
      </Drawer>
    </div>
  );
};
