import React from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Compass, FileText, MapPin } from 'lucide-react';
import type { RouteMeta } from '../../app/routeCatalog';
import { PublicShell } from '../../components/layout';
import { Badge, Button, Panel } from '../../components/ui';

interface PublicLinkHint {
  label: string;
  to: string;
  variant?: 'primary' | 'secondary' | 'onDark';
}

function getPublicActions(routeMeta: RouteMeta): PublicLinkHint[] {
  switch (routeMeta.id) {
    case 'pub-home':
      return [
        { label: 'Explore the map', to: '/explore', variant: 'primary' },
        { label: 'How it works', to: '/how-it-works', variant: 'secondary' },
        { label: 'Role sign-in', to: '/sign-in', variant: 'secondary' },
      ];
    case 'pub-about':
      return [
        { label: 'See how it works', to: '/how-it-works', variant: 'primary' },
        { label: 'Environmental impact', to: '/impact', variant: 'secondary' },
      ];
    case 'pub-how-it-works':
      return [
        { label: 'Create account', to: '/sign-up', variant: 'primary' },
        { label: 'Explore public map', to: '/explore', variant: 'secondary' },
      ];
    case 'pub-impact':
      return [
        { label: 'Explore public map', to: '/explore', variant: 'primary' },
        { label: 'Research Hub', to: '/research', variant: 'secondary' },
      ];
    case 'pub-research':
      return [
        { label: 'Open sample article', to: '/research/articles/demo-article-1', variant: 'primary' },
        { label: 'Open sample dataset', to: '/research/datasets/demo-dataset-1', variant: 'secondary' },
        { label: 'Open sample project', to: '/research/projects/demo-project-1', variant: 'secondary' },
        { label: 'Sample researcher', to: '/research/researchers/demo-researcher-1', variant: 'secondary' },
      ];
    case 'pub-research-article':
    case 'pub-research-dataset':
    case 'pub-research-project':
    case 'pub-research-researcher':
      return [
        { label: 'Back to Research Hub', to: '/research', variant: 'primary' },
        { label: 'Open app workspace', to: '/app/research', variant: 'secondary' },
      ];
    case 'pub-community':
      return [
        { label: 'Report an observation', to: '/app/reports/new', variant: 'primary' },
        { label: 'Community guidelines', to: '/community/guidelines', variant: 'secondary' },
      ];
    case 'pub-community-guidelines':
      return [{ label: 'Back to community', to: '/community', variant: 'primary' }];
    case 'pub-contact':
      return [{ label: 'Accessibility statement', to: '/accessibility', variant: 'secondary' }];
    case 'pub-accessibility':
      return [{ label: 'Report a barrier', to: '/contact', variant: 'primary' }];
    default:
      return [{ label: 'Return home', to: '/', variant: 'secondary' }];
  }
}

