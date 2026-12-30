/**
 * Role, permission, and navigation visibility logic for EcoSphere AI.
 * Follows Blueprint §1.5 (A5), §2.3, §8.2, §8.5, §10.5, §10.6, and §20.6.
 */

export type Role = 'member' | 'researcher' | 'reviewer' | 'admin';
export type PersonaKey = 'visitor' | Role;

export interface DemoPersona {
  key: PersonaKey;
  label: string;
  displayName: string;
  roles: Role[];
  description: string;
}

/**
 * Assumption A5: Every signed-in account is at least a community member.
 */
export const DEMO_PERSONAS: Record<PersonaKey, DemoPersona> = {
  visitor: {
    key: 'visitor',
    label: 'Public visitor',
    displayName: 'Visitor (signed out)',
    roles: [],
    description: 'Signed out; can browse public pages, public map, and Research Hub.',
  },
  member: {
    key: 'member',
    label: 'Community member',
    displayName: 'Community Member',
    roles: ['member'],
    description: 'Can report observations, track trees, use Waste Assistant, and propose interventions.',
  },
  researcher: {
    key: 'researcher',
    label: 'Environmental researcher',
    displayName: 'Environmental Researcher',
    roles: ['member', 'researcher'],
    description: 'Includes member access plus IoT device registry (read) and research submissions.',
  },
  reviewer: {
    key: 'reviewer',
    label: 'Data reviewer',
    displayName: 'Data Reviewer',
    roles: ['member', 'reviewer'],
    description: 'Includes member access plus Verification queue and intervention approvals.',
  },
  admin: {
    key: 'admin',
    label: 'Platform administrator',
    displayName: 'Platform Administrator',
    roles: ['member', 'researcher', 'reviewer', 'admin'],
    description: 'Full access including device settings, users, stations, content moderation, and audit logs.',
  },
};

export type NavGroupId =
  | 'top'
  | 'monitor'
  | 'understand'
  | 'participate'
  | 'act'
  | 'research'
  | 'administration';

export interface NavItemConfig {
  id: string;
  label: string;
  to: string;
  iconKey:
    | 'dashboard'
    | 'map'
    | 'water'
    | 'air'
    | 'soil'
    | 'satellite'
    | 'hydrology'
    | 'science'
    | 'sensors'
    | 'risk'
    | 'anomalies'
    | 'forecasts'
    | 'digitalTwin'
    | 'recommendations'
    | 'reports'
    | 'verification'
    | 'queue'
    | 'waste'
    | 'trees'
    | 'interventions'
    | 'impact'
    | 'research'
    | 'users'
    | 'stations'
    | 'configuration'
    | 'content'
    | 'audit'
    | 'ledger';
  allowedRoles?: Role[];
}

export interface NavGroupConfig {
  id: NavGroupId;
  label?: string;
  collapsible: boolean;
  allowedRoles?: Role[];
  items: NavItemConfig[];
}

