import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, Shield, UserCheck, XCircle } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { ROLE_LABELS, type Role } from '../../app/roles';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Panel,
  TextField,
  useToast,
} from '../../components/ui';
import { apiRequest } from '../../services/apiClient';

interface AdminUserRow {
  uid: string;
  email: string;
  displayName: string;
  onboardingStatus?: string;
  createdAt: string;
  updatedAt: string;
  roles: Role[];
}

interface RoleAccessRequestRow {
  id: string;
  requesterUid: string;
  requesterDisplay: string;
  requestedRole: 'researcher' | 'reviewer';
  rationale: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: string;
  updatedAt: string;
}

const ASSIGNABLE_ROLES: Role[] = ['member', 'researcher', 'reviewer', 'admin'];

export const AdminUsersPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isDemoMode, emailVerified, refreshBackendPrincipal } = useAuth();
  const { pushToast } = useToast();

  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [roleRequests, setRoleRequests] = useState<RoleAccessRequestRow[]>([]);
  const [auditReason, setAuditReason] = useState('Verified administrator role governance update');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (isDemoMode || !emailVerified) {
      setIsLoading(false);
      setUsers([]);
      setRoleRequests([]);
      return;
    }

    setIsLoading(true);
    setError(null);
    const res = await apiRequest<{
      users: AdminUserRow[];
      roleRequests: RoleAccessRequestRow[];
    }>('/admin/users', { requireAuth: true });

    if (!res.ok) {
      setError(res.error?.message || 'Unable to load server user directory.');
    } else {
      setUsers(res.data?.users ?? []);
      setRoleRequests(res.data?.roleRequests ?? []);
    }
    setIsLoading(false);
  }, [emailVerified, isDemoMode]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleToggleRole = async (uid: string, role: Role, currentlyHas: boolean) => {
    const action = currentlyHas ? 'revoke' : 'grant';
    setBusyKey(`${uid}:${role}`);
    const res = await apiRequest<{ uid: string; roles: Role[] }>(`/admin/users/${uid}/roles`, {
      method: 'POST',
      requireAuth: true,
      body: {
        role,
        action,
        reason: auditReason.trim() || `Administrator ${action}ed ${role}`,
      },
    });
    setBusyKey(null);

    if (!res.ok || !res.data?.roles) {
      pushToast({ tone: 'error', message: res.error?.message || 'Role update failed.' });
      return;
    }

    setUsers((prev) => prev.map((u) => (u.uid === uid ? { ...u, roles: res.data!.roles } : u)));
    await refreshBackendPrincipal();
    pushToast({
      tone: 'success',
      message: `${ROLE_LABELS[role]} ${action === 'grant' ? 'granted' : 'revoked'} and logged to audit trail.`,
    });
  };

  const handleRequestDecision = async (reqRow: RoleAccessRequestRow, decision: 'APPROVED' | 'REJECTED') => {
    setBusyKey(reqRow.id);
    const res = await apiRequest<{ request: RoleAccessRequestRow }>(
      `/admin/role-requests/${reqRow.id}/decision`,
      {
        method: 'POST',
        requireAuth: true,
        body: { decision },
      },
    );

    if (!res.ok) {
      setBusyKey(null);
      pushToast({ tone: 'error', message: res.error?.message || 'Unable to record decision.' });
      return;
    }

    if (decision === 'APPROVED') {
      await apiRequest(`/admin/users/${reqRow.requesterUid}/roles`, {
        method: 'POST',
        requireAuth: true,
        body: {
          role: reqRow.requestedRole,
          action: 'grant',
          reason: `Approved access request ${reqRow.id}`,
        },
      });
    }

    setBusyKey(null);
    pushToast({ tone: 'success', message: `Access request ${decision.toLowerCase()}.` });
    void loadData();
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        {(isDemoMode || !emailVerified) && (
          <Alert
            tone="info"
            title="Live server RBAC requires verified Firebase Administrator session"
            message="Sign in with a verified Administrator Firebase account to inspect live database users and grant or revoke server roles."
          />
        )}

        <Panel
          eyebrow="Server-Enforced RBAC"
          title="Users & Role Assignments"
          isLoading={isLoading}
          error={error ?? undefined}
          onRetry={() => void loadData()}
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leadingIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void loadData()}
            >
              Refresh directory
            </Button>
          }
          footer="All role changes execute server-side in SQLite and write an immutable entry into the administration audit log."
        >
          <div className="space-y-4">
            <TextField
              label="Audit trail reason for role updates"
              value={auditReason}
              onChange={(e) => setAuditReason(e.target.value)}
            />

            {users.length === 0 ? (
              <EmptyState
                title="No live server user records loaded"
                reason={
                  isDemoMode
                    ? 'Sign in with an authenticated Administrator session on /sign-in to manage live accounts.'
                    : 'Signed-in Firebase users automatically register into the SQLite user directory upon their first authenticated API call.'
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse type-body-s">
                  <thead>
                    <tr className="border-b border-[var(--color-border-strong)] text-[var(--color-text-muted)]">
                      <th className="py-2.5 pr-4 font-medium">User / Email</th>
                      <th className="py-2.5 pr-4 font-medium">Active Roles</th>
                      <th className="py-2.5 font-medium">Grant / Revoke</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--color-border-subtle)]">
                    {users.map((u) => (
                      <tr key={u.uid}>
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-[var(--color-text-primary)]">
                            {u.displayName}
                          </div>
                          <div className="text-[12px] text-[var(--color-text-muted)]">
                            {u.email} · {u.uid}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex flex-wrap gap-1.5">
                            {u.roles.map((r) => (
                              <Badge
                                key={r}
                                text={ROLE_LABELS[r]}
                                tone={r === 'admin' ? 'warning' : 'info'}
                                size="sm"
                                icon={<Shield className="h-3 w-3" />}
                              />
                            ))}
                          </div>
                        </td>
                        <td className="py-3">
                          <div className="flex flex-wrap gap-1.5">
                            {ASSIGNABLE_ROLES.filter((r) => r !== 'member').map((role) => {
                              const hasRole = u.roles.includes(role);
                              return (
                                <Button
                                  key={role}
                                  type="button"
                                  size="sm"
                                  variant={hasRole ? 'danger' : 'secondary'}
                                  isLoading={busyKey === `${u.uid}:${role}`}
                                  onClick={() => void handleToggleRole(u.uid, role, hasRole)}
                                >
                                  {hasRole ? `Revoke ${role}` : `Grant ${role}`}
                                </Button>
                              );
                            })}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Panel>

        <Panel
          eyebrow="Escalation Governance"
          title={`Pending & Processed Role Access Requests (${roleRequests.length})`}
          actions={<UserCheck className="h-4 w-4 text-[var(--color-action-primary)]" />}
        >
          {roleRequests.length === 0 ? (
            <EmptyState
              title="No role access requests recorded"
              reason="Requests submitted by members in Account Settings appear here for administrator approval."
            />
          ) : (
            <ul className="space-y-3">
              {roleRequests.map((reqRow) => (
                <li
                  key={reqRow.id}
                  className="p-3.5 rounded-[var(--radius-s)] border border-[var(--color-border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3 type-body-s"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[var(--color-text-primary)]">
                        {reqRow.requesterDisplay}
                      </span>
                      <Badge text={`Requested: ${reqRow.requestedRole}`} tone="info" size="sm" />
                      <Badge
                        text={reqRow.status}
                        tone={
                          reqRow.status === 'APPROVED'
                            ? 'success'
                            : reqRow.status === 'REJECTED'
                              ? 'error'
                              : 'warning'
                        }
                        size="sm"
                      />
                    </div>
                    <p className="text-[var(--color-text-secondary)]">{reqRow.rationale}</p>
                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      UID: {reqRow.requesterUid} · Submitted {reqRow.createdAt.slice(0, 19).replace('T', ' ')} UTC
                    </p>
                  </div>

                  {reqRow.status === 'PENDING' && (
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <Button
                        type="button"
                        variant="primary"
                        size="sm"
                        leadingIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                        isLoading={busyKey === reqRow.id}
                        onClick={() => void handleRequestDecision(reqRow, 'APPROVED')}
                      >
                        Approve &amp; Grant
                      </Button>
                      <Button
                        type="button"
                        variant="danger"
                        size="sm"
                        leadingIcon={<XCircle className="h-3.5 w-3.5" />}
                        isLoading={busyKey === reqRow.id}
                        onClick={() => void handleRequestDecision(reqRow, 'REJECTED')}
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </AppShell>
  );
};
