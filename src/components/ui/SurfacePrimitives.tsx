import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  FlaskConical,
  Info,
  RotateCcw,
  Sparkles,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react';
import { cn } from '../../utils/ui';
import { Button } from './Button';
import { ErrorState, Skeleton } from './States';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';

/* ==========================================================================
   Badge (§5.6, §14.5, §4.3)
   Icon or shape + text; radius-xs (never pill); sm 20px, md 24px.
   Never signals state by colour alone.
   ========================================================================== */
export type BadgeTone =
  | 'neutral'
  | 'info'
  | 'success'
  | 'warning'
  | 'error'
  | 'inferred'
  | 'simulated'
  | 'risk-low'
  | 'risk-moderate'
  | 'risk-high'
  | 'risk-very-high'
  | 'risk-unknown';

export interface BadgeProps {
  text: string;
  tone?: BadgeTone;
  size?: 'sm' | 'md';
  icon?: React.ReactNode;
  className?: string;
}

const badgeToneClasses: Record<BadgeTone, string> = {
  neutral:
    'bg-[var(--color-bg-sunken)] text-[var(--color-text-secondary)] border-[var(--color-border-strong)]',
  info: 'bg-[var(--color-bg-info)] text-[var(--color-info)] border-[var(--color-info)]/35',
  success:
    'bg-[var(--color-bg-success)] text-[var(--color-success)] border-[var(--color-success)]/35',
  warning:
    'bg-[var(--color-bg-warning)] text-[var(--color-warning)] border-[var(--color-warning)]/35',
  error: 'bg-[var(--color-bg-error)] text-[var(--color-error)] border-[var(--color-error)]/35',
  inferred:
    'bg-[var(--color-bg-inferred)] text-[var(--color-inferred)] border-dashed border-[var(--color-inferred)]/60',
  simulated:
    'bg-[var(--color-bg-simulated)] text-[var(--color-simulated)] border-[var(--color-simulated)]/45 pattern-hatch-simulated',
  'risk-low':
    'bg-[var(--color-bg-success)] text-[var(--color-risk-low)] border-[var(--color-risk-low)]/40',
  'risk-moderate':
    'bg-[var(--color-bg-warning)] text-[var(--color-risk-moderate)] border-[var(--color-risk-moderate)]/40',
  'risk-high':
    'bg-[var(--color-bg-warning)] text-[var(--color-risk-high)] border-[var(--color-risk-high)]/45',
  'risk-very-high':
    'bg-[var(--color-bg-error)] text-[var(--color-risk-very-high)] border-[var(--color-risk-very-high)]/45',
  'risk-unknown':
    'bg-[var(--color-bg-sunken)] text-[var(--color-risk-unknown)] border-dashed border-[var(--color-risk-unknown)]/55',
};

const RiskShapeGlyph: React.FC<{ tone: BadgeTone }> = ({ tone }) => {
  switch (tone) {
    case 'risk-low':
      return (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <circle cx="6" cy="6" r="4" fill="currentColor" />
        </svg>
      );
    case 'risk-moderate':
      return (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M6 1.5L10.5 6L6 10.5L1.5 6L6 1.5Z" fill="currentColor" />
        </svg>
      );
    case 'risk-high':
      return (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M6 1.8L10.8 10H1.2L6 1.8Z" fill="currentColor" />
        </svg>
      );
    case 'risk-very-high':
      return (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path
            d="M4.1 1.5H7.9L10.5 4.1V7.9L7.9 10.5H4.1L1.5 7.9V4.1L4.1 1.5Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'risk-unknown':
      return (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" />
        </svg>
      );
    case 'inferred':
      return (
        <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path d="M6 1.5L10.5 6L6 10.5L1.5 6L6 1.5Z" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      );
    case 'simulated':
      return <FlaskConical className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'info':
      return <Info className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'success':
      return <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'warning':
      return <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />;
    case 'error':
      return <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />;
    default:
      return null;
  }
};

export const Badge: React.FC<BadgeProps> = ({
  text,
  tone = 'neutral',
  size = 'md',
  icon,
  className,
}) => {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 border rounded-[var(--radius-xs)] font-medium whitespace-nowrap shrink-0 tracking-[0.02em]',
        size === 'sm' ? 'h-[20px] px-1.5 text-[11px]' : 'h-[24px] px-2 text-[12px]',
        badgeToneClasses[tone],
        className,
      )}
    >
      {icon ? (
        <span className="inline-flex shrink-0" aria-hidden="true">
          {icon}
        </span>
      ) : (
        <RiskShapeGlyph tone={tone} />
      )}
      <span>{text}</span>
    </span>
  );
};

