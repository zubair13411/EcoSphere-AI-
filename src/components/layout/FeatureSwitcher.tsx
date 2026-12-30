import React, { useEffect, useMemo, useRef, useState } from 'react';
import { matchPath, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ChevronRight,
  Home,
  LayoutDashboard,
  MoreVertical,
  Search,
  X,
} from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { ROUTE_CATALOG, type RouteMeta } from '../../app/routeCatalog';
import { cn } from '../../utils/ui';

interface FeatureGroup {
  id: string;
  label: string;
  routes: RouteMeta[];
}

const GROUP_ORDER: Array<{ id: string; label: string }> = [
  { id: 'workspace', label: 'Core Workspace' },
  { id: 'monitor', label: 'Monitor' },
  { id: 'understand', label: 'Understand & Model' },
  { id: 'participate', label: 'Participate' },
  { id: 'act', label: 'Act & Impact' },
  { id: 'public', label: 'Public & Atlas' },
  { id: 'account', label: 'Account & Settings' },
  { id: 'admin', label: 'Administration' },
];

function classifyRouteGroup(route: RouteMeta): string | null {
  if (route.path.includes(':')) return null;
  if (route.shell === 'auth' || route.shell === 'system') return null;

  if (route.shell === 'public') return 'public';
  if (route.navGroup === 'top' || route.navGroup === 'research') return 'workspace';
  if (route.navGroup === 'Monitor') return 'monitor';
  if (route.navGroup === 'Understand') return 'understand';
  if (route.navGroup === 'Participate') return 'participate';
  if (route.navGroup === 'Act') return 'act';
  if (route.navGroup === 'Administration') return 'admin';
  if (
    route.id === 'app-profile' ||
    route.id === 'app-notifications' ||
    route.id === 'app-onboarding' ||
    route.id.startsWith('app-settings-')
  ) {
    return 'account';
  }
  return 'workspace';
}

function buildFeatureGroups(): FeatureGroup[] {
  const buckets = new Map<string, RouteMeta[]>();
  for (const group of GROUP_ORDER) {
    buckets.set(group.id, []);
  }

  for (const route of ROUTE_CATALOG) {
    const groupId = classifyRouteGroup(route);
    if (!groupId) continue;
    buckets.get(groupId)?.push(route);
  }

  return GROUP_ORDER.map((group) => ({
    id: group.id,
    label: group.label,
    routes: buckets.get(group.id) ?? [],
  })).filter((group) => group.routes.length > 0);
}

const ALL_FEATURE_GROUPS = buildFeatureGroups();
const TOTAL_FEATURES = ALL_FEATURE_GROUPS.reduce((sum, g) => sum + g.routes.length, 0);

function findCurrentRouteMeta(pathname: string): RouteMeta | undefined {
  const exact = ROUTE_CATALOG.find((r) => r.path === pathname);
  if (exact) return exact;
  return ROUTE_CATALOG.find((r) => matchPath({ path: r.path, end: true }, pathname));
}

function isRouteActive(route: RouteMeta, pathname: string): boolean {
  if (route.path === '/') return pathname === '/';
  if (route.path === '/app') return pathname === '/app';
  return pathname === route.path || pathname.startsWith(`${route.path}/`);
}

/**
 * Persistent global 3-dots toggle button & feature switcher drawer.
 * Mounted at router root so users can always inspect all features and switch
 * directly or return home/dashboard from any route—including full-bleed maps
 * and standalone modules—without refreshing the page.
 */
