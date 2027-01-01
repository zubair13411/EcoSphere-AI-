import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersonalDataExportPayload,
  computeEffectiveReducedMotion,
  createDefaultOnboardingState,
  createDefaultProfileForPersona,
  createDefaultSettings,
  detectFirebaseAuthConfig,
  sanitizeProfileUpdate,
  sanitizeReturnTo,
  shouldRetryBackendAuthVerification,
  shouldUseGoogleRedirectFallback,
  validateOnboardingStep,
  validateResetPasswordForm,
  validateSignInForm,
  validateSignUpForm,
} from './authLogic';

test('detectFirebaseAuthConfig honestly detects missing or placeholder config without fabricating real auth', () => {
  const missing = detectFirebaseAuthConfig({});
  assert.equal(missing.isConfigured, false);
  assert.equal(missing.supportsRealAuth, false);
  assert.equal(missing.supportsPasswordResetEmail, false);
  assert.equal(missing.supportsAccountDeletion, false);
  assert.equal(missing.supportsGoogleSignIn, false);

  const placeholder = detectFirebaseAuthConfig({
    VITE_FIREBASE_API_KEY: 'MY_FIREBASE_KEY',
    VITE_FIREBASE_AUTH_DOMAIN: 'example.firebaseapp.com',
    VITE_FIREBASE_PROJECT_ID: 'MY_PROJECT',
  });
  assert.equal(placeholder.isConfigured, false);
  assert.equal(placeholder.supportsRealAuth, false);
});

test('Google popup failure uses redirect fallback only for popup lifecycle errors', () => {
  assert.equal(shouldUseGoogleRedirectFallback({ code: 'auth/popup-closed-by-user' }), true);
  assert.equal(shouldUseGoogleRedirectFallback({ code: 'auth/popup-blocked' }), true);
  assert.equal(shouldUseGoogleRedirectFallback({ code: 'auth/cancelled-popup-request' }), true);
  assert.equal(shouldUseGoogleRedirectFallback({ code: 'auth/unauthorized-domain' }), false);
  assert.equal(shouldUseGoogleRedirectFallback({ code: 'auth/operation-not-allowed' }), false);
});

test('backend account verification retries transient gateway/network errors but never authorization denials', () => {
  assert.equal(shouldRetryBackendAuthVerification(0, 'NETWORK_ERROR'), true);
  assert.equal(shouldRetryBackendAuthVerification(502, 'HTTP_502'), true);
  assert.equal(shouldRetryBackendAuthVerification(503, 'SERVICE_UNAVAILABLE'), true);
  assert.equal(shouldRetryBackendAuthVerification(504, 'GATEWAY_TIMEOUT'), true);
  assert.equal(shouldRetryBackendAuthVerification(401, 'INVALID_TOKEN'), false);
  assert.equal(shouldRetryBackendAuthVerification(403, 'EMAIL_NOT_VERIFIED'), false);
  assert.equal(shouldRetryBackendAuthVerification(400, 'INVALID_REQUEST'), false);
});

test('sanitizeReturnTo allows valid internal paths and blocks external/open redirects', () => {
  assert.equal(sanitizeReturnTo('/app/reports/new'), '/app/reports/new');
  assert.equal(sanitizeReturnTo('/app/map?layers=water&focus=1'), '/app/map?layers=water&focus=1');
  assert.equal(sanitizeReturnTo('https://evil.example/phish'), '/app');
  assert.equal(sanitizeReturnTo('//evil.example/phish'), '/app');
  assert.equal(sanitizeReturnTo('javascript:alert(1)'), '/app');
  assert.equal(sanitizeReturnTo('/\\evil.example'), '/app');
  assert.equal(sanitizeReturnTo('/sign-in'), '/app');
  assert.equal(sanitizeReturnTo(null), '/app');
});

test('Sign-in, Sign-up, and Reset-password validators enforce §10.2 rules (10+ chars, no composition puzzles)', () => {
  const signInInvalid = validateSignInForm({ email: 'not-an-email', password: '', keepSignedIn: false });
  assert.ok(signInInvalid.email);
  assert.ok(signInInvalid.password);

  const signInValid = validateSignInForm({
    email: 'observer@example.org',
    password: 'any-passphrase',
    keepSignedIn: true,
  });
  assert.deepEqual(signInValid, {});

  // 10 lowercase characters with spaces must pass (no arbitrary symbol/uppercase puzzles)
  const signUpValid = validateSignUpForm({
    displayName: 'River Observer',
    email: 'observer@example.org',
    password: 'calm watershed',
    confirmPassword: 'calm watershed',
    interestedInResearcher: true,
    consentAccepted: true,
  });
  assert.deepEqual(signUpValid, {});

  const signUpShort = validateSignUpForm({
    displayName: 'A',
    email: 'bad',
    password: 'short',
    confirmPassword: 'other',
    interestedInResearcher: false,
    consentAccepted: false,
  });
  assert.ok(signUpShort.displayName);
  assert.ok(signUpShort.email);
  assert.ok(signUpShort.password);
  assert.ok(signUpShort.confirmPassword);
  assert.ok(signUpShort.consentAccepted);

  const resetMismatch = validateResetPasswordForm({
    password: 'tencharacterslong',
    confirmPassword: 'differentpassword',
  });
  assert.ok(resetMismatch.confirmPassword);
});

