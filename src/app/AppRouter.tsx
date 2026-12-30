import React, { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { sanitizeReturnTo } from './auth/authLogic';
import { useAuth } from './authContext';
import { evaluateRouteAccess, findRouteMeta, resolveDocumentTitle } from './guards';
import { ROUTE_CATALOG, type RouteMeta } from './routeCatalog';
import type { Role } from './roles';
import { useShowcaseDemo } from '../demo/ShowcaseDemoContext';
import { DemoEntryPage } from '../features/demo/DemoEntryPage';
import { AppShell, FeatureSwitcher, PublicShell } from '../components/layout';
import { ComponentPreviewPage } from '../features/preview/ComponentPreviewPage';
import { RealGeographicMapWorkspace } from '../features/spatial/RealGeographicMapWorkspace';
import { PublicPlaceholderPage } from '../features/placeholders/PublicPlaceholderPage';
import {
  AboutPage,
  AccessibilityStatementPage,
  CommunityGuidelinesPage,
  CommunityPage,
  ContactPage,
  HomePage,
  HowItWorksPage,
  ImpactPage,
  PrivacyPolicyPage,
  TermsOfUsePage,
} from '../features/public';
import {
  ResearchArticleDetailPage,
  ResearchDatasetDetailPage,
  ResearchHubPage,
  ResearchProjectDetailPage,
  ResearcherProfileDetailPage,
  MyResearchPage,
} from '../features/research';
import {
  ForgotPasswordPage,
  ResetPasswordPage,
  SignInPage,
  SignUpPage,
  VerifyEmailPage,
} from '../features/auth';
import { OnboardingPage } from '../features/onboarding';
import {
  AccessibilitySettingsPage,
  AccountSettingsPage,
  NotificationSettingsPage,
  PreferencesSettingsPage,
  PrivacySettingsPage,
  ProfilePage,
  SecuritySettingsPage,
} from '../features/account';
import { DashboardPage } from '../features/dashboard';
import {
  NotificationsPage,
  ReportComposerPage,
  ReportDetailPage,
  ReportExplorerPage,
  ReviewerQueuePage,
  ReviewerReportDetailPage,
} from '../features/reports';
import {
  VerificationQueuePage,
  VerificationReviewDetailPage,
  VerificationDisputesPage,
} from '../features/verification';
import {
  DeviceDetailPage,
  DeviceRegisterPage,
  MonitoringStreamsPage,
  SensorsRegistryPage,
  StationDetailPage,
} from '../features/monitoring';
import {
  AdminAuditPage,
  AdminContentModerationPage,
  AdminStationsPage,
  AdminUsersPage,
} from '../features/admin';
import { AnomalyIntelligencePage } from '../features/intelligence/AnomalyIntelligencePage';
import { RiskAnalysisDetailPage, RiskAnalyzerPage } from '../features/intelligence/RiskAnalyzerPage';
import { ForecastsPage } from '../features/intelligence/ForecastsPage';
import { SatelliteIntelligencePage } from '../features/satellite/SatelliteIntelligencePage';
import { HydrologyIntelligencePage } from '../features/hydrology/HydrologyIntelligencePage';
import { ScienceMeasurementsPage } from '../features/science/ScienceMeasurementsPage';
import { DigitalTwinPage } from '../features/digitalTwin/DigitalTwinPage';
import { BaciEvaluationPage } from '../features/impact/BaciEvaluationPage';
import { ImpactRecordDetailPage, ImpactTrackerPage } from '../features/impact/ImpactTrackerPage';
import { ComparisonEnginePage } from '../features/comparison/ComparisonEnginePage';
import { EvidenceLedgerPage } from '../features/ledger/EvidenceLedgerPage';
import { SoilHealthPage } from '../features/soil/SoilHealthPage';
import { SoilSiteDetailPage } from '../features/soil/SoilSiteDetailPage';
import { TreesRegistryPage, TreeRegisterPage, TreeDetailPage } from '../features/trees';
import { RecommendationEnginePage, RecommendationDetailPage } from '../features/recommendations';
import { WasteAssistantPage } from '../features/waste';
import {
  InterventionsListPage,
  InterventionWizardPage,
  InterventionDetailPage,
} from '../features/interventions';
import { CollaborationPortalPage } from '../features/collaboration';
import { BlueprintPortalPage } from '../features/blueprints';
import { AppPlaceholderPage } from '../features/placeholders/AppPlaceholderPage';
import {
  AccessDeniedPage,
  ErrorPage,
  MaintenancePage,
  NotFoundPage,
  OfflinePage,
  SessionExpiredPage,
} from '../features/placeholders/SystemPages';

/**
 * Updates document.title and focuses the page <h1> on every route change (§17).
 */
const RouteAccessibilityManager: React.FC = () => {
  const location = useLocation();
  const {
    manualSignOutRedirect,
    clearManualSignOutRedirect,
    manualSignInRedirect,
    clearManualSignInRedirect,
  } = useAuth();

  useEffect(() => {
    if (manualSignOutRedirect && !location.pathname.startsWith('/app')) {
      clearManualSignOutRedirect();
    }
    if (manualSignInRedirect && location.pathname.startsWith('/app')) {
      clearManualSignInRedirect();
    }
  }, [
    location.pathname,
    manualSignOutRedirect,
    clearManualSignOutRedirect,
    manualSignInRedirect,
    clearManualSignInRedirect,
  ]);

  useEffect(() => {
    const nextTitle = resolveDocumentTitle(location.pathname);
    document.title = nextTitle;

    const matchedRoute = findRouteMeta(location.pathname);
    const description =
      matchedRoute?.purpose ||
      'Monitor water, air, soil, and canopy data with verified evidence, spatial maps, predictive modeling, and community action on EcoSphere AI.';
    const canonicalUrl = `${window.location.origin}${location.pathname}`;

    const setMeta = (selector: string, attr: string, value: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (el) el.setAttribute(attr, value);
    };
    setMeta('link[rel="canonical"]', 'href', canonicalUrl);
    setMeta('meta[name="description"]', 'content', description);
    setMeta('meta[property="og:title"]', 'content', nextTitle);
    setMeta('meta[property="og:description"]', 'content', description);
    setMeta('meta[property="og:url"]', 'content', canonicalUrl);
    setMeta('meta[name="twitter:title"]', 'content', nextTitle);
    setMeta('meta[name="twitter:description"]', 'content', description);

    if (!location.hash) {
      window.scrollTo({ top: 0, left: 0 });
    }

    const raf = requestAnimationFrame(() => {
      const heading = document.querySelector<HTMLElement>('main h1, h1');
      if (heading) {
        if (!heading.hasAttribute('tabindex')) {
          heading.setAttribute('tabindex', '-1');
        }
        heading.focus({ preventScroll: true });
      }
    });

    return () => cancelAnimationFrame(raf);
  }, [location.pathname, location.hash]);

  return null;
};

const GuardedRouteElement: React.FC<{
  routeMeta: RouteMeta;
  children: React.ReactNode;
}> = ({ routeMeta, children }) => {
  const { isAuthenticated, roles, manualSignOutRedirect, manualSignInRedirect } = useAuth();
  const demo = useShowcaseDemo();
  const location = useLocation();
  const currentPathWithQuery = `${location.pathname}${location.search}`;

  if (demo.isInitializing && routeMeta.shell !== 'public') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--color-bg-canvas)] text-sm text-[var(--color-text-muted)]">
        Restoring workspace session...
      </div>
    );
  }

  const effectiveAuth = isAuthenticated || demo.isShowcaseDemo;
  const effectiveRoles = (demo.isShowcaseDemo ? ['member', 'researcher', 'reviewer', 'admin'] : roles) as Role[];
  const decision = evaluateRouteAccess(routeMeta, effectiveAuth, effectiveRoles, currentPathWithQuery);

  if (decision.status === 'redirect-app') {
    const returnToParam = sanitizeReturnTo(
      new URLSearchParams(location.search).get('returnTo'),
      decision.to,
    );
    return <Navigate to={manualSignInRedirect ?? returnToParam} replace />;
  }
  if (decision.status === 'redirect-signin') {
    return <Navigate to={manualSignOutRedirect ?? decision.to} replace />;
  }
  if (decision.status === 'redirect-denied') {
    return (
      <Navigate
        to={decision.to}
        replace
        state={{
          requiredRoles: decision.requiredRoles,
          attemptedPath: decision.attemptedPath,
        }}
      />
    );
  }

  return <>{children}</>;
};

