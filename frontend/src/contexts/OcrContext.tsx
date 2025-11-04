import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import { OcrApi, type OcrAvailableResponse } from '../lib/api';
import logger from '../lib/logger';

interface OcrContextValue {
  ocrData: OcrAvailableResponse | null;
  setOcrData: (data: OcrAvailableResponse | null) => void;
  refreshOcrData: () => Promise<void>;
  isPolling: boolean;
  setIsPolling: (polling: boolean) => void;
  applyOcrData: (options?: { fields?: string[] }) => Promise<{ ok: boolean; appliedCount: number; skippedCount: number }>;
  applicationId: number | string | null;
}

const OcrContext = createContext<OcrContextValue | null>(null);

interface OcrProviderProps {
  children: ReactNode;
  applicationId: number | string;
}

export function OcrProvider({ children, applicationId }: OcrProviderProps) {
  const [ocrData, setOcrData] = useState<OcrAvailableResponse | null>(null);
  const [isPolling, setIsPolling] = useState(false);

  const refreshOcrData = useCallback(async () => {
    if (!applicationId) {
      logger.warn('OCR_CONTEXT', 'Cannot refresh OCR data without applicationId');
      return;
    }

    try {
      logger.debug('OCR_CONTEXT', 'Refreshing OCR data', { applicationId });
      const response = await OcrApi.checkAvailable(applicationId);
      setOcrData(response.data);
      logger.debug('OCR_CONTEXT', 'OCR data refreshed', {
        available: response.data.available,
        totalFields: response.data.totalFields,
        needsReview: response.data.needsReview
      });
    } catch (err: any) {
      logger.error('OCR_CONTEXT', 'Failed to refresh OCR data', { 
        error: err.message,
        applicationId 
      });
      // Don't throw - silently fail and let components handle missing data
    }
  }, [applicationId]);

  const applyOcrData = useCallback(async (options?: { fields?: string[] }) => {
    if (!applicationId) {
      throw new Error('Cannot apply OCR data without applicationId');
    }

    try {
      logger.debug('OCR_CONTEXT', 'Applying OCR data', { 
        applicationId,
        fieldCount: options?.fields?.length 
      });
      
      const response = await OcrApi.applyData(applicationId, options);
      
      logger.info('OCR_CONTEXT', 'OCR data applied successfully', {
        appliedCount: response.data.appliedCount,
        skippedCount: response.data.skippedCount
      });
      
      // Refresh OCR data after applying
      await refreshOcrData();
      
      return response.data;
    } catch (err: any) {
      logger.error('OCR_CONTEXT', 'Failed to apply OCR data', { 
        error: err.message,
        applicationId 
      });
      throw err;
    }
  }, [applicationId, refreshOcrData]);

  const value: OcrContextValue = {
    ocrData,
    setOcrData,
    refreshOcrData,
    isPolling,
    setIsPolling,
    applyOcrData,
    applicationId,
  };

  return (
    <OcrContext.Provider value={value}>
      {children}
    </OcrContext.Provider>
  );
}

export function useOcr() {
  const context = useContext(OcrContext);
  if (!context) {
    throw new Error('useOcr must be used within OcrProvider');
  }
  return context;
}

