import { analyzeDocument } from './textract';
import { detectFaceQuality } from './rekognition';

export type DocumentType = 'ID_CARD' | 'PASSPORT' | 'DRIVER_LICENCE' | 'SELFIE' | 'ADDRESS_PROOF' | 'PAYSLIP' | 'BANK_STATEMENT' | 'UNKNOWN';

export type ValidationResult = {
  documentType: DocumentType;
  confidence: number; // 0-100
  isValid: boolean;
  errors: string[];
  warnings: string[];
  hints: string[];
  extractedFields: Record<string, string>;
};

export type ValidationRule = {
  documentType: DocumentType;
  expectedDocKey: string;
  minConfidence: number;
  requiredFields: string[];
  forbiddenPatterns: string[];
  requiredPatterns: string[];
  faceDetection?: {
    required: boolean;
    maxFaces?: number;
    minFaces?: number;
  };
};

// Define validation rules for each document type
const VALIDATION_RULES: ValidationRule[] = [
  {
    documentType: 'ID_CARD',
    expectedDocKey: 'kyc_id_front',
    minConfidence: 70,
    requiredFields: ['surname', 'firstNames', 'idNumber'],
    requiredPatterns: ['SURNAME', 'FIRST NAME'],
    forbiddenPatterns: [
      'SELFIE',
      'PHOTO',
      'PICTURE'
    ],
    faceDetection: {
      required: true,
      maxFaces: 1,
      minFaces: 1
    }
  },
  {
    documentType: 'DRIVER_LICENCE',
    expectedDocKey: 'kyc_id_front',
    minConfidence: 60,
    requiredFields: ['surname', 'firstNames', 'idNumber'],
    requiredPatterns: [
      'SURNAME',
      'NAMES',
      'DATE OF BIRTH'
    ],
    forbiddenPatterns: [],
    faceDetection: { required: true, maxFaces: 1, minFaces: 1 }
  },
  {
    documentType: 'DRIVER_LICENCE',
    expectedDocKey: 'kyc_id_back',
    minConfidence: 50,
    requiredFields: [],
    requiredPatterns: [
      'DATE OF BIRTH'
    ],
    forbiddenPatterns: [],
    faceDetection: { required: false }
  },
  {
    documentType: 'PASSPORT',
    expectedDocKey: 'kyc_passport',
    minConfidence: 60,
    requiredFields: ['surname', 'firstNames'],
    requiredPatterns: [
      'PASSPORT',
      'PASSPORT NO',
      'GIVEN NAMES',
      'DATE OF BIRTH'
    ],
    forbiddenPatterns: [],
    faceDetection: { required: true, maxFaces: 1, minFaces: 1 }
  },
  {
    documentType: 'ID_CARD',
    expectedDocKey: 'kyc_id_back',
    minConfidence: 50,
    requiredFields: [],
    requiredPatterns: [
      'DATE OF BIRTH',
      'GENDER'
    ],
    forbiddenPatterns: [
      'SELFIE',
      'PHOTO',
      'PICTURE'
    ],
    faceDetection: {
      required: false
    }
  },
  {
    documentType: 'ID_CARD',
    expectedDocKey: 'kyc_id_hold',
    minConfidence: 55,
    requiredFields: [],
    requiredPatterns: [
      // Should detect BOTH the ID text AND a face
      'REPUBLIC OF NAMIBIA',  // ID should be visible
      'IDENTITY',
    ],
    forbiddenPatterns: [],
    faceDetection: {
      required: true,
      maxFaces: 1,
      minFaces: 1
    }
  },
  {
    documentType: 'SELFIE',
    expectedDocKey: 'kyc_selfie',
    minConfidence: 60,
    requiredFields: [],
    requiredPatterns: [],
    forbiddenPatterns: [
      'REPUBLIC OF NAMIBIA',
      'NATIONAL IDENTITY CARD',
      'SURNAME:',
      'ID NUMBER'
    ],
    faceDetection: {
      required: true,
      maxFaces: 1,
      minFaces: 1
    }
  },
  {
    documentType: 'ADDRESS_PROOF',
    expectedDocKey: 'proof_of_address',
    minConfidence: 50,
    requiredFields: ['address', 'date'],
    requiredPatterns: [
      'ADDRESS',
      'STREET',
      'CITY',
      'TOWN'
    ],
    forbiddenPatterns: [
      'SELFIE',
      'PHOTO',
      'PICTURE',
      'ID CARD'
    ],
    faceDetection: {
      required: false
    }
  },
  {
    documentType: 'PAYSLIP',
    expectedDocKey: 'payslip',
    minConfidence: 60,
    requiredFields: ['employer', 'amount', 'date'],
    requiredPatterns: [
      'PAYSLIP',
      'SALARY',
      'WAGE',
      'EMPLOYER',
      'GROSS',
      'NET'
    ],
    forbiddenPatterns: [
      'SELFIE',
      'PHOTO',
      'ID CARD'
    ],
    faceDetection: {
      required: false
    }
  },
  {
    documentType: 'BANK_STATEMENT',
    expectedDocKey: 'bank_statement',
    minConfidence: 60,
    requiredFields: ['bank', 'account', 'balance'],
    requiredPatterns: [
      'BANK',
      'ACCOUNT',
      'BALANCE',
      'STATEMENT'
    ],
    forbiddenPatterns: [
      'SELFIE',
      'PHOTO',
      'ID CARD'
    ],
    faceDetection: {
      required: false
    }
  }
];

