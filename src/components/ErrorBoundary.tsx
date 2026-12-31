import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('EcoSphere AI caught a rendering error:', error, info);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  handleGoHome = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (typeof window !== 'undefined') {
      window.location.href = '/';
    }
  };

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="min-h-screen flex items-center justify-center bg-[var(--color-bg-canvas)] px-6 py-12"
        >
          <div className="max-w-lg w-full rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-bg-surface)] p-6 space-y-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                Workspace Recovery
              </p>
              <h1 className="mt-1 text-xl font-semibold text-[var(--color-text-primary)]">
                This view hit a temporary rendering error
              </h1>
              <p className="mt-2 text-sm text-[var(--color-text-secondary)]">
                {this.state.errorMessage}
              </p>
            </div>
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="px-4 py-2 rounded-lg bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] text-sm font-medium cursor-pointer"
              >
                Reload page
              </button>
              <button
                type="button"
                onClick={this.handleGoHome}
                className="px-4 py-2 rounded-lg border border-[var(--color-border-control)] bg-[var(--color-bg-raised)] text-[var(--color-text-primary)] text-sm font-medium cursor-pointer"
              >
                Return home
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function formatSafeUtcIso(raw: string | number | Date | null | undefined, length = 16): string {
  if (raw === null || raw === undefined || raw === '') return 'Unavailable';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return 'Unavailable';
  return d.toISOString().replace('T', ' ').slice(0, length);
}
