/**
 * useWorkflow Hook
 * Manages workflow state and provides transition functionality
 */

import { useState, useEffect, useCallback } from 'react';
import { ApplicationsApi } from '../lib/api';
import type { WorkflowActionsResponse } from '../lib/api';
import logger from '../lib/logger';

interface WorkflowState {
  key: string;
  label: string;
  canEdit: boolean;
  isTerminal: boolean;
}

interface WorkflowAction {
  action?: string;
  to: string;
  label?: string;
}

interface UseWorkflowOptions {
  applicationId: number | string;
  autoRefresh?: boolean;
  refreshInterval?: number;
}

interface UseWorkflowReturn {
  state: WorkflowState | null;
  actions: WorkflowAction[];
  loading: boolean;
  error: string | null;
  transition: (request: { action?: string; to?: string; payload?: any }) => Promise<void>;
  refresh: () => Promise<void>;
}

export function useWorkflow({
  applicationId,
  autoRefresh = false,
  refreshInterval = 5000
}: UseWorkflowOptions): UseWorkflowReturn {
  const [state, setState] = useState<WorkflowState | null>(null);
  const [actions, setActions] = useState<WorkflowAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchWorkflowState = useCallback(async () => {
    try {
      logger.info('WORKFLOW', 'Fetching workflow actions', { applicationId });
      
      const response = await ApplicationsApi.getWorkflowActions(applicationId);
      const data: WorkflowActionsResponse = response.data;

      // Map new API response to internal state structure
      setState({
        key: data.currentState,
        label: data.currentState,
        canEdit: data.availableTransitions.length > 0,
        isTerminal: data.isTerminal
      });
      setActions(data.availableTransitions);
      setError(null);
      
      logger.info('WORKFLOW', 'Workflow state fetched successfully', {
        applicationId,
        currentState: data.currentState,
        availableActions: data.availableTransitions.length
      });
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Failed to fetch workflow';
      setError(errorMessage);
      logger.error('WORKFLOW', 'Failed to fetch workflow state', { applicationId, error: err });
    } finally {
      setLoading(false);
    }
  }, [applicationId]);

  const transition = useCallback(async (request: { action?: string; to?: string; payload?: any }) => {
    try {
      logger.info('WORKFLOW', 'Initiating workflow transition', { 
        applicationId,
        action: request.action,
        to: request.to
      });

      const response = await ApplicationsApi.transitionWorkflow(applicationId, {
        action: request.action,
        to: request.to
      });

      logger.info('WORKFLOW', 'Workflow transition successful', {
        applicationId,
        from: response.data.from,
        to: response.data.to
      });

      // Refresh workflow state after successful transition
      await fetchWorkflowState();
    } catch (err: any) {
      const errorData = err?.response?.data;
      const errorType = errorData?.error || 'transition_failed';
      
      logger.error('WORKFLOW', 'Workflow transition failed', {
        applicationId,
        errorType,
        request
      });

      throw new Error(errorType);
    }
  }, [applicationId, fetchWorkflowState]);

  // Initial fetch
  useEffect(() => {
    fetchWorkflowState();
  }, [fetchWorkflowState]);

  // Auto-refresh polling
  useEffect(() => {
    if (!autoRefresh) return;

    const interval = setInterval(() => {
      fetchWorkflowState();
    }, refreshInterval);

    return () => clearInterval(interval);
  }, [autoRefresh, refreshInterval, fetchWorkflowState]);

  return {
    state,
    actions,
    loading,
    error,
    transition,
    refresh: fetchWorkflowState
  };
}

