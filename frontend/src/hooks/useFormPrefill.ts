import { useState, useEffect, useCallback } from 'react';
import { FormsApi } from '../lib/api';
import logger from '../lib/logger';

/**
 * @deprecated This hook should not be used from form pages.
 * 
 * Prefill logic has been moved to ProductsPage and happens BEFORE application creation.
 * The correct flow is now:
 * 1. ProductsPage calls GET /forms/:productKey/prefill
 * 2. ProductsPage creates application with POST /applications
 * 3. ProductsPage patches prefilled data with PATCH /applications/:id/answers
 * 4. User navigates to ApplicationFormPage which loads existing answers
 * 
 * This hook may be removed in a future cleanup.
 * 
 * ---
 * 
 * Custom hook to fetch prefilled form data from user's KYC/profile
 * Uses the new GET /forms/:productKey/prefill endpoint
 * 
 * @param productKey - The product key to fetch prefill data for
 * @param onPrefillComplete - Optional callback when prefill completes successfully
 * 
 * @example
 * const { isPrefilling, prefilledData, prefilledFields, error, retryPrefill } = useFormPrefill(
 *   'funeral_cover',
 *   (fields) => {
 *     console.log(`Prefilled ${fields.length} fields`);
 *   }
 * );
 */
export function useFormPrefill(
  productKey: string | undefined,
  onPrefillComplete?: (updatedFields: string[]) => void
) {
  const [isPrefilling, setIsPrefilling] = useState(false);
  const [prefilledData, setPrefilledData] = useState<Record<string, any>>({});
  const [prefilledFields, setPrefilledFields] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [lastError, setLastError] = useState<{ type: string; message: string; canRetry: boolean } | null>(null);
  const [hasAttempted, setHasAttempted] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const attemptPrefill = useCallback(async () => {
    if (!productKey) {
      return;
    }
    
    try {
      logger.info('FORM_PREFILL', 'Fetching prefill data', { 
        productKey,
        retryCount
      });

      setIsPrefilling(true);
      setError(null);
      setLastError(null);
      
      const response = await FormsApi.getPrefill(productKey);
      const { prefilled, applied } = response.data;

      setPrefilledData(prefilled || {});
      setPrefilledFields(applied || []);
      
      logger.info('FORM_PREFILL', `Successfully fetched prefill data`, { 
        productKey,
        fieldsCount: applied?.length || 0,
        fields: applied
      });
      
      // Notify parent component
      if (onPrefillComplete && applied && applied.length > 0) {
        onPrefillComplete(applied);
      }

    } catch (err: any) {
      const status = err?.response?.status;
      const errorData = err?.response?.data;
      const errorMessage = errorData?.message || errorData?.error || err?.message;
      
      logger.error('FORM_PREFILL', 'Prefill failed', { 
        error: err, 
        message: errorMessage,
        status,
        responseData: errorData,
        retryCount
      });
      
      // Categorize errors and provide actionable feedback
      if (status === 422 || status === 403) {
        // User has no verified KYC data
        const msg = 'Please complete KYC verification to auto-fill your information.';
        setError(msg);
        setLastError({ type: 'kyc_not_verified', message: msg, canRetry: false });
        logger.info('FORM_PREFILL', 'User KYC not verified', { errorData });
      } else if (status === 404) {
        // Form or endpoint not found
        const msg = 'Auto-fill is not available for this form. Please fill manually.';
        setError(msg);
        setLastError({ type: 'not_found', message: msg, canRetry: false });
      } else if (status === 500 || status === 503) {
        // Server error - can retry
        const msg = 'Server error occurred. You can retry or fill the form manually.';
        setError(msg);
        setLastError({ type: 'server_error', message: msg, canRetry: true });
      } else if (!status) {
        // Network error - can retry
        const msg = 'Network error. Please check your connection and retry.';
        setError(msg);
        setLastError({ type: 'network_error', message: msg, canRetry: true });
      } else {
        // Unknown error - can retry
        const msg = errorMessage || 'Failed to load your information. You can retry or fill manually.';
        setError(msg);
        setLastError({ type: 'unknown_error', message: msg, canRetry: true });
      }
    } finally {
      setIsPrefilling(false);
      setHasAttempted(true);
    }
  }, [productKey, retryCount, onPrefillComplete]);

  // Initial attempt
  useEffect(() => {
    if (!hasAttempted && productKey) {
      logger.info('FORM_PREFILL', 'Initiating prefill', { productKey });
      attemptPrefill();
    }
  }, [productKey, hasAttempted, attemptPrefill]);

  // Manual retry function
  const retryPrefill = useCallback(() => {
    setRetryCount(prev => prev + 1);
    setHasAttempted(false); // Reset to trigger new attempt
  }, []);

  return { 
    isPrefilling, 
    prefilledData,
    prefilledFields, 
    error,
    lastError,
    retryPrefill,
    canRetry: lastError?.canRetry ?? false,
    isFieldPrefilled: (fieldPath: string) => prefilledFields.includes(fieldPath)
  };
}
