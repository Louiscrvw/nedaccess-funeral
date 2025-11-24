import type { ReactNode } from 'react';
import { Box, FormHelperText } from '@mui/material';

interface FormFieldProps {
  children: ReactNode;
  error?: string;
  helperText?: string;
}

/**
 * Wrapper component for form fields with consistent error display
 * 
 * Shows error message in red below the field
 * Shows helper text when no error is present
 */
export function FormField({ children, error, helperText }: FormFieldProps) {
  return (
    <Box sx={{ width: '100%' }}>
      {children}
      {error && (
        <FormHelperText error sx={{ mt: 0.5, mx: 1.75 }}>
          {error}
        </FormHelperText>
      )}
      {!error && helperText && (
        <FormHelperText sx={{ mt: 0.5, mx: 1.75 }}>
          {helperText}
        </FormHelperText>
      )}
    </Box>
  );
}

