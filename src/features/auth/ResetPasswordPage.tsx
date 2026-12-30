import React, { useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AuthShell } from '../../components/layout';
import { Alert, Badge, Button, Panel, TextField } from '../../components/ui';
import {
  validateResetPasswordForm,
  type ResetPasswordErrors,
} from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import { assessPassword } from '../../utils/ui';
import { ProviderStatusPanel } from './ProviderStatusPanel';

export const ResetPasswordPage: React.FC = () => {
  const { attemptPasswordReset, providerCapabilities } = useAuth();
  const location = useLocation();
  const formRef = useRef<HTMLFormElement>(null);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errors, setErrors] = useState<ResetPasswordErrors>({});
  const [providerError, setProviderError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const tokenState = useMemo(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('oobCode') || params.get('token')) return 'present';
    if (params.get('mode') === 'preview') return 'preview';
    return 'missing';
  }, [location.search]);

  const strength = assessPassword(password);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const validation = validateResetPasswordForm({ password, confirmPassword });
    setErrors(validation);
    if (Object.keys(validation).length > 0) {
      setProviderError(null);
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setIsSubmitting(true);
    const res = await attemptPasswordReset(password);
    setIsSubmitting(false);

    if (!res.ok) {
      setProviderError(
        res.error ??
          'Passphrase could not be updated because Firebase Authentication is not configured.',
      );
    }
  };

  return (
    <AuthShell
      title="Reset password"
      subtitle="Set a new passphrase of at least 10 characters when following a valid recovery link."
    >
      <div className="space-y-5">
        <ProviderStatusPanel compact />

        {tokenState === 'missing' && (
          <Alert
            tone="warning"
            title="No recovery token found"
            message="Password reset links require a valid one-time recovery token from your reset email. Request a new link if your token expired."
          />
        )}

        <Panel
          eyebrow={tokenState === 'preview' ? 'Screen preview' : 'New passphrase'}
          title="Choose a new passphrase"
        >
          <div className="space-y-4">
            {providerError && (
              <Alert
                tone="error"
                title="Cannot save passphrase"
                message={providerError}
                isUrgent
              />
            )}

            <form ref={formRef} noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="space-y-1.5">
                <TextField
                  label="New passphrase"
                  type="password"
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errors.password) setErrors((prev) => ({ ...prev, password: undefined }));
                  }}
                  onBlur={() =>
                    setErrors((prev) => ({
                      ...prev,
                      password: validateResetPasswordForm({ password, confirmPassword }).password,
                    }))
                  }
                  error={errors.password}
                  hint="At least 10 characters."
                  required
                />
                {password.length > 0 && (
                  <div className="flex items-center gap-2 type-body-s">
                    <span className="text-[var(--color-text-muted)]">Strength:</span>
                    <Badge
                      text={strength.strength}
                      tone={
                        strength.strength === 'Strong'
                          ? 'success'
                          : strength.strength === 'Fair'
                            ? 'info'
                            : 'warning'
                      }
                      size="sm"
                    />
                  </div>
                )}
              </div>

              <TextField
                label="Confirm new passphrase"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  if (errors.confirmPassword) {
                    setErrors((prev) => ({ ...prev, confirmPassword: undefined }));
                  }
                }}
                onBlur={() =>
                  setErrors((prev) => ({
                    ...prev,
                    confirmPassword: validateResetPasswordForm({ password, confirmPassword })
                      .confirmPassword,
                  }))
                }
                error={errors.confirmPassword}
                required
              />

              <Button
                type="submit"
                variant="primary"
                fullWidth
                isLoading={isSubmitting}
                disabledReason={
                  !providerCapabilities.supportsRealAuth
                    ? 'Saving requires a configured Firebase Authentication provider and active token.'
                    : undefined
                }
              >
                {isSubmitting ? 'Saving' : 'Save passphrase'}
              </Button>
            </form>

            <div className="pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2 type-body-s">
              <Link
                to="/forgot-password"
                className="text-[var(--color-link)] hover:underline underline-offset-4"
              >
                Request a new reset link
              </Link>
              <Link to="/sign-in" className="text-[var(--color-link)] hover:underline underline-offset-4">
                Back to Sign in
              </Link>
            </div>
          </div>
        </Panel>
      </div>
    </AuthShell>
  );
};