function renderRouteComponent(routeMeta: RouteMeta): React.ReactNode {
  switch (routeMeta.id) {
    case 'pub-demo-entry':
      return <DemoEntryPage />;
    case 'pub-explore':
      return (
        <PublicShell hideFooter fullBleed>
          <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 md:px-10 lg:px-14 py-8">
            <RealGeographicMapWorkspace />
          </div>
        </PublicShell>
      );
    case 'app-map':
      return (
        <AppShell routeMeta={routeMeta}>
          <div className="max-w-[1600px] mx-auto px-4 md:px-6 xl:px-8 py-6">
            <RealGeographicMapWorkspace />
          </div>
        </AppShell>
      );
    case 'pub-home':
      return <HomePage />;
    case 'pub-about':
      return <AboutPage />;
    case 'pub-how-it-works':
      return <HowItWorksPage />;
    case 'pub-impact':
      return <ImpactPage />;
    case 'pub-research':
      return <ResearchHubPage />;
    case 'pub-research-article':
      return <ResearchArticleDetailPage />;
    case 'pub-research-dataset':
      return <ResearchDatasetDetailPage />;
    case 'pub-research-project':
      return <ResearchProjectDetailPage />;
    case 'pub-research-researcher':
      return <ResearcherProfileDetailPage />;
    case 'pub-community':
      return <CommunityPage />;
    case 'pub-community-guidelines':
      return <CommunityGuidelinesPage />;
    case 'pub-contact':
      return <ContactPage />;
    case 'pub-privacy':
      return <PrivacyPolicyPage />;
    case 'pub-terms':
      return <TermsOfUsePage />;
    case 'pub-accessibility':
      return <AccessibilityStatementPage />;
    case 'pub-design-system':
      return <ComponentPreviewPage />;
    case 'auth-sign-in':
      return <SignInPage />;
    case 'auth-sign-up':
      return <SignUpPage />;
    case 'auth-verify-email':
      return <VerifyEmailPage />;
    case 'auth-forgot-password':
      return <ForgotPasswordPage />;
    case 'auth-reset-password':
      return <ResetPasswordPage />;
    case 'app-dashboard':
      return <DashboardPage routeMeta={routeMeta} />;
    case 'app-onboarding':
      return <OnboardingPage routeMeta={routeMeta} />;
    case 'app-profile':
      return <ProfilePage routeMeta={routeMeta} />;
    case 'app-settings-account':
      return <AccountSettingsPage routeMeta={routeMeta} />;
    case 'app-settings-data':
      return <PreferencesSettingsPage routeMeta={routeMeta} />;
    case 'app-settings-notifications':
      return <NotificationSettingsPage routeMeta={routeMeta} />;
    case 'app-settings-privacy':
      return <PrivacySettingsPage routeMeta={routeMeta} />;
    case 'app-settings-security':
      return <SecuritySettingsPage routeMeta={routeMeta} />;
    case 'app-settings-accessibility':
      return <AccessibilitySettingsPage routeMeta={routeMeta} />;
    case 'app-reports':
      return <ReportExplorerPage routeMeta={routeMeta} mode="explorer" />;
    case 'app-reports-new':
      return <ReportComposerPage routeMeta={routeMeta} />;
    case 'app-reports-drafts':
      return <ReportExplorerPage routeMeta={routeMeta} mode="drafts" />;
    case 'app-reports-review':
      return <ReviewerQueuePage routeMeta={routeMeta} />;
    case 'app-reports-review-detail':
      return <ReviewerReportDetailPage routeMeta={routeMeta} />;
    case 'app-reports-edit':
      return <ReportComposerPage routeMeta={routeMeta} />;
    case 'app-reports-detail':
      return <ReportDetailPage routeMeta={routeMeta} />;
    case 'app-notifications':
      return <NotificationsPage routeMeta={routeMeta} />;
    case 'app-verification':
    case 'app-verification-queue':
      return <VerificationQueuePage />;
    case 'app-verification-detail':
      return <VerificationReviewDetailPage />;
    case 'app-verification-disputes':
      return <VerificationDisputesPage />;
    case 'app-water':
      return <MonitoringStreamsPage routeMeta={routeMeta} domain="water" />;
    case 'app-water-station':
      return <StationDetailPage routeMeta={routeMeta} domain="water" />;
    case 'app-air':
      return <MonitoringStreamsPage routeMeta={routeMeta} domain="air" />;
    case 'app-air-station':
      return <StationDetailPage routeMeta={routeMeta} domain="air" />;
    case 'app-soil':
      return <SoilHealthPage routeMeta={routeMeta} />;
    case 'app-soil-site':
      return <SoilSiteDetailPage routeMeta={routeMeta} />;
    case 'app-sensors':
      return <SensorsRegistryPage routeMeta={routeMeta} />;
    case 'app-sensors-new':
      return <DeviceRegisterPage routeMeta={routeMeta} />;
    case 'app-sensors-detail':
      return <DeviceDetailPage routeMeta={routeMeta} />;
    case 'app-admin-users':
      return <AdminUsersPage routeMeta={routeMeta} />;
    case 'app-admin-stations':
      return <AdminStationsPage routeMeta={routeMeta} />;
    case 'app-admin-content':
      return <AdminContentModerationPage routeMeta={routeMeta} />;
    case 'app-admin-audit':
      return <AdminAuditPage routeMeta={routeMeta} />;
    case 'app-risk':
      return <RiskAnalyzerPage routeMeta={routeMeta} />;
    case 'app-risk-detail':
      return <RiskAnalysisDetailPage routeMeta={routeMeta} />;
    case 'app-forecasts':
      return <ForecastsPage routeMeta={routeMeta} />;
    case 'app-anomalies':
      return <AnomalyIntelligencePage routeMeta={routeMeta} />;
    case 'app-satellite':
      return <SatelliteIntelligencePage routeMeta={routeMeta} />;
    case 'app-hydrology':
      return <HydrologyIntelligencePage routeMeta={routeMeta} />;
    case 'app-science-measurements':
      return <ScienceMeasurementsPage routeMeta={routeMeta} />;
    case 'app-digital-twin':
      return <DigitalTwinPage routeMeta={routeMeta} />;
    case 'app-impact':
      return <ImpactTrackerPage routeMeta={routeMeta} />;
    case 'app-impact-detail':
      return <ImpactRecordDetailPage routeMeta={routeMeta} />;
    case 'app-impact-baci':
      return <BaciEvaluationPage routeMeta={routeMeta} />;
    case 'app-impact-comparison':
      return <ComparisonEnginePage routeMeta={routeMeta} />;
    case 'app-evidence-ledger':
      return <EvidenceLedgerPage routeMeta={routeMeta} />;
    case 'app-trees':
      return <TreesRegistryPage routeMeta={routeMeta} />;
    case 'app-trees-new':
      return <TreeRegisterPage routeMeta={routeMeta} />;
    case 'app-trees-detail':
      return <TreeDetailPage routeMeta={routeMeta} />;
    case 'app-recommendations':
      return <RecommendationEnginePage routeMeta={routeMeta} />;
    case 'app-recommendations-detail':
      return <RecommendationDetailPage routeMeta={routeMeta} />;
    case 'app-waste':
      return (
        <AppShell routeMeta={routeMeta}>
          <WasteAssistantPage />
        </AppShell>
      );
    case 'app-research':
      return (
        <AppShell routeMeta={routeMeta}>
          <MyResearchPage />
        </AppShell>
      );
    case 'app-interventions':
      return <InterventionsListPage routeMeta={routeMeta} />;
    case 'app-interventions-new':
      return <InterventionWizardPage routeMeta={routeMeta} />;
    case 'app-interventions-detail':
      return <InterventionDetailPage routeMeta={routeMeta} />;
    case 'app-collaboration':
      return <CollaborationPortalPage routeMeta={routeMeta} />;
    case 'app-blueprints':
      return <BlueprintPortalPage routeMeta={routeMeta} />;
    default:
      break;
  }
  if (routeMeta.shell === 'public') {
    return <PublicPlaceholderPage routeMeta={routeMeta} />;
  }
  if (routeMeta.shell === 'app') {
    return <AppPlaceholderPage routeMeta={routeMeta} />;
  }
  switch (routeMeta.id) {
    case 'sys-access-denied':
      return <AccessDeniedPage />;
    case 'sys-session-expired':
      return <SessionExpiredPage />;
    case 'sys-error':
      return <ErrorPage />;
    case 'sys-offline':
      return <OfflinePage />;
    case 'sys-maintenance':
      return <MaintenancePage />;
    default:
      return <NotFoundPage />;
  }
}

export const AppRouter: React.FC = () => {
  return (
    <BrowserRouter>
      <RouteAccessibilityManager />
      <Routes>
        {ROUTE_CATALOG.map((routeMeta) => (
          <Route
            key={routeMeta.id}
            path={routeMeta.path}
            element={
              <GuardedRouteElement routeMeta={routeMeta}>
                {renderRouteComponent(routeMeta)}
              </GuardedRouteElement>
            }
          />
        ))}

        {/* Convenience redirects for onboarding, settings & admin prefixes */}
        <Route path="/onboarding" element={<Navigate to="/app/onboarding" replace />} />
        <Route path="/app/settings" element={<Navigate to="/app/settings/account" replace />} />
        <Route path="/app/admin" element={<Navigate to="/app/admin/users" replace />} />

        {/* Catch-all 404 (§7.5) */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <FeatureSwitcher />
    </BrowserRouter>
  );
};
