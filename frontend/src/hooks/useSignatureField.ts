import { useState, useCallback } from 'react';
import { validateSignature, compressSignature } from '../lib/signatureUtils';

export interface UseSignatureFieldOptions {
  required?: boolean;
  compress?: boolean;
  compressionQuality?: number;
  onValidationChange?: (isValid: boolean) => void;
}

export function useSignatureField(options: UseSignatureFieldOptions = {}) {
  const {
    required = false,
    compress = true,
    compressionQuality = 0.8,
    onValidationChange
  } = options;

  const [signatureData, setSignatureData] = useState<string>('');
  const [isValid, setIsValid] = useState<boolean>(!required);
  const [isCompressing, setIsCompressing] = useState<boolean>(false);

  const handleSignatureChange = useCallback(async (value: string) => {
    setSignatureData(value);

    // Validate signature
    const validation = validateSignature(value);
    const valid = validation.isValid;
    setIsValid(valid);
    onValidationChange?.(valid);

    // Compress if enabled and signature is valid
    if (compress && valid && value) {
      setIsCompressing(true);
      try {
        const compressed = await compressSignature(value, compressionQuality);
        setSignatureData(compressed);
      } catch (error) {
        console.warn('Failed to compress signature:', error);
      } finally {
        setIsCompressing(false);
      }
    }
  }, [compress, compressionQuality, onValidationChange]);

  const clearSignature = useCallback(() => {
    setSignatureData('');
    setIsValid(!required);
    onValidationChange?.(!required);
  }, [required, onValidationChange]);

  return {
    signatureData,
    isValid,
    isCompressing,
    handleSignatureChange,
    clearSignature
  };
}