// Document type detection patterns
const DOCUMENT_PATTERNS: Record<DocumentType, { patterns: string[]; confidence: number }> = {
  ID_CARD: {
    patterns: [
      'REPUBLIC OF NAMIBIA', 'NATIONAL IDENTITY CARD',
      'IDENTITY', 'CARD',
      'SURNAME', 'FIRST NAME',
      'DATE OF BIRTH', 'GENDER', 'CITIZENSHIP'
    ],
    confidence: 90
  },
  PASSPORT: {
    patterns: ['PASSPORT', 'REPUBLIC OF NAMIBIA', 'PASSPORT NO'],
    confidence: 85
  },
  DRIVER_LICENCE: {
    patterns: ['DRIVING LICENCE', 'DRIVER LICENCE', 'LICENCE NO', 'SURNAME', 'NAMES', 'DATE OF BIRTH'],
    confidence: 80
  },
  SELFIE: {
    patterns: [],
    confidence: 0 // Will be determined by face detection
  },
  ADDRESS_PROOF: {
    patterns: ['ADDRESS', 'STREET', 'CITY', 'TOWN', 'POSTAL'],
    confidence: 70
  },
  PAYSLIP: {
    patterns: ['PAYSLIP', 'SALARY', 'WAGE', 'EMPLOYER', 'GROSS', 'NET'],
    confidence: 75
  },
  BANK_STATEMENT: {
    patterns: ['BANK', 'ACCOUNT', 'BALANCE', 'STATEMENT', 'TRANSACTION'],
    confidence: 75
  },
  UNKNOWN: {
    patterns: [],
    confidence: 0
  }
};

