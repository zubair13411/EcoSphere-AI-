/**
 * Pure Authentication, Onboarding, Profile & Settings Domain Logic.
 * Blueprint §10, §13.2, §13.9, §20.6, §20.7, §20.8.
 * Decoupled from React and DOM for deterministic node:test verification.
 */

import { DEMO_PERSONAS, type PersonaKey, type Role } from '../roles';
import type { MapLayerId } from '../../data/types';
import { assessPassword, validateEmail, validateRequired } from '../../utils/ui';

/* ==========================================================================
   1. Provider Capability Detection (Honest Firebase Auth Status)
   ========================================================================== */

export interface AuthProviderCapabilities {
  providerId: 'unconfigured-firebase' | 'firebase';
  providerLabel: string;
  isConfigured: boolean;
  supportsRealAuth: boolean;
  supportsEmailVerification: boolean;
  supportsPasswordResetEmail: boolean;
  supportsPasswordChange: boolean;
  supportsAccountDeletion: boolean;
  supportsGoogleSignIn: boolean;
  statusNotice: string;
  requiredConfigKeys: readonly string[];
}

export const REQUIRED_FIREBASE_ENV_KEYS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
] as const;

export function detectFirebaseAuthConfig(
  env: Record<string, string | boolean | undefined> = {},
): AuthProviderCapabilities {
  const apiKey = typeof env.VITE_FIREBASE_API_KEY === 'string' ? env.VITE_FIREBASE_API_KEY.trim() : '';
  const authDomain =
    typeof env.VITE_FIREBASE_AUTH_DOMAIN === 'string' ? env.VITE_FIREBASE_AUTH_DOMAIN.trim() : '';
  const projectId =
    typeof env.VITE_FIREBASE_PROJECT_ID === 'string' ? env.VITE_FIREBASE_PROJECT_ID.trim() : '';

  const hasValidValues =
    apiKey.length > 0 &&
    authDomain.length > 0 &&
    projectId.length > 0 &&
    !apiKey.startsWith('MY_') &&
    !projectId.startsWith('MY_');

  if (!hasValidValues) {
    return {
      providerId: 'unconfigured-firebase',
      providerLabel: 'Firebase Authentication (Not configured)',
      isConfigured: false,
      supportsRealAuth: false,
      supportsEmailVerification: false,
      supportsPasswordResetEmail: false,
      supportsPasswordChange: false,
      supportsAccountDeletion: false,
      supportsGoogleSignIn: false,
      statusNotice:
        'Firebase Authentication is not configured in this build. Real sign-in, email verification, password reset emails, and cloud account deletion are unavailable.',
      requiredConfigKeys: REQUIRED_FIREBASE_ENV_KEYS,
    };
  }

  return {
    providerId: 'firebase',
    providerLabel: 'Firebase Authentication (Configured)',
    isConfigured: true,
    supportsRealAuth: true,
    supportsEmailVerification: true,
    supportsPasswordResetEmail: true,
    supportsPasswordChange: true,
    supportsAccountDeletion: true,
    supportsGoogleSignIn: false,
    statusNotice: 'Firebase Authentication configuration keys are present.',
    requiredConfigKeys: REQUIRED_FIREBASE_ENV_KEYS,
  };
}

export function detectAppletFirebaseConfig(
  appletConfig?: {
    apiKey?: string;
    authDomain?: string;
    projectId?: string;
  },
  env: Record<string, string | boolean | undefined> = {},
): AuthProviderCapabilities {
  if (
    appletConfig?.apiKey &&
    appletConfig?.authDomain &&
    appletConfig?.projectId &&
    !appletConfig.apiKey.startsWith('MY_')
  ) {
    return {
      providerId: 'firebase',
      providerLabel: 'Firebase Authentication (Connected)',
      isConfigured: true,
      supportsRealAuth: true,
      supportsEmailVerification: true,
      supportsPasswordResetEmail: true,
      supportsPasswordChange: true,
      supportsAccountDeletion: true,
      supportsGoogleSignIn: true,
      statusNotice:
        'Firebase web app configuration is present. Google provider enablement, authorized domains, and backend account verification are checked during sign-in.',
      requiredConfigKeys: REQUIRED_FIREBASE_ENV_KEYS,
    };
  }
  return detectFirebaseAuthConfig(env);
}

/* ==========================================================================
   2. Safe returnTo Sanitization (§10.2, §10.6)
   ========================================================================== */

