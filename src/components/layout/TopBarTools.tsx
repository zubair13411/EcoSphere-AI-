import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Compass, HelpCircle, LogOut, Menu, Plus, Search, Settings, User } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { ROLE_LABELS, hasAnyRole } from '../../app/roles';
import { ROUTE_CATALOG } from '../../app/routeCatalog';
import { AvatarGlyph } from '../../features/account/AvatarGlyph';
import { defaultDemoRepository } from '../../data/demo/demoRepository';
import type { NotificationRecord } from '../../data/types';
import {
  getReadNotificationIds,
  markAllNotificationsReadLocal,
  markNotificationReadLocal,
} from '../../features/dashboard/dashboardService';
import { defaultReportService } from '../../features/reports/reportService';
import { cn } from '../../utils/ui';
import { Badge, Button, Dialog, SearchField, Wordmark } from '../ui';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';
import { apiRequest } from '../../services/apiClient';


const RECENT_SEARCHES_KEY = 'ecosphere_recent_searches_v1';

/* ==========================================================================
   GlobalSearch (§8.3)
   ⌘K / Ctrl+K shortcut, searches accessible routes & modules, local recent items.
   ========================================================================== */
export const GlobalSearchDialog: React.FC<{
  isOpen: boolean;
  onClose: () => void;
}> = ({ isOpen, onClose }) => {
  const { isAuthenticated, roles } = useAuth();
  const { isShowcaseDemo } = useShowcaseDemo();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const searchableRoutes = useMemo(() => {
    return ROUTE_CATALOG.filter((route) => {
      if (route.path.includes(':')) return false;
      if (route.shell === 'auth' || route.shell === 'system') return false;
      if (route.shell === 'app') {
        if (!isAuthenticated && !isShowcaseDemo) return false;
        if (isShowcaseDemo) return true;
        return hasAnyRole(roles, route.allowedRoles);
      }
      return true;
    });
  }, [isAuthenticated, isShowcaseDemo, roles]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return searchableRoutes.slice(0, 8);
    return searchableRoutes.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.path.toLowerCase().includes(q) ||
        r.purpose.toLowerCase().includes(q) ||
        (r.navGroup?.toLowerCase().includes(q) ?? false),
    );
  }, [query, searchableRoutes]);

  const handleSelect = (path: string, title: string) => {
    const nextRecent = [title, ...recent.filter((item) => item !== title)].slice(0, 5);
    setRecent(nextRecent);
    try {
      window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(nextRecent));
    } catch {
      // Ignore storage failures
    }
    onClose();
    navigate(path);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Search workspace & modules"
      description="Find pages, monitoring domains, and tools available to your current role."
      size="md"
    >
      <div className="space-y-4">
        <SearchField
          value={query}
          onChange={setQuery}
          placeholder="Search Water, Risk Analyzer, Verification, Reports..."
          size="lg"
        />

        {recent.length > 0 && query.trim() === '' && (
          <div className="space-y-1.5">
            <p className="type-eyebrow text-[var(--color-text-muted)]">Recent searches</p>
            <div className="flex flex-wrap gap-1.5">
              {recent.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => setQuery(term)}
                  className="px-2.5 py-1 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)] type-body-s text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="divide-y divide-[var(--color-border-subtle)] border border-[var(--color-border-subtle)] rounded-[var(--radius-s)] max-h-[320px] overflow-y-auto">
          {results.length === 0 ? (
            <p className="p-4 type-body-s text-[var(--color-text-muted)]">
              No matching pages for &ldquo;{query}&rdquo;.
            </p>
          ) : (
            results.map((route) => (
              <button
                key={route.id}
                type="button"
                onClick={() => handleSelect(route.path, route.title)}
                className="w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 hover:bg-[var(--color-bg-sunken)] transition-colors"
              >
                <div className="min-w-0">
                  <p className="type-label text-[var(--color-text-primary)] truncate">
                    {route.title}
                  </p>
                  <p className="type-body-s text-[var(--color-text-muted)] truncate">
                    {route.purpose}
                  </p>
                </div>
                <Badge
                  tone={route.shell === 'public' ? 'neutral' : 'simulated'}
                  size="sm"
                  text={route.navGroup ?? (route.shell === 'public' ? 'Public' : 'App')}
                />
              </button>
            ))
          )}
        </div>
      </div>
    </Dialog>
  );
};

/* ==========================================================================
   NotificationBell & ProfileMenu (§8.3)
   ========================================================================== */
