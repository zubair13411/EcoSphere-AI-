import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, MailWarning, RefreshCw } from 'lucide-react';
import { AuthShell } from '../../components/layout';
import { Alert, Badge, Button, Panel } from '../../components/ui';
import { useAuth } from '../../app/authContext';

export const VerifyEmailPage: React.FC = () => {
  const {
    pendingVerificationEmail,
    providerCapabilities,
    firebaseUid,
    emailVerified,
    isDemoMode,
    resendRealVerificationEmail,
    refreshBackendPrincipal,
    completeLocalDemoVerification,
  } = useAuth();
  const navigate = useNavigate();
  const [cooldownSec, setCooldownSec] = useState(0);
  const [feedback, setFeedback] = useState<{ tone: 'info' | 'warning' | 'success'; msg: string } | null>(null);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  useEffect(() => {
    if (firebaseUid && emailVerified) {
      navigate('/app', { replace: true });
    }
  }, [emailVerified, firebaseUid, navigate]);

  const handleResend = async () => {
    if (cooldownSec > 0) return;
    const res = await resendRealVerificationEmail();
    if (res.ok) {
      setCooldownSec(60);
      setFeedback({ tone: 'success', msg: 'Verification email sent. Check your inbox and spam folder.' });
    } else {
      setFeedback({ tone: 'warning', msg: res.error || 'Could not resend verification email.' });
    }
  };

  const handleRefreshStatus = async () => {
    await refreshBackendPrincipal();
  };

  const handleContinueDemo = () => {
    const res = completeLocalDemoVerification();
    if (res.ok && res.redirectTo) {
      navigate(res.redirectTo, { replace: true });
    }
  };

  return (
    <AuthShell
      title="Verify email"
      subtitle="Email verification ensures account integrity before protected submissions and reviews."
    >
      <div className="space-y-5">
        {firebaseUid ? (
          <Alert
            tone={emailVerified ? 'success' : 'info'}
            title={emailVerified ? 'Email verified' : 'Check your inbox'}
            message={
              emailVerified
                ? 'Your email address is verified. Redirecting to workspace...'
                : 'Click the verification link sent by Firebase Authentication, then press Refresh status below.'
            }
          />
        ) : (
          <Alert
            tone="warning"
            title="Local workspace registration"
            message="No Firebase account is pending verification in this browser. You can preview onboarding locally below."
          />
        )}

        {feedback && <Alert tone={feedback.tone} title="Status" message={feedback.msg} />}

        <Panel
          eyebrow="Verification step"
          title="Confirm your email address"
          actions={
            <Badge
              text={firebaseUid ? 'FIREBASE' : 'LOCAL'}
              tone={firebaseUid ? 'info' : 'simulated'}
              size="sm"
            />
          }
        >
          <div className="space-y-4">
            <div className="p-3.5 rounded-[var(--radius-s)] bg-[var(--color-bg-sunken)] border border-[var(--color-border-subtle)] flex items-start gap-3">
              {emailVerified ? (
                <CheckCircle2 className="h-5 w-5 text-[var(--color-text-success)] shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <MailWarning className="h-5 w-5 text-[var(--color-text-accent)] shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div className="space-y-1 min-w-0">
                <p className="type-label text-[var(--color-text-primary)]">
                  {pendingVerificationEmail ?? 'No pending email address in session'}
                </p>
                <p className="type-body-s text-[var(--color-text-secondary)]">
                  {firebaseUid
                    ? 'A verified email is enforced by both Firestore security rules and backend Express middleware.'
                    : 'Held locally in browser session storage for onboarding preview.'}
                </p>
              </div>
            </div>

            <div className="space-y-2.5">
              {firebaseUid ? (
                <>
                  <Button
                    variant="primary"
                    fullWidth
                    leadingIcon={<RefreshCw className="h-4 w-4" />}
                    onClick={() => void handleRefreshStatus()}
                  >
                    I verified my email — Refresh status
                  </Button>
                  <Button
                    variant="secondary"
                    fullWidth
                    disabled={!providerCapabilities.supportsEmailVerification || cooldownSec > 0}
                    onClick={() => void handleResend()}
                  >
                    {cooldownSec > 0 ? `Resend email (${cooldownSec}s)` : 'Resend verification email'}
                  </Button>
                </>
              ) : (
                <Button
                  variant="primary"
                  fullWidth
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                  onClick={handleContinueDemo}
                >
                  Continue to Onboarding ({isDemoMode ? 'Local' : 'Next'})
                </Button>
              )}
            </div>

            <div className="pt-3 border-t border-[var(--color-border-subtle)] flex flex-wrap items-center justify-between gap-2 type-body-s">
              <Link to="/sign-up" className="text-[var(--color-link)] hover:underline underline-offset-4">
                Change email address
              </Link>
              <Link to="/sign-in" className="text-[var(--color-link)] hover:underline underline-offset-4">
                Return to Sign in
              </Link>
            </div>
          </div>
        </Panel>
      </div>
    </AuthShell>
  );
};
