import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck, MailWarning } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import type { RouteMeta } from '../../app/routeCatalog';
import { AppShell } from '../../components/layout';
import {
  Alert,
  Badge,
  Button,
  EmptyState,
  Panel,
} from '../../components/ui';
import { defaultDemoRepository } from '../../data/demo/demoRepository';
import { apiRequest } from '../../services/apiClient';
import { formatTimestampPair } from '../../data/provenance';
import type { NotificationRecord } from '../../data/types';
import {
  getReadNotificationIds,
  markAllNotificationsReadLocal,
  markNotificationReadLocal,
} from '../dashboard/dashboardService';
import type { ReportViewerContext } from './reportLifecycle';
import { defaultReportService } from './reportService';

export const NotificationsPage: React.FC<{ routeMeta: RouteMeta }> = ({ routeMeta }) => {
  const { isAuthenticated, isDemoMode, personaKey, roles, profile, settings } = useAuth();
  const [demoNotifs, setDemoNotifs] = useState<NotificationRecord[]>([]);
  const [cloudNotifs, setCloudNotifs] = useState<NotificationRecord[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [readIds, setReadIds] = useState<string[]>(() => getReadNotificationIds(personaKey));
  const [revision, setRevision] = useState(0);

  const viewer: ReportViewerContext = useMemo(
    () => ({
      isAuthenticated,
      personaKey,
      roles,
      displayName: profile.displayName,
    }),
    [isAuthenticated, personaKey, roles, profile.displayName],
  );

  useEffect(() => {
    setReadIds(getReadNotificationIds(personaKey));
  }, [personaKey]);

  useEffect(() => {
    let active = true;
    const loadNotifications = async () => {
      setLoadError(null);
      if (isDemoMode) {
        try {
          const records = await defaultDemoRepository.getNotifications();
          if (active) setDemoNotifs(records);
        } catch {
          if (active) setLoadError('Sample notifications could not be loaded.');
        }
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
        setLoadError(result.error?.message || 'Live notifications are unavailable.');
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
      ? defaultReportService.subscribe(() => setRevision((r) => r + 1))
      : () => {};
    return () => {
      active = false;
      unsub();
    };
  }, [isDemoMode, isAuthenticated]);

  const notifications = useMemo(() => {
    if (!isDemoMode) {
      return cloudNotifs.map((notification) => ({
        ...notification,
        isRead: Boolean(notification.readAt),
      })).sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }

    const localReportNotifs = defaultReportService.listNotificationsForViewer(viewer);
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
  }, [isDemoMode, cloudNotifs, viewer, demoNotifs, readIds, revision]);

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  const handleMarkRead = async (id: string) => {
    if (isDemoMode) {
      const notification = notifications.find((item) => item.id === id);
      if (notification?.eventKey) defaultReportService.markNotificationRead(id);
      else setReadIds(markNotificationReadLocal(personaKey, id));
      return;
    }
    const result = await apiRequest<{ ok: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, {
      method: 'POST',
      requireAuth: true,
    });
    if (result.ok) {
      setCloudNotifs((current) => current.map((item) => item.id === id
        ? { ...item, readAt: new Date().toISOString() }
        : item));
    } else {
      setLoadError(result.error?.message || 'Could not mark notification as read.');
    }
  };

  const handleMarkAllRead = async () => {
    if (isDemoMode) {
      defaultReportService.markAllNotificationsRead(viewer);
      setReadIds(markAllNotificationsReadLocal(personaKey, notifications.map((item) => item.id)));
      return;
    }
    const unread = cloudNotifs.filter((item) => !item.readAt);
    const results = await Promise.all(unread.map((item) =>
      apiRequest<{ ok: boolean }>(`/notifications/${encodeURIComponent(item.id)}/read`, {
        method: 'POST',
        requireAuth: true,
      }),
    ));
    const failed = results.some((result) => !result.ok);
    if (failed) {
      setLoadError('Some notifications could not be marked as read. Please retry.');
    }
    const completed = new Set(unread.filter((item, index) => results[index].ok).map((item) => item.id));
    setCloudNotifs((current) => current.map((item) =>
      completed.has(item.id) ? { ...item, readAt: new Date().toISOString() } : item,
    ));
  };

  return (
    <AppShell routeMeta={routeMeta}>
      <div className="space-y-6">
        <Alert
          tone="info"
          title="In-app notification feed"
          message={
            settings.notifications.reportStatus.inApp
              ? 'Report submission updates, review decisions, and follow-up requests post to your workspace notification feed immediately.'
              : 'In-app report status alerts are currently turned off in your Notification Settings.'
          }
          action={{
            label: 'Notification settings',
            onClick: () => window.location.assign('/app/settings/notifications'),
          }}
        />

        <Panel
          title={`Notifications (${unreadCount} unread)`}
          actions={
            unreadCount > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                leadingIcon={<CheckCheck className="h-4 w-4" />}
                onClick={handleMarkAllRead}
              >
                Mark all read
              </Button>
            ) : undefined
          }
        >
          <div className="space-y-4">
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Includes citizen report lifecycle alerts and sample monitoring updates.
            </p>

            {notifications.length === 0 ? (
              <EmptyState
                title="No notifications yet"
                reason="Submit an observation report or trigger a review workflow action to inspect live in-app notifications."
                action={{
                  label: 'Create observation report',
                  onClick: () => window.location.assign('/app/reports/new'),
                }}
              />
            ) : (
              <div className="divide-y divide-[var(--color-border-subtle)]">
                {notifications.map((n) => {
                  const ts = formatTimestampPair(n.createdAt);
                  return (
                    <div
                      key={n.id}
                      className="py-3.5 flex flex-wrap items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Bell
                            className="h-3.5 w-3.5 text-[var(--color-primary)] shrink-0"
                            aria-hidden="true"
                          />
                          <p className="type-label text-[var(--color-text-primary)]">{n.title}</p>
                          {!n.isRead && <Badge text="Unread" tone="info" size="sm" />}
                          {n.emailDeliveryStatus === 'UNAVAILABLE' && (
                            <span
                              title="Outbound email transport not connected"
                              className="inline-flex items-center"
                            >
                              <Badge
                                text="Email: unavailable"
                                tone="neutral"
                                size="sm"
                                icon={<MailWarning className="h-3 w-3" />}
                              />
                            </span>
                          )}
                        </div>
                        <p className="type-body-s text-[var(--color-text-secondary)]">{n.summary}</p>
                        <p className="type-mono-s text-[var(--color-text-muted)]">{ts.utc}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!n.isRead && (
                          <Button
                            type="button"
                            size="sm"
                            variant="tertiary"
                            onClick={() => void handleMarkRead(n.id)}
                          >
                            Mark read
                          </Button>
                        )}
                        <Link
                          to={n.link}
                          onClick={() => {
                            if (!n.isRead) void handleMarkRead(n.id);
                          }}
                        >
                          <Button type="button" size="sm" variant="secondary">
                            Open
                          </Button>
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </Panel>
      </div>
    </AppShell>
  );
};