export interface TopBarProps {
  onOpenMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onOpenMobileMenu }) => {
  const { isAuthenticated, isDemoMode, personaKey, profile, onboarding, settings, roles, signOut } = useAuth();
  const { isShowcaseDemo, showcaseIdentity, exitDemo, setShowExplorerDrawer } = useShowcaseDemo();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [demoNotifs, setDemoNotifs] = useState<NotificationRecord[]>([]);
  const [cloudNotifs, setCloudNotifs] = useState<NotificationRecord[]>([]);
  const [readIds, setReadIds] = useState<string[]>(() => getReadNotificationIds(personaKey));
  const [notifRevision, setNotifRevision] = useState(0);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const effectiveDisplayName = isShowcaseDemo
    ? (showcaseIdentity?.displayName || 'EcoSphere Showcase Researcher')
    : profile.displayName;
  const effectiveEmail = isShowcaseDemo
    ? (showcaseIdentity?.email || 'researcher@showcase.ecosphere.local')
    : profile.email;

  useEffect(() => {
    setReadIds(getReadNotificationIds(personaKey));
  }, [personaKey]);

  useEffect(() => {
    let active = true;
    const loadNotifications = async () => {
      if (isDemoMode) {
        try {
          const records = await defaultDemoRepository.getNotifications();
          if (active) setDemoNotifs(records);
        } catch {
          if (active) setDemoNotifs([]);
        }
        return;
      }
      if (!isAuthenticated) {
        if (active) setCloudNotifs([]);
        return;
      }
      const result = await apiRequest<{
        ok: boolean;
        notifications: Array<{
          id: string;
          type: 'verification' | 'station' | 'intervention' | 'system' | 'report' | 'alert';
          title: string;
          summary: string;
          link: string;
          createdAt: string;
          readAt: string | null;
        }>;
      }>('/notifications', { requireAuth: true });
      if (!active) return;
      if (!result.ok || !result.data) {
        setCloudNotifs([]);
        return;
      }
      setCloudNotifs(result.data.notifications.map((notification) => ({
        id: notification.id,
        type: notification.type === 'alert' ? 'system' : notification.type,
        title: notification.title,
        summary: notification.summary,
        link: notification.link,
        createdAt: notification.createdAt,
        readAt: notification.readAt ?? undefined,
        isDemo: false,
      })));
    };

    void loadNotifications();
    const unsub = isDemoMode
      ? defaultReportService.subscribe(() => setNotifRevision((revision) => revision + 1))
      : () => {};
    return () => {
      active = false;
      unsub();
    };
  }, [isDemoMode, isAuthenticated]);

  const topBarViewer = useMemo(
    () => ({
      isAuthenticated,
      personaKey,
      roles,
      displayName: profile.displayName,
    }),
    [isAuthenticated, personaKey, roles, profile.displayName],
  );

  const notifications = useMemo(() => {
    if (!isDemoMode) {
      return cloudNotifs.map((notification) => ({
        ...notification,
        isRead: Boolean(notification.readAt),
      })).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    const localReportNotifs = defaultReportService.listNotificationsForViewer(topBarViewer);
    const localIds = new Set(localReportNotifs.map((notification) => notification.id));
    const mergedDemo = demoNotifs
      .filter((notification) => !localIds.has(notification.id))
      .map((notification) => ({
        ...notification,
        isRead: Boolean(notification.readAt) || readIds.includes(notification.id),
      }));
    return [...localReportNotifs, ...mergedDemo].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [isDemoMode, cloudNotifs, topBarViewer, demoNotifs, readIds, notifRevision]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const markNotificationRead = (id: string) => {
    if (isDemoMode) {
      const notification = notifications.find((item) => item.id === id);
      if (notification?.eventKey) defaultReportService.markNotificationRead(id);
      else setReadIds(markNotificationReadLocal(personaKey, id));
      return;
    }
    void apiRequest<{ ok: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      requireAuth: true,
    }).then((result) => {
      if (result.ok) {
        setCloudNotifs((current) => current.map((item) => item.id === id
          ? { ...item, readAt: new Date().toISOString() }
          : item));
      }
    });
  };

  const markAllNotificationsRead = () => {
    if (isDemoMode) {
      defaultReportService.markAllNotificationsRead(topBarViewer);
      setReadIds(markAllNotificationsReadLocal(personaKey, notifications.map((item) => item.id)));
      return;
    }
    const unread = cloudNotifs.filter((item) => !item.readAt);
    void Promise.all(unread.map((item) =>
      apiRequest<{ ok: boolean }>(`/notifications/${encodeURIComponent(item.id)}/read`, {
        method: 'POST',
        requireAuth: true,
      }),
    )).then((results) => {
      const completed = new Set(unread.filter((item, index) => results[index].ok).map((item) => item.id));
      setCloudNotifs((current) => current.map((item) =>
        completed.has(item.id) ? { ...item, readAt: new Date().toISOString() } : item,
      ));
    });
  };

  // Global ⌘K / Ctrl+K shortcut (§8.3)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!settings.accessibility.disableKeyboardShortcuts && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settings.accessibility.disableKeyboardShortcuts]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  return (
    <>
      <header className="h-[64px] shrink-0 bg-[var(--color-bg-surface)] border-b border-[var(--color-border-subtle)] px-4 md:px-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="hidden md:inline-flex lg:hidden items-center justify-center min-w-[44px] min-h-[44px] rounded-[var(--radius-s)] border border-[var(--color-border-control)] text-[var(--color-text-primary)]"
          >
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>

          <Link to="/app" className="lg:hidden inline-flex shrink-0">
            <Wordmark size="sm" />
          </Link>

          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Open global search"
            className="hidden sm:inline-flex items-center gap-2.5 px-3 min-h-[40px] w-64 md:w-72 rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-canvas)] text-[var(--color-text-muted)] hover:border-[var(--color-text-primary)] transition-colors"
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="type-body-s truncate">Search modules &amp; routes</span>
            <kbd className="ml-auto type-mono-s px-1.5 py-0.5 rounded-[var(--radius-xs)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)]">
              ⌘K
            </kbd>
          </button>
        </div>

        <div className="flex items-center gap-2 md:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
            className="sm:hidden inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-[var(--radius-s)] border border-[var(--color-border-control)] text-[var(--color-text-primary)]"
          >
            <Search className="h-4 w-4" aria-hidden="true" />
          </button>

          <Link to="/app/reports/new" className="hidden sm:inline-flex">
            <Button variant="primary" size="md" leadingIcon={<Plus className="h-4 w-4" />}>
              Report
            </Button>
          </Link>

          {/* NotificationBell */}
          <div ref={notifRef} className="relative">
            <button
              type="button"
              aria-label={`Notifications (${unreadCount} unread)`}
              aria-expanded={notifOpen}
              aria-haspopup="dialog"
              onClick={() => {
                setNotifOpen((prev) => !prev);
                setProfileOpen(false);
              }}
              className="relative inline-flex items-center justify-center min-w-[44px] min-h-[44px] lg:min-w-[40px] lg:min-h-[40px] rounded-[var(--radius-s)] border border-[var(--color-border-control)] text-[var(--color-text-primary)] hover:bg-[var(--color-bg-sunken)]"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {unreadCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-[var(--radius-xs)] bg-[var(--color-primary)] text-[var(--color-on-primary)] text-[11px] font-semibold leading-[18px] text-center"
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
              <span className="sr-only">{unreadCount} unread notifications</span>
            </button>

            {notifOpen && (
              <div
                role="dialog"
                aria-label="Recent notifications"
                className="absolute right-0 mt-2 w-[310px] sm:w-[360px] z-[var(--z-drawer)] rounded-[var(--radius-m)] bg-[var(--color-bg-raised)] border border-[var(--color-border-strong)] shadow-[var(--shadow-2)] overflow-hidden"
              >
                <div className="px-4 py-3 border-b border-[var(--color-border-subtle)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <p className="type-heading-s">Notifications</p>
                    {unreadCount > 0 && <Badge text={`${unreadCount} new`} tone="info" size="sm" />}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        markAllNotificationsRead();
                      }}
                      className="type-body-s text-[var(--color-link)] hover:underline underline-offset-4"
                    >
                      Mark all read
                    </button>
                  )}
                </div>

                <div className="max-h-[300px] overflow-y-auto divide-y divide-[var(--color-border-subtle)]">
                  {notifications.length === 0 ? (
                    <p className="p-4 type-body-s text-[var(--color-text-secondary)]">
                      No notifications yet. Citizen report submissions and reviewer decisions appear here.
                    </p>
                  ) : (
                    notifications.slice(0, 5).map((n) => (
                      <Link
                        key={n.id}
                        to={n.link}
                        onClick={() => {
                          if (!n.isRead) {
                            markNotificationRead(n.id);
                          }
                          setNotifOpen(false);
                        }}
                        className="block px-4 py-3 hover:bg-[var(--color-bg-sunken)] transition-colors space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="type-label text-[var(--color-text-primary)] truncate">
                            {n.title}
                          </p>
                          {!n.isRead && <Badge text="Unread" tone="info" size="sm" />}
                        </div>
                        <p className="type-body-s text-[var(--color-text-secondary)] line-clamp-2">
                          {n.summary}
                        </p>
                      </Link>
                    ))
                  )}
                </div>

                <div className="px-4 py-2.5 border-t border-[var(--color-border-subtle)] bg-[var(--color-bg-sunken)]/50 flex items-center justify-between">
                  <Link
                    to="/app/notifications"
                    onClick={() => setNotifOpen(false)}
                    className="type-label text-[var(--color-link)] hover:underline underline-offset-4"
                  >
                    View all notifications
                  </Link>
                  <span className="text-[11px] text-[var(--color-text-muted)]">
                    In-app feed
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* ProfileMenu */}
          <div ref={profileRef} className="relative">
            <button
              type="button"
              aria-label={`Account menu (${effectiveDisplayName})`}
              aria-expanded={profileOpen}
              aria-haspopup="menu"
              onClick={() => {
                setProfileOpen((prev) => !prev);
                setNotifOpen(false);
              }}
              className="inline-flex items-center gap-2 pl-2 pr-2.5 min-h-[44px] lg:min-h-[40px] rounded-[var(--radius-s)] border border-[var(--color-border-control)] bg-[var(--color-bg-surface)] hover:bg-[var(--color-bg-sunken)]"
            >
              <AvatarGlyph
                displayName={effectiveDisplayName}
                preset={isShowcaseDemo ? 'contour' : profile.avatarPreset}
                dataUrl={profile.avatarDataUrl}
                size="sm"
              />
              <span className="hidden md:inline type-label text-[var(--color-text-primary)] max-w-[160px] truncate">
                {effectiveDisplayName}
              </span>
            </button>

            {profileOpen && (
              <div
                role="menu"
                aria-label="Account menu"
                className="absolute right-0 mt-2 w-[310px] z-[var(--z-drawer)] rounded-[var(--radius-m)] bg-[var(--color-bg-raised)] border border-[var(--color-border-strong)] shadow-[var(--shadow-2)] p-3 space-y-3"
              >
                <div className="space-y-1.5 pb-2 border-b border-[var(--color-border-subtle)]">
                  <div className="flex items-center justify-between gap-1">
                    <p className="type-heading-s text-[var(--color-text-primary)] truncate">
                      {effectiveDisplayName}
                    </p>
                    {isShowcaseDemo && (
                      <Badge text="DEMO" tone="simulated" size="sm" />
                    )}
                  </div>
                  {effectiveEmail && (
                    <p className="type-body-s text-[var(--color-text-muted)] truncate">
                      {effectiveEmail}
                    </p>
                  )}
                  {isShowcaseDemo ? (
                    <div className="pt-1">
                      <p className="text-[11px] font-medium text-[var(--color-text-secondary)]">
                        EcoSphere Demonstration Research Institute
                      </p>
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        <Badge text="DEMO ACCOUNT" tone="simulated" size="sm" />
                        <Badge text="Lead Researcher" tone="neutral" size="sm" />
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {roles.map((r) => (
                        <Badge key={r} text={ROLE_LABELS[r]} tone="neutral" size="sm" />
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-0.5">
                  {isShowcaseDemo && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setProfileOpen(false);
                        setShowExplorerDrawer(true);
                      }}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--radius-s)] type-body-s hover:bg-[var(--color-bg-sunken)] text-left"
                    >
                      <Compass className="h-4 w-4 text-emerald-500" aria-hidden="true" />
                      <span className="font-medium text-emerald-500">Showcase Explorer Drawer</span>
                    </button>
                  )}
                  <Link
                    to="/app/profile"
                    role="menuitem"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--radius-s)] type-body-s hover:bg-[var(--color-bg-sunken)]"
                  >
                    <User className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                    <span>Profile</span>
                  </Link>
                  <Link
                    to="/app/settings/account"
                    role="menuitem"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--radius-s)] type-body-s hover:bg-[var(--color-bg-sunken)]"
                  >
                    <Settings className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                    <span>Settings</span>
                  </Link>
                  <Link
                    to="/app/onboarding"
                    role="menuitem"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-[var(--radius-s)] type-body-s hover:bg-[var(--color-bg-sunken)]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Compass className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                      <span>{onboarding.status === 'completed' ? 'Workspace setup' : 'Resume onboarding'}</span>
                    </span>
                    {onboarding.status !== 'completed' && (
                      <Badge text="Incomplete" tone="info" size="sm" />
                    )}
                  </Link>
                  <Link
                    to="/contact"
                    role="menuitem"
                    onClick={() => setProfileOpen(false)}
                    className="flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--radius-s)] type-body-s hover:bg-[var(--color-bg-sunken)]"
                  >
                    <HelpCircle className="h-4 w-4 text-[var(--color-text-secondary)]" aria-hidden="true" />
                    <span>Help &amp; support</span>
                  </Link>
                </div>

                <div className="pt-2 border-t border-[var(--color-border-subtle)]">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      if (isShowcaseDemo) {
                        void exitDemo();
                      } else {
                        signOut('/');
                      }
                    }}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-[var(--radius-s)] type-body-s text-[var(--color-error)] hover:bg-[var(--color-bg-error)]',
                    )}
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{isShowcaseDemo ? 'Exit Showcase Demo' : 'Sign out'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      <GlobalSearchDialog isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
};
