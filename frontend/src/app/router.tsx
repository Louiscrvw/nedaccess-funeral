import { createBrowserRouter, RouterProvider, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { useEffect } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import theme from '../theme';
import { RequireAuth, RequireAdmin, RequireAdminOrOps, RequireAgent, RequireUser, RequireIncomeVerificationAccess, RequireCapability } from './auth';
import { LoadingProvider } from '../contexts/LoadingContext';
import { NotificationProvider } from '../contexts/NotificationContext';
import GlobalLoadingScreen from '../components/GlobalLoadingScreen';
import { NotificationToast } from '../components/NotificationToast';
import { DebugPanel } from '../components/DebugPanel';
import { SessionWarning } from '../components/SessionWarning';
import { LandingPage } from '../pages/LandingPage.tsx';
import RouteError from '../components/RouteError';
import { LoginPage } from '../pages/LoginPage.tsx';
import { RegisterPage } from '../pages/RegisterPage.tsx';
import { VerifyEmailPage } from '../pages/VerifyEmailPage.tsx';
import { DashboardPage } from '../pages/DashboardPage.tsx';
import SubmittedApplicationsPageUser from '../pages/SubmittedApplicationsPage.tsx';
import SubmittedApplicationDetailPage from '../pages/SubmittedApplicationDetailPage.tsx';
import { ProductsPage } from '../pages/ProductsPage.tsx';
import { KycVerifyPage } from '../pages/KycVerifyPage.tsx';
import { VaultPage } from '../pages/VaultPage.tsx';
import { UnifiedApplicationFormPage } from '../pages/UnifiedApplicationFormPage.tsx';
import ProtectedLayout from '../components/ProtectedLayout.tsx';
import SubmittedApplicationsPage from '../pages/admin/SubmittedApplicationsPage.tsx';
import ApplicationReviewPage from '../pages/admin/ApplicationReviewPage.tsx';
import ReportsPage from '../pages/admin/ReportsPage.tsx';
import NotificationsPage from '../pages/admin/NotificationsPage.tsx';
import UsersPage from '../pages/admin/UsersPage.tsx';
import AwsCredentialsPage from '../pages/admin/AwsCredentialsPage.tsx';
import EmailCredentialsPage from '../pages/admin/EmailCredentialsPage.tsx';
import NotificationsConfigPage from '../pages/admin/NotificationsConfigPage.tsx';
import EmailTestingPage from '../pages/admin/EmailTestingPage.tsx';
import AwsConfigPage from '../pages/admin/AwsConfigPage.tsx';
import SystemSettingsPage from '../pages/admin/SystemSettingsPage.tsx';
import ApiKeysPage from '../pages/admin/ApiKeysPage.tsx';
import ApiKeyDetailsPage from '../pages/admin/ApiKeyDetailsPage.tsx';
import { ProductConfigurationPage } from '../pages/admin/ProductConfigurationPage.tsx';
import { OcrReviewsPage } from '../pages/admin/OcrReviewsPage.tsx';
import { OcrReviewDetailPage } from '../pages/admin/OcrReviewDetailPage.tsx';
import SftpExportsPage from '../pages/admin/SftpExportsPage.tsx';
import SftpExportDetailsPage from '../pages/admin/SftpExportDetailsPage.tsx';
import SftpConfigurationsPage from '../pages/admin/SftpConfigurationsPage.tsx';
import AgentProfileFieldsPage from '../pages/admin/AgentProfileFieldsPage.tsx';
import DropdownValuesPage from '../pages/admin/DropdownValuesPage.tsx';
import IncomeVerificationsPage from '../pages/admin/IncomeVerificationsPage.tsx';
import KycReviewsPage from '../pages/admin/KycReviewsPage.tsx';
import ApiIntegrationsPage from '../pages/admin/ApiIntegrationsPage.tsx';
import CreditCheckApiTestPage from '../pages/admin/CreditCheckApiTestPage.tsx';
import AgentGroupsPage from '../pages/admin/AgentGroupsPage.tsx';
import AdminClientsPage from '../pages/admin/AdminClientsPage.tsx';
import AdminClientDetailPage from '../pages/admin/AdminClientDetailPage.tsx';
import AdminUserDetailPage from '../pages/admin/AdminUserDetailPage.tsx';
import { AgentDashboardPage } from '../pages/AgentDashboardPage.tsx';
import { AgentClientDetailPage } from '../pages/AgentClientDetailPage.tsx';
import { AgentRedirect } from '../components/AgentRedirect.tsx';
import AgentApplicationDetailPage from '../pages/AgentApplicationDetailPage.tsx';
import AgentKycWizardPage from '../pages/AgentKycWizardPage.tsx';
import AgentClientKycDetailPage from '../pages/AgentClientKycDetailPage.tsx';
import { AgentProfilePage } from '../pages/AgentProfilePage.tsx';
import ProfileSettingsPage from '../pages/ProfileSettingsPage.tsx';
import VerifyEmailChangePage from '../pages/VerifyEmailChangePage.tsx';
import ChangePasswordPage from '../pages/ChangePasswordPage.tsx';
import { ForgotPasswordPage } from '../pages/ForgotPasswordPage.tsx';
import { ResetPasswordPage } from '../pages/ResetPasswordPage.tsx';
import AdminDashboardPage from '../pages/admin/DashboardPage.tsx';
import { ComingSoonPage } from '../pages/ComingSoonPage.tsx';
import { MaintenancePage } from '../pages/MaintenancePage.tsx';
import { PrivacyPolicyPage } from '../pages/PrivacyPolicyPage.tsx';
import { CookiePolicyPage } from '../pages/CookiePolicyPage.tsx';
import { CertificateVerificationPage } from '../pages/CertificateVerificationPage.tsx';
import { CookieConsentBanner } from '../components/CookieConsentBanner.tsx';
import { CookieConsentProvider } from '../contexts/CookieConsentContext';
import { EnvironmentBanner } from '../components/EnvironmentBanner.tsx';
import { UserPortalGuard } from '../components/UserPortalGuard.tsx';
import DataExportPage from '../pages/DataExportPage.tsx';
import AccountDeletionPage from '../pages/AccountDeletionPage.tsx';
import DeletedUsersPage from '../pages/admin/DeletedUsersPage.tsx';
import RestoreAccountPage from '../pages/RestoreAccountPage.tsx';
import { SsoHandoffPage } from '../pages/SsoHandoffPage.tsx';
import logger from '../lib/logger';
import MobileKycPage from '../pages/MobileKycPage';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30 * 1000,
      gcTime: 10 * 60 * 1000,
    },
  },
});