/**
 * Ensures post-auth redirects stay strictly within internal SPA routes.
 * Rejects protocol-relative URLs (//evil.com), external URLs, and javascript: schemes.
 */
export function sanitizeReturnTo(raw: string | null | undefined, fallback = '/app'): string {
  if (!raw || typeof raw !== 'string') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return fallback;
  }
  if (!trimmed.startsWith('/')) {
    return fallback;
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || trimmed.includes('\\')) {
    return fallback;
  }
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('/sign-in') || lower.startsWith('/sign-up')) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, 'https://ecosphere.local');
    if (parsed.origin !== 'https://ecosphere.local') {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export const GOOGLE_REDIRECT_RETURN_TO_KEY = 'ecosphere_google_redirect_return_to_v1';

/**
 * Popup failures that indicate the browser could not complete the auxiliary
 * window flow. These can safely fall back to Firebase's full-page redirect.
 * Provider/domain configuration errors are deliberately excluded.
 */
export function shouldUseGoogleRedirectFallback(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  const code = String((error as { code?: unknown }).code || '').toLowerCase();
  return new Set([
    'auth/popup-blocked',
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
  ]).has(code);
}

/** Retry transient transport / Render availability failures, never auth denials. */
export function shouldRetryBackendAuthVerification(status: number, code?: string): boolean {
  if (status === 0 || [502, 503, 504].includes(status)) return true;
  const normalized = (code || '').trim().toUpperCase();
  return ['NETWORK_ERROR', 'REQUEST_FAILED', 'UPSTREAM_UNAVAILABLE', 'AUTH_PROVIDER_UNAVAILABLE'].includes(normalized);
}

/* ==========================================================================
   3. Auth Form Validation (§10.2)
   ========================================================================== */

export interface SignInValues {
  email: string;
  password: string;
  keepSignedIn: boolean;
}

export type SignInErrors = Partial<Record<'email' | 'password', string>>;

export function validateSignInForm(values: SignInValues): SignInErrors {
  const errors: SignInErrors = {};
  const emailErr = validateEmail(values.email);
  if (emailErr) errors.email = emailErr;
  const passErr = validateRequired(values.password, 'your passphrase');
  if (passErr) errors.password = passErr;
  return errors;
}

export interface SignUpValues {
  displayName: string;
  email: string;
  password: string;
  confirmPassword: string;
  interestedInResearcher: boolean;
  consentAccepted: boolean;
}

export type SignUpErrors = Partial<
  Record<'displayName' | 'email' | 'password' | 'confirmPassword' | 'consentAccepted', string>
>;

export function validateSignUpForm(values: SignUpValues): SignUpErrors {
  const errors: SignUpErrors = {};
  const nameErr = validateRequired(values.displayName, 'a display name');
  if (nameErr) {
    errors.displayName = nameErr;
  } else if (values.displayName.trim().length < 2) {
    errors.displayName = 'Display name must be at least 2 characters.';
  } else if (values.displayName.trim().length > 60) {
    errors.displayName = 'Display name must be 60 characters or fewer.';
  }

  const emailErr = validateEmail(values.email);
  if (emailErr) errors.email = emailErr;

  const passAssessment = assessPassword(values.password);
  if (!passAssessment.isValid) {
    errors.password = passAssessment.error;
  }

  if (!values.confirmPassword) {
    errors.confirmPassword = 'Re-enter your passphrase to confirm.';
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = 'Passphrases do not match.';
  }

  if (!values.consentAccepted) {
    errors.consentAccepted = 'Confirm the terms and privacy notice to continue.';
  }

  return errors;
}

export function validateForgotPasswordEmail(email: string): string | undefined {
  return validateEmail(email);
}

export interface ResetPasswordValues {
  password: string;
  confirmPassword: string;
}

export type ResetPasswordErrors = Partial<Record<'password' | 'confirmPassword', string>>;

export function validateResetPasswordForm(values: ResetPasswordValues): ResetPasswordErrors {
  const errors: ResetPasswordErrors = {};
  const assessment = assessPassword(values.password);
  if (!assessment.isValid) {
    errors.password = assessment.error;
  }
  if (!values.confirmPassword) {
    errors.confirmPassword = 'Re-enter your new passphrase.';
  } else if (values.confirmPassword !== values.password) {
    errors.confirmPassword = 'Passphrases do not match.';
  }
  return errors;
}

/* ==========================================================================
   4. Domain Types for Onboarding, Profile & Settings
   ========================================================================== */

export type EnvironmentalTopic =
  | 'water'
  | 'air'
  | 'soil'
  | 'waste'
  | 'trees'
  | 'land'
  | 'biodiversity';

export type ParticipationType =
  | 'reporting'
  | 'verification'
  | 'tree_tracking'
  | 'interventions'
  | 'research';

export type AvatarPreset = 'initials' | 'contour' | 'eucalyptus' | 'ochre';

export type OnboardingStatus = 'not_started' | 'in_progress' | 'completed' | 'skipped';

export interface OnboardingState {
  status: OnboardingStatus;
  currentStep: number;
  completedSteps: number[];
  locationMethod: 'search' | 'browser_requested' | 'skipped';
  consentAcknowledged: boolean;
  privacyMaskAcknowledged: boolean;
  completedAt?: string;
}

export interface RoleAccessRequest {
  requestedRole: 'researcher' | 'reviewer';
  rationale: string;
  requestedAt: string;
  status: 'LOCAL_DEMO_RECORDED' | 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface UserAccountProfile {
  id: string;
  personaKey: PersonaKey;
  displayName: string;
  email: string;
  bio: string;
  avatarPreset: AvatarPreset;
  avatarDataUrl: string | null;
  /** Read-only outside server/admin (§1.5 A6, §20.7). Never self-escalated client-side. */
  roles: Role[];
  areaOfInterest: string;
  environmentalInterests: EnvironmentalTopic[];
  participationPreferences: ParticipationType[];
  experienceNote: string;
  affiliation: string;
  expertise: string[];
  publicResearchProfile: boolean;
  roleAccessRequest: RoleAccessRequest | null;
  createdAt: string;
  updatedAt: string;
  isDemo: boolean;
}

export interface NotificationChannelPref {
  inApp: boolean;
  /** Disabled when email delivery integration is unavailable. */
  email: boolean;
}

export interface NotificationSettings {
  reportStatus: NotificationChannelPref;
  reviewRequests: NotificationChannelPref;
  interventionMilestones: NotificationChannelPref;
  followedStations: NotificationChannelPref;
  researchUpdates: NotificationChannelPref;
}

export interface PrivacySettings {
  publicDisplayMode: 'community_member' | 'display_name';
  publicLocationPrecision: 'area_only' | 'approximate_500m' | 'approximate_250m';
  showProfile: boolean;
  /** Locked ON for public copies per §10.4 */
  stripPhotoMetadataForPublic: true;
  dataUsageConsentAt: string;
}

export interface AppearanceAndDataPreferences {
  theme: 'light' | 'dark';
  units: 'metric';
  timeZone: string;
  dateFormat: 'iso' | 'dmy' | 'mdy';
  defaultMapLayers: MapLayerId[];
}

export interface AccessibilitySettings {
  reducedMotionOverride: 'system' | 'reduce' | 'standard';
  dataSaverMode: boolean;
  highContrastFocus: boolean;
  disableKeyboardShortcuts: boolean;
}

export interface UserSettings {
  notifications: NotificationSettings;
  privacy: PrivacySettings;
  preferences: AppearanceAndDataPreferences;
  accessibility: AccessibilitySettings;
}

/* ==========================================================================
   5. Option Catalogs & Initial Builders
   ========================================================================== */

export const ENVIRONMENTAL_TOPIC_OPTIONS: Array<{
  id: EnvironmentalTopic;
  label: string;
  description: string;
}> = [
  { id: 'water', label: 'Water quality', description: 'Surface water, turbidity, pH, and runoff observations' },
  { id: 'air', label: 'Air quality', description: 'Particulate matter, odour distance notes, and dust' },
  { id: 'soil', label: 'Soil health', description: 'Moisture, salinity, erosion, and sampling records' },
  { id: 'waste', label: 'Waste & dumping', description: 'Sorting guidance and illegal waste reports' },
  { id: 'trees', label: 'Tree tracking', description: 'Planting survival checks and canopy maintenance' },
  { id: 'land', label: 'Land cover', description: 'Vegetation clearance and riparian boundary changes' },
  { id: 'biodiversity', label: 'Biodiversity', description: 'Habitat changes and species presence notes' },
];

export const PARTICIPATION_OPTIONS: Array<{
  id: ParticipationType;
  label: string;
  description: string;
}> = [
  {
    id: 'reporting',
    label: 'Submit local observations',
    description: 'Log environmental changes from safe public vantage points.',
  },
  {
    id: 'verification',
    label: 'Give feedback & peer review',
    description: 'Check observation clarity or train for TS-1 reviewer access.',
  },
  {
    id: 'tree_tracking',
    label: 'Track planted trees',
    description: 'Record planting care, height, and survival inspections.',
  },
  {
    id: 'interventions',
    label: 'Join local interventions',
    description: 'Participate in cleanups and watershed restoration milestones.',
  },
  {
    id: 'research',
    label: 'Research & dataset analysis',
    description: 'Export CSVs, cite open items, and explore trend methods.',
  },
];

export const DEMO_AREA_SUGGESTIONS = [
  'Area 1 — Lower Estuary & Canal Basin',
  'Area 2 — North Urban Air Corridor',
  'Area 3 — Upland Orchard Soil Bench',
  'Area 4 — Municipal Watershed Belt',
] as const;

export function createDefaultProfileForPersona(personaKey: PersonaKey): UserAccountProfile {
  const persona = DEMO_PERSONAS[personaKey];
  const nowIso = '2026-12-10T09:00:00Z';

  const defaultByPersona: Record<
    PersonaKey,
    Partial<UserAccountProfile>
  > = {
    visitor: {
      displayName: 'Visitor (signed out)',
      email: '',
      bio: '',
      areaOfInterest: '',
      environmentalInterests: [],
      participationPreferences: [],
      affiliation: '',
      expertise: [],
      publicResearchProfile: false,
    },
    member: {
      displayName: 'Community Member',
      email: 'member@example.invalid',
      bio: 'Local watershed observer documenting riverbank litter and stormwater turbidity in Area 1.',
      areaOfInterest: 'Area 1 — Lower Estuary & Canal Basin',
      environmentalInterests: ['water', 'waste', 'trees'],
      participationPreferences: ['reporting', 'tree_tracking', 'interventions'],
      experienceNote: 'Volunteer coastal cleanup participant.',
      affiliation: '',
      expertise: [],
      publicResearchProfile: false,
    },
    researcher: {
      displayName: 'Environmental Researcher',
      email: 'researcher@example.invalid',
      bio: 'Synthesising water chemistry and soil conductivity datasets across regional monitoring stations.',
      areaOfInterest: 'Area 3 — Upland Orchard Soil Bench',
      environmentalInterests: ['water', 'soil', 'air'],
      participationPreferences: ['research', 'reporting'],
      experienceNote: 'Field hydrology and time-series data auditing.',
      affiliation: 'Estuary Study Working Group (Self-declared)',
      expertise: ['Water Quality', 'Soil Health', 'Data Provenance'],
      publicResearchProfile: true,
    },
    reviewer: {
      displayName: 'Data Reviewer',
      email: 'reviewer@example.invalid',
      bio: 'Evaluating observation evidence completeness under the TS-1 community review rubric.',
      areaOfInterest: 'Area 2 — North Urban Air Corridor',
      environmentalInterests: ['water', 'air', 'waste'],
      participationPreferences: ['verification', 'interventions'],
      experienceNote: 'Two years verifying community environmental reports.',
      affiliation: '',
      expertise: [],
      publicResearchProfile: false,
    },
    admin: {
      displayName: 'Platform Administrator',
      email: 'admin@example.invalid',
      bio: 'Managing monitoring stations, reference range metadata, and role assignments across monitoring sites.',
      areaOfInterest: 'Area 4 — Municipal Watershed Belt',
      environmentalInterests: ['water', 'air', 'soil', 'trees'],
      participationPreferences: ['verification', 'research', 'interventions'],
      experienceNote: 'System stewardship and sensor telemetry configuration.',
      affiliation: 'Platform Operations Group (Self-declared)',
      expertise: ['IoT Stations', 'TrustScore Governance'],
      publicResearchProfile: false,
    },
  };

  const defaults = defaultByPersona[personaKey];

  return {
    id: `demo-${personaKey}`,
    personaKey,
    displayName: defaults.displayName ?? persona.displayName,
    email: defaults.email ?? '',
    bio: defaults.bio ?? '',
    avatarPreset: 'initials',
    avatarDataUrl: null,
    roles: [...persona.roles],
    areaOfInterest: defaults.areaOfInterest ?? '',
    environmentalInterests: defaults.environmentalInterests ?? [],
    participationPreferences: defaults.participationPreferences ?? [],
    experienceNote: defaults.experienceNote ?? '',
    affiliation: defaults.affiliation ?? '',
    expertise: defaults.expertise ?? [],
    publicResearchProfile: defaults.publicResearchProfile ?? false,
    roleAccessRequest: null,
    createdAt: nowIso,
    updatedAt: nowIso,
    isDemo: true,
  };
}

export function createDefaultSettings(): UserSettings {
  let detectedZone = 'UTC';
  try {
    detectedZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    detectedZone = 'UTC';
  }

  return {
    notifications: {
      // §10.3 All notifications off by default except updates on own reports
      reportStatus: { inApp: true, email: false },
      reviewRequests: { inApp: false, email: false },
      interventionMilestones: { inApp: false, email: false },
      followedStations: { inApp: false, email: false },
      researchUpdates: { inApp: false, email: false },
    },
    privacy: {
      publicDisplayMode: 'community_member',
      publicLocationPrecision: 'approximate_500m',
      showProfile: false,
      stripPhotoMetadataForPublic: true,
      dataUsageConsentAt: '2026-12-10T09:00:00Z',
    },
    preferences: {
      theme: 'light',
      units: 'metric',
      timeZone: detectedZone,
      dateFormat: 'iso',
      defaultMapLayers: ['water', 'air', 'reports', 'stations'],
    },
    accessibility: {
      reducedMotionOverride: 'system',
      dataSaverMode: false,
      highContrastFocus: false,
      disableKeyboardShortcuts: false,
    },
  };
}

export function createDefaultOnboardingState(personaKey: PersonaKey): OnboardingState {
  if (personaKey === 'visitor') {
    return {
      status: 'not_started',
      currentStep: 0,
      completedSteps: [],
      locationMethod: 'skipped',
      consentAcknowledged: false,
      privacyMaskAcknowledged: false,
    };
  }
  return {
    status: 'completed',
    currentStep: 3,
    completedSteps: [0, 1, 2, 3],
    locationMethod: 'search',
    consentAcknowledged: true,
    privacyMaskAcknowledged: true,
    completedAt: '2026-12-10T09:05:00Z',
  };
}

/* ==========================================================================
   6. Onboarding, Profile & Settings Pure Validation & Sanitization
   ========================================================================== */

export interface ProfileEditDraft {
  displayName: string;
  bio: string;
  areaOfInterest: string;
  environmentalInterests: EnvironmentalTopic[];
  participationPreferences: ParticipationType[];
  experienceNote: string;
  affiliation: string;
  expertiseText: string;
  publicResearchProfile: boolean;
  avatarPreset: AvatarPreset;
  avatarDataUrl: string | null;
}

export type ProfileErrors = Partial<Record<'displayName' | 'bio' | 'areaOfInterest' | 'affiliation', string>>;

export function validateProfileDraft(draft: ProfileEditDraft): ProfileErrors {
  const errors: ProfileErrors = {};
  const trimmedName = draft.displayName.trim();
  if (!trimmedName) {
    errors.displayName = 'Enter a display name.';
  } else if (trimmedName.length < 2) {
    errors.displayName = 'Display name must be at least 2 characters.';
  } else if (trimmedName.length > 60) {
    errors.displayName = 'Display name must be 60 characters or fewer.';
  }

  if (draft.bio.trim().length > 400) {
    errors.bio = 'Bio must be 400 characters or fewer.';
  }

  if (draft.areaOfInterest.trim().length > 120) {
    errors.areaOfInterest = 'Area of interest label must be 120 characters or fewer.';
  }

  if (draft.affiliation.trim().length > 120) {
    errors.affiliation = 'Affiliation must be 120 characters or fewer.';
  }

  return errors;
}

/**
 * Prevents client-side role escalation (§1.5 A6, §10.5, §20.7):
 * Even if arbitrary extra properties (e.g. `roles: ['admin']`) are passed in an update payload,
 * the returned profile strictly keeps existing assigned roles intact.
 */
export function sanitizeProfileUpdate(
  current: UserAccountProfile,
  incomingPatch: Partial<UserAccountProfile> & Record<string, unknown>,
  nowIso: string = new Date().toISOString(),
): UserAccountProfile {
  return {
    ...current,
    displayName:
      typeof incomingPatch.displayName === 'string'
        ? incomingPatch.displayName.trim()
        : current.displayName,
    bio: typeof incomingPatch.bio === 'string' ? incomingPatch.bio.trim() : current.bio,
    areaOfInterest:
      typeof incomingPatch.areaOfInterest === 'string'
        ? incomingPatch.areaOfInterest.trim()
        : current.areaOfInterest,
    environmentalInterests: Array.isArray(incomingPatch.environmentalInterests)
      ? incomingPatch.environmentalInterests
      : current.environmentalInterests,
    participationPreferences: Array.isArray(incomingPatch.participationPreferences)
      ? incomingPatch.participationPreferences
      : current.participationPreferences,
    experienceNote:
      typeof incomingPatch.experienceNote === 'string'
        ? incomingPatch.experienceNote.trim()
        : current.experienceNote,
    affiliation:
      typeof incomingPatch.affiliation === 'string'
        ? incomingPatch.affiliation.trim()
        : current.affiliation,
    expertise: Array.isArray(incomingPatch.expertise) ? incomingPatch.expertise : current.expertise,
    publicResearchProfile:
      typeof incomingPatch.publicResearchProfile === 'boolean'
        ? incomingPatch.publicResearchProfile
        : current.publicResearchProfile,
    avatarPreset:
      incomingPatch.avatarPreset ?? current.avatarPreset,
    avatarDataUrl:
      incomingPatch.avatarDataUrl !== undefined
        ? incomingPatch.avatarDataUrl
        : current.avatarDataUrl,
    // Immutable client-side security fields:
    id: current.id,
    personaKey: current.personaKey,
    roles: [...current.roles],
    email: current.email,
    createdAt: current.createdAt,
    isDemo: current.isDemo,
    updatedAt: nowIso,
  };
}

export interface OnboardingDraft {
  displayName: string;
  affiliation: string;
  areaOfInterest: string;
  locationMethod: 'search' | 'browser_requested' | 'skipped';
  environmentalInterests: EnvironmentalTopic[];
  participationPreferences: ParticipationType[];
  experienceNote: string;
  reportStatusNotifications: boolean;
  consentAcknowledged: boolean;
  privacyMaskAcknowledged: boolean;
}

export type OnboardingStepErrors = Partial<
  Record<
    | 'displayName'
    | 'areaOfInterest'
    | 'environmentalInterests'
    | 'consentAcknowledged'
    | 'privacyMaskAcknowledged',
    string
  >
>;

export function validateOnboardingStep(stepIndex: number, draft: OnboardingDraft): OnboardingStepErrors {
  const errors: OnboardingStepErrors = {};

  if (stepIndex === 0) {
    if (!draft.displayName.trim()) {
      errors.displayName = 'Enter the display name you would like shown inside the workspace.';
    } else if (draft.displayName.trim().length < 2) {
      errors.displayName = 'Display name must be at least 2 characters.';
    }
  }

  if (stepIndex === 1) {
    if (draft.environmentalInterests.length === 0) {
      errors.environmentalInterests = 'Select at least one environmental topic you are interested in.';
    }
  }

  if (stepIndex === 2) {
    if (!draft.consentAcknowledged) {
      errors.consentAcknowledged =
        'Acknowledge that EcoSphere AI is not an emergency service and local records stay in browser storage.';
    }
    if (!draft.privacyMaskAcknowledged) {
      errors.privacyMaskAcknowledged =
        'Acknowledge public location masking and photo metadata stripping rules.';
    }
  }

  return errors;
}

export function buildPersonalDataExportPayload(
  profile: UserAccountProfile,
  settings: UserSettings,
  onboarding: OnboardingState,
  exportedAtIso: string = new Date().toISOString(),
): string {
  const payload = {
    exportMetadata: {
      platform: 'EcoSphere AI',
      isDemo: profile.isDemo,
      storageLocation: 'Local browser storage only — no server database export',
      exportedAtUtc: exportedAtIso,
      provenanceNote: 'Contains user-entered prototype profile and preferences only.',
    },
    profile: {
      id: profile.id,
      displayName: profile.displayName,
      email: profile.email,
      roles: profile.roles,
      areaOfInterest: profile.areaOfInterest,
      environmentalInterests: profile.environmentalInterests,
      participationPreferences: profile.participationPreferences,
      experienceNote: profile.experienceNote,
      affiliation: profile.affiliation,
      affiliationStatus: profile.affiliation ? 'Self-declared' : 'None',
      publicResearchProfile: profile.publicResearchProfile,
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    },
    onboarding,
    settings,
  };
  return JSON.stringify(payload, null, 2);
}

export function computeEffectiveReducedMotion(
  override: AccessibilitySettings['reducedMotionOverride'],
  systemPrefersReduced: boolean,
): boolean {
  if (override === 'reduce') return true;
  if (override === 'standard') return false;
  return systemPrefersReduced;
}
