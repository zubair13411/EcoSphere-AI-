import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Globe } from 'lucide-react';
import { useAuth } from '../../app/authContext';
import { GOOGLE_REDIRECT_RETURN_TO_KEY, sanitizeReturnTo, validateSignInForm, type SignInErrors } from '../../app/auth/authLogic';
import type { PersonaKey } from '../../app/roles';
import { AuthShell } from '../../components/layout';
import { Alert, Button, Checkbox, Panel, TextField } from '../../components/ui';
import { validateEmail, validateRequired } from '../../utils/ui';
import { ProviderStatusPanel } from './ProviderStatusPanel';

export const SignInPage: React.FC = () => {
  const {
    attemptRealSignIn,
    attemptGoogleSignIn,
    providerCapabilities,
    firebaseUid,
    googleRedirectComplete,
    startFreshDemoOnboarding,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [keepSignedIn, setKeepSignedIn] = useState(false);
  const [errors, setErrors] = useState<SignInErrors>({});
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const returnTo = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return sanitizeReturnTo(params.get('returnTo'), '/app');
  }, [location.search]);

  const handleDemoRoleSelected = (key: PersonaKey) => {
    if (key !== 'visitor') {
      navigate(returnTo, { replace: true });
    }
  };

  const handleBlur = (field: 'email' | 'password') => {
    const msg =
      field === 'email' ? validateEmail(email) : validateRequired(password, 'your passphrase');
    setErrors((prev) => ({ ...prev, [field]: msg }));
  };

  const handleGoogleLogin = async () => {
    if (isGoogleLoading || isSubmitting) return;
    setIsGoogleLoading(true);
    setAuthError(null);
    const result = await attemptGoogleSignIn(returnTo);
    setIsGoogleLoading(false);
    if (result.ok) {
      navigate(result.redirectTo ?? returnTo, { replace: true });
    } else if (result.code === 'REDIRECTING') {
      // Firebase is taking over the page for the full-page OAuth fallback.
      return;
    } else if (result.error) {
      setAuthError(result.error);
    }
  };

  useEffect(() => {
    if (!firebaseUid || !googleRedirectComplete) return;
    let destination = returnTo;
    try {
      const storedReturnTo = window.sessionStorage.getItem(GOOGLE_REDIRECT_RETURN_TO_KEY);
      if (storedReturnTo) destination = sanitizeReturnTo(storedReturnTo, '/app');
      window.sessionStorage.removeItem(GOOGLE_REDIRECT_RETURN_TO_KEY);
    } catch {
      // The sanitized query-string returnTo remains a safe fallback.
    }
    navigate(destination, { replace: true });
  }, [firebaseUid, googleRedirectComplete, navigate, returnTo]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const validation = validateSignInForm({ email, password, keepSignedIn });
    setErrors(validation);
    if (Object.keys(validation).length > 0) {
      setAuthError(null);
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setIsSubmitting(true);
    setAuthError(null);
    const result = await attemptRealSignIn({ email, password, keepSignedIn });
    setIsSubmitting(false);

    if (result.ok) {
      navigate(returnTo, { replace: true });
      return;
    }

    if (result.code === 'EMAIL_NOT_VERIFIED' && result.redirectTo) {
      navigate(result.redirectTo, { replace: true });
      return;
    }

    setPassword('');
    setAuthError(result.error ?? 'Sign-in could not be completed.');
  };

  const handleStartDemoOnboarding = () => {
    startFreshDemoOnboarding(returnTo);
    navigate('/app/onboarding');
  };

  const signUpLink =
    returnTo !== '/app' ? `/sign-up?returnTo=${encodeURIComponent(returnTo)}` : '/sign-up';

  return (
    <AuthShell
      title="Sign in"
      subtitle="Access your verified EcoSphere AI account or explore workspaces locally."
    >
      <div className="space-y-5">
        {returnTo !== '/app' && (
          <Alert
            tone="info"
            title="Sign in to continue"
            message={`After signing in, you will return to ${returnTo}.`}
          />
        )}

        <ProviderStatusPanel />

        <Panel eyebrow="Production Authentication" title="Sign in with Firebase Account">
          <div className="space-y-4">
            {providerCapabilities.supportsGoogleSignIn && (
              <div className="space-y-3">
                <Button
                  type="button"
                  variant="primary"
                  fullWidth
                  leadingIcon={<Globe className="h-4 w-4" />}
                  isLoading={isGoogleLoading}
                  onClick={() => void handleGoogleLogin()}
                >
                  {isGoogleLoading ? 'Connecting to Google' : 'Continue with Google'}
                </Button>
                <div className="relative flex items-center py-1">
                  <div className="flex-grow border-t border-[var(--color-border-subtle)]" />
                  <span className="px-3 type-caption text-[var(--color-text-muted)]">or email & passphrase</span>
                  <div className="flex-grow border-t border-[var(--color-border-subtle)]" />
                </div>
              </div>
            )}

            {authError && (
              <Alert
                tone="warning"
                title="Sign-in notice"
                message={authError}
                isUrgent
              />
            )}

            <form
              ref={formRef}
              noValidate
              onSubmit={(e) => void handleSubmit(e)}
              className="space-y-4"
            >
              <TextField
                label="Email address"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errors.email) setErrors((prev) => ({ ...prev, email: undefined }));
                }}
                onBlur={() => handleBlur('email')}
                error={errors.email}
                placeholder="name@example.org"
                required
              />

              <TextField
                label="Passphrase"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                }}
                onBlur={() => handleBlur('password')}
                error={errors.password}
                placeholder="Enter your passphrase"
                required
              />

              <Checkbox
                label="Keep me signed in on this device"
                checked={keepSignedIn}
                onChange={setKeepSignedIn}
              />

              <Button type="submit" variant="secondary" fullWidth isLoading={isSubmitting}>
                {isSubmitting ? 'Signing in' : 'Sign in with Email'}
              </Button>
            </form>

            <div className="pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2 type-body-s">
              <Link to="/forgot-password" className="text-[var(--color-link)] hover:underline underline-offset-4">
                Forgot password?
              </Link>
              <Link to={signUpLink} className="text-[var(--color-link)] hover:underline underline-offset-4">
                Create account
              </Link>
            </div>
          </div>
        </Panel>

        <div className="p-4 rounded-[var(--radius-m)] border border-[var(--color-border-subtle)] bg-[var(--color-bg-surface)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <p className="type-label text-[var(--color-text-primary)]">
              First-run onboarding preview
            </p>
            <p className="type-body-s text-[var(--color-text-secondary)]">
              Walk through the multi-step onboarding flow as a new member.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            trailingIcon={<ArrowRight className="h-3.5 w-3.5" />}
            onClick={handleStartDemoOnboarding}
          >
            Start onboarding
          </Button>
        </div>
      </div>
    </AuthShell>
  );
};