function Providers({ children }: PropsWithChildren) {
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <EnvironmentBanner />
      <CookieConsentProvider>
        <QueryClientProvider client={queryClient}>
          <NotificationProvider>
            <LoadingProvider>
              <GlobalLoadingScreen />
              <NotificationToast />
              <DebugPanel />
              <SessionWarning />
              <CookieConsentBanner />
              {children}
            </LoadingProvider>
          </NotificationProvider>
        </QueryClientProvider>
      </CookieConsentProvider>
    </ThemeProvider>
  );
}

function RouteLogger() {
  const location = useLocation();
  
  useEffect(() => {
    logger.navigation('Route changed', { 
      pathname: location.pathname, 
      search: location.search,
      hash: location.hash 
    });
  }, [location]);

  return null;
}

const router = createBrowserRouter([
  { path: '/', element: <><RouteLogger /><LandingPage /></> },
  { path: '/login', element: <><RouteLogger /><LoginPage /></> },
  { path: '/register', element: <><RouteLogger /><RegisterPage /></> },
  { path: '/verify-email', element: <><RouteLogger /><VerifyEmailPage /></> },
  { path: '/verify-email-change', element: <><RouteLogger /><VerifyEmailChangePage /></> },
  { path: '/forgot-password', element: <><RouteLogger /><ForgotPasswordPage /></> },
  { path: '/reset-password', element: <><RouteLogger /><ResetPasswordPage /></> },
  { path: '/restore-account', element: <><RouteLogger /><RestoreAccountPage /></> },
  { path: '/change-password', element: <RequireAuth><RouteLogger /><ChangePasswordPage /></RequireAuth> },
  { path: '/maintenance', element: <><RouteLogger /><MaintenancePage /></> },
  { path: '/privacy', element: <><RouteLogger /><PrivacyPolicyPage /></> },
  { path: '/cookie-policy', element: <><RouteLogger /><CookiePolicyPage /></> },
  { path: '/cert/:certificateId', element: <><RouteLogger /><CertificateVerificationPage /></> },
  { path: '/mobile-kyc', element: <><RouteLogger /><MobileKycPage /></> },
  { path: '/auth/sso', element: <><RouteLogger /><SsoHandoffPage /></> },
  { path: '/dashboard', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><AgentRedirect /><UserPortalGuard><DashboardPage /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/products', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><UserPortalGuard><ProductsPage /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/kyc-verify', element: <RequireAuth><RequireUser><ProtectedLayout hideFooter><RouteLogger /><UserPortalGuard><KycVerifyPage /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth>, errorElement: <RouteError /> },
  { path: '/vault', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><UserPortalGuard><VaultPage /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/applications/submitted', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><UserPortalGuard><SubmittedApplicationsPageUser /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/applications/:id/form', element: <RequireAuth><RequireUser><ProtectedLayout hideFooter><RouteLogger /><UserPortalGuard><UnifiedApplicationFormPage /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/applications/:applicationId/submitted', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><UserPortalGuard><SubmittedApplicationDetailPage /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/applications/:applicationId/:status', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><UserPortalGuard><SubmittedApplicationDetailPage /></UserPortalGuard></ProtectedLayout></RequireUser></RequireAuth> },
  // Profile settings are available to every authenticated user (admin, ops,
  // agent, regular user) - they all manage their own account here.
  { path: '/profile', element: <RequireAuth><ProtectedLayout><RouteLogger /><ProfileSettingsPage /></ProtectedLayout></RequireAuth> },
  { path: '/complete-profile', element: <RequireAuth><ProtectedLayout><RouteLogger /><ProfileSettingsPage /></ProtectedLayout></RequireAuth> },
  { path: '/data-export', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><DataExportPage /></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/data-export/:exportId', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><DataExportPage /></ProtectedLayout></RequireUser></RequireAuth> },
  { path: '/account-deletion', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><AccountDeletionPage /></ProtectedLayout></RequireUser></RequireAuth> },
  // Agent routes
  { path: '/agent', element: <RequireAuth><RequireAgent><ProtectedLayout><RouteLogger /><AgentDashboardPage /></ProtectedLayout></RequireAgent></RequireAuth> },
  { path: '/agent/clients/:clientId', element: <RequireAuth><RequireAgent><ProtectedLayout><RouteLogger /><AgentClientDetailPage /></ProtectedLayout></RequireAgent></RequireAuth> },
  { path: '/agent/clients/:clientId/kyc', element: <RequireAuth><RequireAgent><ProtectedLayout><RouteLogger /><AgentClientKycDetailPage /></ProtectedLayout></RequireAgent></RequireAuth> },
  { path: '/agent/applications/new', element: <RequireAuth><RequireAgent><ProtectedLayout hideFooter><RouteLogger /><UnifiedApplicationFormPage /></ProtectedLayout></RequireAgent></RequireAuth> },
  { path: '/agent/kyc-wizard', element: <RequireAuth><RequireAgent><ProtectedLayout hideFooter><RouteLogger /><AgentKycWizardPage /></ProtectedLayout></RequireAgent></RequireAuth> },
  { path: '/agent/applications/:id/edit', element: <RequireAuth><RequireAgent><ProtectedLayout hideFooter><RouteLogger /><UnifiedApplicationFormPage /></ProtectedLayout></RequireAgent></RequireAuth> },
  { path: '/agent/applications/:id', element: <RequireAuth><RequireAgent><ProtectedLayout><RouteLogger /><AgentApplicationDetailPage /></ProtectedLayout></RequireAgent></RequireAuth> },
  { path: '/agent/profile', element: <RequireAuth><RequireAgent><ProtectedLayout><RouteLogger /><AgentProfilePage /></ProtectedLayout></RequireAgent></RequireAuth> },
  // Admin dashboard (accessible by admin and ops)
  { path: '/admin/dashboard', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><AdminDashboardPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  // Admin routes
  { path: '/admin', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><SubmittedApplicationsPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/applications/submitted', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><SubmittedApplicationsPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/applications/:applicationId/review', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><ApplicationReviewPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/applications/:applicationId', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><ApplicationReviewPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/reports', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><ReportsPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/product-configuration', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><ProductConfigurationPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/users', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><UsersPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/deleted-users', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><DeletedUsersPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/agent-profile-fields', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><AgentProfileFieldsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/dropdown-values', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><DropdownValuesPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/notifications', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><NotificationsPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/aws-credentials', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><AwsCredentialsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/email-credentials', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><EmailCredentialsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/notifications-config', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><NotificationsConfigPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/email-testing', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><EmailTestingPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/aws-config', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><AwsConfigPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/system-settings', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><SystemSettingsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/api-keys', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><ApiKeysPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/api-keys/:id', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><ApiKeyDetailsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/ocr-reviews', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><OcrReviewsPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/ocr-reviews/:applicationId', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><OcrReviewDetailPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/sftp-exports', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><SftpExportsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/sftp-exports/:id', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><SftpExportDetailsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/sftp-configurations', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><SftpConfigurationsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/income-verifications', element: <RequireAuth><RequireAdminOrOps><RequireIncomeVerificationAccess><ProtectedLayout><RouteLogger /><IncomeVerificationsPage /></ProtectedLayout></RequireIncomeVerificationAccess></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/kyc-reviews', element: <RequireAuth><RequireAdminOrOps><ProtectedLayout><RouteLogger /><KycReviewsPage /></ProtectedLayout></RequireAdminOrOps></RequireAuth> },
  { path: '/admin/api-integrations', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><ApiIntegrationsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/credit-check-testing', element: <RequireAuth><RequireAdmin><RequireCapability capability="system_settings"><ProtectedLayout><RouteLogger /><CreditCheckApiTestPage /></ProtectedLayout></RequireCapability></RequireAdmin></RequireAuth> },
  { path: '/admin/groups', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><AgentGroupsPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/users/:userId', element: <RequireAuth><RequireAdmin><ProtectedLayout><RouteLogger /><AdminUserDetailPage /></ProtectedLayout></RequireAdmin></RequireAuth> },
  { path: '/admin/clients', element: <RequireAuth><RequireAdmin><RequireCapability capability="client_maintenance"><ProtectedLayout><RouteLogger /><AdminClientsPage /></ProtectedLayout></RequireCapability></RequireAdmin></RequireAuth> },
  { path: '/admin/clients/:userId', element: <RequireAuth><RequireAdmin><RequireCapability capability="client_maintenance"><ProtectedLayout><RouteLogger /><AdminClientDetailPage /></ProtectedLayout></RequireCapability></RequireAdmin></RequireAuth> },
]);

export function AppRouter() {
  return (
    <Providers>
      <RouterProvider router={router} />
    </Providers>
  );
}