export async function validateDocument(
  filePath: string,
  expectedDocKey: string,
  mimeType: string
): Promise<ValidationResult> {
  const errors: string[] = [];
  const warnings: string[] = [];
  const hints: string[] = [];
  let confidence = 0;
  let documentType: DocumentType = 'UNKNOWN';
  const extractedFields: Record<string, string> = {};

  try {
    // Step 1: OCR Analysis
    const ocrResult = await analyzeDocument({ kind: 'local', path: filePath });
    const text = ocrResult.text.toUpperCase();
    const tokens = tokenize(text);
    const tokenSet = new Set(tokens);
    hints.push(`OCR extracted ${text.length} characters`);

    // Step 2: Document Type Detection
    documentType = detectDocumentType(text, tokenSet);
    hints.push(`Detected document type: ${documentType}`);

    // Step 3: Find matching validation rule (prefer rule for detected type when multiple share the same key)
    const candidates = VALIDATION_RULES.filter(r => r.expectedDocKey === expectedDocKey);
    const rule = candidates.find(r => r.documentType === documentType) || candidates[0];
    if (!rule) {
      errors.push(`No validation rule found for document key: ${expectedDocKey}`);
      return {
        documentType: 'UNKNOWN',
        confidence: 0,
        isValid: false,
        errors,
        warnings,
        hints,
        extractedFields
      };
    }

    // Step 4: Check if detected type matches expected type
    if (rule.documentType !== documentType) {
      errors.push(`Document type mismatch: expected ${rule.documentType}, detected ${documentType}`);
      confidence -= 30;
    } else {
      confidence += 20;
    }

    // Step 5: Validate required patterns (token-based; phrases require all words)
    let patternMatches = 0;
    if (rule.requiredPatterns.length > 0) {
      for (const pattern of rule.requiredPatterns) {
        if (hasAllTokens(pattern, tokenSet)) {
          patternMatches++;
          hints.push(`Found required pattern: ${pattern}`);
        } else {
          warnings.push(`Missing required pattern: ${pattern}`);
        }
      }
      confidence += (patternMatches / rule.requiredPatterns.length) * 30;
    }

    // Step 6: Check forbidden patterns
    for (const pattern of rule.forbiddenPatterns) {
      if (hasAllTokens(pattern, tokenSet)) {
        errors.push(`Found forbidden pattern: ${pattern}`);
        confidence -= 20;
      }
    }

    // Step 7: Face Detection (if required)
    let selfieQualityPass = false;
    if (rule.faceDetection?.required) {
      try {
        const faceResult = await detectFaceQuality({ kind: 'local', path: filePath });
        
        if (!faceResult.hasFace) {
          errors.push('No faces detected in image');
          confidence -= 40;
        } else {
          confidence += 20;
          hints.push('Face detection passed: 1 face detected');
          
          // Additional quality checks
          if (faceResult.quality) {
            if (faceResult.quality.confidence && faceResult.quality.confidence < 90) {
              warnings.push(`Low face confidence: ${faceResult.quality.confidence}%`);
            }
            if (faceResult.quality.eyesOpen === false) {
              warnings.push('Eyes appear to be closed');
            }
            if (faceResult.quality.mouthOpen === true) {
              warnings.push('Mouth appears to be open');
            }

            // For selfies: accept when quality is reasonable (no text checks)
            if (expectedDocKey === 'kyc_selfie') {
              const brightness = Number(faceResult.quality.brightness ?? 0);
              const sharpness = Number(faceResult.quality.sharpness ?? 0);
              const eyesOpen = faceResult.quality.eyesOpen === true;
              if (brightness >= 35 && sharpness >= 20 && eyesOpen) {
                selfieQualityPass = true;
                hints.push(`Selfie quality pass (brightness=${brightness.toFixed?.(0) ?? brightness}, sharpness=${sharpness.toFixed?.(0) ?? sharpness})`);
              } else {
                warnings.push(`Selfie quality borderline (brightness=${brightness}, sharpness=${sharpness}, eyesOpen=${eyesOpen})`);
              }
            }
            
            // For id_hold: verify face is frontal and ID is visible
            if (expectedDocKey === 'kyc_id_hold') {
              const pose = faceResult.quality?.pose;
              if (pose) {
                // Check if face is reasonably frontal
                const yaw = Math.abs(pose.Yaw || 0);
                const pitch = Math.abs(pose.Pitch || 0);
                if (yaw > 25 || pitch > 25) {
                  warnings.push('Face pose not frontal - ensure you are facing the camera directly while holding ID');
                }
              }
              
              // Check if ID text is detected in image
              if (tokenSet.size < 10) {
                warnings.push('ID card not clearly visible in image - ensure ID is held close to face and text is readable');
              }
            }
          }
        }
      } catch (faceError) {
        warnings.push(`Face detection failed: ${faceError}`);
        confidence -= 10;
      }
    }

    // Step 8: Extract basic fields for validation
    extractBasicFields(text, extractedFields);

    // Step 9: Validate required fields (basic check)
    for (const field of rule.requiredFields) {
      if (extractedFields[field]) {
        hints.push(`Found required field: ${field}`);
      } else {
        warnings.push(`Missing required field: ${field}`);
      }
    }

    // Step 9.5: Type-specific hardening
    if (documentType === 'PASSPORT') {
      const mrz = extractMrzTD3(text);
      if (!mrz) {
        errors.push('missing_mrz');
      } else {
        const mrzOk = validateMrzTD3(mrz);
        if (!mrzOk.ok) {
          errors.push(`mrz_checksum_failed:${mrzOk.reason}`);
        } else {
          // Cross-check: ensure passport number present in text
          if (!hasAllTokens((mrzOk.docNumber ?? '').replace(/</g, ''), tokenSet)) warnings.push('passport_number_not_confident');
        }
      }
    }
    if (documentType === 'ID_CARD') {
      // Only enforce ID number presence/format on the FRONT of the ID card.
      if (expectedDocKey === 'kyc_id_front') {
        // Relax: accept alphanumeric ID numbers 8..16 after removing spaces/hyphens
        const raw = (extractedFields['idNumber'] || '').replace(/\s+/g, '').replace(/[-]/g, '');
        if (!raw || raw.length < 8 || raw.length > 16) {
          errors.push('invalid_id_number_format');
        } else {
          extractedFields['idNumber'] = raw;
        }
      }
      const dobIso = extractDobIso(text);
      if (dobIso) {
        const age = yearsSince(dobIso);
        if (age < 16) errors.push('age_below_minimum');
      }
    }
    if (documentType === 'DRIVER_LICENCE') {
      const licence = extractLicenceNumber(text);
      if (!licence || licence.replace(/\s+/g, '').length < 6) {
        errors.push('licence_number_missing_or_short');
      }
      const vs = extractLabelValue(text, 'VALIDITY START|VALID FROM|ISSUE DATE');
      const ve = extractLabelValue(text, 'VALIDITY END|EXPIRY|EXPIRES');
      const vsIso = parseDateFlex(vs);
      const veIso = parseDateFlex(ve);
      if (vsIso && veIso) {
        if (new Date(vsIso).getTime() >= new Date(veIso).getTime()) errors.push('validity_dates_invalid');
        if (new Date(veIso).getTime() < Date.now()) warnings.push('licence_expired');
      }
    }

    // Step 10: Final confidence calculation
    confidence = Math.max(0, Math.min(100, confidence));
    
    // Step 11: Determine validity
    let isValid = confidence >= rule.minConfidence && errors.length === 0;
    if (!isValid && errors.length === 0) {
      errors.push('low_confidence');
      isValid = false;
    }

    // Override for selfie: if a single face with reasonable quality is detected, accept
    if (expectedDocKey === 'kyc_selfie' && selfieQualityPass) {
      // Allow override when the only issue is low_confidence
      if (errors.length === 0 || (errors.length === 1 && errors[0] === 'low_confidence')) {
        // clear low_confidence if present
        if (errors.length === 1) errors.pop();
        isValid = true;
        confidence = Math.max(confidence, 85);
      }
    }

    return {
      documentType,
      confidence,
      isValid,
      errors,
      warnings,
      hints,
      extractedFields
    };

  } catch (error) {
    errors.push(`Validation failed: ${error}`);
    return {
      documentType: 'UNKNOWN',
      confidence: 0,
      isValid: false,
      errors,
      warnings,
      hints,
      extractedFields
    };
  }
}

