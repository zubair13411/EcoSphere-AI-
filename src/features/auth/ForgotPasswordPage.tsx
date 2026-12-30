import React, { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthShell } from '../../components/layout';
import { Alert, Button, Panel, TextField } from '../../components/ui';
import { validateForgotPasswordEmail } from '../../app/auth/authLogic';
import { useAuth } from '../../app/authContext';
import { ProviderStatusPanel } from './ProviderStatusPanel';

export const ForgotPasswordPage: React.FC = () => {
  const { attemptPasswordRecovery } = useAuth();
  const formRef = useRef<HTMLFormElement>(null);

  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [providerMessage, setProviderMessage] = useState<{ tone: 'success' | 'warning'; text: string } | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleBlur = () => {
    setError(validateForgotPasswordEmail(email));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const err = validateForgotPasswordEmail(email);
    setError(err);
    if (err) {
      setProviderMessage(null);
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
      return;
    }

    setIsSubmitting(true);
    const res = await attemptPasswordRecovery(email);
    setIsSubmitting(false);

    if (res.ok) {
      setProviderMessage({
        tone: 'success',
        text: 'If an account matches this email address, Firebase Authentication has sent a passphrase reset link.',
      });
    } else {
      setProviderMessage({
        tone: 'warning',
        text:
          res.error ??
          'Password reset email could not be sent right now.',
      });
    }
  };

  return (
    <AuthShell
      title="Forgot password"
      subtitle="Request a Firebase passphrase reset link sent to your verified email address."
    >
      <div className="space-y-5">
        <ProviderStatusPanel compact />

        <Panel eyebrow="Recovery" title="Passphrase reset request">
          <div className="space-y-4">
            {providerMessage && (
              <Alert
                tone={providerMessage.tone}
                title={providerMessage.tone === 'success' ? 'Reset request processed' : 'Recovery notice'}
                message={providerMessage.text}
                isUrgent
              />
            )}

            <form ref={formRef} noValidate onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <TextField
                label="Account email address"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (error) setError(undefined);
                  if (providerMessage) setProviderMessage(null);
                }}
                onBlur={handleBlur}
                error={error}
                hint="Responses stay neutral without revealing whether an address is registered."
                placeholder="name@example.org"
                required
              />

              <Button type="submit" variant="primary" fullWidth isLoading={isSubmitting}>
                {isSubmitting ? 'Sending reset link' : 'Send reset link'}
              </Button>
            </form>

            <div className="pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2 type-body-s">
              <Link to="/sign-in" className="text-[var(--color-link)] hover:underline underline-offset-4">
                Back to Sign in
              </Link>
              <Link
                to="/reset-password?mode=preview"
                className="text-[var(--color-link)] hover:underline underline-offset-4"
              >
                Inspect reset screen
              </Link>
            </div>
          </div>
        </Panel>
      </div>
    </AuthShell>
  );
};
