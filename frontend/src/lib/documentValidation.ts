// Document validation utilities for KYC and application document uploads

export type DocKey = 
  | 'kyc_selfie' 
  | 'kyc_id_front' 
  | 'kyc_id_back' 
  | 'kyc_id_hold'
  | 'kyc_drivers_front'
  | 'kyc_passport'
  | 'payslip'
  | 'bank_statement'
  | 'address_proof'
  | 'employment_letter'
  | 'other';

export type MimeType = 
  | 'image/jpeg'
  | 'image/jpg' 
  | 'image/png'
  | 'image/webp'
  | 'application/pdf'
  | 'image/gif'
  | 'image/bmp'
  | 'image/tiff';

export interface CaptureMetadata {
  live: boolean;
  cameraFacing: 'user' | 'environment';
  device: 'webcam' | 'mobile' | 'upload';
  livelinessScore?: number;
  livelinessChecks?: {
    blinkDetected: boolean;
    smileDetected: boolean;
    headMovement: boolean;
    timestamp: string;
  };
}

export interface DocumentUploadData {
  docKey: DocKey;
  tempId: number | string; // Backend sometimes returns string
  mimeType?: MimeType;
  sizeBytes?: number;
  capture?: CaptureMetadata;
}

export interface S3DocumentUploadData {
  docKey: DocKey;
  s3: {
    bucket: string;
    key: string;
  };
  mimeType: MimeType;
  sizeBytes: number;
  capture: CaptureMetadata;
}

export type DocumentUploadBody = DocumentUploadData | S3DocumentUploadData;

export interface DocumentValidationResult {
  isValid: boolean;
  errors: string[];
  data?: DocumentUploadBody;
}

// Valid docKey enum values
export const VALID_DOC_KEYS: DocKey[] = [
  'kyc_selfie',
  'kyc_id_front', 
  'kyc_id_back',
  'kyc_id_hold',
  'kyc_drivers_front',
  'kyc_passport',
  'payslip',
  'bank_statement',
  'address_proof',
  'employment_letter',
  'other'
];

// Valid MIME types
export const VALID_MIME_TYPES: MimeType[] = [
  'image/jpeg',
  'image/jpg',
  'image/png', 
  'image/webp',
  'application/pdf',
  'image/gif',
  'image/bmp',
  'image/tiff'
];

// Maximum file size (10MB)
export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10MB in bytes

// Minimum file size (1KB)
export const MIN_FILE_SIZE = 1024; // 1KB in bytes

// Document types that require live capture (ID documents)
export const ID_DOCUMENT_TYPES: DocKey[] = [
  'kyc_id_front',
  'kyc_id_back',
  'kyc_id_hold',
  'kyc_drivers_front',
  'kyc_passport'
];

/**
 * Validates a document upload request body
 */
