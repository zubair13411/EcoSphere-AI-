import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { HelpCircle } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { cn } from '../../utils/ui';
import { OnboardingBanner } from '../../features/onboarding';
import { Breadcrumbs, Button, DemoBanner, Drawer } from '../ui';
import { BottomNavigation, NavigationDrawer } from './MobileAppNav';
import { PrimaryNavigation } from './PrimaryNavigation';
import { TopBar } from './TopBarTools';
import { ShowcaseExplorerDrawer } from '../../features/demo/ShowcaseExplorerDrawer';

const SIDEBAR_STORAGE_KEY = 'ecosphere_sidebar_collapsed_v1';

function readInitialSidebarCollapsed(): boolean {
  try {
    const saved = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    // Ignore storage errors
  }
  // §8.2 Default: expanded at xl (>=1440), collapsed at lg (1024-1439)
  if (typeof window !== 'undefined') {
    return window.innerWidth < 1440;
  }
  return false;
}

export interface AppShellProps {
  routeMeta: RouteMeta;
  children: React.ReactNode;
}

/**
 * AppShell (§8.1 - §8.5):
 * Desktop sidebar + TopBar + DemoBanner + Breadcrumbs + PageHeader + HelpDrawer + BottomNavigation.
 */
export const AppShell: React.FC<AppShellProps> = ({ routeMeta, children }) => {
  const { roles, settings } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const navigate = useNavigate();
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => readInitialSidebarCollapsed());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const toggleCollapse = useCallback(() => {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  // `[` shortcut toggles sidebar when not typing and shortcuts enabled (§8.2)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (settings.accessibility.disableKeyboardShortcuts) return;
      if (e.key !== '[' || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      toggleCollapse();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.accessibility.disableKeyboardShortcuts, toggleCollapse]);

  const closeMobileMenu = useCallback(() => setMobileMenuOpen(false), []);

  const rawBreadcrumbs = routeMeta.breadcrumbs ?? [];
  const breadcrumbItems = rawBreadcrumbs.map((b) => ({
    label: b.label,
    href: b.to,
    onClick: b.to ? () => navigate(b.to!) : undefined,
  }));

  const mobileBackItems =
    rawBreadcrumbs.length >= 2 && !rawBreadcrumbs[rawBreadcrumbs.length - 2].to
      ? [
          {
            label: 'Dashboard',
            href: '/app',
            onClick: () => navigate('/app'),
          },
          rawBreadcrumbs[rawBreadcrumbs.length - 1],
        ]
      : breadcrumbItems;

  return (
    <div className="min-h-screen flex bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-tooltip)] focus:px-4 focus:py-2 focus:rounded-[var(--radius-s)] focus:bg-[var(--color-bg-raised)] focus:text-[var(--color-text-primary)] focus:border focus:border-[var(--color-border-strong)]"
      >
        Skip to content
      </a>

      <PrimaryNavigation
        roles={roles}
        isCollapsed={isCollapsed}
        onToggleCollapse={toggleCollapse}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <DemoBanner />
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        {!isShowcaseDemo && !routeMeta.fullBleed && routeMeta.id !== 'app-onboarding' && <OnboardingBanner />}

        <main
          id="main-content"
          className={cn(
            'flex-1 min-w-0',
            !routeMeta.hideBottomNav && 'pb-20 md:pb-8',
          )}
        >
          <div
            className={cn(
              routeMeta.fullBleed
                ? 'w-full'
                : 'max-w-[1600px] mx-auto px-4 md:px-6 xl:px-8 py-6 space-y-6',
            )}
          >
            {/* Breadcrumbs (hidden on Dashboard per §8.4) */}
            {breadcrumbItems.length > 0 && !routeMeta.fullBleed && (
              <div>
                <div className="hidden md:block">
                  <Breadcrumbs items={breadcrumbItems} variant="full" />
                </div>
                <div className="md:hidden">
                  <Breadcrumbs items={mobileBackItems} variant="back-only" />
                </div>
              </div>
            )}

            {/* PageHeader (§8.4) */}
            {!routeMeta.fullBleed && (
              <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--color-border-subtle)] pb-5">
                <div className="space-y-1.5 min-w-0">
                  <h1
                    tabIndex={-1}
                    className="type-display-s text-[var(--color-text-primary)] outline-none"
                  >
                    {routeMeta.title}
                  </h1>
                  <p className="type-body-m text-[var(--color-text-secondary)] max-w-[68ch]">
                    {routeMeta.purpose}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="md"
                    leadingIcon={<HelpCircle className="h-4 w-4" />}
                    onClick={() => setHelpOpen(true)}
                  >
                    Help
                  </Button>
                </div>
              </header>
            )}

            {children}
          </div>
        </main>
      </div>

      <BottomNavigation
        roles={roles}
        hidden={Boolean(routeMeta.hideBottomNav)}
        onOpenMenu={() => setMobileMenuOpen(true)}
      />

      <NavigationDrawer
        roles={roles}
        isOpen={mobileMenuOpen}
        onClose={closeMobileMenu}
      />

      {/* Contextual HelpDrawer (§8.4) */}
      <Drawer
        isOpen={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={`About ${routeMeta.title}`}
        description="Contextual guide, provenance notes, and current phase status."
      >
        <div className="space-y-4 type-body-m text-[var(--color-text-secondary)]">
          <p>
            <strong>Purpose:</strong> {routeMeta.purpose}
          </p>
          <p>
            <strong>Intended access:</strong> {routeMeta.accessLabel}.
          </p>
          <p>
            <strong>Primary action:</strong> {routeMeta.primaryAction}.
          </p>
          <p className="type-body-s text-[var(--color-text-muted)]">
            {routeMeta.id === 'app-dashboard' ||
            routeMeta.id === 'app-onboarding' ||
            routeMeta.id === 'app-profile' ||
            routeMeta.id === 'app-satellite' ||
            routeMeta.id === 'app-hydrology' ||
            routeMeta.id === 'app-anomalies' ||
            routeMeta.id === 'app-map' ||
            routeMeta.id.startsWith('app-settings-') ||
            routeMeta.id.startsWith('app-reports') ||
            routeMeta.id.startsWith('app-sensors') ||
            routeMeta.id === 'app-water' ||
            routeMeta.id === 'app-air' ||
            routeMeta.id === 'app-soil' ||
            routeMeta.id === 'app-notifications'
              ? 'Calculations, reporting, anomaly checks, satellite analysis, and monitoring feeds follow EcoSphere AI provenance rules and server-side security boundaries.'
              : 'This route preview displays workspace workflow templates.'}
          </p>
        </div>
      </Drawer>

      {/* Showcase Demo Explorer Drawer */}
      <ShowcaseExplorerDrawer />
    </div>
  );
};