test('sanitizeProfileUpdate strictly prevents client-side privilege/role escalation', () => {
  const memberProfile = createDefaultProfileForPersona('member');
  assert.deepEqual(memberProfile.roles, ['member']);

  const maliciousPatch = {
    displayName: 'Updated Observer',
    areaOfInterest: 'DEMO Area 2',
    roles: ['member', 'researcher', 'reviewer', 'admin'] as unknown as typeof memberProfile.roles,
    personaKey: 'admin' as unknown as typeof memberProfile.personaKey,
    email: 'hijacked@example.org',
    isDemo: false,
  };

  const result = sanitizeProfileUpdate(memberProfile, maliciousPatch, '2026-12-11T10:00:00Z');
  assert.equal(result.displayName, 'Updated Observer');
  assert.equal(result.areaOfInterest, 'DEMO Area 2');
  assert.deepEqual(result.roles, ['member']);
  assert.equal(result.personaKey, 'member');
  assert.equal(result.email, memberProfile.email);
  assert.equal(result.isDemo, true);
  assert.equal(result.updatedAt, '2026-12-11T10:00:00Z');
});

test('validateOnboardingStep validates display name, topics, and consent acknowledgements per step', () => {
  const baseDraft = {
    displayName: '',
    affiliation: '',
    areaOfInterest: '',
    locationMethod: 'search' as const,
    environmentalInterests: [] as ('water' | 'air' | 'soil' | 'waste' | 'trees' | 'land' | 'biodiversity')[],
    participationPreferences: [] as ('reporting' | 'verification' | 'tree_tracking' | 'interventions' | 'research')[],
    experienceNote: '',
    reportStatusNotifications: true,
    consentAcknowledged: false,
    privacyMaskAcknowledged: false,
  };

  assert.ok(validateOnboardingStep(0, baseDraft).displayName);
  assert.deepEqual(validateOnboardingStep(0, { ...baseDraft, displayName: 'Field Watcher' }), {});

  assert.ok(validateOnboardingStep(1, baseDraft).environmentalInterests);
  assert.deepEqual(
    validateOnboardingStep(1, { ...baseDraft, environmentalInterests: ['water'] }),
    {},
  );

  const step2Errs = validateOnboardingStep(2, baseDraft);
  assert.ok(step2Errs.consentAcknowledged);
  assert.ok(step2Errs.privacyMaskAcknowledged);
  assert.deepEqual(
    validateOnboardingStep(2, {
      ...baseDraft,
      consentAcknowledged: true,
      privacyMaskAcknowledged: true,
    }),
    {},
  );
});

test('createDefaultSettings enforces §10.3 notification defaults and §10.4 locked EXIF stripping', () => {
  const settings = createDefaultSettings();
  assert.equal(settings.notifications.reportStatus.inApp, true);
  assert.equal(settings.notifications.reviewRequests.inApp, false);
  assert.equal(settings.notifications.interventionMilestones.inApp, false);
  assert.equal(settings.notifications.followedStations.inApp, false);
  assert.equal(settings.notifications.researchUpdates.inApp, false);
  assert.equal(settings.notifications.reportStatus.email, false);
  assert.equal(settings.privacy.publicDisplayMode, 'community_member');
  assert.equal(settings.privacy.stripPhotoMetadataForPublic, true);
  assert.equal(settings.preferences.theme, 'light');
  assert.equal(settings.preferences.units, 'metric');
});

test('buildPersonalDataExportPayload produces honest local-only JSON and computeEffectiveReducedMotion obeys overrides', () => {
  const profile = createDefaultProfileForPersona('researcher');
  const settings = createDefaultSettings();
  const onboarding = createDefaultOnboardingState('researcher');

  const json = buildPersonalDataExportPayload(profile, settings, onboarding, '2026-12-11T12:00:00Z');
  const parsed = JSON.parse(json) as {
    exportMetadata: { isDemo: boolean; storageLocation: string };
    profile: { affiliationStatus: string };
  };
  assert.equal(parsed.exportMetadata.isDemo, true);
  assert.ok(parsed.exportMetadata.storageLocation.includes('Local browser storage'));
  assert.equal(parsed.profile.affiliationStatus, 'Self-declared');

  assert.equal(computeEffectiveReducedMotion('system', true), true);
  assert.equal(computeEffectiveReducedMotion('system', false), false);
  assert.equal(computeEffectiveReducedMotion('reduce', false), true);
  assert.equal(computeEffectiveReducedMotion('standard', true), false);
});
