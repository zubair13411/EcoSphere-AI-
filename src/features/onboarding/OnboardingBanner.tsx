import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Compass } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { Badge } from '../../components/ui';

/**
 * Shown at the top of AppShell workspaces (outside /app/onboarding)
 * whenever a user has paused/skipped onboarding or has not finished setup.
 */
export const OnboardingBanner: React.FC = () => {
  const { onboarding } = useAuth();

  if (onboarding.status === 'completed') {
    return null;
  }

  const totalSteps = 4;
  const activeStepNumber = Math.min(totalSteps, Math.max(1, onboarding.currentStep + 1));

  return (
    <section
      aria-label="Onboarding status"
      className="px-4 md:px-6 xl:px-8 pt-4 max-w-[1600px] mx-auto w-full"
    >
      <div className="rounded-[var(--radius-m)] border border-[var(--color-border-strong)] bg-[var(--color-bg-editorial)] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <Compass
            className="h-5 w-5 text-[var(--color-text-accent)] shrink-0 mt-0.5"
            aria-hidden="true"
          />
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="type-label text-[var(--color-text-primary)]">
                Finish workspace onboarding
              </span>
              <Badge
                text={`Step ${activeStepNumber} of ${totalSteps}`}
                tone="info"
                size="sm"
              />
            </div>
            <p className="type-body-s text-[var(--color-text-secondary)]">
              {onboarding.status === 'skipped'
                ? 'Your onboarding draft is saved locally. Resume anytime to choose environmental interests and privacy defaults.'
                : 'Personalise your area of interest, focus topics, and privacy acknowledgements.'}
            </p>
          </div>
        </div>

        <Link
          to="/app/onboarding"
          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 min-h-[44px] lg:min-h-[32px] lg:h-[32px] rounded-[var(--radius-s)] bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] hover:bg-[var(--color-action-primary-hover)] text-[13px] font-medium whitespace-nowrap transition-colors duration-[var(--motion-fast)]"
        >
          <span>Resume onboarding</span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </div>
    </section>
  );
};
