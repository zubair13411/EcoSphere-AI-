import React, { useState } from 'react';
import { KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { Button } from '../../components/ui';
import { collabRequest, setCollabSessionToken, type CollabStatusSummary, type CollabUserSummary } from './collaborationService';

export interface CollaborationAuthPanelProps {
  status: CollabStatusSummary | null;
  onAuthenticated: (user: CollabUserSummary) => void;
}

export const CollaborationAuthPanel: React.FC<CollaborationAuthPanelProps> = ({
  status,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [affiliation, setAffiliation] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    const res = await collabRequest<{ sessionToken: string; user: CollabUserSummary }>('/auth/login', {
      method: 'POST',
      skipAuthHeader: true,
      body: { email, password },
    });
    setSubmitting(false);
    if (!res.ok || !res.data) {
      setError(res.error?.message || 'Unable to sign in.');
      return;
    }
    setCollabSessionToken(res.data.sessionToken);
    onAuthenticated(res.data.user);
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    const res = await collabRequest<{ sessionToken: string; user: CollabUserSummary }>('/auth/register', {
      method: 'POST',
      skipAuthHeader: true,
      body: { email, password, displayName, affiliation },
    });
    setSubmitting(false);
    if (!res.ok || !res.data) {
      setError(res.error?.message || 'Unable to register account.');
      return;
    }
    setCollabSessionToken(res.data.sessionToken);
    onAuthenticated(res.data.user);
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    const res = await collabRequest<{ message: string }>('/auth/password-reset/request', {
      method: 'POST',
      skipAuthHeader: true,
      body: { email },
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error?.message || 'Unable to process password reset request.');
      return;
    }
    setNotice(res.data?.message || 'Password reset request processed.');
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);
    const res = await collabRequest<{ message: string }>('/auth/password-reset/confirm', {
      method: 'POST',
      skipAuthHeader: true,
      body: { token: resetToken, newPassword },
    });
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error?.message || 'Invalid or expired reset token.');
      return;
    }
    setNotice(res.data?.message || 'Password updated. Sign in with your new password.');
    setMode('login');
    setResetToken('');
    setNewPassword('');
  };

  return (
    <div className="max-w-3xl mx-auto py-6">
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 items-start">
        <div className="lg:col-span-3 bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] rounded-[var(--radius-l)] p-6 space-y-5">
          <div>
            <p className="type-eyebrow text-[var(--color-text-accent)]">Open-Source Collaboration Identity</p>
            <h2 className="type-display-s text-[var(--color-text-primary)] mt-1">
              {mode === 'login'
                ? 'Sign in to Research Portal'
                : mode === 'register'
                  ? 'Create Collaboration Account'
                  : 'Reset Account Password'}
            </h2>
            <p className="type-body-s text-[var(--color-text-secondary)] mt-1">
              Protected with Argon2id password hashing and PostgreSQL-persisted SHA-256 sessions.
            </p>
          </div>

          <div role="tablist" aria-label="Authentication mode" className="flex gap-1 p-1 rounded-[var(--radius-m)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)]">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => { setMode('login'); setError(null); setNotice(null); }}
              className={`flex-1 py-2 px-3 rounded-[var(--radius-s)] type-label cursor-pointer transition-colors ${
                mode === 'login'
                  ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-1)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => { setMode('register'); setError(null); setNotice(null); }}
              className={`flex-1 py-2 px-3 rounded-[var(--radius-s)] type-label cursor-pointer transition-colors ${
                mode === 'register'
                  ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-1)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Register
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'reset'}
              onClick={() => { setMode('reset'); setError(null); setNotice(null); }}
              className={`flex-1 py-2 px-3 rounded-[var(--radius-s)] type-label cursor-pointer transition-colors ${
                mode === 'reset'
                  ? 'bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] shadow-[var(--shadow-1)]'
                  : 'text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]'
              }`}
            >
              Reset
            </button>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-[var(--radius-s)] border border-[var(--color-error)] bg-[var(--color-bg-error)] type-body-s text-[var(--color-error)]">
              {error}
            </div>
          )}
          {notice && (
            <div role="status" className="p-3 rounded-[var(--radius-s)] border border-[var(--sage-300)] bg-[var(--color-bg-selected)] type-body-s text-[var(--moss-800)]">
              {notice}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label htmlFor="f19-login-email" className="block type-label text-[var(--color-text-primary)] mb-1">
                  Institutional or personal email
                </label>
                <input
                  id="f19-login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="researcher@institution.edu"
                  className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                />
              </div>
              <div>
                <label htmlFor="f19-login-password" className="block type-label text-[var(--color-text-primary)] mb-1">
                  Password
                </label>
                <input
                  id="f19-login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                />
              </div>
              <Button type="submit" variant="primary" disabled={submitting} className="w-full">
                <KeyRound className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Signing in…' : 'Sign in with Argon2id'}
              </Button>
            </form>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-4">
              <div>
                <label htmlFor="f19-reg-name" className="block type-label text-[var(--color-text-primary)] mb-1">
                  Full name
                </label>
                <input
                  id="f19-reg-name"
                  type="text"
                  required
                  minLength={2}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Dr. Amina Rahman"
                  className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                />
              </div>
              <div>
                <label htmlFor="f19-reg-email" className="block type-label text-[var(--color-text-primary)] mb-1">
                  Email address
                </label>
                <input
                  id="f19-reg-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="amina@riverlab.org"
                  className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                />
              </div>
              <div>
                <label htmlFor="f19-reg-affiliation" className="block type-label text-[var(--color-text-primary)] mb-1">
                  Institution or group (optional)
                </label>
                <input
                  id="f19-reg-affiliation"
                  type="text"
                  value={affiliation}
                  onChange={(e) => setAffiliation(e.target.value)}
                  placeholder="e.g., HydroLab, Dhaka School Eco Club, Independent"
                  className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                />
              </div>
              <div>
                <label htmlFor="f19-reg-password" className="block type-label text-[var(--color-text-primary)] mb-1">
                  Password (minimum 10 characters)
                </label>
                <input
                  id="f19-reg-password"
                  type="password"
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                />
              </div>
              <Button type="submit" variant="primary" disabled={submitting} className="w-full">
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {submitting ? 'Creating account…' : 'Create collaboration account'}
              </Button>
            </form>
          )}

          {mode === 'reset' && (
            <div className="space-y-5">
              <form onSubmit={handleRequestReset} className="space-y-3">
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  Request a SHA-256 hashed single-use reset token.
                </p>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="account@institution.edu"
                  className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                />
                <Button type="submit" variant="secondary" disabled={submitting}>
                  Request reset token
                </Button>
              </form>
              <div className="border-t border-[var(--color-border-subtle)] pt-4">
                <form onSubmit={handleConfirmReset} className="space-y-3">
                  <p className="type-label text-[var(--color-text-primary)]">Already have a reset token?</p>
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="f19_rst_..."
                    className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-mono-s"
                  />
                  <input
                    type="password"
                    required
                    minLength={10}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="New password (min 10 chars)"
                    className="w-full px-3 py-2 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] text-[var(--color-text-primary)] type-body-s"
                  />
                  <Button type="submit" variant="primary" disabled={submitting}>
                    Confirm password reset
                  </Button>
                </form>
              </div>
            </div>
          )}
        </div>

        <aside className="lg:col-span-2 bg-[var(--color-bg-editorial)] border border-[var(--ivory-200)] rounded-[var(--radius-l)] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[var(--moss-700)]" aria-hidden="true" />
            <h3 className="type-heading-s text-[var(--color-text-primary)]">Portal Security Profile</h3>
          </div>
          <ul className="space-y-2.5 type-body-s text-[var(--color-text-secondary)]">
            <li>
              <strong className="text-[var(--color-text-primary)]">Authentication:</strong> Open-source local credentials hashed with Argon2id (19 MiB, SHA-256 hashed server sessions).
            </li>
            <li>
              <strong className="text-[var(--color-text-primary)]">Database:</strong>{' '}
              <span className="type-mono-s">
                {status ? (status.postgresMode === 'pg-external' ? 'PostgreSQL (external)' : 'PostgreSQL (embedded PGlite)') : 'PostgreSQL'}
              </span>
            </li>
            <li>
              <strong className="text-[var(--color-text-primary)]">EcoSphere identity bridge:</strong> Existing verified EcoSphere accounts map automatically to one canonical collaboration user without duplicates.
            </li>
            {status && !status.emailDeliveryConfigured && (
              <li className="p-2.5 rounded-[var(--radius-s)] bg-[var(--color-bg-surface)] border border-[var(--bronze-300)] text-[var(--bronze-700)]">
                <strong>Email delivery notice:</strong> No SMTP provider is configured. Invitations generate secure one-time tokens directly in the portal; emails are not dispatched.
              </li>
            )}
          </ul>
        </aside>
      </div>
    </div>
  );
};