export const SIDEBAR_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'top',
    collapsible: false,
    items: [
      { id: 'dashboard', label: 'Dashboard', to: '/app', iconKey: 'dashboard' },
      { id: 'map', label: 'Map', to: '/app/map', iconKey: 'map' },
    ],
  },
  {
    id: 'monitor',
    label: 'Monitor',
    collapsible: true,
    items: [
      { id: 'water', label: 'Water', to: '/app/monitoring/water', iconKey: 'water' },
      { id: 'air', label: 'Air Quality', to: '/app/monitoring/air', iconKey: 'air' },
      { id: 'soil', label: 'Soil Health', to: '/app/monitoring/soil', iconKey: 'soil' },
      { id: 'satellite', label: 'Satellite', to: '/app/monitoring/satellite', iconKey: 'satellite' },
      { id: 'hydrology', label: 'Hydrology', to: '/app/monitoring/hydrology', iconKey: 'hydrology' },
      { id: 'science-measurements', label: 'Water QA/QC Lab', to: '/app/science/measurements', iconKey: 'science' },
      {
        id: 'sensors',
        label: 'Sensors',
        to: '/app/monitoring/sensors',
        iconKey: 'sensors',
        allowedRoles: ['researcher', 'admin'],
      },
    ],
  },
  {
    id: 'understand',
    label: 'Understand',
    collapsible: true,
    items: [
      { id: 'risk', label: 'Risk Analyzer', to: '/app/intelligence/risk', iconKey: 'risk' },
      { id: 'anomalies', label: 'Anomaly Engine', to: '/app/intelligence/anomalies', iconKey: 'anomalies' },
      { id: 'forecasts', label: 'Forecasts', to: '/app/intelligence/forecasts', iconKey: 'forecasts' },
      { id: 'digital-twin', label: 'Digital Twin', to: '/app/modeling/digital-twin', iconKey: 'digitalTwin' },
      {
        id: 'recommendations',
        label: 'Recommendations',
        to: '/app/intelligence/recommendations',
        iconKey: 'recommendations',
      },
    ],
  },
  {
    id: 'participate',
    label: 'Participate',
    collapsible: true,
    items: [
      { id: 'reports', label: 'Reports', to: '/app/reports', iconKey: 'reports' },
      {
        id: 'report-review',
        label: 'Report Review',
        to: '/app/reports/review',
        iconKey: 'queue',
        allowedRoles: ['reviewer', 'admin'],
      },
      { id: 'verification', label: 'Verification', to: '/app/verification', iconKey: 'verification' },
      {
        id: 'verification-queue',
        label: 'Review Queue',
        to: '/app/verification/queue',
        iconKey: 'queue',
        allowedRoles: ['reviewer', 'admin'],
      },
      { id: 'waste', label: 'Waste Assistant', to: '/app/waste', iconKey: 'waste' },
      { id: 'trees', label: 'Tree Tracking', to: '/app/trees', iconKey: 'trees' },
    ],
  },
  {
    id: 'act',
    label: 'Act',
    collapsible: true,
    items: [
      { id: 'interventions', label: 'Interventions', to: '/app/interventions', iconKey: 'interventions' },
      { id: 'impact', label: 'Impact Tracker', to: '/app/impact', iconKey: 'impact' },
      { id: 'impact-comparison', label: 'Comparison Data', to: '/app/impact/comparison', iconKey: 'science' },
      { id: 'impact-baci', label: 'BACI Evaluation', to: '/app/impact/baci', iconKey: 'science' },
      { id: 'evidence-ledger', label: 'Evidence Ledger', to: '/app/evidence/ledger', iconKey: 'ledger' },
    ],
  },
  {
    id: 'research',
    collapsible: false,
    items: [
      { id: 'research', label: 'Research Hub', to: '/app/research', iconKey: 'research' },
      { id: 'collaboration', label: 'Collaboration Portal', to: '/app/collaboration', iconKey: 'users' },
      { id: 'blueprints', label: 'Deployment Blueprints', to: '/app/deployment-blueprints', iconKey: 'reports' },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    collapsible: true,
    allowedRoles: ['admin'],
    items: [
      { id: 'admin-users', label: 'Users & Roles', to: '/app/admin/users', iconKey: 'users', allowedRoles: ['admin'] },
      { id: 'admin-stations', label: 'Stations', to: '/app/admin/stations', iconKey: 'stations', allowedRoles: ['admin'] },
      { id: 'admin-content', label: 'Content', to: '/app/admin/content', iconKey: 'content', allowedRoles: ['admin'] },
      { id: 'admin-audit', label: 'Audit Log', to: '/app/admin/audit', iconKey: 'audit', allowedRoles: ['admin'] },
    ],
  },
];

export function hasAnyRole(userRoles: Role[], allowedRoles?: Role[]): boolean {
  return hasStrictAssignedRole(userRoles, allowedRoles);
}

/**
 * Checks whether the principal's actual assigned roles include any of allowedRoles.
 * Used for record-level ownership/IDOR isolation, private evidence redaction, and
 * separation-of-duties boundaries without restricting UI navigation or feature access.
 */
export function hasStrictAssignedRole(userRoles: readonly Role[], allowedRoles?: readonly Role[]): boolean {
  if (!allowedRoles || allowedRoles.length === 0) return true;
  return allowedRoles.some((role) => userRoles.includes(role));
}

export function getVisibleNavGroups(userRoles: Role[]): NavGroupConfig[] {
  return SIDEBAR_NAV_GROUPS.filter((group) => hasAnyRole(userRoles, group.allowedRoles))
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => hasAnyRole(userRoles, item.allowedRoles)),
    }))
    .filter((group) => group.items.length > 0);
}

export function getBottomNavFourthItem(userRoles: Role[]): {
  label: 'Reviews' | 'Activity';
  to: '/app/verification/queue' | '/app/reports';
} {
  if (hasAnyRole(userRoles, ['reviewer', 'admin'])) {
    return { label: 'Reviews', to: '/app/verification/queue' };
  }
  return { label: 'Activity', to: '/app/reports' };
}

export function formatRequiredRolesMessage(requiredRoles?: Role[]): string {
  if (!requiredRoles || requiredRoles.length === 0) {
    return 'You do not have permission to view this page.';
  }
  const labels: Record<Role, string> = {
    member: 'community member',
    researcher: 'researcher',
    reviewer: 'reviewer',
    admin: 'administrator',
  };
  const named = requiredRoles.map((r) => labels[r]);
  if (named.length === 1) {
    return `This page requires ${named[0]} access.`;
  }
  const last = named[named.length - 1];
  const rest = named.slice(0, -1).join(', ');
  return `This page requires ${rest} or ${last} access.`;
}

export const ROLE_LABELS: Record<Role, string> = {
  member: 'Community member',
  researcher: 'Researcher',
  reviewer: 'Reviewer',
  admin: 'Administrator',
};
