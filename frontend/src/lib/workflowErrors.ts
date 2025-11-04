/**
 * Workflow Error Handling
 * Maps workflow error types to user-friendly messages
 */

export type WorkflowErrorType = 
  | 'forbidden'
  | 'invalid_transition'
  | 'precondition_failed'
  | 'not_found'
  | 'transition_failed';

export const WORKFLOW_ERROR_MESSAGES: Record<WorkflowErrorType, string> = {
  forbidden: 'You do not have permission to perform this action in the current state.',
  invalid_transition: 'This transition is not available from the current state.',
  precondition_failed: 'The application does not meet the requirements for this transition. Please complete all required fields.',
  not_found: 'Application or workflow not found.',
  transition_failed: 'An unexpected error occurred during the transition.'
};

/**
 * Get user-friendly error message for workflow error
 */
export function getWorkflowErrorMessage(error: string): string {
  return WORKFLOW_ERROR_MESSAGES[error as WorkflowErrorType] || WORKFLOW_ERROR_MESSAGES.transition_failed;
}

/**
 * Check if an error is a workflow error
 */
export function isWorkflowError(error: any): boolean {
  return error && typeof error === 'object' && 'error' in error;
}

/**
 * Extract workflow error type from error response
 */
export function getWorkflowErrorType(error: any): WorkflowErrorType {
  if (isWorkflowError(error)) {
    return error.error as WorkflowErrorType;
  }
  if (error instanceof Error && error.message in WORKFLOW_ERROR_MESSAGES) {
    return error.message as WorkflowErrorType;
  }
  return 'transition_failed';
}

