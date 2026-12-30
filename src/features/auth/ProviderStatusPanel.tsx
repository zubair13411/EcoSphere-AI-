import React, { useState } from 'react';
import { ChevronDown, Plug, ShieldCheck } from 'lucide-react';
import type { AuthProviderCapabilities } from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import { Badge } from '../../components/ui';

export interface ProviderStatusPanelProps {
  compact?: boolean;
  capabilities?: AuthProviderCapabilities;
  contextLabel?: string;
}

export const ProviderStatusPanel: React.FC<ProviderStatusPanelProps> = ({
  compact = false,
  capabilities,
  contextLabel,
}) => {
  const auth = useAuth();
  const providerCapabilities = capabilities ?? auth.providerCapabilities;
  const [showDetails, setShowDetails] = useState(false);

  if (providerCapabilities.isConfigured) {
    return (
      <section
        aria-label="Authentication provider status"
        className="rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] p-4 space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--color-text-success)] shrink-0" aria-hidden="true" />
            <span className="type-label text-[var(--color-text-primary)]">
              {providerCapabilities.providerLabel}
            </span>
          </div>
          <Badge text="CONNECTED" tone="success" size="sm" />
        </div>
        {!compact && (
          <p className="type-body-s text-[var(--color-text-secondary)]">
            {contextLabel ?? providerCapabilities.statusNotice}
          </p>
        )}
      </section>
    );
  }

  return (
    <section
      aria-label="Authentication provider status"
      className="rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-editorial)] p-4 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Plug className="h-4 w-4 text-[var(--color-text-accent)] shrink-0" aria-hidden="true" />
          <span className="type-label text-[var(--color-text-primary)]">
            {providerCapabilities.providerLabel}
          </span>
        </div>
        <Badge text="UNAVAILABLE" tone="neutral" size="sm" />
      </div>

      <p className="type-body-s text-[var(--color-text-secondary)]">
        {contextLabel ?? providerCapabilities.statusNotice}
      </p>

      {!compact && (
        <div>
          <button
            type="button"
            aria-expanded={showDetails}
            onClick={() => setShowDetails((prev) => !prev)}
            className="inline-flex items-center gap-1.5 type-label text-[var(--color-link)] hover:underline underline-offset-4 py-1"
          >
            <span>{showDetails ? 'Hide required configuration' : 'Required configuration details'}</span>
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${showDetails ? 'rotate-180' : ''}`}
              aria-hidden="true"
            />
          </button>

          {showDetails && (
            <div className="mt-2 p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-surface)] border border-[var(--color-border-subtle)] space-y-2 type-body-s text-[var(--color-text-secondary)]">
              <p>
                To enable real authentication, configure Firebase Authentication and supply public Web app variables:
              </p>
              <ul className="list-disc pl-5 type-mono-s text-[var(--color-text-primary)] space-y-0.5">
                {providerCapabilities.requiredConfigKeys.map((key) => (
                  <li key={key}>{key}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
