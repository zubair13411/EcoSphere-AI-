import React, { useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { RouteMeta } from '../../app/routeCatalog';
import type { PersonaKey } from '../../app/roles';
import { AuthShell } from '../../components/layout';
import { Alert, Button, Panel, TextField } from '../../components/ui';

function sanitizeReturnTo(raw: string | null): string {
  if (!raw) return '/app';
  if (raw.startsWith('/') && !raw.startsWith('//')) {
    return raw;
  }
  return '/app';
}

export const AuthPlaceholderPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [passphrase, setPassphrase] = useState('');

  const returnTo = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return sanitizeReturnTo(params.get('returnTo'));
  }, [location.search]);

  const handleDemoRoleSelected = (key: PersonaKey) => {
    if (key !== 'visitor') {
      navigate(returnTo, { replace: true });
    }
  };

  if (routeMeta.id === 'auth-sign-in') {
    return (
      <AuthShell
        title={routeMeta.title}
        subtitle="Access your EcoSphere AI workspace using the role switcher below."
      >
        <div className="space-y-5">
          {returnTo !== '/app' && (
            <Alert
              tone="info"
              title="Sign-in required"
              message={`Choose a signed-in role below to continue to ${returnTo}.`}
            />
          )}

          <Panel eyebrow="Phase 5 preview" title="Account sign-in fields">
            <form
              onSubmit={(e) => e.preventDefault()}
              className="space-y-4"
              aria-label="Preview sign-in form"
            >
              <TextField
                label="Email address"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.org"
                disabled
              />
              <TextField
                label="Passphrase"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Minimum 10 characters"
                disabled
              />
              <Button type="submit" variant="secondary" fullWidth disabled>
                Sign in with email (activates in Phase 5)
              </Button>
            </form>
            <div className="mt-4 pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2 type-body-s">
              <Link to="/forgot-password" className="text-[var(--color-link)] hover:underline">
                Forgot password?
              </Link>
              <Link to="/sign-up" className="text-[var(--color-link)] hover:underline">
                Create account
              </Link>
            </div>
          </Panel>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={routeMeta.title} subtitle={routeMeta.purpose}>
      <div className="space-y-5">
        <Panel eyebrow={`Route ${routeMeta.path}`} title="Phase 2 authentication route shell">
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Intended access: <strong className="text-[var(--color-text-primary)]">{routeMeta.accessLabel}</strong>.
              Full interactive authentication flows connect when real account persistence is wired;
              use <Link to="/sign-in" className="text-[var(--color-link)] underline">Sign in</Link> to
              test workspace roles right now.
            </p>

            <div className="flex flex-wrap gap-2.5">
              {routeMeta.id === 'auth-sign-up' && (
                <>
                  <Link to="/verify-email">
                    <Button variant="primary">Continue to email verification</Button>
                  </Link>
                  <Link to="/sign-in">
                    <Button variant="secondary">Already have an account</Button>
                  </Link>
                </>
              )}
              {routeMeta.id === 'auth-verify-email' && (
                <>
                  <Link to="/sign-in">
                    <Button variant="primary">Proceed to Sign in</Button>
                  </Link>
                  <Link to="/app">
                    <Button variant="secondary">Open workspace</Button>
                  </Link>
                </>
              )}
              {routeMeta.id === 'auth-forgot-password' && (
                <>
                  <Link to="/reset-password">
                    <Button variant="primary">Open reset password step</Button>
                  </Link>
                  <Link to="/sign-in">
                    <Button variant="secondary">Back to Sign in</Button>
                  </Link>
                </>
              )}
              {routeMeta.id === 'auth-reset-password' && (
                <Link to="/sign-in">
                  <Button variant="primary">Return to Sign in</Button>
                </Link>
              )}
            </div>
          </div>
        </Panel>
      </div>
    </AuthShell>
  );
};