function tokenize(text: string): string[] {
  return text
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function hasAllTokens(phrase: string, tokenSet: Set<string>): boolean {
  const parts = phrase.toUpperCase().split(/\s+/).filter(Boolean);
  return parts.every((p) => tokenSet.has(p));
}

function detectDocumentType(text: string, tokenSet: Set<string>): DocumentType {
  let bestMatch: DocumentType = 'UNKNOWN';
  let bestConfidence = 0;

  for (const [docType, config] of Object.entries(DOCUMENT_PATTERNS)) {
    if (docType === 'UNKNOWN') continue;
    
    let matches = 0;
    for (const pattern of config.patterns) {
      if (hasAllTokens(pattern, tokenSet)) {
        matches++;
      }
    }
    
    const confidence = (matches / config.patterns.length) * config.confidence;
    if (confidence > bestConfidence) {
      bestConfidence = confidence;
      bestMatch = docType as DocumentType;
    }
  }

  // Special case for selfie detection (no text patterns, relies on face detection)
  if (
    bestMatch === 'UNKNOWN' &&
    !tokenSet.has('REPUBLIC') &&
    !tokenSet.has('BANK') &&
    !tokenSet.has('PAYSLIP')
  ) {
    bestMatch = 'SELFIE';
  }

  return bestMatch;
}

function extractBasicFields(text: string, fields: Record<string, string>): void {
  // Extract common patterns
  const patterns = [
    { key: 'surname', regex: /SURNAME\s*[:\-]?\s*([A-Z\s]+)/i },
    { key: 'firstNames', regex: /FIRST NAME[S]?\s*[:\-]?\s*([A-Z\s]+)/i },
    { key: 'idNumber', regex: /ID\s*[:\-]?\s*([A-Z0-9\s]+)/i },
    { key: 'licenceNumber', regex: /LICEN[CS]E\s*(NO\.?|NUMBER)\s*[:\-]?\s*([A-Z0-9\s]+)/i },
    { key: 'passportNumber', regex: /PASSPORT\s*(NO\.?|NUMBER)\s*[:\-]?\s*([A-Z0-9\s]+)/i },
    { key: 'givenNames', regex: /GIVEN NAME[S]?\s*[:\-]?\s*([A-Z\s]+)/i },
    { key: 'dob', regex: /DATE OF BIRTH\s*[:\-]?\s*([A-Z0-9\s\/\-]+)/i },
    { key: 'address', regex: /ADDRESS\s*[:\-]?\s*([A-Z0-9\s,]+)/i },
    { key: 'date', regex: /DATE\s*[:\-]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})/i },
    { key: 'employer', regex: /EMPLOYER\s*[:\-]?\s*([A-Z\s]+)/i },
    { key: 'bank', regex: /BANK\s*[:\-]?\s*([A-Z\s]+)/i },
    { key: 'account', regex: /ACCOUNT\s*[:\-]?\s*([A-Z0-9\s]+)/i },
    { key: 'balance', regex: /BALANCE\s*[:\-]?\s*([A-Z0-9\s,\.]+)/i }
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern.regex);
    if (match && match[1]) {
      let value = match[1].trim();
      if (pattern.key === 'idNumber') {
        // Normalize ID number: remove all whitespace
        value = value.replace(/\s+/g, '');
      }
      fields[pattern.key] = value;
    }
  }
}

