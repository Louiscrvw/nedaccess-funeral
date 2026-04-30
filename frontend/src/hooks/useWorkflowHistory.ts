/**
 * useWorkflowHistory Hook
 * Fetches and manages workflow event history via React Query so that
 * `queryClient.invalidateQueries({ queryKey: ['workflowHistory', applicationId] })`
 * from any mutation refreshes the data.
 */

import { useQuery } from '@tanstack/react-query';
import { ApplicationsApi } from '../lib/api';
import type { WorkflowEvent } from '../lib/api';

interface UseWorkflowHistoryReturn {
  events: WorkflowEvent[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useWorkflowHistory(applicationId: number | string): UseWorkflowHistoryReturn {
  const enabled = applicationId !== undefined && applicationId !== null && applicationId !== '';

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['workflowHistory', applicationId],
    queryFn: async () => {
      const response = await ApplicationsApi.getWorkflowEvents(applicationId);
      return response.data.events ?? [];
    },
    enabled,
  });

  return {
    events: data ?? [],
    loading: isLoading,
    error: error ? (error as Error).message : null,
    refresh: async () => {
      await refetch();
    },
  };
}
