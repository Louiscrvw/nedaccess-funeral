/**
 * useWorkflowHistory Hook
 * Fetches and manages workflow event history
 */

import { useState, useEffect, useCallback } from 'react';
import { ApplicationsApi } from '../lib/api';
import type { WorkflowEvent } from '../lib/api';
import logger from '../lib/logger';

interface UseWorkflowHistoryReturn {
  events: WorkflowEvent[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useWorkflowHistory(applicationId: number | string): UseWorkflowHistoryReturn {
  const [events, setEvents] = useState<WorkflowEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchHistory = useCallback(async () => {
    try {
      logger.info('WORKFLOW', 'Fetching workflow history', { applicationId });
      
      const response = await ApplicationsApi.getWorkflowEvents(applicationId);
      const data = response.data;

      setEvents(data.events || []);
      setError(null);
      
      logger.info('WORKFLOW', 'Workflow history fetched successfully', {
        applicationId,
        eventCount: data.events?.length || 0
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch history';
      setError(errorMessage);
      logger.error('WORKFLOW', 'Failed to fetch workflow history', { applicationId, error: err });
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  useEffect(() => {
    fetchHistory();
  }, [fetchHistory]);

  return {
    events,
    loading,
    error,
    refresh: fetchHistory
  };
}