export const PublicPlaceholderPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const params = useParams();
  const paramEntries = Object.entries(params).filter(([, val]) => Boolean(val));
  const actions = getPublicActions(routeMeta);

  // Full-bleed public map shell (§7.2 /explore)
  if (routeMeta.id === 'pub-explore') {
    return (
      <PublicShell hideFooter fullBleed>
        <section
          aria-label="Public environmental map placeholder"
          className="relative min-h-[calc(100vh-112px)] bg-[var(--color-bg-sunken)] flex flex-col justify-between p-4 md:p-8"
        >
          <div className="max-w-xl">
            <Panel
              eyebrow="Public Map"
              title="Explore public environmental layers"
            >
              <div className="space-y-4">
                <h1 tabIndex={-1} className="type-display-s text-[var(--color-text-primary)] outline-none">
                  {routeMeta.title}
                </h1>
                <p className="type-body-m text-[var(--color-text-secondary)]">
                  {routeMeta.purpose}
                </p>
                <div className="flex flex-wrap gap-2.5">
                  <Link to="/app/map">
                    <Button variant="primary" leadingIcon={<MapPin className="h-4 w-4" />}>
                      Open full workspace map
                    </Button>
                  </Link>
                  <Link to="/">
                    <Button variant="secondary">Back to home</Button>
                  </Link>
                </div>
              </div>
            </Panel>
          </div>

          <div className="mt-6 rounded-[var(--radius-m)] border border-dashed border-[var(--color-border-strong)] bg-[var(--color-bg-surface)]/80 p-6 flex items-center gap-3 type-body-s text-[var(--color-text-secondary)]">
            <Compass className="h-5 w-5 text-[var(--color-action-primary)] shrink-0" aria-hidden="true" />
            <span>
              Phase 2 public map route shell (<code className="type-mono-s">/explore</code>).
              Interactive spatial canvas, approximate location privacy circles, and provenance layers
              are introduced in Phases 3–4.
            </span>
          </div>
        </section>
      </PublicShell>
    );
  }

  // Home page uses dark editorial hero band + overHero header (§7.2, §9.1)
  if (routeMeta.id === 'pub-home') {
    return (
      <PublicShell headerVariant="overHero" fullBleed>
        <section className="surface-dark bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)] border-b border-[var(--color-border-subtle)]">
          <div className="max-w-[1440px] mx-auto px-4 md:px-8 lg:px-12 py-14 md:py-24 grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-8 space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge text="Field Atlas Shell" tone="info" size="sm" />
              </div>
              <h1 tabIndex={-1} className="type-display-l text-[var(--color-text-primary)] outline-none">
                Environmental intelligence anchored in transparent evidence.
              </h1>
              <p className="type-body-l text-[var(--color-text-secondary)] max-w-[62ch]">
                {routeMeta.purpose} Measured, imported, community-reported, calculated, and inferred
                data remain visibly separated across all platform workspaces.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link to="/explore">
                  <Button variant="onDark" size="lg" trailingIcon={<ArrowRight className="h-4 w-4" />}>
                    Explore the map
                  </Button>
                </Link>
                <Link to="/how-it-works">
                  <Button variant="secondary" size="lg">
                    How it works
                  </Button>
                </Link>
                <Link to="/sign-in">
                  <Button variant="tertiary" size="lg" className="text-[var(--color-text-primary)]">
                    Role sign-in
                  </Button>
                </Link>
              </div>
            </div>

            <div className="lg:col-span-4">
              <Panel
                eyebrow="Phase 2 status"
                title="Navigation & Route Architecture"
                variant="dark"
              >
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  All public, authentication, workspace, role-guarded, and system routes from
                  Section 7 are active as uniquely titled shells. Switch roles via{' '}
                  <Link to="/sign-in" className="text-[var(--color-link)] underline underline-offset-4">
                    Role sign-in
                  </Link>
                  .
                </p>
              </Panel>
            </div>
          </div>
        </section>

        <section className="max-w-[1440px] mx-auto px-4 md:px-8 lg:px-12 py-10 md:py-14 grid grid-cols-1 md:grid-cols-3 gap-6">
          <Panel eyebrow="01 · Public Access" title="Open exploration & research">
            <p className="type-body-s text-[var(--color-text-secondary)] mb-4">
              Browse the public map, impact overview, community guidelines, and published research
              without creating an account.
            </p>
            <Link to="/research" className="type-label text-[var(--color-link)] hover:underline underline-offset-4">
              Open Research Hub
            </Link>
          </Panel>
          <Panel eyebrow="02 · Role Workspace" title="Five-role permission model">
            <p className="type-body-s text-[var(--color-text-secondary)] mb-4">
              Test visitor, community member, environmental researcher, data reviewer, and
              administrator navigation and route guards locally.
            </p>
            <Link to="/sign-in" className="type-label text-[var(--color-link)] hover:underline underline-offset-4">
              Choose a role
            </Link>
          </Panel>
          <Panel eyebrow="03 · Design Tokens" title="Phase 1 UI system preview">
            <p className="type-body-s text-[var(--color-text-secondary)] mb-4">
              Inspect the Field Atlas palette, Cormorant Garamond + Inter + IBM Plex Mono scale,
              and reusable accessible UI primitives.
            </p>
            <Link to="/design-system" className="type-label text-[var(--color-link)] hover:underline underline-offset-4">
              Open Component Preview
            </Link>
          </Panel>
        </section>
      </PublicShell>
    );
  }

  return (
    <PublicShell>
      <div className="space-y-8">
        <header className="space-y-3 border-b border-[var(--color-border-subtle)] pb-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge text="Public route" tone="info" size="sm" />
          </div>
          <h1 tabIndex={-1} className="type-display-m text-[var(--color-text-primary)] outline-none">
            {routeMeta.title}
          </h1>
          <p className="type-body-l text-[var(--color-text-secondary)] max-w-[66ch]">
            {routeMeta.purpose}
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Panel
            eyebrow="Route Shell"
            title="Public view placeholder"
            className="lg:col-span-8"
            actions={<FileText className="h-4 w-4 text-[var(--color-text-muted)]" aria-hidden="true" />}
          >
            <div className="space-y-4">
              <p className="type-body-m text-[var(--color-text-secondary)]">
                This route (<code className="type-mono-s">{routeMeta.path}</code>) is registered in
                Phase 2 and renders inside <code className="type-mono-s">PublicShell</code>.
              </p>

              {paramEntries.length > 0 && (
                <div className="p-3 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] space-y-1">
                  <p className="type-eyebrow text-[var(--color-text-muted)]">Resolved route parameters</p>
                  <div className="flex flex-wrap gap-2">
                    {paramEntries.map(([key, value]) => (
                      <Badge key={key} text={`${key}: ${value}`} tone="neutral" size="sm" />
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap gap-3 pt-2">
                {actions.map((act) => (
                  <Link key={act.to} to={act.to}>
                    <Button variant={act.variant ?? 'secondary'} size="md">
                      {act.label}
                    </Button>
                  </Link>
                ))}
              </div>
            </div>
          </Panel>

          <Panel eyebrow="Route metadata" title="Access & primary action" variant="editorial" className="lg:col-span-4">
            <dl className="space-y-3 type-body-s">
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Intended access</dt>
                <dd className="text-[var(--color-text-primary)] mt-0.5">{routeMeta.accessLabel}</dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Primary action</dt>
                <dd className="text-[var(--color-text-primary)] mt-0.5">{routeMeta.primaryAction}</dd>
              </div>
              <div>
                <dt className="type-eyebrow text-[var(--color-text-muted)]">Implementation phase</dt>
                <dd className="text-[var(--color-text-primary)] mt-0.5">
                  Phase 2 shell (content arrives in later phases)
                </dd>
              </div>
            </dl>
          </Panel>
        </div>
      </div>
    </PublicShell>
  );
};
