/**
 * Utility functions for handling signature data
 */

export interface SignatureValidationResult {
  isValid: boolean;
  error?: string;
  warnings?: string[];
}

/**
 * Validate signature data
 */
export function validateSignature(signatureData: string): SignatureValidationResult {
  if (!signatureData || signatureData.trim() === '') {
    return {
      isValid: false,
      error: 'Signature is required'
    };
  }

  // Check if it's a valid base64 data URL
  if (!signatureData.startsWith('data:image/')) {
    return {
      isValid: false,
      error: 'Invalid signature format'
    };
  }

  // Check if signature has actual content (not just empty canvas)
  try {
    // Extract base64 part
    const base64Data = signatureData.split(',')[1];
    if (!base64Data) {
      return {
        isValid: false,
        error: 'Invalid signature data'
      };
    }

    // Decode and check if it's not just a blank image
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // Simple check: if the image is mostly white/transparent, it's probably empty
    // This is a basic heuristic - you might want to implement more sophisticated checks
    const hasContent = bytes.some(byte => byte !== 0 && byte !== 255);
    
    if (!hasContent) {
      return {
        isValid: false,
        error: 'Please provide a valid signature'
      };
    }

    return {
      isValid: true
    };
  } catch (error) {
    return {
      isValid: false,
      error: 'Failed to validate signature'
    };
  }
}

/**
 * Convert signature to different formats
 */
export function convertSignatureFormat(signatureData: string, format: 'png' | 'jpeg' = 'png'): string {
  if (!signatureData || !signatureData.startsWith('data:image/')) {
    return signatureData;
  }

  // Extract the base64 part
  const base64Data = signatureData.split(',')[1];
  if (!base64Data) {
    return signatureData;
  }

  // Return in requested format
  return `data:image/${format};base64,${base64Data}`;
}

/**
 * Get signature dimensions from base64 data
 */
export function getSignatureDimensions(signatureData: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.width, height: img.height });
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = signatureData;
  });
}

/**
 * Compress signature data
 */
export function compressSignature(signatureData: string, quality: number = 0.8): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      
      if (!ctx) {
        resolve(signatureData);
        return;
      }

      // Set canvas size
      canvas.width = img.width;
      canvas.height = img.height;

      // Draw image
      ctx.drawImage(img, 0, 0);

      // Convert to compressed format
      const compressedData = canvas.toDataURL('image/jpeg', quality);
      resolve(compressedData);
    };
    img.onerror = () => {
      resolve(signatureData);
    };
    img.src = signatureData;
  });
}
