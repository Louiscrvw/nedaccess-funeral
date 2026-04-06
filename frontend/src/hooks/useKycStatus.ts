import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KycApi } from '../lib/api';
import { useEffect, useMemo } from 'react';
import { useAuthStore } from '../app/auth';

interface KycStatusResponse {
  verified: boolean;
  passedAt?: string;
  validUntil?: string;
  maxAgeDays: number;
  kycStatus?: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED';
  hasIdentity?: boolean;
}

export function useKycStatus() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  // Fetch KYC status with minimal caching to ensure fresh data after verification
  const { data: kycStatusData, isLoading: kycStatusLoading } = useQuery<KycStatusResponse>({
    queryKey: ['kycStatus', user?.id],
    queryFn: async () => {
      const { data } = await KycApi.status(90);
      console.log('[KYC_STATUS] API Response:', data);
      return data;
    },
    enabled: !!user?.id,
    refetchOnWindowFocus: true, // Refetch when window gains focus
    refetchOnMount: true,
    refetchOnReconnect: true,
    staleTime: 0, // Always treat as stale - fetch fresh data
    gcTime: 1 * 60 * 1000, // Keep in cache for 1 minute
  });

  // Clear KYC cache when user logs out
  useEffect(() => {
    if (!user) {
      queryClient.removeQueries({ queryKey: ['kycStatus'] });
    }
  }, [user, queryClient]);

  const isVerified = kycStatusData?.verified === true && kycStatusData?.hasIdentity === true;
  const verificationStatus = isVerified ? 'PASSED' : 'NOT_STARTED';
  
  console.log('[KYC_STATUS] isVerified:', isVerified, 'hasIdentity:', kycStatusData?.hasIdentity, 'kycStatusData:', kycStatusData);

  // Check if KYC is still valid (not expired)
  const isKycValid = useMemo(() => {
    if (!kycStatusData) return false;
    
    // Check if verified
    if (!kycStatusData.verified) return false;
    
    // If no expiry date provided, check passedAt with maxAgeDays
    if (!kycStatusData.validUntil && kycStatusData.passedAt) {
      const passedDate = new Date(kycStatusData.passedAt);
      const maxAgeDays = kycStatusData.maxAgeDays || 90;
      const expiryDate = new Date(passedDate);
      expiryDate.setDate(expiryDate.getDate() + maxAgeDays);
      const now = new Date();
      return expiryDate > now;
    }
    
    // Check if expired using validUntil
    if (kycStatusData.validUntil) {
      const expiryDate = new Date(kycStatusData.validUntil);
      const now = new Date();
      return expiryDate > now;
    }
    
    return false;
  }, [kycStatusData]);

  // Calculate days until expiry
  const daysUntilExpiry = useMemo(() => {
    if (!kycStatusData) return null;
    
    let expiryDate: Date | null = null;
    
    if (kycStatusData.validUntil) {
      expiryDate = new Date(kycStatusData.validUntil);
    } else if (kycStatusData.passedAt) {
      const passedDate = new Date(kycStatusData.passedAt);
      const maxAgeDays = kycStatusData.maxAgeDays || 90;
      expiryDate = new Date(passedDate);
      expiryDate.setDate(expiryDate.getDate() + maxAgeDays);
    }
    
    if (!expiryDate) return null;
    
    const now = new Date();
    const diff = expiryDate.getTime() - now.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  }, [kycStatusData]);

  return {
    kycStatusData,
    kycStatusLoading,
    isVerified,
    verificationStatus,
    isKycValid,
    daysUntilExpiry,
  };
}