// Helpers for hardening
function extractMrzTD3(text: string): { line1: string; line2: string } | null {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+$/g, ''));
  const candidates: string[] = [];
  for (const l of lines) {
    const s = l.replace(/\s+/g, '');
    if (s.length >= 40 && /</.test(s)) candidates.push(s);
  }
  for (let i = 0; i < candidates.length - 1; i++) {
    const curr = candidates[i] ?? '';
    const next = candidates[i + 1] ?? '';
    if (curr.length >= 40 && next.length >= 40) {
      const line1 = curr.padEnd(44, '<').slice(0, 44);
      const line2 = next.padEnd(44, '<').slice(0, 44);
      return { line1, line2 };
    }
  }
  return null;
}

function mrzValue(c: string): number {
  if (c >= '0' && c <= '9') return c.charCodeAt(0) - 48;
  if (c >= 'A' && c <= 'Z') return c.charCodeAt(0) - 55;
  if (c === '<') return 0;
  return 0;
}
function mrzCheck(s: string, check: string): boolean {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    const weight = weights[i % weights.length] as number;
    sum += mrzValue(s.charAt(i)) * weight;
  }
  return String(sum % 10) === (check ?? '');
}
function validateMrzTD3(mrz: { line1: string; line2: string }): { ok: boolean; reason?: string; docNumber?: string } {
  const l2 = mrz.line2;
  const docNumber = l2.slice(0, 9);
  const docCheck = l2.slice(9, 10);
  const dob = l2.slice(13, 19);
  const dobCheck = l2.slice(19, 20);
  const exp = l2.slice(21, 27);
  const expCheck = l2.slice(27, 28);
  const personal = l2.slice(28, 42);
  const personalCheck = l2.slice(42, 43);
  const composite = docNumber + docCheck + dob + dobCheck + exp + expCheck + personal + personalCheck;
  const compositeCheck = l2.slice(43, 44);
  if (!mrzCheck(docNumber, docCheck)) return { ok: false, reason: 'doc_number' };
  if (!mrzCheck(dob, dobCheck)) return { ok: false, reason: 'dob' };
  if (!mrzCheck(exp, expCheck)) return { ok: false, reason: 'expiry' };
  if (!mrzCheck(personal, personalCheck)) return { ok: false, reason: 'personal' };
  if (!mrzCheck(composite, compositeCheck)) return { ok: false, reason: 'composite' };
  return { ok: true, docNumber };
}

