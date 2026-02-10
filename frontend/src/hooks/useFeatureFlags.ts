import { useQuery } from '@tanstack/react-query';
import { FeatureFlagsApi } from '../lib/api';

/**
 * Hook to fetch all feature flags
 * Caches results for 5 minutes to reduce API calls
 */
export function useFeatureFlags() {
  return useQuery({
    queryKey: ['featureFlags'],
    queryFn: async () => {
      const response = await FeatureFlagsApi.getFlags();
      return response.data;
    },
    staleTime: 5 * 60 * 1000, // Cache for 5 minutes
    gcTime: 10 * 60 * 1000, // Keep in cache for 10 minutes
  });
}

/**
 * Hook to check if a specific feature flag is enabled
 * @param key - Feature flag key to check
 * @param defaultValue - Default value if flag not found or loading (default: false)
 * @returns Boolean indicating if feature is enabled
 */
export function useFeatureFlag(key: string, defaultValue: boolean = false): boolean {
  const { data, isLoading } = useFeatureFlags();
  
  if (isLoading) {
    return defaultValue;
  }
  
  return data?.flags?.[key] ?? defaultValue;
}
