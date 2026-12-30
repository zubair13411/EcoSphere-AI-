import React, { useState } from 'react';
import { CheckCircle2, GitBranch, Plus, Target } from 'lucide-react';
import { Badge, Button, ProgressBar } from '../../components/ui';
import { collabRequest } from './collaborationService';

interface ProjectOption { id: string; name: string }
interface MilestoneRow {
  id: string;
  projectId: string;
  projectName?: string;
  title: string;
  description: string;
  dueDate: string | null;
  status: string;
  ownerName?: string;
  requiresEvidence: boolean;
  requiresLeadApproval: boolean;
  progressPercent: number | null;
  totalTasks: number;
  completedTasks: number;
  linkedEvidenceCount: number;
}
interface TaskRow {
  id: string;
  projectId: string;
  projectName?: string;
  milestoneId: string | null;
  milestoneTitle?: string | null;
  title: string;
  description: string;
  primaryOwnerUserId?: string;
  primaryOwnerName?: string;
  priority: string;
  status: string;
  dueDate: string | null;
  blockedBy?: Array<{ taskId: string; title: string; status: string }>;
}

const BOARD_STATUSES = ['BACKLOG', 'TODO', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'DONE'] as const;

export const CollaborationTasksTab: React.FC<{
  projects: ProjectOption[];
  milestones: MilestoneRow[];
  tasks: TaskRow[];
  currentUserId: string;
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}> = ({ projects, milestones, tasks, currentUserId, onRefresh, onToast }) => {
  const [viewMode, setViewMode] = useState<'list' | 'board'>('list');
  const [mineOnly, setMineOnly] = useState(false);
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [milestoneId, setMilestoneId] = useState('');
  const [priority, setPriority] = useState('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const [depTaskId, setDepTaskId] = useState('');
  const [depTargetId, setDepTargetId] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    const res = await collabRequest('/tasks', {
      method: 'POST',
      body: {
        projectId: projectId || projects[0]?.id,
        milestoneId: milestoneId || null,
        title,
        description,
        priority,
        dueDate: dueDate || null,
      },
    });
    if (!res.ok) {
      setFormErr(res.error?.message || 'Unable to create task.');
      return;
    }
    onToast('Task created and assigned.');
    setTitle('');
    setDescription('');
    setDueDate('');
    setShowCreate(false);
    onRefresh();
  };

  const handleStatusChange = async (taskId: string, nextStatus: string) => {
    const res = await collabRequest(`/tasks/${taskId}`, {
      method: 'PATCH',
      body: { status: nextStatus },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Status transition denied.', 'error');
      return;
    }
    onToast(`Task moved to ${nextStatus}.`);
    onRefresh();
  };

  const handleAddDep = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!depTaskId || !depTargetId) return;
    const res = await collabRequest(`/tasks/${depTaskId}/dependencies`, {
      method: 'POST',
      body: { dependsOnTaskId: depTargetId },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Dependency rejected.', 'error');
      return;
    }
    onToast('Task dependency recorded.');
    setDepTaskId('');
    setDepTargetId('');
    onRefresh();
  };

  const filtered = tasks.filter((t) => {
    if (projectFilter && t.projectId !== projectFilter) return false;
    if (statusFilter && t.status !== statusFilter) return false;
    if (priorityFilter && t.priority !== priorityFilter) return false;
    if (mineOnly && t.primaryOwnerUserId !== currentUserId) return false;
    return true;
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <select aria-label="Filter tasks by project" value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)} className="px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
            <option value="">All projects</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          <select aria-label="Filter tasks by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
            <option value="">All statuses</option>
            {BOARD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select aria-label="Filter tasks by priority" value={priorityFilter} onChange={(e) => setPriorityFilter(e.target.value)} className="px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
            <option value="">All priorities</option>
            {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <div className="flex rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] overflow-hidden">
            <button type="button" onClick={() => setViewMode('list')} className={`px-3 py-1.5 type-label cursor-pointer ${viewMode === 'list' ? 'bg-[var(--color-bg-selected)] text-[var(--color-text-primary)]' : 'bg-[var(--color-bg-surface)] text-[var(--color-text-muted)]'}`}>List</button>
            <button type="button" onClick={() => setViewMode('board')} className={`px-3 py-1.5 type-label cursor-pointer ${viewMode === 'board' ? 'bg-[var(--color-bg-selected)] text-[var(--color-text-primary)]' : 'bg-[var(--color-bg-surface)] text-[var(--color-text-muted)]'}`}>Board</button>
          </div>
          <label className="inline-flex items-center gap-1.5 px-2 type-body-s cursor-pointer">
            <input type="checkbox" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} />
            My focus
          </label>
        </div>
        <Button variant="primary" onClick={() => setShowCreate((v) => !v)} disabled={projects.length === 0}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Task
        </Button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-4">
          <h3 className="type-heading-s">Create Research Task</h3>
          {formErr && <p role="alert" className="type-body-s text-[var(--color-error)]">{formErr}</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Project</span>
              <select required value={projectId || projects[0]?.id || ''} onChange={(e) => setProjectId(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Task title</span>
              <input required minLength={2} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Collect upstream turbidity replicates" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Milestone (optional)</span>
              <select value={milestoneId} onChange={(e) => setMilestoneId(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                <option value="">Unlinked</option>
                {milestones.filter((m) => m.projectId === (projectId || projects[0]?.id)).map((m) => (
                  <option key={m.id} value={m.id}>{m.title}</option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="type-label">Priority</span>
                <select value={priority} onChange={(e) => setPriority(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                  {['LOW', 'MEDIUM', 'HIGH', 'URGENT'].map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="type-label">Due date</span>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
              </label>
            </div>
          </div>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Deliverables and protocol instructions" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Task</Button>
          </div>
        </form>
      )}

      {tasks.length >= 2 && (
        <form onSubmit={handleAddDep} className="bg-[var(--color-bg-sunken)]/50 border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-3.5 flex flex-wrap items-center gap-2">
          <GitBranch className="h-4 w-4 text-[var(--moss-700)] shrink-0" aria-hidden="true" />
          <span className="type-label">Link dependency:</span>
          <select value={depTaskId} onChange={(e) => setDepTaskId(e.target.value)} className="px-2.5 py-1.5 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
            <option value="">Blocked task…</option>
            {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
          <span className="type-body-s text-[var(--color-text-muted)]">depends on</span>
          <select value={depTargetId} onChange={(e) => setDepTargetId(e.target.value)} className="px-2.5 py-1.5 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
            <option value="">Upstream task…</option>
            {tasks.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
          <Button type="submit" variant="secondary" disabled={!depTaskId || !depTargetId}>Add dependency</Button>
        </form>
      )}

      {filtered.length === 0 ? (
        <div className="p-10 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
          <p className="type-heading-s">No matching research tasks</p>
          <p className="type-body-s text-[var(--color-text-muted)] mt-1">Create a task in an active project or clear your filters.</p>
        </div>
      ) : viewMode === 'list' ? (
        <div className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/60">
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Task</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Project / Milestone</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Primary Owner</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Priority</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Due</th>
                <th className="py-2.5 px-4 type-eyebrow text-[var(--color-text-muted)]">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => (
                <tr key={t.id} className="border-b border-[var(--color-border-subtle)] last:border-b-0">
                  <td className="py-3 px-4">
                    <div className="type-label text-[var(--color-text-primary)]">{t.title}</div>
                    {(t.blockedBy ?? []).filter((b) => b.status !== 'DONE').length > 0 && (
                      <div className="type-mono-s text-[var(--color-warning)] mt-0.5">
                        Blocked by: {(t.blockedBy ?? []).filter((b) => b.status !== 'DONE').map((b) => b.title).join(', ')}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-4 type-body-s">
                    {t.projectName}
                    {t.milestoneTitle && <div className="text-[var(--color-text-muted)]">{t.milestoneTitle}</div>}
                  </td>
                  <td className="py-3 px-4 type-body-s">{t.primaryOwnerName || '—'}</td>
                  <td className="py-3 px-4"><Badge tone={t.priority === 'URGENT' || t.priority === 'HIGH' ? 'warning' : 'neutral'} text={t.priority} /></td>
                  <td className="py-3 px-4 type-mono-s text-[var(--color-text-muted)]">{t.dueDate || '—'}</td>
                  <td className="py-3 px-4">
                    <select
                      aria-label={`Status for ${t.title}`}
                      value={t.status}
                      onChange={(e) => void handleStatusChange(t.id, e.target.value)}
                      className="px-2 py-1 rounded-[var(--radius-xs)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-mono-s"
                    >
                      {BOARD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3">
          {BOARD_STATUSES.map((col) => {
            const colTasks = filtered.filter((t) => t.status === col);
            return (
              <div key={col} className="bg-[var(--color-bg-sunken)]/60 border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="type-eyebrow text-[var(--color-text-muted)]">{col.replace('_', ' ')}</span>
                  <span className="type-mono-s text-[var(--color-text-muted)]">{colTasks.length}</span>
                </div>
                {colTasks.map((t) => (
                  <div key={t.id} className="p-2.5 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)] space-y-1.5">
                    <div className="type-label text-[var(--color-text-primary)]">{t.title}</div>
                    <div className="type-body-s text-[var(--color-text-muted)]">{t.primaryOwnerName}</div>
                    <select
                      aria-label={`Move ${t.title}`}
                      value={t.status}
                      onChange={(e) => void handleStatusChange(t.id, e.target.value)}
                      className="w-full px-1.5 py-1 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] type-mono-s"
                    >
                      {BOARD_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const CollaborationMilestonesTab: React.FC<{
  projects: ProjectOption[];
  milestones: MilestoneRow[];
  onRefresh: () => void;
  onToast: (msg: string, tone?: 'success' | 'error') => void;
}> = ({ projects, milestones, onRefresh, onToast }) => {
  const [showCreate, setShowCreate] = useState(false);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [requiresEvidence, setRequiresEvidence] = useState(false);
  const [requiresLeadApproval, setRequiresLeadApproval] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const res = await collabRequest('/milestones', {
      method: 'POST',
      body: {
        projectId: projectId || projects[0]?.id,
        title,
        description,
        dueDate: dueDate || null,
        requiresEvidence,
        requiresLeadApproval,
      },
    });
    if (!res.ok) {
      setErr(res.error?.message || 'Unable to create milestone.');
      return;
    }
    onToast('Milestone created.');
    setTitle('');
    setDescription('');
    setDueDate('');
    setShowCreate(false);
    onRefresh();
  };

  const handleComplete = async (msId: string, nextStatus: string) => {
    const res = await collabRequest(`/milestones/${msId}`, {
      method: 'PATCH',
      body: { status: nextStatus },
    });
    if (!res.ok) {
      onToast(res.error?.message || 'Milestone update blocked.', 'error');
      return;
    }
    onToast(`Milestone marked ${nextStatus}.`);
    onRefresh();
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-between items-center">
        <p className="type-body-s text-[var(--color-text-secondary)]">
          Progress percentages are calculated strictly from linked PostgreSQL task records (never hardcoded).
        </p>
        <Button variant="primary" onClick={() => setShowCreate((v) => !v)} disabled={projects.length === 0}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          New Milestone
        </Button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-4">
          <h3 className="type-heading-s">Create Research Milestone</h3>
          {err && <p role="alert" className="type-body-s text-[var(--color-error)]">{err}</p>}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="type-label">Project</span>
              <select required value={projectId || projects[0]?.id || ''} onChange={(e) => setProjectId(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s">
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1">
              <span className="type-label">Title</span>
              <input required minLength={2} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Baseline sampling campaign complete" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
            <label className="block space-y-1">
              <span className="type-label">Target due date</span>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
            </label>
          </div>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Milestone deliverables and verification criteria" className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] type-body-s" />
          <div className="flex flex-wrap gap-4 type-body-s">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={requiresEvidence} onChange={(e) => setRequiresEvidence(e.target.checked)} />
              Require linked evidence before completion
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={requiresLeadApproval} onChange={(e) => setRequiresLeadApproval(e.target.checked)} />
              Require lead/admin approval
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button type="submit" variant="primary">Create Milestone</Button>
          </div>
        </form>
      )}

      {milestones.length === 0 ? (
        <div className="p-10 text-center bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)]">
          <Target className="h-6 w-6 text-[var(--color-text-muted)] mx-auto mb-2" aria-hidden="true" />
          <p className="type-heading-s">No milestones yet</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {milestones.map((m) => (
            <div key={m.id} className="bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-m)] p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h4 className="type-heading-s text-[var(--color-text-primary)]">{m.title}</h4>
                  <p className="type-body-s text-[var(--color-text-muted)]">{m.projectName} · Due {m.dueDate || 'Unscheduled'}</p>
                </div>
                <Badge tone={m.status === 'COMPLETED' ? 'success' : m.status === 'AT_RISK' ? 'error' : 'neutral'} text={m.status} />
              </div>
              {m.description && <p className="type-body-s text-[var(--color-text-secondary)]">{m.description}</p>}
              {m.progressPercent === null ? (
                <p className="type-mono-s text-[var(--color-text-muted)]">Insufficient data — no linked tasks yet</p>
              ) : (
                <ProgressBar value={m.progressPercent} max={100} label={`${m.completedTasks} of ${m.totalTasks} tasks done`} />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="type-mono-s text-[var(--color-text-muted)]">
                  Evidence: {m.linkedEvidenceCount}
                  {m.requiresEvidence ? ' (req)' : ''}
                  {m.requiresLeadApproval ? ' · Lead approval req' : ''}
                </span>
                {m.status !== 'COMPLETED' && m.status !== 'CANCELLED' && (
                  <Button variant="secondary" onClick={() => void handleComplete(m.id, 'COMPLETED')}>
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Mark Completed
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
