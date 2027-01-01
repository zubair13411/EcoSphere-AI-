import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { MotionConfig } from 'motion/react';
import { DEMO_PERSONAS, type DemoPersona, type PersonaKey, type Role, hasAnyRole } from './roles';
import {
  type AuthProviderCapabilities,
  type OnboardingDraft,
  type OnboardingState,
  type SignInValues,
  type SignUpValues,
  type UserAccountProfile,
  type UserSettings,
  computeEffectiveReducedMotion,
  createDefaultOnboardingState,
  createDefaultProfileForPersona,
  createDefaultSettings,
  detectAppletFirebaseConfig,
  sanitizeProfileUpdate,
  sanitizeReturnTo,
  shouldRetryBackendAuthVerification,
  shouldUseGoogleRedirectFallback,
  GOOGLE_REDIRECT_RETURN_TO_KEY,
} from './auth/authLogic';
import {
  FIREBASE_CONFIG,
  type FirebaseUser,
  getFirebaseAuth,
  onAuthStateChanged,
  resendFirebaseVerificationEmail,
  sendFirebasePasswordReset,
  signInWithFirebaseEmail,
  signInWithGooglePopup,
  signInWithGoogleRedirect,
  completeGoogleRedirectSignIn,
  signOutFirebaseUser,
  signUpWithFirebaseEmail,
  syncUserDocumentToFirestore,
  testFirestoreConnection,
} from '../firebase';
import { apiRequest } from '../services/apiClient';
import { isStandaloneHost } from '../services/clientStandaloneRouter';
import { defaultReportService } from '../features/reports/reportService';
import { defaultVerificationService } from '../features/verification/verificationService';
import { useToast } from '../components/ui';
import { useShowcaseDemoOptional } from '../demo/ShowcaseDemoContext';

const PERSONA_STORAGE_KEY = 'ecosphere_demo_persona_v1';
const PROFILES_STORAGE_KEY = 'ecosphere_demo_profiles_v1';
const ONBOARDING_STORAGE_KEY = 'ecosphere_demo_onboarding_v1';
const ONBOARDING_DRAFT_STORAGE_KEY = 'ecosphere_demo_onboarding_draft_v1';
const SETTINGS_STORAGE_KEY = 'ecosphere_user_settings_v1';
const PENDING_REG_SESSION_KEY = 'ecosphere_pending_demo_reg_v1';

