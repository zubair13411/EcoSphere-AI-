import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Compass, RefreshCw, ShieldAlert, Wrench } from 'lucide-react';
import { sanitizeReturnTo } from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import { ROLE_LABELS, formatRequiredRolesMessage, type Role } from '../../app/roles';
import { PublicShell } from '../../components/layout';
import { Badge, Button, ErrorState, OfflineBanner, Panel, useToast } from '../../components/ui';

const SystemFrame: React.FC<{
  title: string;
  eyebrow: string;
  children: React.ReactNode;
}> = ({ title, eyebrow, children }) => (
  <PublicShell hideFooter>
    <div className="max-w-2xl mx-auto py-6 md:py-10 space-y-6">
      <div className="space-y-2">
        <p className="type-eyebrow text-[var(--color-text-accent)]">{eyebrow}</p>
        <h1 tabIndex={-1} className="type-display-m text-[var(--color-text-primary)] outline-none">
          {title}
        </h1>
      </div>
      {children}
    </div>
  </PublicShell>
);

export const NotFoundPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const location = useLocation();

  return (
    <SystemFrame eyebrow="Error 404" title="Page not found">
      <Panel>
        <div className="space-y-4">
          <p className="type-body-m text-[var(--color-text-secondary)]">
            No page exists at <code className="type-mono-s">{location.pathname}</code>. Check the
            web address or use one of the main destinations below.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to={isAuthenticated ? '/app' : '/'}>
              <Button variant="primary">
                {isAuthenticated ? 'Go to Dashboard' : 'Go to Home'}
              </Button>
            </Link>
            <Link to="/explore">
              <Button variant="secondary" leadingIcon={<Compass className="h-4 w-4" />}>
                Explore public map
              </Button>
            </Link>
            <Link to="/research">
              <Button variant="tertiary">Research Hub</Button>
            </Link>
          </div>
        </div>
      </Panel>
    </SystemFrame>
  );
};

interface AccessDeniedState {
  requiredRoles?: Role[];
  attemptedPath?: string;
}

export const AccessDeniedPage: React.FC = () => {
  const { isAuthenticated, persona, roles } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  const state = (location.state as AccessDeniedState | null) ?? {};
  const params = new URLSearchParams(location.search);
  const queryRoles = params
    .get('required')
    ?.split(',')
    .filter((r): r is Role => r === 'member' || r === 'researcher' || r === 'reviewer' || r === 'admin');

  const requiredRoles = state.requiredRoles ?? (queryRoles && queryRoles.length > 0 ? queryRoles : undefined);
  const attemptedPath = sanitizeReturnTo(state.attemptedPath ?? params.get('from'), '');
  const message = formatRequiredRolesMessage(requiredRoles);

  return (
    <SystemFrame eyebrow="Access Restricted" title="Access Denied">
      <ErrorState
        kind="permission"
        variant="panel"
        title="Permission required"
        message={
          attemptedPath
            ? `${message} Requested path: ${attemptedPath}.`
            : message
        }
        secondaryAction={{
          label: isAuthenticated ? 'Request role access' : 'Go to sign in',
          onClick: () =>
            navigate(
              isAuthenticated
                ? '/app/settings/account'
                : '/sign-in',
            ),
        }}
      />

      <Panel title="Current session & navigation">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 type-body-s">
            <ShieldAlert className="h-4 w-4 text-[var(--color-warning)] shrink-0" aria-hidden="true" />
            <span className="text-[var(--color-text-secondary)]">Current persona:</span>
            <strong className="text-[var(--color-text-primary)]">{persona.label}</strong>
            {roles.map((r) => (
              <Badge key={r} text={ROLE_LABELS[r]} tone="neutral" size="sm" />
            ))}
          </div>

          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              leadingIcon={<ArrowLeft className="h-4 w-4" />}
              onClick={() => navigate(-1)}
            >
              Go back
            </Button>
            <Link to={isAuthenticated ? '/app' : '/'}>
              <Button variant="primary">
                {isAuthenticated ? 'Return to Dashboard' : 'Return home'}
              </Button>
            </Link>
          </div>
        </div>
      </Panel>

    </SystemFrame>
  );
};

export const SessionExpiredPage: React.FC = () => {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const returnTo = sanitizeReturnTo(params.get('returnTo'), '/app');

  return (
    <SystemFrame eyebrow="Session Status" title="Session Expired">
      <Panel>
        <div className="space-y-4">
          <p className="type-body-m text-[var(--color-text-secondary)]">
            Your session timed out for security. Sign in again to return to{' '}
            <code className="type-mono-s">{returnTo}</code>.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link to={`/sign-in?returnTo=${encodeURIComponent(returnTo)}`}>
              <Button variant="primary">Sign in again</Button>
            </Link>
            <Link to="/">
              <Button variant="secondary">Return to public site</Button>
            </Link>
          </div>
        </div>
      </Panel>
    </SystemFrame>
  );
};

export const ErrorPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const { pushToast } = useToast();

  return (
    <SystemFrame eyebrow="Application Recovery" title="Something Went Wrong">
      <ErrorState
        kind="server"
        variant="panel"
        referenceId="ERR-PHASE2"
        message="An unexpected application error occurred. No environmental data was altered."
        onRetry={() =>
          pushToast({
            tone: 'info',
            message: 'Retry triggered (Phase 2 recovery view).',
          })
        }
        secondaryAction={{
          label: isAuthenticated ? 'Go to Dashboard' : 'Return home',
          onClick: () => navigate(isAuthenticated ? '/app' : '/'),
        }}
      />
    </SystemFrame>
  );
};

export const OfflinePage: React.FC = () => {
  const navigate = useNavigate();
  const { pushToast } = useToast();
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;

  return (
    <SystemFrame eyebrow="Connectivity" title="Offline">
      <OfflineBanner
        isRestored={isOnline}
        onRetry={() =>
          pushToast({
            tone: isOnline ? 'success' : 'warning',
            message: isOnline
              ? 'Browser reports an active connection.'
              : 'Still offline. Waiting for connectivity.',
          })
        }
      />

      <ErrorState
        kind="network"
        variant="panel"
        title="No cached view available"
        message="You appear to be offline and this screen has not been cached yet. Connect to the internet and retry."
        onRetry={() =>
          pushToast({
            tone: isOnline ? 'success' : 'warning',
            message: isOnline
              ? 'Connection available — returning to previous route.'
              : 'Still offline in browser.',
          })
        }
        secondaryAction={{
          label: 'Return home',
          onClick: () => navigate('/'),
        }}
      />
    </SystemFrame>
  );
};

export const MaintenancePage: React.FC = () => {
  const { pushToast } = useToast();

  return (
    <SystemFrame eyebrow="Service Notice" title="Planned Maintenance">
      <Panel
        variant="editorial"
        eyebrow="Scheduled window"
        title="EcoSphere AI is undergoing brief maintenance"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3">
            <Wrench className="h-5 w-5 text-[var(--color-text-accent)] shrink-0 mt-0.5" aria-hidden="true" />
            <p className="type-body-m text-[var(--color-text-secondary)]">
              Monitoring ingestion queues and historical archives are temporarily read-only during
              scheduled maintenance. Please check again shortly.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="primary"
              leadingIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() =>
                pushToast({
                  tone: 'info',
                  message: 'Status checked — returning to normal operation in Phase 2 prototype.',
                })
              }
            >
              Check again
            </Button>
            <Link to="/">
              <Button variant="secondary">Return to Home</Button>
            </Link>
          </div>
        </div>
      </Panel>
    </SystemFrame>
  );
};
