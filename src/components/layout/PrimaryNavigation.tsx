import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Folder } from 'lucide-react';
import { getVisibleNavGroups, type NavGroupConfig, type Role } from '../../app/roles';
import { cn } from '../../utils/ui';
import { Tooltip, Wordmark } from '../ui';
import { renderNavIcon } from './navIcons';

export interface PrimaryNavigationProps {
  roles: Role[];
  isCollapsed: boolean;
  onToggleCollapse: () => void;
}

function isGroupActive(group: NavGroupConfig, pathname: string): boolean {
  return group.items.some((item) => {
    if (item.to === '/app') return pathname === '/app';
    return pathname === item.to || pathname.startsWith(`${item.to}/`);
  });
}

function isItemActive(to: string, pathname: string): boolean {
  if (to === '/app') return pathname === '/app';
  if (to === '/app/verification') {
    return (
      pathname === '/app/verification' ||
      (pathname.startsWith('/app/verification/') && !pathname.startsWith('/app/verification/queue'))
    );
  }
  return pathname === to || pathname.startsWith(`${to}/`);
}

/**
 * PrimaryNavigation (§8.2):
 * Charcoal sidebar (graphite-900), 264px expanded, 72px collapsed.
 * Collapsible groups; group containing active route always open.
 * Collapsed: icon-only with tooltip, or flyout menu for groups.
 */