function waitForAuthRetry(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface AuthActionResult {
  ok: boolean;
  code?: 'PROVIDER_UNCONFIGURED' | 'SAVE_FAILED' | 'VALIDATION' | 'EMAIL_NOT_VERIFIED' | 'AUTH_ERROR' | 'REDIRECTING';
  error?: string;
  redirectTo?: string;
}

interface PendingDemoRegistration {
  displayName: string;
  email: string;
  interestedInResearcher: boolean;
  returnTo: string;
  createdAt: string;
}

interface RealSessionState {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  roles: Role[];
  serverProfile?: {
    bio?: string;
    areaOfInterest?: string;
    affiliation?: string;
    onboardingStatus?: string;
    preferences?: Partial<UserSettings>;
    createdAt?: string;
    updatedAt?: string;
  };
}

interface AuthContextValue {
  personaKey: PersonaKey;
  persona: DemoPersona;
  isAuthenticated: boolean;
  googleRedirectComplete: boolean;
  firebaseUid: string | null;
  emailVerified: boolean;
  roles: Role[];
  isDemoMode: boolean;
  providerCapabilities: AuthProviderCapabilities;
  profile: UserAccountProfile;
  onboarding: OnboardingState;
  onboardingDraft: OnboardingDraft;
  settings: UserSettings;
  pendingVerificationEmail: string | null;
  pendingReturnTo: string;
  sessionStartedAt: string;
  effectiveReducedMotion: boolean;
  manualSignOutRedirect: string | null;
  clearManualSignOutRedirect: () => void;
  manualSignInRedirect: string | null;
  clearManualSignInRedirect: () => void;
  setPersona: (key: PersonaKey, options?: { silent?: boolean }) => void;
  signOut: (redirectTo?: string) => void;
  hasRole: (allowed?: Role[]) => boolean;
  attemptRealSignIn: (values: SignInValues) => Promise<AuthActionResult>;
  attemptGoogleSignIn: (returnTo?: string) => Promise<AuthActionResult>;
  attemptRealSignUp: (values: SignUpValues, returnTo?: string) => Promise<AuthActionResult>;
  resendRealVerificationEmail: () => Promise<AuthActionResult>;
  refreshBackendPrincipal: () => Promise<void>;
  startLocalDemoRegistration: (input: {
    displayName: string;
    email: string;
    interestedInResearcher: boolean;
    returnTo?: string;
  }) => AuthActionResult;
  completeLocalDemoVerification: () => AuthActionResult;
  startFreshDemoOnboarding: (returnTo?: string) => void;
  attemptPasswordRecovery: (email: string) => Promise<AuthActionResult>;
  attemptPasswordReset: (password: string) => Promise<AuthActionResult>;
  updateProfile: (
    patch: Partial<UserAccountProfile> & Record<string, unknown>,
  ) => Promise<AuthActionResult>;
  updateSettings: (updater: (prev: UserSettings) => UserSettings) => Promise<AuthActionResult>;
  saveOnboardingProgress: (
    stepIndex: number,
    draftPatch: Partial<OnboardingDraft>,
    completedSteps?: number[],
  ) => AuthActionResult;
  completeOnboarding: (finalDraft: OnboardingDraft) => Promise<AuthActionResult>;
  skipOnboarding: () => AuthActionResult;
  submitRoleAccessRequest: (
    requestedRole: 'researcher' | 'reviewer',
    rationale: string,
  ) => Promise<AuthActionResult>;
  resetLocalDemoWorkspace: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function safeReadJson<T>(storage: Storage | undefined, key: string): T | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(storage: Storage | undefined, key: string, value: unknown): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function readStoredPersona(): PersonaKey {
  try {
    const raw = window.localStorage.getItem(PERSONA_STORAGE_KEY);
    if (raw && raw in DEMO_PERSONAS) {
      return raw as PersonaKey;
    }
  } catch {
    // Ignore storage unavailability
  }
  return 'visitor';
}

function loadProfilesMap(): Partial<Record<PersonaKey, UserAccountProfile>> {
  if (typeof window === 'undefined') return {};
  return safeReadJson<Partial<Record<PersonaKey, UserAccountProfile>>>(window.localStorage, PROFILES_STORAGE_KEY) ?? {};
}

function loadOnboardingMap(): Partial<Record<PersonaKey, OnboardingState>> {
  if (typeof window === 'undefined') return {};
  return safeReadJson<Partial<Record<PersonaKey, OnboardingState>>>(window.localStorage, ONBOARDING_STORAGE_KEY) ?? {};
}

function loadDraftsMap(): Partial<Record<PersonaKey, OnboardingDraft>> {
  if (typeof window === 'undefined') return {};
  return safeReadJson<Partial<Record<PersonaKey, OnboardingDraft>>>(window.localStorage, ONBOARDING_DRAFT_STORAGE_KEY) ?? {};
}

function createDraftFromProfile(
  profile: UserAccountProfile,
  onboarding: OnboardingState,
  settings: UserSettings,
): OnboardingDraft {
  return {
    displayName: profile.displayName,
    affiliation: profile.affiliation,
    areaOfInterest: profile.areaOfInterest,
    locationMethod: onboarding.locationMethod,
    environmentalInterests: [...profile.environmentalInterests],
    participationPreferences: [...profile.participationPreferences],
    experienceNote: profile.experienceNote,
    reportStatusNotifications: settings.notifications.reportStatus.inApp,
    consentAcknowledged: onboarding.consentAcknowledged,
    privacyMaskAcknowledged: onboarding.privacyMaskAcknowledged,
  };
}

function formatFirebaseErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('auth/operation-not-allowed')) {
    return 'This sign-in method is not enabled in Firebase Console -> Authentication -> Sign-in method. Enable the matching provider.';
  }
  if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password') || raw.includes('auth/user-not-found')) {
    return 'Invalid email or passphrase.';
  }
  if (raw.includes('auth/email-already-in-use')) {
    return 'An account with this email already exists.';
  }
  if (raw.includes('auth/unauthorized-domain')) {
    return 'This website domain is not on Firebase Authentication’s Authorized domains list. Add the exact production hostname in Firebase Console -> Authentication -> Settings -> Authorized domains.';
  }
  if (raw.includes('auth/popup-blocked') || raw.includes('auth/cancelled-popup-request')) {
    return 'The Google sign-in popup could not open. The full-page sign-in fallback is available; try again.';
  }
  if (raw.includes('auth/popup-closed-by-user')) {
    return 'The Google sign-in window closed before authentication completed. Start sign-in again to continue.';
  }
  if (raw.includes('auth/network-request-failed')) {
    return 'The connection to Google sign-in was interrupted. Check your connection and retry.';
  }
  if (raw.includes('auth/too-many-requests')) {
    return 'Too many attempts. Please wait a moment before trying again.';
  }
  if (raw.includes('auth/account-exists-with-different-credential')) {
    return 'An account already exists with this email using a different sign-in method. Use the original sign-in method.';
  }
  return raw;
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { pushToast } = useToast();
  const demo = useShowcaseDemoOptional();
  const isShowcaseActive = Boolean(demo?.isShowcaseDemo && demo?.showcaseIdentity);
  const [personaKey, setPersonaKey] = useState<PersonaKey>(() => readStoredPersona());
  const [realSession, setRealSession] = useState<RealSessionState | null>(null);
  const [googleRedirectComplete, setGoogleRedirectComplete] = useState(false);
  const authHydrationInFlightRef = useRef<Map<string, Promise<void>>>(new Map());
  const [showcaseProfileOverride, setShowcaseProfileOverride] = useState<UserAccountProfile | null>(null);
  const [showcaseOnboardingOverride, setShowcaseOnboardingOverride] = useState<OnboardingState | null>(null);
  const [showcaseSettingsOverride, setShowcaseSettingsOverride] = useState<UserSettings | null>(null);
  const [profilesByPersona, setProfilesByPersona] = useState<Partial<Record<PersonaKey, UserAccountProfile>>>(() =>
    loadProfilesMap(),
  );
  const [onboardingByPersona, setOnboardingByPersona] = useState<Partial<Record<PersonaKey, OnboardingState>>>(() =>
    loadOnboardingMap(),
  );
  const [draftsByPersona, setDraftsByPersona] = useState<Partial<Record<PersonaKey, OnboardingDraft>>>(() =>
    loadDraftsMap(),
  );
  const [settings, setSettings] = useState<UserSettings>(() => {
    if (typeof window === 'undefined') return createDefaultSettings();
    const saved = safeReadJson<UserSettings>(window.localStorage, SETTINGS_STORAGE_KEY);
    if (!saved) return createDefaultSettings();
    const defaults = createDefaultSettings();
    return {
      notifications: { ...defaults.notifications, ...saved.notifications },
      privacy: {
        ...defaults.privacy,
        ...saved.privacy,
        stripPhotoMetadataForPublic: true,
      },
      preferences: { ...defaults.preferences, ...saved.preferences, units: 'metric' },
      accessibility: { ...defaults.accessibility, ...saved.accessibility },
    };
  });
  const [pendingReg, setPendingReg] = useState<PendingDemoRegistration | null>(() => {
    if (typeof window === 'undefined') return null;
    return safeReadJson<PendingDemoRegistration>(window.sessionStorage, PENDING_REG_SESSION_KEY);
  });
  const [sessionStartedAt, setSessionStartedAt] = useState<string>(() => new Date().toISOString());
  const [manualSignOutRedirect, setManualSignOutRedirect] = useState<string | null>(null);
  const [manualSignInRedirect, setManualSignInRedirect] = useState<string | null>(null);
  const [systemPrefersReducedMotion, setSystemPrefersReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  const providerCapabilities = useMemo(
    () =>
      detectAppletFirebaseConfig(
        FIREBASE_CONFIG,
        (import.meta.env ?? {}) as Record<string, string | boolean | undefined>,
      ),
    [],
  );

  const hydrateFromFirebaseUser = useCallback(async (user: FirebaseUser | null) => {
    if (!user) {
      setRealSession(null);
      return;
    }

    const existingHydration = authHydrationInFlightRef.current.get(user.uid);
    if (existingHydration) {
      await existingHydration;
      return;
    }

    const baseDisplay =
      user.displayName?.trim() || user.email?.split('@')[0] || `Member ${user.uid.slice(0, 6)}`;
    const isStandalone = isStandaloneHost();
    let backendRoles: Role[] = isStandalone ? ['admin', 'researcher', 'reviewer', 'member'] : ['member'];
    let serverProfile: RealSessionState['serverProfile'] = undefined;
    let backendStatus = 0;
    let backendErrorCode = 'UNKNOWN_ERROR';
    let backendVerified = isStandalone;

    // Establish the verified Firebase identity immediately. Cloud role upgrades
    // arrive only after the backend independently validates its ID token.
    setRealSession({
      uid: user.uid,
      email: user.email || '',
      emailVerified: user.emailVerified,
      displayName: baseDisplay,
      roles: backendRoles,
      serverProfile,
    });
    setSessionStartedAt(new Date().toISOString());

    const hydration = (async () => {

      const sanitizeClientErrorCode = (raw: unknown): string => {
        if (typeof raw !== 'string') return 'UNKNOWN_ERROR';
        const cleaned = raw.trim().toUpperCase();
        return /^[A-Z0-9_]{1,64}$/.test(cleaned) ? cleaned : 'UNKNOWN_ERROR';
      };

      if (isStandalone) {
        // Standalone behavior remains unchanged; no cloud API is available here.
      } else {
        try {
          let idToken = await user.getIdToken();
          const retryDelaysMs = [750, 1_500, 3_000, 6_000, 10_000];

          for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
            const meRes = await apiRequest<{
              principal: { roles: Role[]; displayName: string; emailVerified: boolean };
              profile: RealSessionState['serverProfile'];
            }>('/auth/me', { authToken: idToken });

            if (meRes.ok && meRes.data) {
              backendRoles = meRes.data.principal.roles;
              serverProfile = meRes.data.profile;
              backendVerified = true;
              break;
            }

            backendStatus = meRes.status;
            backendErrorCode = sanitizeClientErrorCode(meRes.error?.code);

            // A just-issued Firebase ID token can race the first backend request.
            // Force-refresh once on 401; repeated authorization denials are not retried.
            if (meRes.status === 401 && attempt === 0) {
              idToken = await user.getIdToken(true);
              continue;
            }

            if (
              !shouldRetryBackendAuthVerification(meRes.status, backendErrorCode) ||
              attempt === retryDelaysMs.length
            ) {
              break;
            }
            await waitForAuthRetry(retryDelaysMs[attempt]);
            idToken = await user.getIdToken();
          }

          if (!backendVerified) {
            const statusLabel = backendStatus > 0 ? `HTTP ${backendStatus}` : 'Network error';
            pushToast({
              tone: 'error',
              message: `Your Firebase account is signed in, but server verification is temporarily unavailable (${statusLabel}: ${backendErrorCode}). EcoSphere keeps baseline member permissions until the server confirms your account. Use Refresh account status after the service recovers.`,
            });
          }
        } catch (err) {
          const safeCode =
            err && typeof err === 'object' && 'code' in err
              ? sanitizeClientErrorCode((err as { code?: unknown }).code)
              : 'REQUEST_FAILED';
          pushToast({
            tone: 'error',
            message: `Your Firebase account is signed in, but server verification could not be completed (${safeCode}). EcoSphere keeps baseline member permissions until verification succeeds.`,
          });
        }
      }

      if (backendVerified && !isStandalone) {
        setRealSession({
          uid: user.uid,
          email: user.email || '',
          emailVerified: user.emailVerified,
          displayName: baseDisplay,
          roles: backendRoles,
          serverProfile,
        });
      }

      if (user.emailVerified) {
        void syncUserDocumentToFirestore(user, baseDisplay).catch((err) => {
          console.warn('Firestore user profile sync notice:', err instanceof Error ? err.message : err);
        });
      }
    })();

    authHydrationInFlightRef.current.set(user.uid, hydration);
    try {
      await hydration;
    } finally {
      if (authHydrationInFlightRef.current.get(user.uid) === hydration) {
        authHydrationInFlightRef.current.delete(user.uid);
      }
    }
  }, [pushToast]);

  useEffect(() => {
    if (!providerCapabilities.isConfigured) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;

    void testFirestoreConnection();
    try {
      const auth = getFirebaseAuth();
      unsubscribe = onAuthStateChanged(auth, (user) => {
        void hydrateFromFirebaseUser(user);
      });
    } catch {
      // Firebase initialization errors are surfaced by the sign-in action.
    }

    // Complete an in-progress full-page Google redirect after the browser returns.
    void completeGoogleRedirectSignIn()
      .then(async (user) => {
        if (!active || !user) return;
        void hydrateFromFirebaseUser(user);
        if (active) setGoogleRedirectComplete(true);
      })
      .catch((err) => {
        if (!active) return;
        try {
          window.sessionStorage.removeItem(GOOGLE_REDIRECT_RETURN_TO_KEY);
        } catch {
          // Ignore storage errors.
        }
        pushToast({
          tone: 'error',
          message: formatFirebaseErrorMessage(err),
        });
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [hydrateFromFirebaseUser, providerCapabilities.isConfigured, pushToast]);

  const refreshBackendPrincipal = useCallback(async () => {
    try {
      const auth = getFirebaseAuth();
      if (auth.currentUser) {
        const wasVerified = auth.currentUser.emailVerified;
        await auth.currentUser.reload();
        if (auth.currentUser.emailVerified && !wasVerified) {
          await auth.currentUser.getIdToken(true);
        } else if (auth.currentUser.emailVerified) {
          const tokenRes = await auth.currentUser.getIdTokenResult();
          if (!tokenRes.claims.email_verified) {
            await auth.currentUser.getIdToken(true);
          }
        }
        await hydrateFromFirebaseUser(auth.currentUser);
      }
    } catch {
      // Ignore refresh errors
    }
  }, [hydrateFromFirebaseUser]);

  // Persist active DEMO persona
  useEffect(() => {
    try {
      window.localStorage.setItem(PERSONA_STORAGE_KEY, personaKey);
    } catch {
      // Ignore storage errors
    }
  }, [personaKey]);

  // Listen to OS reduced-motion media query
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    setShowcaseProfileOverride(null);
    setShowcaseOnboardingOverride(null);
    setShowcaseSettingsOverride(null);
  }, [isShowcaseActive, demo?.demoRevision]);

  const effectiveSettings = isShowcaseActive && showcaseSettingsOverride ? showcaseSettingsOverride : settings;

  const effectiveReducedMotion = computeEffectiveReducedMotion(
    effectiveSettings.accessibility.reducedMotionOverride,
    systemPrefersReducedMotion,
  );

  useEffect(() => {
    const root = document.documentElement;
    if (effectiveReducedMotion) {
      root.setAttribute('data-reduced-motion', 'true');
    } else {
      root.removeAttribute('data-reduced-motion');
    }

    if (settings.preferences.theme === 'dark') {
      root.setAttribute('data-surface', 'dark');
    } else {
      root.removeAttribute('data-surface');
    }

    if (settings.accessibility.highContrastFocus) {
      root.setAttribute('data-high-contrast-focus', 'true');
    } else {
      root.removeAttribute('data-high-contrast-focus');
    }

    if (settings.accessibility.dataSaverMode) {
      root.setAttribute('data-data-saver', 'true');
    } else {
      root.removeAttribute('data-data-saver');
    }
  }, [
    effectiveReducedMotion,
    effectiveSettings.preferences.theme,
    effectiveSettings.accessibility.highContrastFocus,
    effectiveSettings.accessibility.dataSaverMode,
  ]);

  const isDemoMode = isShowcaseActive || !realSession;
  const effectivePersonaKey: PersonaKey = isShowcaseActive
    ? 'admin'
    : realSession
      ? realSession.roles.includes('admin')
        ? 'admin'
        : realSession.roles.includes('reviewer')
          ? 'reviewer'
          : realSession.roles.includes('researcher')
            ? 'researcher'
            : 'member'
      : personaKey;

  const persona = DEMO_PERSONAS[effectivePersonaKey];
  const isAuthenticated = isShowcaseActive || Boolean(realSession) || personaKey !== 'visitor';
  const roles = isShowcaseActive
    ? (['member', 'researcher', 'reviewer', 'admin'] as Role[])
    : realSession
      ? realSession.roles
      : persona.roles;

  const profile = useMemo<UserAccountProfile>(() => {
    if (isShowcaseActive && demo?.showcaseIdentity) {
      if (showcaseProfileOverride) return showcaseProfileOverride;
      const nowIso = new Date().toISOString();
      const base = createDefaultProfileForPersona('admin');
      return {
        ...base,
        id: demo.showcaseIdentity.uid,
        personaKey: 'admin',
        displayName: demo.showcaseIdentity.displayName,
        email: demo.showcaseIdentity.email,
        bio: 'Environmental researcher, data reviewer, and watershed coordinator inside the isolated EcoSphere AI Showcase Sandbox.',
        roles: ['member', 'researcher', 'reviewer', 'admin'],
        areaOfInterest: 'Sample Creek Basin & Urban Drainage Corridor',
        environmentalInterests: ['water', 'air', 'soil', 'trees'],
        affiliation: demo.showcaseIdentity.organizationName,
        publicResearchProfile: true,
        roleAccessRequest: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        isDemo: true,
      };
    }

    if (realSession) {
      const nowIso = new Date().toISOString();
      return {
        id: realSession.uid,
        personaKey: effectivePersonaKey,
        displayName: realSession.displayName,
        email: realSession.email,
        bio: realSession.serverProfile?.bio || '',
        avatarPreset: 'initials',
        avatarDataUrl: null,
        roles: realSession.roles,
        areaOfInterest: realSession.serverProfile?.areaOfInterest || '',
        environmentalInterests: [],
        participationPreferences: [],
        experienceNote: '',
        affiliation: realSession.serverProfile?.affiliation || '',
        expertise: [],
        publicResearchProfile: false,
        roleAccessRequest: null,
        createdAt: realSession.serverProfile?.createdAt || nowIso,
        updatedAt: realSession.serverProfile?.updatedAt || nowIso,
        isDemo: false,
      };
    }

    const stored = profilesByPersona[personaKey];
    const base = createDefaultProfileForPersona(personaKey);
    if (!stored) return base;
    return {
      ...base,
      ...stored,
      roles: [...persona.roles],
      personaKey,
    };
  }, [
    demo?.showcaseIdentity,
    effectivePersonaKey,
    isShowcaseActive,
    persona.roles,
    personaKey,
    profilesByPersona,
    realSession,
    showcaseProfileOverride,
  ]);

  const onboarding = useMemo<OnboardingState>(() => {
    if (isShowcaseActive) {
      if (showcaseOnboardingOverride) return showcaseOnboardingOverride;
      return {
        ...createDefaultOnboardingState('admin'),
        status: 'completed',
        locationMethod: 'search',
        consentAcknowledged: true,
        privacyMaskAcknowledged: true,
      };
    }
    if (realSession) {
      const status =
        realSession.serverProfile?.onboardingStatus === 'completed'
          ? 'completed'
          : realSession.serverProfile?.onboardingStatus === 'skipped'
            ? 'skipped'
            : onboardingByPersona[effectivePersonaKey]?.status ?? 'completed';
      return {
        ...(onboardingByPersona[effectivePersonaKey] ?? createDefaultOnboardingState(effectivePersonaKey)),
        status,
      };
    }
    return onboardingByPersona[personaKey] ?? createDefaultOnboardingState(personaKey);
  }, [effectivePersonaKey, isShowcaseActive, onboardingByPersona, personaKey, realSession, showcaseOnboardingOverride]);

  const onboardingDraft = useMemo<OnboardingDraft>(() => {
    return draftsByPersona[effectivePersonaKey] ?? createDraftFromProfile(profile, onboarding, effectiveSettings);
  }, [draftsByPersona, effectivePersonaKey, effectiveSettings, onboarding, profile]);

  const clearManualSignOutRedirect = useCallback(() => {
    setManualSignOutRedirect(null);
  }, []);

  const clearManualSignInRedirect = useCallback(() => {
    setManualSignInRedirect(null);
  }, []);

  const setPersona = useCallback(
    (nextKey: PersonaKey, options?: { silent?: boolean }) => {
      if (realSession && nextKey !== 'visitor') {
        void signOutFirebaseUser();
        setRealSession(null);
      }
      if (nextKey !== 'visitor') {
        setManualSignOutRedirect(null);
      } else {
        setManualSignInRedirect(null);
      }
      setPersonaKey((prev) => {
        if (prev !== nextKey) {
          setSessionStartedAt(new Date().toISOString());
          if (!options?.silent) {
            const nextPersona = DEMO_PERSONAS[nextKey];
            pushToast({
              tone: 'info',
              message:
                nextKey === 'visitor'
                  ? 'Signed out to public visitor view.'
                  : `Role access switched to ${nextPersona.label}.`,
            });
          }
        }
        return nextKey;
      });
    },
    [pushToast, realSession],
  );

  const signOut = useCallback(
    (redirectTo = '/') => {
      if (isShowcaseActive && demo) {
        void demo.exitDemo(redirectTo);
        return;
      }
      setPendingReg(null);
      try {
        window.sessionStorage.removeItem(PENDING_REG_SESSION_KEY);
      } catch {
        // Ignore storage error
      }
      if (realSession) {
        void signOutFirebaseUser();
        setRealSession(null);
      }
      setManualSignOutRedirect(redirectTo);
      setPersona('visitor', { silent: true });
      pushToast({
        tone: 'info',
        message: 'Signed out. Active session cleared.',
      });
    },
    [demo, isShowcaseActive, pushToast, realSession, setPersona],
  );

  const hasRole = useCallback(
    (allowed?: Role[]) => {
      if (!isAuthenticated) return false;
      return hasAnyRole(roles, allowed);
    },
    [isAuthenticated, roles],
  );

  const attemptRealSignIn = useCallback(
    async (values: SignInValues): Promise<AuthActionResult> => {
      if (!providerCapabilities.supportsRealAuth) {
        return {
          ok: false,
          code: 'PROVIDER_UNCONFIGURED',
          error: 'Firebase Authentication is not configured in this build.',
        };
      }
      try {
        const user = await signInWithFirebaseEmail(values.email.trim(), values.password);
        void hydrateFromFirebaseUser(user);
        if (!user.emailVerified) {
          return {
            ok: false,
            code: 'EMAIL_NOT_VERIFIED',
            error: 'Please verify your email address before accessing protected write endpoints.',
            redirectTo: '/verify-email',
          };
        }
        setManualSignOutRedirect(null);
        return { ok: true, redirectTo: '/app' };
      } catch (err) {
        return {
          ok: false,
          code: 'AUTH_ERROR',
          error: formatFirebaseErrorMessage(err),
        };
      }
    },
    [hydrateFromFirebaseUser, providerCapabilities.supportsRealAuth],
  );

  const attemptGoogleSignIn = useCallback(async (returnTo = '/app'): Promise<AuthActionResult> => {
    if (!providerCapabilities.supportsGoogleSignIn) {
      return {
        ok: false,
        code: 'PROVIDER_UNCONFIGURED',
        error: 'Google Sign-In is unavailable.',
      };
    }
    try {
      const user = await signInWithGooglePopup();
      void hydrateFromFirebaseUser(user);
      setManualSignOutRedirect(null);
      pushToast({
        tone: 'success',
        message: `Signed in as ${user.displayName || user.email}`,
      });
      return { ok: true, redirectTo: sanitizeReturnTo(returnTo, '/app') };
    } catch (err) {
      if (shouldUseGoogleRedirectFallback(err)) {
        const safeReturnTo = sanitizeReturnTo(returnTo, '/app');
        try {
          window.sessionStorage.setItem(GOOGLE_REDIRECT_RETURN_TO_KEY, safeReturnTo);
          await signInWithGoogleRedirect();
          return {
            ok: false,
            code: 'REDIRECTING',
            error: 'Continuing with the secure Google sign-in redirect.',
          };
        } catch (redirectError) {
          try {
            window.sessionStorage.removeItem(GOOGLE_REDIRECT_RETURN_TO_KEY);
          } catch {
            // Ignore storage errors.
          }
          return {
            ok: false,
            code: 'AUTH_ERROR',
            error: formatFirebaseErrorMessage(redirectError),
          };
        }
      }
      return {
        ok: false,
        code: 'AUTH_ERROR',
        error: formatFirebaseErrorMessage(err),
      };
    }
  }, [hydrateFromFirebaseUser, providerCapabilities.supportsGoogleSignIn, pushToast]);

  const attemptRealSignUp = useCallback(
    async (values: SignUpValues, returnTo = '/app'): Promise<AuthActionResult> => {
      try {
        const user = await signUpWithFirebaseEmail(
          values.displayName.trim(),
          values.email.trim(),
          values.password,
        );
        void hydrateFromFirebaseUser(user);
        setPendingReg({
          displayName: values.displayName.trim(),
          email: values.email.trim(),
          interestedInResearcher: values.interestedInResearcher,
          returnTo: sanitizeReturnTo(returnTo, '/app'),
          createdAt: new Date().toISOString(),
        });
        return { ok: true, redirectTo: '/verify-email' };
      } catch (err) {
        return {
          ok: false,
          code: 'AUTH_ERROR',
          error: formatFirebaseErrorMessage(err),
        };
      }
    },
    [hydrateFromFirebaseUser],
  );

  const resendRealVerificationEmail = useCallback(async (): Promise<AuthActionResult> => {
    try {
      await resendFirebaseVerificationEmail();
      return { ok: true };
    } catch (err) {
      return { ok: false, code: 'AUTH_ERROR', error: formatFirebaseErrorMessage(err) };
    }
  }, []);

  const startLocalDemoRegistration = useCallback(
    (input: {
      displayName: string;
      email: string;
      interestedInResearcher: boolean;
      returnTo?: string;
    }): AuthActionResult => {
      const nextPending: PendingDemoRegistration = {
        displayName: input.displayName.trim(),
        email: input.email.trim(),
        interestedInResearcher: input.interestedInResearcher,
        returnTo: sanitizeReturnTo(input.returnTo, '/app'),
        createdAt: new Date().toISOString(),
      };
      setPendingReg(nextPending);
      safeWriteJson(window.sessionStorage, PENDING_REG_SESSION_KEY, nextPending);
      return {
        ok: true,
        redirectTo: '/verify-email',
      };
    },
    [],
  );

  const completeLocalDemoVerification = useCallback((): AuthActionResult => {
    const baseMember = createDefaultProfileForPersona('member');
    const nowIso = new Date().toISOString();
    const initialMemberProfile: UserAccountProfile = {
      ...baseMember,
      displayName: pendingReg?.displayName || 'New Participant',
      email: pendingReg?.email || 'participant@example.invalid',
      areaOfInterest: '',
      bio: '',
      environmentalInterests: [],
      participationPreferences: [],
      experienceNote: '',
      affiliation: '',
      roles: ['member'],
      roleAccessRequest: pendingReg?.interestedInResearcher
        ? {
            requestedRole: 'researcher',
            rationale: 'Expressed interest during local account creation (awaits admin approval).',
            requestedAt: nowIso,
            status: 'LOCAL_DEMO_RECORDED',
          }
        : null,
      createdAt: nowIso,
      updatedAt: nowIso,
      isDemo: true,
    };

    const nextOnboarding: OnboardingState = {
      status: 'in_progress',
      currentStep: 0,
      completedSteps: [],
      locationMethod: 'skipped',
      consentAcknowledged: false,
      privacyMaskAcknowledged: false,
    };

    const nextDraft = createDraftFromProfile(initialMemberProfile, nextOnboarding, settings);

    setProfilesByPersona((prev) => {
      const next = { ...prev, member: initialMemberProfile };
      safeWriteJson(window.localStorage, PROFILES_STORAGE_KEY, next);
      return next;
    });
    setOnboardingByPersona((prev) => {
      const next = { ...prev, member: nextOnboarding };
      safeWriteJson(window.localStorage, ONBOARDING_STORAGE_KEY, next);
      return next;
    });
    setDraftsByPersona((prev) => {
      const next = { ...prev, member: nextDraft };
      safeWriteJson(window.localStorage, ONBOARDING_DRAFT_STORAGE_KEY, next);
      return next;
    });

    setPersonaKey('member');
    setSessionStartedAt(nowIso);
    pushToast({
      tone: 'info',
      message: 'Local workspace started. Complete onboarding or skip to the dashboard.',
    });

    return {
      ok: true,
      redirectTo: '/app/onboarding',
    };
  }, [pendingReg, pushToast, settings]);

  const startFreshDemoOnboarding = useCallback(
    (returnTo = '/app') => {
      const targetKey: PersonaKey = personaKey === 'visitor' ? 'member' : personaKey;
      const base = profilesByPersona[targetKey] ?? createDefaultProfileForPersona(targetKey);
      const freshState: OnboardingState = {
        status: 'in_progress',
        currentStep: 0,
        completedSteps: [],
        locationMethod: 'skipped',
        consentAcknowledged: false,
        privacyMaskAcknowledged: false,
      };
      const nextDraft = createDraftFromProfile(base, freshState, settings);

      if (returnTo && returnTo !== '/app') {
        const regPatch: PendingDemoRegistration = {
          displayName: base.displayName,
          email: base.email,
          interestedInResearcher: false,
          returnTo: sanitizeReturnTo(returnTo, '/app'),
          createdAt: new Date().toISOString(),
        };
        setPendingReg(regPatch);
        safeWriteJson(window.sessionStorage, PENDING_REG_SESSION_KEY, regPatch);
      }

      setOnboardingByPersona((prev) => {
        const next = { ...prev, [targetKey]: freshState };
        safeWriteJson(window.localStorage, ONBOARDING_STORAGE_KEY, next);
        return next;
      });
      setDraftsByPersona((prev) => {
        const next = { ...prev, [targetKey]: nextDraft };
        safeWriteJson(window.localStorage, ONBOARDING_DRAFT_STORAGE_KEY, next);
        return next;
      });
      setManualSignInRedirect('/app/onboarding');
      setPersonaKey(targetKey);
      setSessionStartedAt(new Date().toISOString());
    },
    [personaKey, profilesByPersona, settings],
  );

  const attemptPasswordRecovery = useCallback(
    async (email: string): Promise<AuthActionResult> => {
      if (!providerCapabilities.supportsPasswordResetEmail) {
        return {
          ok: false,
          code: 'PROVIDER_UNCONFIGURED',
          error: 'Password reset emails require Firebase Authentication.',
        };
      }
      try {
        await sendFirebasePasswordReset(email.trim());
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          code: 'AUTH_ERROR',
          error: formatFirebaseErrorMessage(err),
        };
      }
    },
    [providerCapabilities.supportsPasswordResetEmail],
  );

  const attemptPasswordReset = useCallback(async (_password: string): Promise<AuthActionResult> => {
    return {
      ok: false,
      code: 'PROVIDER_UNCONFIGURED',
      error: 'Use the secure recovery link delivered to your email to confirm a new passphrase.',
    };
  }, []);

  const updateProfile = useCallback(
    async (patch: Partial<UserAccountProfile> & Record<string, unknown>): Promise<AuthActionResult> => {
      if (isShowcaseActive) {
        setShowcaseProfileOverride(sanitizeProfileUpdate(profile, patch));
        return { ok: true };
      }
      if (realSession) {
        const res = await apiRequest('/users/me', {
          method: 'PATCH',
          requireAuth: true,
          body: {
            displayName: patch.displayName,
            bio: patch.bio,
            areaOfInterest: patch.areaOfInterest,
            affiliation: patch.affiliation,
          },
        });
        if (!res.ok) {
          return {
            ok: false,
            code: 'SAVE_FAILED',
            error: res.error?.message || 'Failed to update cloud profile.',
          };
        }
        await refreshBackendPrincipal();
        return { ok: true };
      }

      const sanitized = sanitizeProfileUpdate(profile, patch);
      const nextMap = { ...profilesByPersona, [personaKey]: sanitized };
      const wrote = safeWriteJson(window.localStorage, PROFILES_STORAGE_KEY, nextMap);
      if (!wrote) {
        return {
          ok: false,
          code: 'SAVE_FAILED',
          error: 'Could not persist profile changes to browser storage.',
        };
      }
      setProfilesByPersona(nextMap);
      return { ok: true };
    },
    [isShowcaseActive, personaKey, profile, profilesByPersona, realSession, refreshBackendPrincipal],
  );

  const updateSettings = useCallback(
    async (updater: (prev: UserSettings) => UserSettings): Promise<AuthActionResult> => {
      const nextSettingsRaw = updater(effectiveSettings);
      const normalized: UserSettings = {
        ...nextSettingsRaw,
        privacy: {
          ...nextSettingsRaw.privacy,
          stripPhotoMetadataForPublic: true,
        },
        preferences: {
          ...nextSettingsRaw.preferences,
          units: 'metric',
        },
      };
      if (isShowcaseActive) {
        setShowcaseSettingsOverride(normalized);
        return { ok: true };
      }
      const wrote = safeWriteJson(window.localStorage, SETTINGS_STORAGE_KEY, normalized);
      if (realSession) {
        await apiRequest('/users/me/preferences', {
          method: 'PUT',
          requireAuth: true,
          body: normalized,
        });
      }
      if (!wrote) {
        return {
          ok: false,
          code: 'SAVE_FAILED',
          error: 'Could not persist settings locally.',
        };
      }
      setSettings(normalized);
      return { ok: true };
    },
    [effectiveSettings, isShowcaseActive, realSession],
  );

  const saveOnboardingProgress = useCallback(
    (
      stepIndex: number,
      draftPatch: Partial<OnboardingDraft>,
      completedSteps?: number[],
    ): AuthActionResult => {
      const mergedDraft: OnboardingDraft = {
        ...onboardingDraft,
        ...draftPatch,
      };
      const nextOnboarding: OnboardingState = {
        ...onboarding,
        status: onboarding.status === 'completed' ? 'completed' : 'in_progress',
        currentStep: stepIndex,
        completedSteps: completedSteps ?? onboarding.completedSteps,
        locationMethod: mergedDraft.locationMethod,
        consentAcknowledged: mergedDraft.consentAcknowledged,
        privacyMaskAcknowledged: mergedDraft.privacyMaskAcknowledged,
      };

      if (isShowcaseActive) {
        setShowcaseOnboardingOverride(nextOnboarding);
        return { ok: true };
      }

      const nextDrafts = { ...draftsByPersona, [effectivePersonaKey]: mergedDraft };
      const nextOnboardingMap = { ...onboardingByPersona, [effectivePersonaKey]: nextOnboarding };
      const okDraft = safeWriteJson(window.localStorage, ONBOARDING_DRAFT_STORAGE_KEY, nextDrafts);
      const okState = safeWriteJson(window.localStorage, ONBOARDING_STORAGE_KEY, nextOnboardingMap);
      if (!okDraft || !okState) {
        return {
          ok: false,
          code: 'SAVE_FAILED',
          error: 'Could not save onboarding progress locally.',
        };
      }
      setDraftsByPersona(nextDrafts);
      setOnboardingByPersona(nextOnboardingMap);
      return { ok: true };
    },
    [draftsByPersona, effectivePersonaKey, isShowcaseActive, onboarding, onboardingByPersona, onboardingDraft],
  );

  const completeOnboarding = useCallback(
    async (finalDraft: OnboardingDraft): Promise<AuthActionResult> => {
      const nowIso = new Date().toISOString();
      if (realSession && !isShowcaseActive) {
        await apiRequest('/users/me', {
          method: 'PATCH',
          requireAuth: true,
          body: {
            displayName: finalDraft.displayName,
            affiliation: finalDraft.affiliation,
            areaOfInterest: finalDraft.areaOfInterest,
            onboardingStatus: 'completed',
          },
        });
        await refreshBackendPrincipal();
      }

      const updatedProfile = sanitizeProfileUpdate(
        profile,
        {
          displayName: finalDraft.displayName,
          affiliation: finalDraft.affiliation,
          areaOfInterest: finalDraft.areaOfInterest,
          environmentalInterests: finalDraft.environmentalInterests,
          participationPreferences: finalDraft.participationPreferences,
          experienceNote: finalDraft.experienceNote,
        },
        nowIso,
      );
      const completedState: OnboardingState = {
        status: 'completed',
        currentStep: 3,
        completedSteps: [0, 1, 2, 3],
        locationMethod: finalDraft.locationMethod,
        consentAcknowledged: finalDraft.consentAcknowledged,
        privacyMaskAcknowledged: finalDraft.privacyMaskAcknowledged,
        completedAt: nowIso,
      };
      const updatedSettings: UserSettings = {
        ...effectiveSettings,
        notifications: {
          ...effectiveSettings.notifications,
          reportStatus: {
            ...effectiveSettings.notifications.reportStatus,
            inApp: finalDraft.reportStatusNotifications,
          },
        },
        privacy: {
          ...effectiveSettings.privacy,
          dataUsageConsentAt: nowIso,
        },
      };

      if (isShowcaseActive) {
        setShowcaseProfileOverride(updatedProfile);
        setShowcaseOnboardingOverride(completedState);
        setShowcaseSettingsOverride(updatedSettings);
        pushToast({
          tone: 'success',
          message: 'Showcase Demo onboarding updated in your isolated sandbox.',
        });
        return { ok: true, redirectTo: '/app' };
      }

      const nextProfiles = { ...profilesByPersona, [effectivePersonaKey]: updatedProfile };
      const nextOnboarding = { ...onboardingByPersona, [effectivePersonaKey]: completedState };
      const nextDrafts = { ...draftsByPersona, [effectivePersonaKey]: finalDraft };

      safeWriteJson(window.localStorage, PROFILES_STORAGE_KEY, nextProfiles);
      safeWriteJson(window.localStorage, ONBOARDING_STORAGE_KEY, nextOnboarding);
      safeWriteJson(window.localStorage, ONBOARDING_DRAFT_STORAGE_KEY, nextDrafts);
      safeWriteJson(window.localStorage, SETTINGS_STORAGE_KEY, updatedSettings);

      setProfilesByPersona(nextProfiles);
      setOnboardingByPersona(nextOnboarding);
      setDraftsByPersona(nextDrafts);
      setSettings(updatedSettings);

      const dest = sanitizeReturnTo(pendingReg?.returnTo, '/app');
      setPendingReg(null);
      try {
        window.sessionStorage.removeItem(PENDING_REG_SESSION_KEY);
      } catch {
        // Ignore storage error
      }
      pushToast({
        tone: 'success',
        message: realSession ? 'Onboarding saved to your cloud workspace.' : 'Onboarding saved on this device.',
      });
      return { ok: true, redirectTo: dest };
    },
    [
      draftsByPersona,
      effectivePersonaKey,
      effectiveSettings,
      isShowcaseActive,
      onboardingByPersona,
      pendingReg?.returnTo,
      profile,
      profilesByPersona,
      pushToast,
      realSession,
      refreshBackendPrincipal,
    ],
  );

  const skipOnboarding = useCallback((): AuthActionResult => {
    const nextOnboarding: OnboardingState = {
      ...onboarding,
      status: 'skipped',
    };
    if (isShowcaseActive) {
      setShowcaseOnboardingOverride(nextOnboarding);
      pushToast({
        tone: 'info',
        message: 'Onboarding paused in your Showcase Demo session.',
      });
      return { ok: true, redirectTo: '/app' };
    }
    const nextMap = { ...onboardingByPersona, [effectivePersonaKey]: nextOnboarding };
    safeWriteJson(window.localStorage, ONBOARDING_STORAGE_KEY, nextMap);
    setOnboardingByPersona(nextMap);

    const dest = sanitizeReturnTo(pendingReg?.returnTo, '/app');
    setPendingReg(null);
    try {
      window.sessionStorage.removeItem(PENDING_REG_SESSION_KEY);
    } catch {
      // Ignore storage error
    }
    pushToast({
      tone: 'info',
      message: 'Onboarding paused. You can resume anytime from Settings.',
    });
    return { ok: true, redirectTo: dest };
  }, [effectivePersonaKey, isShowcaseActive, onboarding, onboardingByPersona, pendingReg?.returnTo, pushToast]);

  const submitRoleAccessRequest = useCallback(
    async (
      requestedRole: 'researcher' | 'reviewer',
      rationale: string,
    ): Promise<AuthActionResult> => {
      if (realSession && !isShowcaseActive) {
        const res = await apiRequest('/users/me/role-request', {
          method: 'POST',
          requireAuth: true,
          body: { requestedRole, rationale },
        });
        if (!res.ok) {
          return {
            ok: false,
            code: 'SAVE_FAILED',
            error: res.error?.message || 'Unable to submit role access request.',
          };
        }
        return { ok: true };
      }

      const updated: UserAccountProfile = {
        ...profile,
        roleAccessRequest: {
          requestedRole,
          rationale: rationale.trim(),
          requestedAt: new Date().toISOString(),
          status: 'LOCAL_DEMO_RECORDED',
        },
        updatedAt: new Date().toISOString(),
      };
      if (isShowcaseActive) {
        setShowcaseProfileOverride(updated);
        return { ok: true };
      }
      const nextProfiles = { ...profilesByPersona, [personaKey]: updated };
      if (!safeWriteJson(window.localStorage, PROFILES_STORAGE_KEY, nextProfiles)) {
        return {
          ok: false,
          code: 'SAVE_FAILED',
          error: 'Unable to store access request locally.',
        };
      }
      setProfilesByPersona(nextProfiles);
      return { ok: true };
    },
    [isShowcaseActive, personaKey, profile, profilesByPersona, realSession],
  );

  const resetLocalDemoWorkspace = useCallback(() => {
    try {
      window.localStorage.removeItem(PROFILES_STORAGE_KEY);
      window.localStorage.removeItem(ONBOARDING_STORAGE_KEY);
      window.localStorage.removeItem(ONBOARDING_DRAFT_STORAGE_KEY);
      window.localStorage.removeItem(SETTINGS_STORAGE_KEY);
      window.localStorage.removeItem('ecosphere_dashboard_read_notifs_v1');
      window.localStorage.removeItem('ecosphere_dashboard_saved_views_v1');
      window.sessionStorage.removeItem(PENDING_REG_SESSION_KEY);
    } catch {
      // Ignore storage failures
    }
    void defaultReportService.clearAllLocalDemoData();
    defaultVerificationService.clearAllLocalData();
    setProfilesByPersona({});
    setOnboardingByPersona({});
    setDraftsByPersona({});
    setSettings(createDefaultSettings());
    setPendingReg(null);
    setManualSignOutRedirect('/');
    setPersonaKey('visitor');
    pushToast({
      tone: 'info',
      message: 'Local browser workspace data cleared and signed out to public visitor view.',
    });
  }, [pushToast]);

  return (
    <MotionConfig reducedMotion={effectiveReducedMotion ? 'always' : 'user'}>
      <AuthContext.Provider
        value={{
          personaKey: effectivePersonaKey,
          persona,
          isAuthenticated,
          googleRedirectComplete,
          firebaseUid: isShowcaseActive ? null : realSession?.uid ?? null,
          emailVerified: isShowcaseActive ? false : realSession?.emailVerified ?? false,
          roles,
          isDemoMode,
          providerCapabilities,
          profile,
          onboarding,
          onboardingDraft,
          settings: effectiveSettings,
          pendingVerificationEmail: realSession?.email || pendingReg?.email || null,
          pendingReturnTo: sanitizeReturnTo(pendingReg?.returnTo, '/app'),
          sessionStartedAt,
          effectiveReducedMotion,
          manualSignOutRedirect,
          clearManualSignOutRedirect,
          manualSignInRedirect,
          clearManualSignInRedirect,
          setPersona,
          signOut,
          hasRole,
          attemptRealSignIn,
          attemptGoogleSignIn,
          attemptRealSignUp,
          resendRealVerificationEmail,
          refreshBackendPrincipal,
          startLocalDemoRegistration,
          completeLocalDemoVerification,
          startFreshDemoOnboarding,
          attemptPasswordRecovery,
          attemptPasswordReset,
          updateProfile,
          updateSettings,
          saveOnboardingProgress,
          completeOnboarding,
          skipOnboarding,
          submitRoleAccessRequest,
          resetLocalDemoWorkspace,
        }}
      >
        {children}
      </AuthContext.Provider>
    </MotionConfig>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
