import React from 'react';
import { Lock, Plug, RefreshCw, SearchX, ServerCrash, WifiOff } from 'lucide-react';
import { cn } from '../../utils/ui';
import { Button } from './Button';

/* ==========================================================================
   Skeleton (§14.10, §19)
   ========================================================================== */
export interface SkeletonProps {
  shape?: 'text' | 'panel' | 'chart' | 'table';
  lines?: number;
  label?: string;
  className?: string;
}

export const Skeleton: React.FC<SkeletonProps> = ({
  shape = 'text',
  lines = 3,
  label = 'Loading content',
  className,
}) => {
  return (
    <div role="status" aria-live="polite" className={cn('w-full', className)}>
      <span className="sr-only">{label}</span>

      {shape === 'text' && (
        <div className="flex flex-col gap-2.5" aria-hidden="true">
          {Array.from({ length: lines }).map((_, idx) => (
            <div
              key={idx}
              className={cn(
                'h-3.5 rounded-[var(--radius-xs)] skeleton-shimmer',
                idx === lines - 1 ? 'w-2/3' : 'w-full',
              )}
            />
          ))}
        </div>
      )}

      {shape === 'panel' && (
        <div
          aria-hidden="true"
          className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="h-4 w-1/3 rounded-[var(--radius-xs)] skeleton-shimmer" />
            <div className="h-5 w-20 rounded-[var(--radius-xs)] skeleton-shimmer" />
          </div>
          <div className="h-8 w-1/4 rounded-[var(--radius-xs)] skeleton-shimmer" />
          <div className="space-y-2">
            <div className="h-3.5 w-full rounded-[var(--radius-xs)] skeleton-shimmer" />
            <div className="h-3.5 w-4/5 rounded-[var(--radius-xs)] skeleton-shimmer" />
          </div>
        </div>
      )}

      {shape === 'chart' && (
        <div
          aria-hidden="true"
          className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="h-4 w-44 rounded-[var(--radius-xs)] skeleton-shimmer" />
            <div className="h-4 w-24 rounded-[var(--radius-xs)] skeleton-shimmer" />
          </div>
          <div className="h-48 w-full rounded-[var(--radius-s)] skeleton-shimmer" />
          <div className="flex items-center justify-between">
            <div className="h-3 w-32 rounded-[var(--radius-xs)] skeleton-shimmer" />
            <div className="h-3 w-28 rounded-[var(--radius-xs)] skeleton-shimmer" />
          </div>
        </div>
      )}

      {shape === 'table' && (
        <div
          aria-hidden="true"
          className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] overflow-hidden"
        >
          <div className="h-10 bg-[var(--color-bg-sunken)] border-b border-[var(--color-border-subtle)] px-4 flex items-center gap-4">
            <div className="h-3 w-24 rounded-[var(--radius-xs)] skeleton-shimmer" />
            <div className="h-3 w-32 rounded-[var(--radius-xs)] skeleton-shimmer" />
            <div className="h-3 w-20 rounded-[var(--radius-xs)] skeleton-shimmer ml-auto" />
          </div>
          {Array.from({ length: 4 }).map((_, rowIdx) => (
            <div
              key={rowIdx}
              className="h-12 px-4 flex items-center gap-4 border-b last:border-b-0 border-[var(--color-border-subtle)]"
            >
              <div className="h-3.5 w-28 rounded-[var(--radius-xs)] skeleton-shimmer" />
              <div className="h-3.5 w-44 rounded-[var(--radius-xs)] skeleton-shimmer" />
              <div className="h-3.5 w-16 rounded-[var(--radius-xs)] skeleton-shimmer ml-auto" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ==========================================================================
   EmptyState (§14.10, §19)
   Contour line mark, no cartoons. Always states why & offers relevant action.
   ========================================================================== */
export interface EmptyStateAction {
  label: string;
  onClick: () => void;
}

export interface EmptyStateProps {
  title: string;
  reason: string;
  variant?: 'page' | 'panel';
  icon?: 'contour' | 'search' | 'not-connected';
  action?: EmptyStateAction;
  secondaryAction?: EmptyStateAction;
  className?: string;
}

const ContourEmptyMark: React.FC = () => (
  <svg
    width="48"
    height="48"
    viewBox="0 0 48 48"
    fill="none"
    aria-hidden="true"
    className="text-[var(--color-text-muted)]"
  >
    <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="1.25" strokeDasharray="3 3" />
    <path
      d="M9 20.5C14.2 17.6 19.6 18.2 24.4 20.6C29.1 23 33.4 22.4 38.6 19.3"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
    <path
      d="M8.5 28.2C14.1 25.3 19.8 25.9 24.9 28.4C29.7 30.8 34.1 30.2 39.2 27.2"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
    />
  </svg>
);

export const EmptyState: React.FC<EmptyStateProps> = ({
  title,
  reason,
  variant = 'panel',
  icon = 'contour',
  action,
  secondaryAction,
  className,
}) => {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]',
        variant === 'page' ? 'px-6 py-16 min-h-[320px]' : 'px-5 py-10',
        className,
      )}
    >
      <div className="mb-4 text-[var(--color-text-muted)]" aria-hidden="true">
        {icon === 'contour' && <ContourEmptyMark />}
        {icon === 'search' && <SearchX className="h-9 w-9 stroke-[1.4]" />}
        {icon === 'not-connected' && <Plug className="h-9 w-9 stroke-[1.4]" />}
      </div>
      <h3 className="type-heading-m text-[var(--color-text-primary)] max-w-md">{title}</h3>
      <p className="type-body-m text-[var(--color-text-secondary)] mt-1.5 max-w-md">{reason}</p>
      {(action || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {action && (
            <Button variant="primary" size="md" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
          {secondaryAction && (
            <Button variant="secondary" size="md" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

/* ==========================================================================
   ErrorState (§14.10, §19)
   ========================================================================== */
export interface ErrorStateProps {
  title?: string;
  message: string;
  kind?: 'network' | 'permission' | 'server' | 'not-connected';
  variant?: 'page' | 'panel';
  referenceId?: string;
  onRetry?: () => void;
  isRetrying?: boolean;
  secondaryAction?: EmptyStateAction;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  message,
  kind = 'network',
  variant = 'panel',
  referenceId,
  onRetry,
  isRetrying = false,
  secondaryAction,
  className,
}) => {
  const defaultTitles: Record<NonNullable<ErrorStateProps['kind']>, string> = {
    network: 'Connection problem',
    permission: 'Access restricted',
    server: 'Something went wrong on our side',
    'not-connected': 'Service not connected',
  };

  const renderIcon = () => {
    switch (kind) {
      case 'permission':
        return <Lock className="h-8 w-8 stroke-[1.5] text-[var(--color-warning)]" />;
      case 'server':
        return <ServerCrash className="h-8 w-8 stroke-[1.5] text-[var(--color-error)]" />;
      case 'not-connected':
        return <Plug className="h-8 w-8 stroke-[1.5] text-[var(--color-text-muted)]" />;
      case 'network':
      default:
        return <WifiOff className="h-8 w-8 stroke-[1.5] text-[var(--color-error)]" />;
    }
  };

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-col items-center justify-center text-center rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]',
        variant === 'page' ? 'px-6 py-16 min-h-[320px]' : 'px-5 py-9',
        className,
      )}
    >
      <div className="mb-3" aria-hidden="true">
        {renderIcon()}
      </div>
      <h3 className="type-heading-m text-[var(--color-text-primary)] max-w-md">
        {title ?? defaultTitles[kind]}
      </h3>
      <p className="type-body-m text-[var(--color-text-secondary)] mt-1.5 max-w-md">{message}</p>
      {referenceId && (
        <p className="type-mono-s text-[var(--color-text-muted)] mt-2">
          Reference: {referenceId}
        </p>
      )}
      {(onRetry || secondaryAction) && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
          {onRetry && (
            <Button
              variant="secondary"
              size="md"
              onClick={onRetry}
              isLoading={isRetrying}
              leadingIcon={<RefreshCw className="h-4 w-4" />}
            >
              {isRetrying ? 'Retrying' : 'Retry'}
            </Button>
          )}
          {secondaryAction && (
            <Button variant="tertiary" size="md" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </div>
  );
};
