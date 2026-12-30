import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_PERSONAS,
  formatRequiredRolesMessage,
  getBottomNavFourthItem,
  getVisibleNavGroups,
  hasAnyRole,
} from './roles';
import { ROUTE_CATALOG } from './routeCatalog';
import { evaluateRouteAccess, findRouteMeta, resolveDocumentTitle } from './guards';

test('DEMO_PERSONAS satisfies universal access model', () => {
  for (const key of ['member', 'researcher', 'reviewer', 'admin'] as const) {
    assert.ok(DEMO_PERSONAS[key]);
  }
});

test('hasAnyRole enforces strict assigned roles', () => {
  assert.equal(hasAnyRole([], undefined), true);
  assert.equal(hasAnyRole(['member'], ['researcher', 'admin']), false);
  assert.equal(hasAnyRole(['member', 'researcher'], ['researcher', 'admin']), true);
  assert.equal(hasAnyRole(['member', 'admin'], ['admin']), true);
});

test('getVisibleNavGroups hides restricted groups and items from unprivileged members', () => {
  const memberGroups = getVisibleNavGroups(DEMO_PERSONAS.member.roles);
  const memberIds = memberGroups.flatMap((g) => g.items.map((i) => i.id));
  assert.equal(memberIds.includes('sensors'), false);
  assert.equal(memberIds.includes('verification-queue'), false);
  assert.equal(memberGroups.some((g) => g.id === 'administration'), false);

  const adminGroups = getVisibleNavGroups(DEMO_PERSONAS.admin.roles);
  const adminIds = adminGroups.flatMap((g) => g.items.map((i) => i.id));
  assert.ok(adminIds.includes('sensors'));
  assert.ok(adminIds.includes('verification-queue'));
  assert.ok(adminGroups.some((g) => g.id === 'administration'));
});

test('getBottomNavFourthItem reflects reviewer/admin capability', () => {
  assert.deepEqual(getBottomNavFourthItem(DEMO_PERSONAS.member.roles), {
    label: 'Activity',
    to: '/app/reports',
  });
  assert.deepEqual(getBottomNavFourthItem(DEMO_PERSONAS.reviewer.roles), {
    label: 'Reviews',
    to: '/app/verification/queue',
  });
});

test('formatRequiredRolesMessage produces plain-language role messages', () => {
  assert.equal(formatRequiredRolesMessage(['reviewer']), 'This page requires reviewer access.');
  assert.equal(formatRequiredRolesMessage(['admin']), 'This page requires administrator access.');
});

test('ROUTE_CATALOG covers all module paths without duplicate paths', () => {
  const paths = ROUTE_CATALOG.map((r) => r.path);
  assert.equal(new Set(paths).size, paths.length, 'Duplicate route paths found in ROUTE_CATALOG');
});

test('findRouteMeta resolves static and parameterized routes correctly', () => {
  assert.equal(findRouteMeta('/app')?.id, 'app-dashboard');
  assert.equal(findRouteMeta('/app/monitoring/sensors')?.id, 'app-sensors');
  assert.equal(findRouteMeta('/nonexistent-page'), undefined);
});

test('evaluateRouteAccess enforces authentication and strict role-based redirects', () => {
  const appMeta = findRouteMeta('/app');
  const signInMeta = findRouteMeta('/sign-in');
  const sensorsMeta = findRouteMeta('/app/monitoring/sensors');
  const adminMeta = findRouteMeta('/app/admin/users');

  // Visitor accessing /app redirects to /sign-in?returnTo=%2Fapp
  assert.deepEqual(evaluateRouteAccess(appMeta, false, [], '/app'), {
    status: 'redirect-signin',
    to: '/sign-in?returnTo=%2Fapp',
  });

  // Signed-in user visiting /sign-in redirects to /app
  assert.deepEqual(evaluateRouteAccess(signInMeta, true, DEMO_PERSONAS.member.roles, '/sign-in'), {
    status: 'redirect-app',
    to: '/app',
  });

  // Member denied access to researcher and admin routes
  assert.equal(
    evaluateRouteAccess(sensorsMeta, true, DEMO_PERSONAS.member.roles, '/app/monitoring/sensors').status,
    'redirect-denied',
  );
  assert.equal(
    evaluateRouteAccess(adminMeta, true, DEMO_PERSONAS.member.roles, '/app/admin/users').status,
    'redirect-denied',
  );

  // Admin allowed access to sensors and admin routes
  assert.deepEqual(
    evaluateRouteAccess(sensorsMeta, true, DEMO_PERSONAS.admin.roles, '/app/monitoring/sensors'),
    { status: 'allow' },
  );
  assert.deepEqual(
    evaluateRouteAccess(adminMeta, true, DEMO_PERSONAS.admin.roles, '/app/admin/users'),
    { status: 'allow' },
  );
});

test('resolveDocumentTitle produces unique page titles per route', () => {
  assert.equal(resolveDocumentTitle('/'), 'EcoSphere AI — Environmental Intelligence');
  assert.equal(resolveDocumentTitle('/app/monitoring/water'), 'Smart Water Monitoring — EcoSphere AI');
  assert.equal(resolveDocumentTitle('/does-not-exist'), 'Page Not Found — EcoSphere AI');
});