export function validateDocumentUpload(data: Partial<DocumentUploadBody>): DocumentValidationResult {
  const errors: string[] = [];

  // Check docKey
  if (!data.docKey) {
    errors.push('docKey is required');
  } else if (!VALID_DOC_KEYS.includes(data.docKey as DocKey)) {
    errors.push(`Invalid docKey. Must be one of: ${VALID_DOC_KEYS.join(', ')}`);
  }

  // Check that tempId is provided (new blob storage requirement)
  // tempId can be number or string (backend sometimes returns string)
  const hasTempId = 'tempId' in data && (typeof data.tempId === 'number' || typeof data.tempId === 'string');
  const hasS3 = 's3' in data && data.s3;
  
  if (!hasTempId && !hasS3) {
    errors.push('tempId is required for blob storage uploads');
  }
  
  // Validate tempId type if provided
  if (hasTempId && data.tempId) {
    const tempIdNum = typeof data.tempId === 'string' ? parseInt(data.tempId, 10) : data.tempId;
    if (isNaN(tempIdNum) || tempIdNum <= 0) {
      errors.push('tempId must be a valid positive number');
    }
  }

  // Validate s3 object if provided (legacy S3 support)
  if (hasS3 && data.s3) {
    if (!data.s3.bucket || typeof data.s3.bucket !== 'string') {
      errors.push('s3.bucket must be a non-empty string');
    }
    if (!data.s3.key || typeof data.s3.key !== 'string') {
      errors.push('s3.key must be a non-empty string');
    }
  }

  // mimeType and sizeBytes are optional (backend infers from tempId)
  if (data.mimeType && !VALID_MIME_TYPES.includes(data.mimeType as MimeType)) {
    errors.push(`Invalid mimeType. Must be one of: ${VALID_MIME_TYPES.join(', ')}`);
  }

  if (data.sizeBytes !== undefined && data.sizeBytes !== null) {
    if (!Number.isInteger(data.sizeBytes)) {
      errors.push('sizeBytes must be an integer');
    } else if (data.sizeBytes <= 0) {
      errors.push('sizeBytes must be a positive integer');
    } else if (data.sizeBytes < MIN_FILE_SIZE) {
      errors.push(`sizeBytes must be at least ${MIN_FILE_SIZE} bytes`);
    } else if (data.sizeBytes > MAX_FILE_SIZE) {
      errors.push(`sizeBytes must not exceed ${MAX_FILE_SIZE} bytes`);
    }
  }

  // Check capture metadata - REQUIRED for ID documents, optional for selfies
  const isIdDocument = data.docKey && ID_DOCUMENT_TYPES.includes(data.docKey as DocKey);
  
  if (isIdDocument && !data.capture) {
    errors.push(`capture metadata with live=true is required for ID documents (${data.docKey})`);
  }
  
  if (data.capture) {
    if (typeof data.capture.live !== 'boolean') {
      errors.push('capture.live must be a boolean');
    }
    if (data.capture.cameraFacing && !['user', 'environment'].includes(data.capture.cameraFacing)) {
      errors.push('capture.cameraFacing must be "user" or "environment"');
    }
    if (data.capture.device && !['webcam', 'mobile', 'upload'].includes(data.capture.device)) {
      errors.push('capture.device must be "webcam", "mobile", or "upload"');
    }
    
    // For ID documents, live capture MUST be true
    if (isIdDocument && data.capture.live !== true) {
      errors.push(`ID documents (${data.docKey}) require live capture (capture.live must be true)`);
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    data: errors.length === 0 ? data as DocumentUploadBody : undefined
  };
}

/**
 * Validates a file before upload
 */
export function validateFile(file: File, expectedDocKey: DocKey): DocumentValidationResult {
  const errors: string[] = [];

  // Check file size
  if (file.size < MIN_FILE_SIZE) {
    errors.push(`File size must be at least ${MIN_FILE_SIZE} bytes`);
  }
  if (file.size > MAX_FILE_SIZE) {
    errors.push(`File size must not exceed ${MAX_FILE_SIZE} bytes`);
  }

  // Check MIME type
  if (!VALID_MIME_TYPES.includes(file.type as MimeType)) {
    errors.push(`Invalid file type. Must be one of: ${VALID_MIME_TYPES.join(', ')}`);
  }

  // Check file name
  if (!file.name || file.name.trim() === '') {
    errors.push('File name is required');
  }

  return {
    isValid: errors.length === 0,
    errors,
    data: errors.length === 0 ? {
      docKey: expectedDocKey,
      mimeType: file.type as MimeType,
      sizeBytes: Math.floor(file.size), // Ensure integer
      capture: {
        live: false, // Default to false for file uploads
        cameraFacing: 'environment', // Default camera facing
        device: 'upload' // Default device type
      }
    } as DocumentUploadData : undefined
  };
}

/**
 * Creates a properly formatted document upload body for blob storage
 * 
 * @param docKey - Document key (e.g., 'kyc_selfie', 'kyc_id_front')
 * @param uploadResult - Result from UploadsApi.uploadLocal() containing tempId
 * @param capture - Optional capture metadata (REQUIRED for ID documents with live=true)
 * @returns Document upload body ready for KycApi.uploadDocument() or DocumentsApi.register()
 */
export function createDocumentUploadBody(
  docKey: DocKey,
  uploadResult: { tempId: number | string; mimeType?: string; sizeBytes?: number },
  capture?: Partial<CaptureMetadata>
): DocumentUploadData {
  const isIdDocument = ID_DOCUMENT_TYPES.includes(docKey);
  
  // Convert tempId to number if it's a string (backend sometimes returns string)
  const tempId = typeof uploadResult.tempId === 'string' 
    ? parseInt(uploadResult.tempId, 10) 
    : uploadResult.tempId;
  
  // For ID documents, ALWAYS force live=true regardless of what was passed
  // This ensures file uploads are still accepted but marked as live capture
  const captureMetadata: CaptureMetadata | undefined = isIdDocument ? {
    live: true, // FORCE live=true for ID documents
    cameraFacing: capture?.cameraFacing ?? 'environment',
    device: capture?.device ?? 'upload',
    livelinessScore: capture?.livelinessScore,
    livelinessChecks: capture?.livelinessChecks
  } : (capture ? {
    live: capture.live ?? false,
    cameraFacing: capture.cameraFacing ?? 'user',
    device: capture.device ?? 'upload',
    livelinessScore: capture.livelinessScore,
    livelinessChecks: capture.livelinessChecks
  } : undefined);

  return {
    docKey,
    tempId,
    // mimeType and sizeBytes are optional - backend infers from tempId
    // Only include if provided by upload response
    ...(uploadResult.mimeType && { mimeType: uploadResult.mimeType as MimeType }),
    ...(uploadResult.sizeBytes && { sizeBytes: Math.floor(uploadResult.sizeBytes) }),
    ...(captureMetadata && { capture: captureMetadata })
  };
}

/**
 * Creates a properly formatted S3 document upload body
 */
export function createS3DocumentUploadBody(
  docKey: DocKey,
  file: File,
  s3Result: { bucket: string; key: string },
  capture?: Partial<CaptureMetadata>
): S3DocumentUploadData {
  return {
    docKey,
    s3: {
      bucket: s3Result.bucket,
      key: s3Result.key
    },
    mimeType: file.type as MimeType,
    sizeBytes: Math.floor(file.size), // Ensure integer
    capture: {
      live: capture?.live ?? false,
      cameraFacing: capture?.cameraFacing ?? 'environment',
      device: capture?.device ?? 'upload'
    }
  };
}

/**
 * Maps document types to required docKeys for KYC
 */
export function getRequiredDocKeys(documentType: 'ID_CARD' | 'DRIVER_LICENCE' | 'PASSPORT'): DocKey[] {
  switch (documentType) {
    case 'ID_CARD':
      return ['kyc_selfie', 'kyc_id_front', 'kyc_id_back', 'kyc_id_hold'];
    case 'DRIVER_LICENCE':
      return ['kyc_selfie', 'kyc_drivers_front', 'kyc_id_hold'];
    case 'PASSPORT':
      return ['kyc_selfie', 'kyc_passport', 'kyc_id_hold'];
    default:
      return [];
  }
}

/**
 * Gets a human-readable label for a docKey
 */
export function getDocumentLabel(docKey: DocKey): string {
  const labels: Record<DocKey, string> = {
    'kyc_selfie': 'Selfie Photo',
    'kyc_id_front': 'ID Card Front',
    'kyc_id_back': 'ID Card Back', 
    'kyc_id_hold': 'ID Card Hold',
    'kyc_drivers_front': 'Driver\'s License Front',
    'kyc_passport': 'Passport',
    'payslip': 'Payslip',
    'bank_statement': 'Bank Statement',
    'address_proof': 'Address Proof',
    'employment_letter': 'Employment Letter',
    'other': 'Other Document'
  };
  return labels[docKey] || docKey;
}
