/**
 * useOrchestration Hook
 * 
 * React hook for calling orchestration actions in API-driven forms
 */

import { useState, useCallback, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { OrchestrationApi, MetadataApi } from '../lib/api';

export interface OrchestrationHookOptions {
  applicationId: number | undefined;
  orchestratorKey: string;
  /**
   * If true, automatically load metadata on mount
   */
  loadMetadata?: boolean;
}

export interface OrchestrationHookReturn {
  /**
   * Current API metadata state
   */
  metadata: Record<string, any>;
  
  /**
   * Execute an orchestration action
   * @param action - Action name (e.g., 'loadAccounts', 'generateQuote')
   * @param params - Action-specific parameters
   * @returns Promise with action response data
   */
  executeAction: (action: string, params?: Record<string, any>) => Promise<any>;
  
  /**
   * Reload metadata from server
   */
  reloadMetadata: () => Promise<void>;
  
  /**
   * Update metadata locally (without API call)
   */
  updateMetadataLocal: (updates: Record<string, any>) => void;
  
  /**
   * Whether an action is currently executing
   */
  isExecuting: boolean;
  
  /**
   * Last error from action execution
   */
  error: Error | null;
  
  /**
   * Metadata loading state
   */
  isLoadingMetadata: boolean;
}

/**
 * Hook for orchestration-driven forms
 * 
 * @example
 * ```tsx
 * const { metadata, executeAction, isExecuting } = useOrchestration({
 *   applicationId,
 *   orchestratorKey: 'nedbank_funeral',
 *   loadMetadata: true,
 * });
 * 
 * // Execute an action
 * const handleLoadAccounts = async () => {
 *   const result = await executeAction('loadAccounts');
 *   console.log('Accounts:', result.data.accounts);
 * };
 * ```
 */
export function useOrchestration(options: OrchestrationHookOptions): OrchestrationHookReturn {
  const { applicationId, orchestratorKey, loadMetadata = false } = options;
  
  const [metadata, setMetadata] = useState<Record<string, any>>({});
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  // Query to load metadata from server
  const metadataQuery = useQuery({
    queryKey: ['orchestration-metadata', applicationId],
    queryFn: async () => {
      if (!applicationId) return {};
      const response = await MetadataApi.get(applicationId);
      return response.data?.metadata || {};
    },
    enabled: loadMetadata && !!applicationId,
    staleTime: 10000, // 10 seconds
  });

  // Sync metadata from query result
  useEffect(() => {
    if (metadataQuery.data) {
      setMetadata(metadataQuery.data);
    }
  }, [metadataQuery.data]);

  /**
   * Execute an orchestration action
   */
  const executeAction = useCallback(
    async (action: string, params?: Record<string, any>): Promise<any> => {
      if (!applicationId) {
        throw new Error('Application ID is required to execute orchestration actions');
      }

      setIsExecuting(true);
      setError(null);

      try {
        const response = await OrchestrationApi.execute(
          orchestratorKey,
          action,
          applicationId,
          params
        );

        // If response includes metadata updates, merge them
        if (response.data?.metadata) {
          setMetadata((prev) => ({
            ...prev,
            ...response.data.metadata,
          }));
        }

        return response.data;
      } catch (err: any) {
        const error = new Error(
          err.response?.data?.message || err.message || 'Orchestration action failed'
        );
        setError(error);
        throw error;
      } finally {
        setIsExecuting(false);
      }
    },
    [applicationId, orchestratorKey]
  );

  /**
   * Reload metadata from server
   */
  const reloadMetadata = useCallback(async () => {
    if (!applicationId) return;
    
    try {
      const response = await MetadataApi.get(applicationId);
      setMetadata(response.data?.metadata || {});
    } catch (err: any) {
      console.error('Failed to reload metadata:', err);
    }
  }, [applicationId]);

  /**
   * Update metadata locally (optimistic update)
   */
  const updateMetadataLocal = useCallback((updates: Record<string, any>) => {
    setMetadata((prev) => ({
      ...prev,
      ...updates,
    }));
  }, []);

  return {
    metadata,
    executeAction,
    reloadMetadata,
    updateMetadataLocal,
    isExecuting,
    error,
    isLoadingMetadata: metadataQuery.isLoading,
  };
}

