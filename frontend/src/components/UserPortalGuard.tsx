import { type ReactNode } from 'react';
import { useFeatureFlag } from '../hooks/useFeatureFlags';
import { ComingSoonPage } from '../pages/ComingSoonPage';

interface UserPortalGuardProps {
  children: ReactNode;
}

/**
 * Guard component that checks if the user self-service portal is enabled
 * If disabled, shows the "Coming Soon" page
 * If enabled, renders the actual page content
 * 
 * This master feature flag controls access to:
 * - Dashboard
 * - Products
 * - KYC Verification
 * - Applications
 * - Document Vault
 */
export function UserPortalGuard({ children }: UserPortalGuardProps) {
  const isEnabled = useFeatureFlag('enable_user_portal', false);
  
  if (!isEnabled) {
    return <ComingSoonPage />;
  }
  
  return <>{children}</>;
}