export const PrimaryNavigation: React.FC<PrimaryNavigationProps> = ({
  roles,
  isCollapsed,
  onToggleCollapse,
}) => {
  const location = useLocation();
  const visibleGroups = useMemo(() => getVisibleNavGroups(roles), [roles]);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    monitor: true,
    understand: true,
    participate: true,
    act: true,
    administration: true,
  });
  const [flyoutGroupId, setFlyoutGroupId] = useState<string | null>(null);
  const flyoutContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFlyoutGroupId(null);
  }, [location.pathname]);

  // Ensure active group is always open (§8.2)
  useEffect(() => {
    visibleGroups.forEach((group) => {
      if (group.collapsible && isGroupActive(group, location.pathname)) {
        setOpenGroups((prev) => (prev[group.id] ? prev : { ...prev, [group.id]: true }));
      }
    });
  }, [location.pathname, visibleGroups]);

  // Close collapsed flyout on Escape or outside click
  useEffect(() => {
    if (!flyoutGroupId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFlyoutGroupId(null);
    };
    const onDown = (e: MouseEvent) => {
      if (flyoutContainerRef.current && !flyoutContainerRef.current.contains(e.target as Node)) {
        setFlyoutGroupId(null);
      }
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [flyoutGroupId]);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <aside
      ref={flyoutContainerRef}
      aria-label="Primary application navigation"
      className={cn(
        'hidden lg:flex flex-col shrink-0 surface-dark bg-[var(--graphite-900)] text-[var(--color-text-primary)] border-r border-[var(--color-border-subtle)]',
        'transition-[width] duration-[var(--motion-base)] ease-[var(--ease-standard)] select-none',
        isCollapsed ? 'w-[72px]' : 'w-[264px]',
      )}
    >
      {/* Brand header (64px matching TopBar) */}
      <div
        className={cn(
          'h-[64px] shrink-0 border-b border-[var(--color-border-subtle)] flex items-center',
          isCollapsed ? 'justify-center px-2' : 'px-5',
        )}
      >
        <Link
          to="/app"
          aria-label="EcoSphere AI Dashboard"
          className="inline-flex items-center focus-visible:rounded-[var(--radius-s)]"
        >
          <Wordmark size="sm" showMark={true} className={isCollapsed ? '[&>span]:hidden' : ''} />
        </Link>
      </div>

      {/* Scrollable Navigation Groups */}
      <nav aria-label="Application sections" className="flex-1 overflow-y-auto py-3 px-2 space-y-4">
        {visibleGroups.map((group) => {
          const groupActive = isGroupActive(group, location.pathname);
          const isOpen = !group.collapsible || openGroups[group.id] || groupActive;

          if (isCollapsed && group.collapsible) {
            const firstIcon = group.items[0]?.iconKey ?? 'dashboard';
            const flyoutOpen = flyoutGroupId === group.id;
            const groupButton = (
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={flyoutOpen}
                aria-label={group.label}
                onClick={() => setFlyoutGroupId((prev) => (prev === group.id ? null : group.id))}
                className={cn(
                  'relative w-12 h-11 rounded-[var(--radius-s)] flex items-center justify-center transition-colors',
                  groupActive
                    ? 'bg-[var(--color-bg-selected)] text-[var(--color-text-primary)]'
                    : 'text-[var(--color-text-muted)] hover:bg-[var(--slate-800)] hover:text-[var(--color-text-primary)]',
                )}
              >
                {groupActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 top-2 bottom-2 w-[2px] bg-[var(--sage-300)]"
                  />
                )}
                {group.id === 'administration' ? (
                  <Folder className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <span aria-hidden="true">{renderNavIcon(firstIcon, 'h-4 w-4')}</span>
                )}
              </button>
            );
            return (
              <div key={group.id} className="relative flex justify-center">
                {flyoutOpen ? (
                  groupButton
                ) : (
                  <Tooltip content={group.label ?? group.id} side="bottom">
                    {groupButton}
                  </Tooltip>
                )}

                {flyoutOpen && (
                  <div
                    role="menu"
                    aria-label={`${group.label} menu`}
                    className="fixed left-[76px] z-[var(--z-drawer)] min-w-[220px] py-2 rounded-[var(--radius-m)] bg-[var(--color-bg-raised)] border border-[var(--color-border-strong)] shadow-[var(--shadow-2)]"
                  >
                    <p className="px-3.5 py-1.5 type-eyebrow text-[var(--color-text-accent)]">
                      {group.label}
                    </p>
                    {group.items.map((item) => {
                      const active = isItemActive(item.to, location.pathname);
                      return (
                        <Link
                          key={item.id}
                          to={item.to}
                          role="menuitem"
                          aria-current={active ? 'page' : undefined}
                          onClick={() => setFlyoutGroupId(null)}
                          className={cn(
                            'flex items-center gap-2.5 px-3.5 py-2.5 type-body-s transition-colors',
                            active
                              ? 'bg-[var(--color-bg-selected)] text-[var(--color-text-primary)] font-semibold'
                              : 'text-[var(--color-text-secondary)] hover:bg-[var(--slate-800)] hover:text-[var(--color-text-primary)]',
                          )}
                        >
                          <span aria-hidden="true">{renderNavIcon(item.iconKey)}</span>
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          return (
            <div key={group.id} className="space-y-1">
              {group.label && !isCollapsed && (
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(group.id)}
                  className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-left rounded-[var(--radius-xs)] hover:bg-[var(--slate-800)]/60"
                >
                  <span className="type-eyebrow text-[var(--color-text-muted)]">
                    {group.label}
                  </span>
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 text-[var(--color-text-muted)] transition-transform duration-[var(--motion-fast)]',
                      !isOpen && '-rotate-90',
                    )}
                    aria-hidden="true"
                  />
                </button>
              )}

              {isOpen && (
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const active = isItemActive(item.to, location.pathname);
                    const linkNode = (
                      <NavLink
                        to={item.to}
                        end={item.to === '/app' || item.to === '/app/verification'}
                        aria-current={active ? 'page' : undefined}
                        className={cn(
                          'relative flex items-center gap-3 rounded-[var(--radius-s)] min-h-[40px] transition-colors duration-[var(--motion-fast)]',
                          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-focus)] focus-visible:-outline-offset-2',
                          isCollapsed ? 'justify-center px-2 mx-auto w-12' : 'px-3',
                          active
                            ? 'bg-[var(--slate-800)] text-[var(--color-text-primary)] font-medium'
                            : 'text-[var(--color-text-muted)] hover:bg-[var(--slate-800)]/70 hover:text-[var(--color-text-primary)]',
                        )}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-[var(--sage-300)]"
                          />
                        )}
                        <span aria-hidden="true">{renderNavIcon(item.iconKey)}</span>
                        {!isCollapsed && (
                          <span className="type-body-s truncate">{item.label}</span>
                        )}
                      </NavLink>
                    );

                    return (
                      <li key={item.id}>
                        {isCollapsed ? (
                          <Tooltip content={item.label} side="bottom">
                            {linkNode}
                          </Tooltip>
                        ) : (
                          linkNode
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </nav>

      {/* Collapse Toggle Footer */}
      <div className="p-2 border-t border-[var(--color-border-subtle)]">
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className={cn(
            'w-full min-h-[40px] rounded-[var(--radius-s)] flex items-center gap-2.5 text-[var(--color-text-muted)] hover:bg-[var(--slate-800)] hover:text-[var(--color-text-primary)] transition-colors',
            isCollapsed ? 'justify-center px-2' : 'px-3',
          )}
        >
          {isCollapsed ? (
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          ) : (
            <>
              <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="type-body-s">Collapse</span>
              <kbd className="ml-auto type-mono-s text-[var(--color-text-muted)] px-1.5 py-0.5 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)]">
                [
              </kbd>
            </>
          )}
        </button>
      </div>
    </aside>
  );
};
