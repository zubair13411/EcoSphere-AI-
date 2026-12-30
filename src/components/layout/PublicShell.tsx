import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { cn } from '../../utils/ui';
import { Button, Wordmark } from '../ui';
import { MagneticButton } from '../motion';

export interface PublicShellProps {
  children: React.ReactNode;
  hideFooter?: boolean;
  headerVariant?: 'solid' | 'overHero';
  fullBleed?: boolean;
}

const PUBLIC_NAV_LINKS = [
  { to: '/explore', label: 'Explore' },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/research', label: 'Research' },
  { to: '/community', label: 'Community' },
  { to: '/impact', label: 'Impact' },
];

export const SiteFooter: React.FC = () => {
  return (
    <footer className="surface-dark bg-[#0A0A0B] text-[#F4F4F2] border-t border-white/10">
      <div className="max-w-[1440px] mx-auto px-6 md:px-10 lg:px-14 py-16 md:py-24 space-y-14">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
          <div className="lg:col-span-5 space-y-4">
            <Link to="/" className="inline-flex focus-visible:rounded-[var(--radius-s)]">
              <Wordmark size="md" />
            </Link>
            <p className="type-body-s text-[#A8ABB2] max-w-[38ch] leading-relaxed">
              Precision environmental intelligence linking field observation, structured
              verification, physics modeling, and accountable community action.
            </p>
          </div>

          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-8">
            <div className="space-y-3">
              <h2 className="type-eyebrow text-[#8E9197]">Platform</h2>
              <ul className="space-y-2.5 type-body-s text-[#C4C7CD]">
                <li><Link to="/" className="hover:text-white transition-colors">Home</Link></li>
                <li><Link to="/about" className="hover:text-white transition-colors">About</Link></li>
                <li><Link to="/how-it-works" className="hover:text-white transition-colors">How It Works</Link></li>
                <li><Link to="/explore" className="hover:text-white transition-colors">Explore Map</Link></li>
                <li><Link to="/impact" className="hover:text-white transition-colors">Impact</Link></li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="type-eyebrow text-[#8E9197]">Research</h2>
              <ul className="space-y-2.5 type-body-s text-[#C4C7CD]">
                <li><Link to="/research" className="hover:text-white transition-colors">Research Hub</Link></li>
                <li><Link to="/research/datasets/demo-dataset-1" className="hover:text-white transition-colors">Sample Dataset</Link></li>
                <li><Link to="/research/articles/demo-article-1" className="hover:text-white transition-colors">Sample Article</Link></li>
                <li><Link to="/research/projects/demo-project-1" className="hover:text-white transition-colors">Sample Project</Link></li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="type-eyebrow text-[#8E9197]">Community</h2>
              <ul className="space-y-2.5 type-body-s text-[#C4C7CD]">
                <li><Link to="/community" className="hover:text-white transition-colors">Participate</Link></li>
                <li><Link to="/community/guidelines" className="hover:text-white transition-colors">Guidelines</Link></li>
                <li><Link to="/sign-up" className="hover:text-white transition-colors">Create account</Link></li>
                <li><Link to="/contact" className="hover:text-white transition-colors">Contact</Link></li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="type-eyebrow text-[#8E9197]">Legal</h2>
              <ul className="space-y-2.5 type-body-s text-[#C4C7CD]">
                <li><Link to="/privacy" className="hover:text-white transition-colors">Privacy</Link></li>
                <li><Link to="/terms" className="hover:text-white transition-colors">Terms</Link></li>
                <li><Link to="/accessibility" className="hover:text-white transition-colors">Accessibility</Link></li>
                <li><Link to="/design-system" className="hover:text-white transition-colors">Design System</Link></li>
              </ul>
            </div>
          </div>
        </div>

        <div className="pt-8 border-t border-white/10 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 type-body-s text-[#8E9197]">
          <p className="max-w-[78ch]">
            EcoSphere AI distinguishes measured, imported, community-reported, calculated,
            inferred, and unavailable records. Community review is not scientific certification,
            and EcoSphere AI is not an emergency service.
          </p>
        </div>
      </div>
    </footer>
  );
};

