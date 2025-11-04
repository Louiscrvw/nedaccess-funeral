import { Box, Paper, Step, StepLabel, Stepper, useMediaQuery, MobileStepper, Typography, Stack } from '@mui/material';
import { useTheme } from '@mui/material/styles';

export interface StepperHeaderProps {
  steps: string[];
  activeIndex: number;
}

export default function StepperHeader({ steps, activeIndex }: StepperHeaderProps) {
  const theme = useTheme();
  const isXs = useMediaQuery(theme.breakpoints.down('sm'));

  return (
    <Paper sx={{ p: { xs: 1.5, sm: 3 }, mb: 3 }}>
      {isXs ? (
        <Stack spacing={1} alignItems="stretch">
          <MobileStepper
            variant="dots"
            steps={Math.max(steps.length, 1)}
            position="static"
            activeStep={Math.min(Math.max(activeIndex, 0), Math.max(steps.length - 1, 0))}
            backButton={<Box />}
            nextButton={<Box />}
            sx={{
              '& .MuiMobileStepper-dots': { mx: 'auto' },
              '& .MuiMobileStepper-dot': { width: 6, height: 6 },
              '& .MuiMobileStepper-dotActive': { backgroundColor: (t) => t.palette.primary.main },
            }}
          />
          <Typography variant="caption" sx={{ textAlign: 'center', fontWeight: 600 }}>
            {steps[activeIndex] || ''}
          </Typography>
        </Stack>
      ) : (
        <Box>
          <Stepper
            activeStep={activeIndex}
            alternativeLabel
            orientation="horizontal"
          >
            {steps.map((label) => (
              <Step key={label}>
                <StepLabel
                  sx={{
                    '& .MuiStepLabel-label': {
                      typography: 'body2',
                    },
                  }}
                >
                  {label}
                </StepLabel>
              </Step>
            ))}
          </Stepper>
        </Box>
      )}
    </Paper>
  );
}


