export interface KycErrorDetails {
  documentType?: string;
  confidence?: number;
  errors?: string[];
  warnings?: string[];
  hints?: string[];
  isValid?: boolean;
  extractedFields?: Record<string, any>;
}

export interface KycErrorResponse {
  error: string;
  details?: Record<string, KycErrorDetails> | KycErrorDetails;
  message?: string;
}

export interface ParsedKycError {
  title: string;
  summary: string;
  details: {
    errors?: string[];
    warnings?: string[];
    hints?: string[];
  };
  confidence?: number;
  documentType?: string;
  documentRole?: string;
  isValid?: boolean;
  debugInfo?: {
    sessionId?: string;
    attachedDocuments?: Array<{ role: string; documentId: string }>;
    rawError?: any;
  };
}

/**
 * Parse KYC validation errors into a user-friendly format
 */
export function parseKycError(error: any): ParsedKycError | null {
  if (error?.response?.data?.error === 'document_validation_failed') {
    const details = error.response.data.details;
    
    // Handle new nested structure where details contains document-specific info
    if (details && typeof details === 'object' && !Array.isArray(details)) {
      // Check if details has document-specific keys (like 'selfie', 'id_front', etc.)
      const documentKeys = Object.keys(details).filter(key => 
        ['selfie', 'id_front', 'id_back', 'id_hold'].includes(key)
      );
      
      if (documentKeys.length > 0) {
        // New nested structure - get the first document with issues
        const firstDocumentKey = documentKeys[0];
        const documentDetails = details[firstDocumentKey] as KycErrorDetails;
        
        return {
          title: 'Document Validation Failed',
          summary: `The ${documentDetails.documentType || firstDocumentKey} (${firstDocumentKey.replace('_', ' ').toUpperCase()}) could not be validated properly.`,
          details: {
            errors: documentDetails.errors || [],
            warnings: documentDetails.warnings || [],
            hints: documentDetails.hints || []
          },
          confidence: documentDetails.confidence,
          documentType: documentDetails.documentType,
          documentRole: firstDocumentKey,
          isValid: documentDetails.isValid,
          debugInfo: {
            sessionId: error?.response?.data?.sessionId,
            attachedDocuments: error?.response?.data?.attachedDocuments,
            rawError: error?.response?.data
          }
        };
      }
    }
    
    // Fallback to old flat structure
    const flatDetails = details as KycErrorDetails;
    return {
      title: 'Document Validation Failed',
      summary: `The ${flatDetails.documentType || 'document'} could not be validated properly.`,
      details: {
        errors: flatDetails.errors || [],
        warnings: flatDetails.warnings || [],
        hints: flatDetails.hints || []
      },
      confidence: flatDetails.confidence,
      documentType: flatDetails.documentType,
      isValid: flatDetails.isValid,
      debugInfo: {
        sessionId: error?.response?.data?.sessionId,
        attachedDocuments: error?.response?.data?.attachedDocuments,
        rawError: error?.response?.data
      }
    };
  }
  
  return null;
}

/**
 * Format error messages for display in UI components
 */
export function formatErrorMessage(error: any): string {
  // Handle validation errors (from Zod validation)
  if (error?.response?.data?.error === 'invalid_body') {
    const details = error.response.data.details;
    if (details && typeof details === 'object') {
      const fieldErrors: string[] = [];
      
      // Extract field-specific errors
      Object.keys(details).forEach(key => {
        if (key === '_errors') return;
        
        const fieldData = details[key];
        if (fieldData && typeof fieldData === 'object' && Array.isArray(fieldData._errors)) {
          const fieldName = key.replace(/_/g, ' ').replace(/([A-Z])/g, ' $1').trim();
          const capitalizedFieldName = fieldName.charAt(0).toUpperCase() + fieldName.slice(1);
          fieldErrors.push(`${capitalizedFieldName}: ${fieldData._errors[0]}`);
        }
      });
      
      if (fieldErrors.length > 0) {
        return `Validation failed:\n${fieldErrors.map(err => `• ${err}`).join('\n')}`;
      }
      
      // If there are general errors
      if (Array.isArray(details._errors) && details._errors.length > 0) {
        return details._errors.join(', ');
      }
    }
    
    return 'Please check your input and try again';
  }
  
  // Handle KYC validation errors
  const kycError = parseKycError(error);
  if (kycError) {
    let message = `${kycError.title}: ${kycError.summary}`;
    
    // Add specific guidance based on document role
    if (kycError.documentRole) {
      const roleGuidance = getDocumentRoleGuidance(kycError.documentRole, kycError.details.errors || []);
      if (roleGuidance) {
        message += `\n\n[TIP] ${roleGuidance}`;
      }
    }
    
    if (kycError.details.errors && kycError.details.errors.length > 0) {
      message += `\n\nIssues found:\n${kycError.details.errors.map(err => `• ${formatErrorDescription(err)}`).join('\n')}`;
    }
    
    if (kycError.details.warnings && kycError.details.warnings.length > 0) {
      message += `\n\nWarnings:\n${kycError.details.warnings.map(warn => `• ${warn}`).join('\n')}`;
    }
    
    if (kycError.details.hints && kycError.details.hints.length > 0) {
      message += `\n\nWhat we found:\n${kycError.details.hints.map(hint => `• ${hint}`).join('\n')}`;
    }
    
    if (kycError.confidence) {
      const confidenceLevel = getConfidenceLevel(kycError.confidence);
      message += `\n\nConfidence level: ${kycError.confidence}% (${confidenceLevel})`;
    }

    // Add debugging information for image indexing issues
    if (kycError.debugInfo?.attachedDocuments) {
      message += `\n\nAttached documents:\n${kycError.debugInfo.attachedDocuments.map(doc => `• ${doc.role}: ${doc.documentId}`).join('\n')}`;
    }
    
    return message;
  }
  
  // Handle other API errors
  const apiError = error?.response?.data?.message || 
                   error?.response?.data?.error || 
                   error?.message || 
                   'An unexpected error occurred';
  
  return String(apiError);
}