export const PublicShell: React.FC<PublicShellProps> = ({
  children,
  hideFooter = false,
  headerVariant = 'solid',
  fullBleed = false,
}) => {
  const { isAuthenticated, profile } = useAuth();
  const { enterDemo, isShowcaseDemo } = useShowcaseDemo();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [isScrolled, setIsScrolled] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const drawerRef = useRef<HTMLDivElement>(null);

  const handleLaunchDemo = async () => {
    if (demoLoading) return;
    if (isShowcaseDemo) {
      setMobileMenuOpen(false);
      navigate('/app');
      return;
    }
    setDemoLoading(true);
    try {
      const ok = await enterDemo(location.pathname);
      setMobileMenuOpen(false);
      navigate(ok ? '/app' : '/demo');
    } finally {
      setDemoLoading(false);
    }
  };

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let raf = 0;
    let lastScrolled = false;
    const compute = () => {
      raf = 0;
      let next = false;
      if (headerVariant !== 'overHero') {
        next = window.scrollY > 36;
      } else {
        // Stay dark obsidian while inside the dark #biosphere hero stage
        const heroEl = document.getElementById('biosphere');
        if (heroEl) {
          next = heroEl.getBoundingClientRect().bottom <= 72;
        } else {
          next = window.scrollY > 36;
        }
      }
      if (next !== lastScrolled) {
        lastScrolled = next;
        setIsScrolled(next);
      }
    };
    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(compute);
    };
    compute();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
    };
  }, [headerVariant]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    const raf = requestAnimationFrame(() => {
      drawerRef.current?.querySelector<HTMLElement>('button, a')?.focus();
    });
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const overHero = headerVariant === 'overHero';
  const darkHeader = overHero && !isScrolled;

  return (
    <div className="min-h-screen flex flex-col bg-[var(--color-bg-canvas)] text-[var(--color-text-primary)]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-tooltip)] focus:px-4 focus:py-2 focus:rounded-[var(--radius-s)] focus:bg-[var(--color-bg-raised)] focus:text-[var(--color-text-primary)] focus:border focus:border-[var(--color-border-strong)]"
      >
        Skip to content
      </a>

      <header
        className={cn(
          'fixed top-0 left-0 right-0 z-[var(--z-sticky)] h-[72px] transition-colors duration-200 border-b will-change-transform',
          darkHeader
            ? 'surface-dark bg-[#0A0A0B]/92 border-white/[0.08]'
            : 'bg-[#F4F4F2]/96 border-[#DCDCD8]',
        )}
      >
        <div className="max-w-[1440px] h-full mx-auto px-6 md:px-10 lg:px-14 flex items-center justify-between gap-6">
          {/* Zone 1: Single Brand Wordmark */}
          <Link to="/" className="inline-flex items-center shrink-0 focus-visible:rounded-[var(--radius-s)]">
            <Wordmark size="md" />
          </Link>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav aria-label="Public navigation" className="hidden lg:flex items-center gap-8">
            {PUBLIC_NAV_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    'relative py-1.5 text-[13px] tracking-[-0.005em] whitespace-nowrap shrink-0 transition-colors',
                    'after:absolute after:left-0 after:bottom-0 after:h-[1px] after:w-full after:origin-left after:scale-x-0 after:transition-transform after:duration-200 hover:after:scale-x-100',
                    darkHeader ? 'after:bg-[#F4F4F2]' : 'after:bg-[#0E0E10]',
                    isActive
                      ? darkHeader
                        ? 'text-white font-medium after:scale-x-100'
                        : 'text-[#0E0E10] font-medium after:scale-x-100'
                      : darkHeader
                        ? 'text-[#B8BBC2] hover:text-white'
                        : 'text-[#55575B] hover:text-[#0E0E10]',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="hidden lg:flex items-center gap-4 shrink-0">
            <button
              type="button"
              disabled={demoLoading}
              onClick={() => {
                void handleLaunchDemo();
              }}
              className={cn(
                'text-[13px] font-medium tracking-tight px-3 py-1.5 rounded transition-all border disabled:opacity-60',
                darkHeader
                  ? 'border-emerald-500/40 text-emerald-300 hover:text-white hover:bg-emerald-500/15'
                  : 'border-emerald-700/40 text-emerald-800 hover:text-emerald-950 hover:bg-emerald-600/10',
              )}
              title="Instant public access to interactive demonstration workspace"
            >
              {demoLoading ? 'Starting...' : 'Demo'}
            </button>
            {isAuthenticated ? (
              <>
                <Link
                  to="/app/profile"
                  className={cn(
                    'text-[13px] max-w-[130px] truncate transition-colors',
                    darkHeader ? 'text-[#B8BBC2] hover:text-white' : 'text-[#55575B] hover:text-[#0E0E10]',
                  )}
                >
                  {profile.displayName}
                </Link>
                <MagneticButton
                  to="/app"
                  variant={darkHeader ? 'solidLight' : 'solidDark'}
                  size="md"
                  strength={0.22}
                >
                  Open app
                </MagneticButton>
              </>
            ) : (
              <>
                <Link
                  to="/sign-in"
                  className={cn(
                    'text-[13px] whitespace-nowrap transition-colors',
                    darkHeader ? 'text-[#D4D6DC] hover:text-white' : 'text-[#3F4146] hover:text-[#0E0E10]',
                  )}
                >
                  Sign in
                </Link>
                <MagneticButton
                  to="/sign-up"
                  variant={darkHeader ? 'solidLight' : 'solidDark'}
                  size="md"
                  strength={0.22}
                >
                  Open workspace
                </MagneticButton>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileMenuOpen}
            className={cn(
              'lg:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-[var(--radius-s)] border transition-colors',
              darkHeader
                ? 'border-white/25 text-white hover:bg-white/10'
                : 'border-[#0E0E10]/25 text-[#0E0E10] hover:bg-black/5',
            )}
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Mobile & Tablet Drawer (< lg) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[var(--z-drawer)] lg:hidden flex" role="presentation">
          <div
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-[var(--color-overlay)]"
          />
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Site navigation"
            className="relative z-10 ml-auto w-full max-w-[340px] h-full bg-[#0E0E10] text-[#F4F4F2] border-l border-white/10 flex flex-col overflow-y-auto"
          >
            <div className="px-6 h-[72px] border-b border-white/10 flex items-center justify-between surface-dark">
              <Wordmark size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] text-[#B8BBC2] hover:text-white"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav aria-label="Mobile public navigation" className="px-6 py-8 flex flex-col gap-2">
              {PUBLIC_NAV_LINKS.map((item, idx) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    cn(
                      'py-3 border-b border-white/10 flex items-baseline justify-between font-medium tracking-[-0.02em] text-[22px] transition-colors',
                      isActive ? 'text-white' : 'text-[#A0A3AA] hover:text-white',
                    )
                  }
                >
                  <span>{item.label}</span>
                  <span className="font-mono text-[11px] text-[#6F7278]">0{idx + 1}</span>
                </NavLink>
              ))}
            </nav>

            <div className="mt-auto px-6 py-6 border-t border-white/10 space-y-3">
              <button
                type="button"
                disabled={demoLoading}
                onClick={() => {
                  void handleLaunchDemo();
                }}
                className="w-full py-2.5 px-4 rounded text-center text-sm font-medium tracking-tight bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25 transition-colors disabled:opacity-60"
              >
                {demoLoading ? 'Starting Showcase Demo...' : 'Explore Showcase Demo'}
              </button>
              {isAuthenticated ? (
                <div className="flex flex-col gap-2.5">
                  <Link to="/app" className="block">
                    <Button variant="onDark" fullWidth>
                      Open app
                    </Button>
                  </Link>
                  <Link to="/app/profile" className="block">
                    <Button variant="secondary" fullWidth className="text-white border-white/25 hover:bg-white/10">
                      {profile.displayName}
                    </Button>
                  </Link>
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  <Link to="/sign-up" className="block">
                    <Button variant="onDark" fullWidth>
                      Open workspace
                    </Button>
                  </Link>
                  <Link to="/sign-in" className="block">
                    <Button variant="secondary" fullWidth className="text-white border-white/25 hover:bg-white/10">
                      Sign in
                    </Button>
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <main
        id="main-content"
        className={cn(
          'flex-1',
          !overHero && 'pt-[72px]',
          !fullBleed && 'max-w-[1440px] w-full mx-auto px-6 md:px-10 lg:px-14 py-10 md:py-16',
        )}
      >
        {children}
      </main>

      {!hideFooter && <SiteFooter />}
    </div>
  );
};
