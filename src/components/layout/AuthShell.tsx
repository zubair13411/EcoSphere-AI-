import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { Wordmark } from '../ui';

export interface AuthShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

/**
 * AuthShell (§10.1):
 * Desktop 5/7 split with charcoal contour panel on left, max 420px form on right.
 * Mobile: form only with wordmark. No 3D, no marketing carousel.
 */
export const AuthShell: React.FC<AuthShellProps> = ({ title, subtitle, children }) => {
  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-tooltip)] focus:px-4 focus:py-2 focus:rounded-[var(--radius-s)] focus:bg-[var(--color-bg-raised)] focus:text-[var(--color-text-primary)] focus:border focus:border-[var(--color-border-strong)]"
      >
        Skip to content
      </a>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12">
        {/* Left charcoal editorial panel (desktop lg+) */}
        <aside className="hidden lg:flex lg:col-span-5 surface-dark relative bg-[var(--color-bg-canvas)] border-r border-[var(--color-border-subtle)] p-10 xl:p-14 flex-col justify-between overflow-hidden">
          <svg
            aria-hidden="true"
            viewBox="0 0 600 700"
            fill="none"
            className="pointer-events-none absolute inset-0 w-full h-full opacity-20 text-[var(--sage-300)]"
          >
            <path
              d="M-40 140C80 90 190 170 320 130C450 90 540 160 650 110"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path
              d="M-40 210C90 165 210 250 340 205C470 160 560 230 650 185"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path
              d="M-40 280C110 240 220 320 360 280C480 245 555 300 650 265"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path
              d="M-40 420C100 375 210 460 350 410C470 365 550 440 650 390"
              stroke="currentColor"
              strokeWidth="1.2"
            />
            <path
              d="M-40 495C110 450 230 535 370 485C485 445 565 510 650 470"
              stroke="currentColor"
              strokeWidth="1.2"
            />
          </svg>

          <div className="relative z-10">
            <Link to="/" className="inline-flex focus-visible:rounded-[var(--radius-s)]">
              <Wordmark size="lg" />
            </Link>
          </div>

          <div className="relative z-10 space-y-4 max-w-md">
            <p className="type-eyebrow text-[var(--color-text-accent)]">The Field Atlas</p>
            <blockquote className="type-display-s text-[var(--color-text-primary)]">
              Every value shows where it came from, when it was recorded, and how far it can be
              trusted.
            </blockquote>
            <p className="type-body-s text-[var(--color-text-muted)]">
              Measured, imported, community-reported, calculated, and inferred records remain
              transparently separated across every workspace.
            </p>
          </div>
        </aside>

        {/* Right form region */}
        <main
          id="main-content"
          className="lg:col-span-7 flex flex-col justify-center px-4 py-8 md:px-10 md:py-12"
        >
          <div className="w-full max-w-[420px] mx-auto space-y-6">
            <div className="flex items-center justify-between gap-4">
              <Link to="/" className="lg:hidden inline-flex">
                <Wordmark size="md" />
              </Link>
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 type-label text-[var(--color-link)] hover:underline underline-offset-4 min-h-[44px]"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to site</span>
              </Link>
            </div>

            <div className="space-y-2">
              <h1 tabIndex={-1} className="type-display-s text-[var(--color-text-primary)] outline-none">
                {title}
              </h1>
              {subtitle && (
                <p className="type-body-m text-[var(--color-text-secondary)]">{subtitle}</p>
              )}
            </div>

            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
