import { Box, Stack, Typography, Tooltip } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';

export interface StepProgressProps {
  steps: string[];
  activeIndex: number;
  onStepClick?: (index: number) => void;
}

export default function StepProgress({ steps, activeIndex, onStepClick }: StepProgressProps) {
  const theme = useTheme();
  const isXs = useMediaQuery(theme.breakpoints.down('sm'));
  const safeActive = Math.min(Math.max(activeIndex, 0), Math.max(steps.length - 1, 0));
  const count = Math.max(steps.length, 1);
  const progressPercent = count > 1 ? (safeActive / (count - 1)) * 100 : 0;

  return (
    <Stack spacing={isXs ? 1 : 1.5} alignItems="stretch">
      <Box sx={{ position: 'relative' }}>
        {/* Track */}
        <Box
          sx={{
            width: '100%',
            height: '0.375rem',
            borderRadius: 9999,
            backgroundColor: 'divider',
          }}
        />
        {/* Active segment */}
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: `${progressPercent}%`,
            borderRadius: 9999,
            background: (t) => t.palette.gradients.primary,
            transition: 'width 200ms ease',
          }}
        />

        {/* Markers */}
        <Box sx={{ position: 'absolute', inset: 0 }}>
          {steps.map((_, idx) => {
            const left = count > 1 ? (idx / (count - 1)) * 100 : 0;
            const isDone = idx < safeActive;
            const isCurrent = idx === safeActive;
            return (
              <Box
                key={`marker-${idx}`}
                sx={{
                  position: 'absolute',
                  top: '50%',
                  left: `${left}%`,
                  transform: 'translate(-50%, -50%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: '1rem',
                  height: '1rem',
                  borderRadius: '50%',
                  boxShadow: isCurrent ? 2 : 0,
                  cursor: typeof onStepClick === 'function' ? 'pointer' : 'secondary',
                  border: isCurrent ? '2px solid' : '1px solid',
                  borderColor: isDone || isCurrent ? 'primary.main' : 'divider',
                  background: isDone ? (t) => t.palette.gradients.primary : 'background.paper',
                  transition: 'box-shadow 150ms ease, border-color 150ms ease',
                }}
                onClick={() => onStepClick?.(idx)}
                aria-current={isCurrent ? 'step' : undefined}
              />
            );
          })}
        </Box>
      </Box>

      {/* Labels */}
      {isXs ? (
        <Typography variant="caption" sx={{ textAlign: 'center', fontWeight: 600 }}>
          {steps[safeActive] || ''}
        </Typography>
      ) : (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
          {steps.map((label, idx) => (
            <Tooltip key={`label-${idx}`} title={label} enterDelay={300}>
              <Typography
                variant="caption"
                sx={{
                  flex: 1,
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  fontWeight: idx === safeActive ? 700 : 500,
                  color: idx <= safeActive ? 'text.primary' : 'text.secondary',
                }}
              >
                {label}
              </Typography>
            </Tooltip>
          ))}
        </Box>
      )}
    </Stack>
  );
}