export const FeatureSwitcher: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAuthenticated, profile } = useAuth();
  const prefersReducedMotion = useReducedMotion();

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const currentRoute = useMemo(
    () => findCurrentRouteMeta(location.pathname),
    [location.pathname],
  );

  // Automatically close drawer on route change.
  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  // Close on Escape and focus search input on open (desktop pointer users).
  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);

    const raf = window.requestAnimationFrame(() => {
      if (window.matchMedia('(min-width: 768px)').matches) {
        searchRef.current?.focus();
      }
    });

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      window.cancelAnimationFrame(raf);
    };
  }, [isOpen]);

  const filteredGroups = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) return ALL_FEATURE_GROUPS;

    return ALL_FEATURE_GROUPS.map((group) => {
      const groupMatches = group.label.toLowerCase().includes(trimmed);
      const routes = group.routes.filter((route) => {
        if (groupMatches) return true;
        const haystack = [
          route.title,
          route.path,
          route.purpose,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(trimmed);
      });
      return { ...group, routes };
    }).filter((group) => group.routes.length > 0);
  }, [query]);

  const handleNavigate = (to: string) => {
    setIsOpen(false);
    setQuery('');
    navigate(to);
  };

  const handleBack = () => {
    setIsOpen(false);
    setQuery('');
    if (window.history.length > 1) {
      navigate(-1);
    } else {
      navigate('/');
    }
  };

  const motionDuration = prefersReducedMotion ? 0 : 0.22;

  return (
    <>
      {/* Persistent 3-dots toggle button visible on every route */}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-label={isOpen ? 'Close all features switcher' : 'Open all features switcher'}
        aria-expanded={isOpen}
        aria-controls="ecosphere-feature-switcher"
        title="All features — switch anywhere"
        data-testid="feature-switcher-trigger"
        className={cn(
          'fixed right-4 md:right-6 md:bottom-6 z-[700]',
          location.pathname.startsWith('/app') ? 'bottom-[82px]' : 'bottom-5',
          'inline-flex items-center justify-center w-12 h-12 rounded-[var(--radius-s)]',
          'bg-[#0A0A0B] text-[#F4F4F2] border border-white/25',
          'shadow-[0_12px_32px_rgba(0,0,0,0.42)]',
          'hover:bg-[#1C1D20] hover:border-white/55 active:scale-[0.96]',
          'transition-all duration-150 cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0A0A0B]',
        )}
      >
        {isOpen ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <MoreVertical className="h-5 w-5" aria-hidden="true" />
        )}
      </button>

      {/* Monochrome Slide-Out Feature Switcher Drawer */}
      <AnimatePresence>
        {isOpen && (
          <div
            className="fixed inset-0 z-[750] flex justify-end"
            role="presentation"
          >
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: motionDuration }}
              aria-hidden="true"
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-black/68 will-change-[opacity]"
            />

            {/* Drawer panel */}
            <motion.aside
              id="ecosphere-feature-switcher"
              role="dialog"
              aria-modal="true"
              aria-label="All features switcher"
              data-testid="feature-switcher-drawer"
              initial={prefersReducedMotion ? { opacity: 1 } : { x: '100%' }}
              animate={prefersReducedMotion ? { opacity: 1 } : { x: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { x: '100%' }}
              transition={{ duration: motionDuration, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 h-full w-full max-w-[400px] bg-[#0E0E10] text-[#F4F4F2] border-l border-white/15 flex flex-col shadow-[-24px_0_64px_rgba(0,0,0,0.6)] will-change-transform"
            >
              {/* Header */}
              <div className="px-5 pt-5 pb-4 border-b border-white/10 flex items-start justify-between gap-3 shrink-0">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-[#8E9197]">
                    <span>All Features</span>
                    <span aria-hidden="true">/</span>
                    <span>{TOTAL_FEATURES} views</span>
                  </div>
                  <h2 className="text-[18px] font-medium tracking-[-0.02em] text-[#F4F4F2] truncate">
                    {currentRoute?.title ?? 'EcoSphere AI'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label="Close feature switcher"
                  className="inline-flex items-center justify-center w-10 h-10 shrink-0 rounded-[var(--radius-s)] border border-white/15 text-[#B8BBC2] hover:text-white hover:border-white/35 hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Quick exit row: Back / Home / Dashboard */}
              <div className="px-5 py-3 border-b border-white/10 grid grid-cols-3 gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleBack}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-[var(--radius-s)] border border-white/15 bg-white/[0.03] text-[12px] font-medium text-[#E6E7EA] hover:bg-white/10 hover:border-white/30 transition-colors cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Back</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('/')}
                  className={cn(
                    'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-[var(--radius-s)] border text-[12px] font-medium transition-colors cursor-pointer',
                    location.pathname === '/'
                      ? 'border-[#F4F4F2] bg-[#F4F4F2] text-[#0A0A0B]'
                      : 'border-white/15 bg-white/[0.03] text-[#E6E7EA] hover:bg-white/10 hover:border-white/30',
                  )}
                >
                  <Home className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Home</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleNavigate('/app')}
                  className={cn(
                    'inline-flex items-center justify-center gap-1.5 min-h-[40px] px-2.5 rounded-[var(--radius-s)] border text-[12px] font-medium transition-colors cursor-pointer',
                    location.pathname === '/app'
                      ? 'border-[#F4F4F2] bg-[#F4F4F2] text-[#0A0A0B]'
                      : 'border-white/15 bg-white/[0.03] text-[#E6E7EA] hover:bg-white/10 hover:border-white/30',
                  )}
                >
                  <LayoutDashboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Dashboard</span>
                </button>
              </div>

              {/* Search input */}
              <div className="px-5 py-3 border-b border-white/10 shrink-0">
                <div className="relative flex items-center">
                  <Search
                    className="h-4 w-4 text-[#7C8088] absolute left-3 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    ref={searchRef}
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Filter features, maps, tools..."
                    aria-label="Filter features"
                    className="w-full h-10 pl-9 pr-8 rounded-[var(--radius-s)] bg-[#16171A] border border-white/15 text-[13px] text-[#F4F4F2] placeholder:text-[#7C8088] focus:outline-none focus:border-white/50"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 inline-flex items-center justify-center w-6 h-6 text-[#8E9197] hover:text-white cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Feature directory list */}
              <nav
                aria-label="All application features"
                className="flex-1 overflow-y-auto overscroll-contain px-3 py-4 space-y-6"
              >
                {filteredGroups.length === 0 ? (
                  <div className="px-3 py-10 text-center space-y-2">
                    <p className="text-[13px] text-[#B8BBC2]">
                      No features match &ldquo;{query.trim()}&rdquo;.
                    </p>
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      className="text-[12px] font-mono uppercase tracking-[0.1em] text-[#F4F4F2] underline underline-offset-4 hover:opacity-80 cursor-pointer"
                    >
                      Reset filter
                    </button>
                  </div>
                ) : (
                  filteredGroups.map((group) => (
                    <div key={group.id} className="space-y-1">
                      <div className="px-2.5 pb-1 flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7C8088]">
                          {group.label}
                        </span>
                        <span className="font-mono text-[10px] text-[#5C6066]">
                          {String(group.routes.length).padStart(2, '0')}
                        </span>
                      </div>
                      <ul className="space-y-0.5">
                        {group.routes.map((route) => {
                          const active = isRouteActive(route, location.pathname);
                          return (
                            <li key={route.id}>
                              <button
                                type="button"
                                onClick={() => handleNavigate(route.path)}
                                aria-current={active ? 'page' : undefined}
                                className={cn(
                                  'w-full text-left px-2.5 py-2.5 min-h-[40px] rounded-[var(--radius-s)] flex items-center justify-between gap-2 transition-colors cursor-pointer group',
                                  active
                                    ? 'bg-[#F4F4F2] text-[#0A0A0B] font-medium'
                                    : 'text-[#D4D6DB] hover:bg-white/[0.07] hover:text-white',
                                )}
                              >
                                <span className="min-w-0 flex items-center gap-2">
                                  <span className="text-[13px] truncate">{route.title}</span>
                                </span>
                                <ChevronRight
                                  className={cn(
                                    'h-3.5 w-3.5 shrink-0 transition-transform',
                                    active
                                      ? 'text-[#0A0A0B]'
                                      : 'text-[#5C6066] group-hover:text-white group-hover:translate-x-0.5',
                                  )}
                                  aria-hidden="true"
                                />
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ))
                )}
              </nav>

              {/* Compact footer status */}
              <div className="px-5 py-3.5 border-t border-white/10 shrink-0 flex items-center justify-between gap-3">
                {isAuthenticated ? (
                  <button
                    type="button"
                    onClick={() => handleNavigate('/app/profile')}
                    className="text-left min-w-0 flex-1 group cursor-pointer"
                  >
                    <span className="block font-mono text-[10px] uppercase tracking-[0.12em] text-[#7C8088]">
                      Active session
                    </span>
                    <span className="block text-[12px] text-[#E6E7EA] truncate group-hover:text-white">
                      {profile.displayName}
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center gap-2 w-full">
                    <button
                      type="button"
                      onClick={() => handleNavigate('/sign-in')}
                      className="flex-1 min-h-[38px] px-3 rounded-[var(--radius-s)] border border-white/20 text-[12px] font-medium text-[#F4F4F2] hover:bg-white/10 transition-colors cursor-pointer"
                    >
                      Sign in
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNavigate('/sign-up')}
                      className="flex-1 min-h-[38px] px-3 rounded-[var(--radius-s)] bg-[#F4F4F2] text-[#0A0A0B] text-[12px] font-medium hover:bg-white transition-colors cursor-pointer"
                    >
                      Create account
                    </button>
                  </div>
                )}
                {isAuthenticated && (
                  <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#5C6066] shrink-0">
                    ESC
                  </span>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
};
