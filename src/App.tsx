/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MotionConfig } from 'motion/react';
import { AuthProvider } from './app/authContext';
import { AppRouter } from './app/AppRouter';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ToastProvider } from './components/ui';
import { ShowcaseDemoProvider } from './demo/ShowcaseDemoContext';

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <ErrorBoundary>
          <ShowcaseDemoProvider>
            <AuthProvider>
              <AppRouter />
            </AuthProvider>
          </ShowcaseDemoProvider>
        </ErrorBoundary>
      </ToastProvider>
    </MotionConfig>
  );
}
