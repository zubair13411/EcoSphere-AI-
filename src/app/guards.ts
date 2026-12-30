import { type Role, hasAnyRole } from './roles';
import { ROUTE_CATALOG, type RouteMeta } from './routeCatalog';

export type RouteAccessDecision =
  | { status: 'allow' }
  | { status: 'redirect-signin'; to: string }
  | { status: 'redirect-app'; to: '/app' }
  | {
      status: 'redirect-denied';
      to: '/access-denied';
      requiredRoles: Role[];
      attemptedPath: string;
    };

/**
 * Matches a concrete pathname against a ROUTE_CATALOG path pattern (including :params).
 * Static paths take precedence over parameterised siblings (e.g. /app/monitoring/sensors/new vs :deviceId).
 */
export function matchRoutePattern(pattern: string, pathname: string): boolean {
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const patternParts = pattern.split('/').filter(Boolean);
  const pathParts = cleanPath.split('/').filter(Boolean);

  if (patternParts.length !== pathParts.length) {
    return false;
  }

  return patternParts.every((part, idx) => part.startsWith(':') || part === pathParts[idx]);
}

export function findRouteMeta(pathname: string): RouteMeta | undefined {
  const cleanPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const exact = ROUTE_CATALOG.find((r) => r.path === cleanPath);
  if (exact) return exact;
  return ROUTE_CATALOG.find((r) => matchRoutePattern(r.path, cleanPath));
}

/**
 * Pure route guard evaluation (§7.3, §7.4, §7.5, §10.6):
 * - App routes require authentication (otherwise redirect to /sign-in?returnTo=...)
 * - Signed-out-only auth routes redirect signed-in users to /app
 * - Role-restricted routes redirect unauthorized signed-in users to /access-denied
 */
export function evaluateRouteAccess(
  meta: RouteMeta | undefined,
  isAuthenticated: boolean,
  roles: Role[],
  currentPathWithQuery: string,
): RouteAccessDecision {
  if (!meta) {
    return { status: 'allow' };
  }

  if (meta.signedOutOnly && isAuthenticated) {
    return { status: 'redirect-app', to: '/app' };
  }

  if (meta.shell === 'app' && !isAuthenticated && meta.id !== 'app-collaboration') {
    const encoded = encodeURIComponent(currentPathWithQuery || meta.path);
    return { status: 'redirect-signin', to: `/sign-in?returnTo=${encoded}` };
  }

  if (meta.allowedRoles && meta.allowedRoles.length > 0 && !hasAnyRole(roles, meta.allowedRoles)) {
    return {
      status: 'redirect-denied',
      to: '/access-denied',
      requiredRoles: meta.allowedRoles,
      attemptedPath: currentPathWithQuery || meta.path,
    };
  }

  return { status: 'allow' };
}

export function resolveDocumentTitle(pathname: string): string {
  const meta = findRouteMeta(pathname);
  if (!meta) {
    return 'Page Not Found — EcoSphere AI';
  }
  if (meta.path === '/') {
    return 'EcoSphere AI — Environmental Intelligence';
  }
  return `${meta.title} — EcoSphere AI`;
}
