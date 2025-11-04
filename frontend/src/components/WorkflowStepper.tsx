/**
 * WorkflowStepper Component
 * Linear progress indicator showing the application's journey through workflow states
 */

import { Box } from '@mui/material';
import type { WorkflowDefinition } from '../lib/api';

interface WorkflowStepperProps {
  workflow: WorkflowDefinition;
  currentState: string;
  completedStates?: string[];
  className?: string;
}

export function WorkflowStepper({
  workflow,
  currentState,
  completedStates = [],
  className = ''
}: WorkflowStepperProps) {
  // Filter out branching/error states for linear display
  const linearStates = workflow.states.filter(state => {
    const isErrorState = 
      state.key.includes('REJECT') || 
      state.key.includes('DECLINE') || 
      state.key.includes('CANCEL') ||
      state.key.includes('FAIL');
    return !isErrorState;
  });

  const currentIndex = linearStates.findIndex(s => s.key === currentState);

  return (
    <Box
      className={className}
      role="navigation"
      aria-label="Application progress"
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        padding: { xs: '1rem 0.5rem', md: '2rem 1rem' },
        overflowX: 'auto',
        gap: 0
      }}
    >
      {linearStates.map((state, index) => {
        const isCompleted = completedStates.includes(state.key) || index < currentIndex;
        const isCurrent = state.key === currentState;

        return (
          <Box
            key={state.key}
            aria-current={isCurrent ? 'step' : undefined}
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              flex: 1,
              minWidth: { xs: '100px', md: '120px' },
              position: 'relative'
            }}
          >
            {/* Step Indicator */}
            <Box
              sx={{
                width: 40,
                height: 40,
                borderRadius: '50%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: isCompleted ? '#10b981' : isCurrent ? '#3b82f6' : '#e5e7eb',
                color: isCompleted || isCurrent ? 'white' : '#6b7280',
                fontWeight: 600,
                border: 3,
                borderColor: isCompleted ? '#10b981' : isCurrent ? '#3b82f6' : '#e5e7eb',
                boxShadow: isCurrent ? '0 0 0 4px rgba(59, 130, 246, 0.2)' : 'none',
                zIndex: 1,
                transition: 'all 0.3s ease'
              }}
            >
              {isCompleted ? (
                <span aria-label="Completed">✓</span>
              ) : (
                <span>{index + 1}</span>
              )}
            </Box>

            {/* Step Label */}
            <Box
              sx={{
                marginTop: 0.5,
                fontSize: { xs: '0.75rem', md: '0.875rem' },
                textAlign: 'center',
                color: isCurrent ? '#1f2937' : '#6b7280',
                fontWeight: isCurrent ? 600 : 500,
                maxWidth: '100%',
                wordBreak: 'break-word'
              }}
            >
              {state.label || state.key}
            </Box>

            {/* Connector Line */}
            {index < linearStates.length - 1 && (
              <Box
                sx={{
                  position: 'absolute',
                  top: 20,
                  left: '50%',
                  width: '100%',
                  height: 3,
                  bgcolor: isCompleted ? '#10b981' : '#e5e7eb',
                  transition: 'background 0.3s ease',
                  zIndex: 0
                }}
              />
            )}
          </Box>
        );
      })}
    </Box>
  );
}

