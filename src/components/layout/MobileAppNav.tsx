import React, { useEffect, useRef } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Home, Map as MapIcon, Menu, Plus, X } from 'lucide-react';
import { getBottomNavFourthItem, getVisibleNavGroups, type Role } from '../../app/roles';
import { cn } from '../../utils/ui';
import { Wordmark } from '../ui';

import { renderNavIcon } from './navIcons';

/* ==========================================================================
   BottomNavigation (< md, §8.5)
   Home, Map, raised Report button, Reviews (V/A) or Activity (others), Menu.
   ========================================================================== */
export interface BottomNavigationProps {
  roles: Role[];
  hidden?: boolean;
  onOpenMenu: () => void;
}

export const BottomNavigation: React.FC<BottomNavigationProps> = ({
  roles,
  hidden = false,
  onOpenMenu,
}) => {
  if (hidden) return null;
  const fourth = getBottomNavFourthItem(roles);

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-[var(--z-sticky)] bg-[var(--color-bg-surface)] border-t border-[var(--color-border-subtle)] px-2 pt-1 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      <div className="grid grid-cols-5 items-end gap-1">
        <NavLink
          to="/app"
          end
          className={({ isActive }) =>
            cn(
              'flex flex-col items-center justify-center min-h-[48px] rounded-[var(--radius-s)] text-[12px] leading-tight gap-1',
              isActive
                ? 'text-[var(--color-action-primary)] font-semibold'
                : 'text-[var(--color-text-secondary)]',
            )
          }
        >
          <Home className="h-5 w-5" aria-hidden="true" />
          <span>Home</span>
        </NavLink>

        <NavLink
          to="/app/map"
          className={({ isActive }) =>
            cn(
              'flex flex-col items-center justify-center min-h-[48px] rounded-[var(--radius-s)] text-[12px] leading-tight gap-1',
              isActive
                ? 'text-[var(--color-action-primary)] font-semibold'
                : 'text-[var(--color-text-secondary)]',
            )
          }
        >
          <MapIcon className="h-5 w-5" aria-hidden="true" />
          <span>Map</span>
        </NavLink>

        <Link
          to="/app/reports/new"
          aria-label="New observation report"
          className="flex flex-col items-center justify-center -mt-3 min-h-[54px]"
        >
          <span className="w-11 h-11 rounded-[var(--radius-s)] bg-[var(--color-action-primary)] text-[var(--color-action-primary-text)] shadow-[var(--shadow-2)] flex items-center justify-center">
            <Plus className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-[12px] leading-tight font-medium text-[var(--color-text-primary)] mt-1">
            Report
          </span>
        </Link>

        <NavLink
          to={fourth.to}
          className={({ isActive }) =>
            cn(
              'flex flex-col items-center justify-center min-h-[48px] rounded-[var(--radius-s)] text-[12px] leading-tight gap-1',
              isActive
                ? 'text-[var(--color-action-primary)] font-semibold'
                : 'text-[var(--color-text-secondary)]',
            )
          }
        >
          {renderNavIcon(fourth.label === 'Reviews' ? 'queue' : 'reports', 'h-5 w-5')}
          <span>{fourth.label}</span>
        </NavLink>

        <button
          type="button"
          onClick={onOpenMenu}
          className="flex flex-col items-center justify-center min-h-[48px] rounded-[var(--radius-s)] text-[12px] leading-tight gap-1 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
          <span>Menu</span>
        </button>
      </div>
    </nav>
  );
};

/* ==========================================================================
   NavigationDrawer (< lg, §8.5)
   Left drawer, 86% width max 360px, focus trapped, closes on route/Esc/scrim.
   ========================================================================== */
export interface NavigationDrawerProps {
  roles: Role[];
  isOpen: boolean;
  onClose: () => void;
}

export const NavigationDrawer: React.FC<NavigationDrawerProps> = ({
  roles,
  isOpen,
  onClose,
}) => {
  const location = useLocation();
  const visibleGroups = getVisibleNavGroups(roles);
  const drawerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    if (prevPathRef.current !== location.pathname) {
      prevPathRef.current = location.pathname;
      onClose();
    }
  }, [location.pathname, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const raf = requestAnimationFrame(() => {
      drawerRef.current?.querySelector<HTMLElement>('button, a')?.focus();
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab' && drawerRef.current) {
        const focusable = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[var(--z-drawer)] lg:hidden flex" role="presentation">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-[var(--color-overlay)]"
      />
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Application navigation menu"
        className="relative z-10 w-[86%] max-w-[360px] h-full surface-dark bg-[var(--graphite-900)] text-[var(--color-text-primary)] border-r border-[var(--color-border-subtle)] shadow-[var(--shadow-3)] flex flex-col overflow-y-auto"
      >
        <div className="h-[64px] shrink-0 px-4 border-b border-[var(--color-border-subtle)] flex items-center justify-between">
          <Link to="/app" onClick={onClose}>
            <Wordmark size="sm" />
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-[var(--radius-s)] text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Full module navigation" className="flex-1 p-3 space-y-5 overflow-y-auto">
          {visibleGroups.map((group) => (
            <div key={group.id} className="space-y-1">
              {group.label && (
                <p className="px-3 py-1 type-eyebrow text-[var(--color-text-muted)]">
                  {group.label}
                </p>
              )}
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <NavLink
                      to={item.to}
                      end={item.to === '/app' || item.to === '/app/verification'}
                      onClick={onClose}
                      className={({ isActive }) =>
                        cn(
                          'flex items-center gap-3 px-3 min-h-[44px] rounded-[var(--radius-s)] type-body-m transition-colors',
                          isActive
                            ? 'bg-[var(--slate-800)] text-[var(--color-text-primary)] font-semibold'
                            : 'text-[var(--color-text-muted)] hover:bg-[var(--slate-800)]/70 hover:text-[var(--color-text-primary)]',
                        )
                      }
                    >
                      <span aria-hidden="true">{renderNavIcon(item.iconKey)}</span>
                      <span>{item.label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}

          <div className="pt-3 border-t border-[var(--color-border-subtle)] space-y-1">
            <p className="px-3 py-1 type-eyebrow text-[var(--color-text-muted)]">Account</p>
            <NavLink
              to="/app/profile"
              onClick={onClose}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3 min-h-[44px] rounded-[var(--radius-s)] type-body-m transition-colors',
                  isActive
                    ? 'bg-[var(--slate-800)] text-[var(--color-text-primary)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:bg-[var(--slate-800)]/70 hover:text-[var(--color-text-primary)]',
                )
              }
            >
              <span>Profile</span>
            </NavLink>
            <NavLink
              to="/app/settings/account"
              onClick={onClose}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 px-3 min-h-[44px] rounded-[var(--radius-s)] type-body-m transition-colors',
                  isActive
                    ? 'bg-[var(--slate-800)] text-[var(--color-text-primary)] font-semibold'
                    : 'text-[var(--color-text-muted)] hover:bg-[var(--slate-800)]/70 hover:text-[var(--color-text-primary)]',
                )
              }
            >
              <span>Settings</span>
            </NavLink>
          </div>


        </nav>
      </aside>
    </div>
  );
};