/* ==========================================================================
   Panel (§14.5)
   Variants: default, editorial (parchment), dark, inferred (dashed edge).
   ========================================================================== */
export interface PanelProps {
  title?: string;
  eyebrow?: string;
  provenanceSummary?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  variant?: 'default' | 'editorial' | 'dark' | 'inferred';
  isLoading?: boolean;
  error?: string;
  onRetry?: () => void;
  children: React.ReactNode;
  className?: string;
}

export const Panel: React.FC<PanelProps> = ({
  title,
  eyebrow,
  provenanceSummary,
  actions,
  footer,
  variant = 'default',
  isLoading = false,
  error,
  onRetry,
  children,
  className,
}) => {
  const variantStyles: Record<NonNullable<PanelProps['variant']>, string> = {
    default: 'bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]',
    editorial: 'bg-[var(--color-bg-editorial)] border border-[var(--color-border-strong)]',
    dark: 'surface-dark bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)]',
    inferred:
      'bg-[var(--color-bg-surface)] border border-dashed border-[var(--color-inferred)]',
  };

  if (isLoading) {
    return <Skeleton shape="panel" className={className} />;
  }

  if (error) {
    return <ErrorState variant="panel" message={error} onRetry={onRetry} className={className} />;
  }

  return (
    <section
      className={cn(
        'rounded-[var(--radius-m)] overflow-hidden min-w-0',
        variantStyles[variant],
        className,
      )}
    >
      {(title || eyebrow || actions || provenanceSummary) && (
        <header className="px-4 py-4 md:px-6 md:py-5 border-b border-[var(--color-border-subtle)] flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-1 min-w-0">
            {eyebrow && (
              <span className="type-eyebrow text-[var(--color-text-accent)]">{eyebrow}</span>
            )}
            {title && (
              <h2 className="type-heading-m text-[var(--color-text-primary)]">{title}</h2>
            )}
            {provenanceSummary && <div className="pt-0.5">{provenanceSummary}</div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2 min-w-0 max-w-full">{actions}</div>}
        </header>
      )}

      <div className="p-4 md:p-6">{children}</div>

      {footer && (
        <footer className="px-4 py-3 md:px-6 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 type-body-s text-[var(--color-text-muted)]">
          {footer}
        </footer>
      )}
    </section>
  );
};

/* ==========================================================================
   Alert (§14.5)
   Four tones; no thick left accent stripe; role="alert" only if urgent.
   ========================================================================== */
export interface AlertProps {
  tone: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message: string;
  action?: { label: string; onClick: () => void };
  onDismiss?: () => void;
  isUrgent?: boolean;
  className?: string;
}

const alertStyles: Record<AlertProps['tone'], { box: string; icon: React.ReactNode }> = {
  info: {
    box: 'bg-[var(--color-bg-info)] border-[var(--color-info)]/35 text-[var(--color-text-primary)]',
    icon: <Info className="h-5 w-5 text-[var(--color-info)] shrink-0 mt-0.5" />,
  },
  success: {
    box: 'bg-[var(--color-bg-success)] border-[var(--color-success)]/35 text-[var(--color-text-primary)]',
    icon: <CheckCircle2 className="h-5 w-5 text-[var(--color-success)] shrink-0 mt-0.5" />,
  },
  warning: {
    box: 'bg-[var(--color-bg-warning)] border-[var(--color-warning)]/40 text-[var(--color-text-primary)]',
    icon: <AlertTriangle className="h-5 w-5 text-[var(--color-warning)] shrink-0 mt-0.5" />,
  },
  error: {
    box: 'bg-[var(--color-bg-error)] border-[var(--color-error)]/40 text-[var(--color-text-primary)]',
    icon: <XCircle className="h-5 w-5 text-[var(--color-error)] shrink-0 mt-0.5" />,
  },
};

export const Alert: React.FC<AlertProps> = ({
  tone,
  title,
  message,
  action,
  onDismiss,
  isUrgent = false,
  className,
}) => {
  const style = alertStyles[tone];
  return (
    <div
      role={isUrgent ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 p-4 rounded-[var(--radius-m)] border',
        style.box,
        className,
      )}
    >
      <span aria-hidden="true">{style.icon}</span>
      <div className="flex-1 min-w-0">
        <p className="type-heading-s text-[var(--color-text-primary)]">{title}</p>
        <p className="type-body-s text-[var(--color-text-secondary)] mt-0.5">{message}</p>
        {action && (
          <div className="mt-2.5">
            <Button variant="secondary" size="sm" onClick={action.onClick}>
              {action.label}
            </Button>
          </div>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] rounded-[var(--radius-xs)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] shrink-0"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );
};

/* ==========================================================================
   DemoBanner & OfflineBanner (§19, §20.8)
   ========================================================================== */
export interface DemoBannerProps {
  className?: string;
}

export const DemoBanner: React.FC<DemoBannerProps> = ({ className }) => {
  const { isShowcaseDemo, showcaseIdentity, resetDemo, exitDemo, setShowExplorerDrawer } = useShowcaseDemo();
  const [resetting, setResetting] = React.useState(false);

  if (!isShowcaseDemo) return null;

  const handleReset = async () => {
    setResetting(true);
    await resetDemo();
    setResetting(false);
  };

  return (
    <div
      role="region"
      aria-label="Demonstration Account Workspace Notice"
      className={cn(
        'w-full bg-[#18181B] text-[#F4F4F2] border-b border-stone-800 px-4 py-1.5 text-xs flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 shadow-sm z-30 select-none',
        className,
      )}
    >
      <div className="flex items-center gap-2 min-w-0 truncate">
        <span className="font-mono font-semibold tracking-wider text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 uppercase shrink-0">
          DEMO ACCOUNT
        </span>
        <span className="font-medium text-stone-200 shrink-0">
          {showcaseIdentity?.displayName || 'EcoSphere Showcase Researcher'}
        </span>
        <span className="text-stone-500 hidden xl:inline shrink-0">•</span>
        <span className="text-stone-400 hidden xl:inline truncate">
          Simulated &amp; Isolated Sandbox — Changes Do Not Affect Real Data
        </span>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => setShowExplorerDrawer(true)}
          className="px-2.5 py-1 rounded bg-stone-800 hover:bg-stone-700 text-stone-200 font-medium transition-colors border border-stone-700/60 flex items-center gap-1.5"
          title="Open Showcase Explorer Drawer"
        >
          <Compass className="w-3.5 h-3.5 text-emerald-400" />
          <span>Explore Examples</span>
        </button>
        <button
          type="button"
          onClick={handleReset}
          disabled={resetting}
          className="px-2.5 py-1 rounded bg-stone-800/80 hover:bg-stone-700 text-stone-300 transition-colors border border-stone-700/60 flex items-center gap-1 disabled:opacity-50"
          title="Reset demonstration sandbox to initial state"
        >
          <RotateCcw className={`w-3 h-3 ${resetting ? 'animate-spin' : ''}`} />
          <span>{resetting ? 'Resetting...' : 'Reset Demo'}</span>
        </button>
        <button
          type="button"
          onClick={() => void exitDemo('/sign-up')}
          className="text-stone-400 hover:text-white underline underline-offset-4 hidden md:inline ml-1 font-normal"
        >
          Create account
        </button>
        <button
          type="button"
          onClick={() => void exitDemo()}
          className="px-2.5 py-1 rounded bg-red-950/60 hover:bg-red-900/80 text-red-200 border border-red-800/50 font-medium transition-colors"
          title="Exit demonstration mode and return to website"
        >
          Exit Demo
        </button>
      </div>
    </div>
  );
};

export interface OfflineBannerProps {
  lastSyncedAt?: string;
  isRestored?: boolean;
  onRetry?: () => void;
  className?: string;
}

export const OfflineBanner: React.FC<OfflineBannerProps> = ({
  lastSyncedAt = '3 March, 14:00 UTC',
  isRestored = false,
  onRetry,
  className,
}) => {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'w-full px-4 py-2.5 border rounded-[var(--radius-s)] flex flex-wrap items-center justify-between gap-3',
        isRestored
          ? 'bg-[var(--color-bg-success)] border-[var(--color-success)]/40 text-[var(--color-text-primary)]'
          : 'bg-[var(--color-bg-warning)] border-[var(--color-warning)]/40 text-[var(--color-text-primary)]',
        className,
      )}
    >
      <div className="flex items-center gap-2.5 type-body-s">
        {isRestored ? (
          <Sparkles className="h-4 w-4 text-[var(--color-success)] shrink-0" aria-hidden="true" />
        ) : (
          <WifiOff className="h-4 w-4 text-[var(--color-warning)] shrink-0" aria-hidden="true" />
        )}
        <span>
          {isRestored
            ? 'Connection restored. You can refresh to load the latest records.'
            : `You're offline. Showing data from ${lastSyncedAt}.`}
        </span>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          Check connection
        </Button>
      )}
    </div>
  );
};