function extractLicenceNumber(text: string): string | null {
  const m = text.match(/LICEN[CS]E\s*(NO\.?|NUMBER)\s*[:\-]?\s*([A-Z0-9\s]+)/i);
  return m?.[2]?.trim() || null;
}
function extractLabelValue(text: string, label: string): string | null {
  const re = new RegExp(`${label}\\s*[:\\-]?\\s*(.+)`, 'i');
  const m = text.match(re);
  if (!m) return null;
  const group = m[1];
  if (typeof group !== 'string') return null;
  const first = (group || '').split(/\r?\n/).shift() ?? '';
  return first.trim();
}
function parseDateFlex(s: string | null): string | null {
  const t = (s ?? '').trim().toUpperCase();
  if (!t) return null;
  let m = t.match(/^(\d{2})[\/-](\d{2})[\/-](\d{4})$/);
  if (m) {
    const [, d1 = '', d2 = '', d3 = ''] = m;
    return `${d3}-${d2}-${d1}`;
  }
  m = t.match(/^(\d{4})[\/-](\d{2})[\/-](\d{2})$/);
  if (m) {
    const [, y = '', mm = '', dd = ''] = m;
    return `${y}-${mm}-${dd}`;
  }
  return null;
}
function extractDobIso(text: string): string | null {
  const m = text.match(/DATE OF BIRTH\s*[:\-]?\s*(\d{1,2}[\/-]\d{1,2}[\/-]\d{2,4}|\d{2}\s+[A-Z]{3}\s+\d{2,4})/i);
  if (!m) return null;
  const raw = (m[1] ?? '').toUpperCase();
  let k = raw.match(/^(\d{2})[\/-](\d{2})[\/-](\d{2,4})$/);
  if (k) {
    const yraw = k[3] ?? '';
    const yy = yraw.length === 2 ? (Number(yraw) + 1900) : Number(yraw);
    return `${yy}-${k[2]}-${k[1]}`;
  }
  const n = raw.match(/^(\d{1,2})\s+([A-Z]{3})\s+(\d{2,4})$/);
  if (n) {
    const months: Record<string, string> = { JAN:'01', FEB:'02', MAR:'03', APR:'04', MAY:'05', JUN:'06', JUL:'07', AUG:'08', SEP:'09', OCT:'10', NOV:'11', DEC:'12' };
    const monthKey = n[2] as keyof typeof months | undefined;
    const mm = monthKey ? months[monthKey] : '01';
    const yraw = n[3] ?? '';
    const yy = yraw.length === 2 ? (Number(yraw) + 1900) : Number(yraw);
    const day = String(n[1] ?? '').padStart(2, '0');
    return `${yy}-${mm}-${day}`;
  }
  return null;
}
function yearsSince(iso: string): number {
  const d = new Date(iso);
  const now = new Date();
  let y = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) y--;
  return y;
}

// Batch validation for multiple documents
export async function validateDocuments(
  documents: Array<{ filePath: string; docKey: string; mimeType: string }>
): Promise<Record<string, ValidationResult>> {
  const results: Record<string, ValidationResult> = {};
  
  for (const doc of documents) {
    results[doc.docKey] = await validateDocument(doc.filePath, doc.docKey, doc.mimeType);
  }
  
  return results;
}