/**
 * Get error severity for UI components
 */
export function getErrorSeverity(error: any): 'error' | 'warning' | 'info' {
  const kycError = parseKycError(error);
  if (kycError) {
    // If there are errors, it's a critical issue
    if (kycError.details.errors && kycError.details.errors.length > 0) {
      return 'error';
    }
    // If there are only warnings, it's a warning
    if (kycError.details.warnings && kycError.details.warnings.length > 0) {
      return 'warning';
    }
    // If there are only hints, it's informational
    if (kycError.details.hints && kycError.details.hints.length > 0) {
      return 'info';
    }
  }
  
  return 'error';
}

/**
 * Check if the error indicates an image indexing issue
 */
export function isImageIndexingError(error: any): boolean {
  const kycError = parseKycError(error);
  if (!kycError) return false;
  
  // Check if the error suggests wrong image type detection
  const hints = kycError.details.hints || [];
  const warnings = kycError.details.warnings || [];
  
  // Look for patterns that suggest image confusion
  const imageConfusionPatterns = [
    /ID.*card.*detected/i,
    /document.*type.*ID/i,
    /passport.*detected/i,
    /license.*detected/i
  ];
  
  const allMessages = [...hints, ...warnings];
  return allMessages.some(msg => 
    imageConfusionPatterns.some(pattern => pattern.test(msg))
  );
}

/**
 * Get debugging information for KYC errors
 */
export function getKycDebugInfo(error: any): any {
  const kycError = parseKycError(error);
  return kycError?.debugInfo || null;
}

/**
 * Format error descriptions to be more user-friendly
 */
function formatErrorDescription(error: string): string {
  const errorMap: Record<string, string> = {
    'low_confidence': 'The image quality is too low for reliable verification. Please try again with better lighting and focus.',
    'no_face_detected': 'No face was detected in the image. Please ensure your face is clearly visible and centered.',
    'multiple_faces': 'Multiple faces were detected. Please ensure only your face is visible in the image.',
    'blurry_image': 'The image is too blurry. Please hold the camera steady and ensure good focus.',
    'glare_detected': 'Glare detected on the document. Please avoid reflections and ensure even lighting.',
    'document_not_found': 'No document was detected in the image. Please ensure the entire document is visible.',
    'document_cut_off': 'The document appears to be cut off. Please ensure the entire document is captured.',
    'invalid_document_type': 'The document type could not be determined. Please ensure you\'re using a valid ID document.',
    'expired_document': 'The document appears to be expired. Please use a current, valid document.',
    'missing_required_fields': 'Some required information could not be read from the document. Please ensure all text is clearly visible.'
  };
  
  return errorMap[error] || error;
}

/**
 * Get confidence level description
 */
function getConfidenceLevel(confidence: number): string {
  if (confidence >= 80) return 'Excellent';
  if (confidence >= 60) return 'Good';
  if (confidence >= 40) return 'Fair';
  if (confidence >= 20) return 'Poor';
  return 'Very Poor';
}

/**
 * Get specific guidance based on document role and errors
 */
function getDocumentRoleGuidance(role: string, errors: string[]): string {
  const hasLowConfidence = errors.includes('low_confidence');
  const hasNoFace = errors.includes('no_face_detected');
  
  switch (role) {
    case 'selfie':
      if (hasNoFace) {
        return 'For your selfie, please ensure your face is clearly visible, centered, and well-lit. Remove any hats or sunglasses.';
      }
      if (hasLowConfidence) {
        return 'For your selfie, please ensure good lighting, clear focus, and a neutral expression. Avoid shadows on your face.';
      }
      return 'For your selfie, ensure good lighting, clear focus, and that your face is centered in the frame.';
      
    case 'id_front':
      if (hasLowConfidence) {
        return 'For your ID front, ensure the document is flat, well-lit, and all text is clearly readable. Avoid glare and shadows.';
      }
      return 'For your ID front, ensure the entire document is visible, well-lit, and all text is clearly readable.';
      
    case 'id_back':
      if (hasLowConfidence) {
        return 'For your ID back, ensure the document is flat, well-lit, and all text is clearly readable. Avoid glare and shadows.';
      }
      return 'For your ID back, ensure the entire document is visible, well-lit, and all text is clearly readable.';
      
    default:
      return 'Please ensure the image is clear, well-lit, and all important details are visible.';
  }
}
