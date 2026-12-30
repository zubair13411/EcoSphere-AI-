import React, { useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Globe } from 'lucide-react';
import { AuthShell } from '../../components/layout';
import { Alert, Badge, Button, Checkbox, Panel, TextField } from '../../components/ui';
import {
  sanitizeReturnTo,
  validateSignUpForm,
  type SignUpErrors,
  type SignUpValues,
} from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import { assessPassword } from '../../utils/ui';
import { ProviderStatusPanel } from './ProviderStatusPanel';

export const SignUpPage: React.FC = () => {
  const {
    startLocalDemoRegistration,
    attemptRealSignUp,
    attemptGoogleSignIn,
    providerCapabilities,
  } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);

  const returnTo = useMemo(() => {
    const params = new URLSearchParams(location.search);
    return sanitizeReturnTo(params.get('returnTo'), '/app');
  }, [location.search]);

  const [values, setValues] = useState<SignUpValues>({
    displayName: '',
    email: '',
    password: '',
    confirmPassword: '',
    interestedInResearcher: false,
    consentAccepted: false,
  });
  const [errors, setErrors] = useState<SignUpErrors>({});
  const [providerNotice, setProviderNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const passwordAssessment = assessPassword(values.password);

  const updateField = <K extends keyof SignUpValues>(field: K, val: SignUpValues[K]) => {
    setValues((prev) => ({ ...prev, [field]: val }));
    if (field !== 'interestedInResearcher') {
      const errKey = field as keyof SignUpErrors;
      if (errors[errKey]) {
        setErrors((prev) => ({ ...prev, [errKey]: undefined }));
      }
    }
    if (providerNotice) setProviderNotice(null);
  };

  const handleFieldBlur = (field: keyof SignUpErrors) => {
    const allErrors = validateSignUpForm(values);
    setErrors((prev) => ({ ...prev, [field]: allErrors[field] }));
  };

  const validateAllAndFocus = (): boolean => {
    const validation = validateSignUpForm(values);
    setErrors(validation);
    if (Object.keys(validation).length > 0) {
      formRef.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], input[type="checkbox"]')
        ?.focus();
      return false;
    }
    return true;
  };

  const handleRealSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!validateAllAndFocus()) return;

    setIsSubmitting(true);
    setProviderNotice(null);
    const res = await attemptRealSignUp(values, returnTo);
    setIsSubmitting(false);

    if (res.ok && res.redirectTo) {
      navigate(res.redirectTo, { replace: true });
      return;
    }

    setProviderNotice(
      res.error ||
        'Account registration could not be completed. Use Google Sign-In or continue in a local workspace.',
    );
  };

  const handleGoogleRegister = async () => {
    setIsSubmitting(true);
    setProviderNotice(null);
    const res = await attemptGoogleSignIn();
    setIsSubmitting(false);
    if (res.ok) {
      navigate(returnTo, { replace: true });
    } else if (res.error) {
      setProviderNotice(res.error);
    }
  };

  const handleStartLocalDemo = () => {
    if (!validateAllAndFocus()) return;
    const res = startLocalDemoRegistration({
      displayName: values.displayName,
      email: values.email,
      interestedInResearcher: values.interestedInResearcher,
      returnTo,
    });
    if (res.ok && res.redirectTo) {
      navigate(res.redirectTo);
    }
  };

  const strengthTone =
    passwordAssessment.strength === 'Strong'
      ? 'success'
      : passwordAssessment.strength === 'Fair'
        ? 'info'
        : 'warning';

  return (
    <AuthShell
      title="Create account"
      subtitle="Join EcoSphere AI to submit verified observations, manage devices, and review community reports."
    >
      <div className="space-y-5">
        <ProviderStatusPanel />

        <Panel eyebrow="Registration" title="Account details">
          <div className="space-y-4">
            {providerCapabilities.supportsGoogleSignIn && (
              <Button
                type="button"
                variant="primary"
                fullWidth
                leadingIcon={<Globe className="h-4 w-4" />}
                isLoading={isSubmitting}
                onClick={() => void handleGoogleRegister()}
              >
                Continue with Google
              </Button>
            )}

            {providerNotice && (
              <Alert
                tone="warning"
                title="Registration notice"
                message={providerNotice}
                isUrgent
              />
            )}

            <form ref={formRef} noValidate onSubmit={(e) => void handleRealSubmit(e)} className="space-y-4">
              <TextField
                label="Display name"
                autoComplete="name"
                value={values.displayName}
                onChange={(e) => updateField('displayName', e.target.value)}
                onBlur={() => handleFieldBlur('displayName')}
                error={errors.displayName}
                hint="Shown in your private workspace. Public reports default to “Community member”."
                placeholder="e.g. River Observer"
                required
              />

              <TextField
                label="Email address"
                type="email"
                autoComplete="email"
                value={values.email}
                onChange={(e) => updateField('email', e.target.value)}
                onBlur={() => handleFieldBlur('email')}
                error={errors.email}
                placeholder="name@example.org"
                required
              />

              <div className="space-y-1.5">
                <TextField
                  label="Passphrase"
                  type="password"
                  autoComplete="new-password"
                  value={values.password}
                  onChange={(e) => updateField('password', e.target.value)}
                  onBlur={() => handleFieldBlur('password')}
                  error={errors.password}
                  hint="Minimum 10 characters. Phrases with spaces are welcome; no symbol puzzles required."
                  placeholder="At least 10 characters"
                  required
                />
                {values.password.length > 0 && (
                  <div className="flex items-center gap-2 type-body-s">
                    <span className="text-[var(--color-text-muted)]">Passphrase strength:</span>
                    <Badge text={passwordAssessment.strength} tone={strengthTone} size="sm" />
                  </div>
                )}
              </div>

              <TextField
                label="Confirm passphrase"
                type="password"
                autoComplete="new-password"
                value={values.confirmPassword}
                onChange={(e) => updateField('confirmPassword', e.target.value)}
                onBlur={() => handleFieldBlur('confirmPassword')}
                error={errors.confirmPassword}
                placeholder="Re-enter your passphrase"
                required
              />

              <Checkbox
                label="I am interested in researcher access"
                description="Researcher and reviewer roles are approved by an administrator and cannot be self-assigned."
                checked={values.interestedInResearcher}
                onChange={(checked) => updateField('interestedInResearcher', checked)}
              />

              <div className="space-y-1">
                <Checkbox
                  label="I accept the Terms of Use and Privacy Notice"
                  description="Community observations use public area masking and strip photo location metadata."
                  checked={values.consentAccepted}
                  onChange={(checked) => updateField('consentAccepted', checked)}
                  error={errors.consentAccepted}
                />
                <div className="pl-8 flex flex-wrap gap-3 type-body-s">
                  <Link to="/terms" className="text-[var(--color-link)] underline underline-offset-4">
                    Read Terms
                  </Link>
                  <Link to="/privacy" className="text-[var(--color-link)] underline underline-offset-4">
                    Read Privacy Policy
                  </Link>
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  isLoading={isSubmitting}
                >
                  {isSubmitting ? 'Creating Firebase account' : 'Create verified Firebase account'}
                </Button>

                <Button
                  type="button"
                  variant="secondary"
                  fullWidth
                  onClick={handleStartLocalDemo}
                >
                  Continue in local workspace
                </Button>
                <p className="type-body-s text-[var(--color-text-muted)] text-center">
                  Local workspace mode stores temporary data on this device only.
                </p>
              </div>
            </form>

            <div className="pt-3 border-t border-[var(--color-border-subtle)] text-center type-body-s">
              <span className="text-[var(--color-text-secondary)]">Already have an account? </span>
              <Link
                to={returnTo !== '/app' ? `/sign-in?returnTo=${encodeURIComponent(returnTo)}` : '/sign-in'}
                className="text-[var(--color-link)] font-medium hover:underline underline-offset-4"
              >
                Sign in
              </Link>
            </div>
          </div>
        </Panel>
      </div>
    </AuthShell>
  );
};
