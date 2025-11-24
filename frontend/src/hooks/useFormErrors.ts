import { useState, useCallback } from 'react';
import { 
  parseValidationError, 
  getFieldError as getFieldErrorFromMap
} from '../lib/validationErrorParser';
import type { ParsedValidationError } from '../lib/validationErrorParser';
import { formatErrorMessage } from '../lib/errorUtils';

/**
 * Hook to manage form-level errors
 * 
 * Handles both validation errors from API and general errors
 * Provides methods to set, clear, and retrieve field-specific errors
 */
export function useFormErrors() {
  const [parsedError, setParsedError] = useState<ParsedValidationError | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  /**
   * Handle API error - parses validation errors or sets general error
   */
  const handleApiError = useCallback((error: any) => {
    const parsed = parseValidationError(error);
    
    if (parsed && parsed.hasErrors) {
      setParsedError(parsed);
      
      // Set general error message if there are general errors
      if (parsed.generalErrors.length > 0) {
        setGeneralError(parsed.generalErrors.join('. '));
      } else {
        // Create a summary message for field errors
        const fieldCount = parsed.fieldErrors.size;
        setGeneralError(`Please fix ${fieldCount} validation ${fieldCount === 1 ? 'error' : 'errors'}`);
      }
    } else {
      // Not a validation error, use generic error message
      setParsedError(null);
      setGeneralError(formatErrorMessage(error));
    }
  }, []);

  /**
   * Clear error for a specific field
   */
  const clearFieldError = useCallback((fieldName: string) => {
    if (!parsedError) return;

    const newFieldErrors = new Map(parsedError.fieldErrors);
    newFieldErrors.delete(fieldName);

    setParsedError({
      ...parsedError,
      fieldErrors: newFieldErrors,
      hasErrors: parsedError.generalErrors.length > 0 || newFieldErrors.size > 0
    });

    // Update general error if no more field errors
    if (newFieldErrors.size === 0 && parsedError.generalErrors.length === 0) {
      setGeneralError(null);
    }
  }, [parsedError]);

  /**
   * Clear all errors
   */
  const clearAllErrors = useCallback(() => {
    setParsedError(null);
    setGeneralError(null);
  }, []);

  /**
   * Get error message for a specific field
   */
  const getFieldError = useCallback((fieldName: string): string | null => {
    if (!parsedError) return null;
    return getFieldErrorFromMap(parsedError.fieldErrors, fieldName);
  }, [parsedError]);

  /**
   * Set a field error manually (for client-side validation)
   */
  const setFieldError = useCallback((fieldName: string, errorMessage: string) => {
    const currentErrors = parsedError ? new Map(parsedError.fieldErrors) : new Map<string, string[]>();
    currentErrors.set(fieldName, [errorMessage]);

    setParsedError({
      type: 'validation',
      generalErrors: parsedError?.generalErrors || [],
      fieldErrors: currentErrors,
      hasErrors: true
    });

    if (!generalError) {
      setGeneralError('Please fix validation errors');
    }
  }, [parsedError, generalError]);

  /**
   * Set multiple field errors at once
   */
  const setFieldErrors = useCallback((errors: Record<string, string>) => {
    const fieldErrors = new Map<string, string[]>();
    Object.entries(errors).forEach(([field, message]) => {
      fieldErrors.set(field, [message]);
    });

    setParsedError({
      type: 'validation',
      generalErrors: [],
      fieldErrors,
      hasErrors: fieldErrors.size > 0
    });

    if (fieldErrors.size > 0) {
      setGeneralError(`Please fix ${fieldErrors.size} validation ${fieldErrors.size === 1 ? 'error' : 'errors'}`);
    }
  }, []);

  /**
   * Set general error message
   */
  const setError = useCallback((message: string) => {
    setGeneralError(message);
    setParsedError(null);
  }, []);

  return {
    // Error state
    parsedError,
    generalError,
    fieldErrors: parsedError?.fieldErrors || new Map(),
    hasErrors: !!parsedError?.hasErrors || !!generalError,
    
    // Methods
    handleApiError,
    clearFieldError,
    clearAllErrors,
    getFieldError,
    setFieldError,
    setFieldErrors,
    setError,
  };
}

