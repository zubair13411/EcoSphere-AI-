import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useShowcaseDemo } from '../../demo/ShowcaseDemoContext';

export const DemoEntryPage: React.FC = () => {
  const { isShowcaseDemo, enterDemo } = useShowcaseDemo();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [attempting, setAttempting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (isShowcaseDemo) {
      navigate('/app', { replace: true });
      return;
    }

    const init = async () => {
      setAttempting(true);
      setError(null);
      const ok = await enterDemo('/');
      if (cancelled) return;
      if (ok) {
        navigate('/app', { replace: true });
      } else {
        setError('Unable to initialize demonstration sandbox. Please check connection and retry.');
        setAttempting(false);
      }
    };

    void init();
    return () => {
      cancelled = true;
    };
  }, [isShowcaseDemo, enterDemo, navigate]);

  const handleRetry = async () => {
    setAttempting(true);
    setError(null);
    const ok = await enterDemo('/');
    if (ok) {
      navigate('/app', { replace: true });
    } else {
      setError('Retry failed. Please verify local server is reachable.');
      setAttempting(false);
    }
  };

  return (
    <div className="min-h-screen bg-stone-50 flex flex-col items-center justify-center px-4 py-12 text-stone-900">
      <div className="max-w-md w-full bg-white border border-stone-200 rounded-lg p-8 shadow-sm text-center">
        <div className="w-12 h-12 mx-auto mb-4 rounded-full bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-800">
          <svg className="w-6 h-6 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
          </svg>
        </div>
        <h1 className="text-xl font-medium tracking-tight mb-2">Preparing Showcase Demo</h1>
        <p className="text-sm text-stone-600 mb-6 leading-relaxed">
          Spinning up an isolated in-memory sandbox pre-seeded with Sample Creek Basin, Ridge Plot, and Urban Drainage environmental storylines.
        </p>

        {error ? (
          <div className="space-y-4">
            <div className="p-3 bg-red-50 border border-red-200 rounded text-xs text-red-800 text-left">
              {error}
            </div>
            <button
              type="button"
              onClick={handleRetry}
              disabled={attempting}
              className="w-full py-2.5 px-4 bg-stone-900 text-white rounded text-sm font-medium hover:bg-stone-800 transition disabled:opacity-50"
            >
              {attempting ? 'Retrying...' : 'Retry Entering Demo'}
            </button>
            <a
              href="/"
              className="block text-xs text-stone-500 hover:text-stone-800 underline underline-offset-4"
            >
              Return to Website
            </a>
          </div>
        ) : (
          <div className="text-xs text-stone-400">
            No registration or external credentials required.
          </div>
        )}
      </div>
    </div>
  );
};
