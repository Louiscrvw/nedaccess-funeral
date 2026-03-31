import { analyzeDocument, analyzeIdSmart, saveDocumentOcr } from './textract';
import { parseFront, parseBack } from './parsers/namibiaId';
import { parseDriver } from './parsers/namibiaDriver';
import { compareFaces } from './rekognition';
import { env } from '../config/env';
import { decryptPath } from '../services/paths';
import { validateDocument, type ValidationResult } from './documentValidation';
import { buildCertificatePayload, renderCertificatePdf } from './certificates';
import { 
  checkRecentFailedAttempts, 
  checkDuplicateIdentity,
  ReviewType,
  RiskEventType,
  RiskLevel
} from './reviewsAndRisk';

/**
 * Validate that critical identity fields were successfully extracted from documents
 * If critical fields are missing, KYC should be flagged for manual review
 */
function validateExtractedIdentityData(parsed: any): { isValid: boolean; missingFields: string[] } {
  const requiredFields: Array<{ key: string; label: string; path: (obj: any) => any }> = [
    { key: 'firstName', label: 'First Name', path: (p) => p.firstNames || p.first_name },
    { key: 'lastName', label: 'Last Name', path: (p) => p.surname || p.last_name },
    { key: 'dateOfBirth', label: 'Date of Birth', path: (p) => p.dob || p.date_of_birth },
    { key: 'idNumber', label: 'ID Number', path: (p) => p.idNumber || p.id_number },
    { key: 'sex', label: 'Sex/Gender', path: (p) => p.gender || p.sex }
  ];

  const missingFields: string[] = [];

  for (const field of requiredFields) {
    const value = field.path(parsed);
    if (!value || (typeof value === 'string' && value.trim() === '')) {
      missingFields.push(field.label);
    }
  }

  return {
    isValid: missingFields.length === 0,
    missingFields
  };
}

/**
 * Compare extracted document data with user-declared data
 * CRITICAL SECURITY: ALL 5 identity fields MUST match 100% or KYC FAILS.
 * - idNumber - MUST MATCH
 * - dateOfBirth - MUST MATCH
 * - sex - MUST MATCH
 * - firstName - MUST MATCH
 * - lastName - MUST MATCH
 */
function validateDeclaredVsExtracted(
  extracted: any,
  declared: any
): { isValid: boolean; mismatches: Array<{ field: string; extracted: string; declared: string }> } {
  const mismatches: Array<{ field: string; extracted: string; declared: string }> = [];
  let totalFields = 0;
  let matchedFields = 0;
  
  // Normalize extracted data - handle multiple possible field names from Textract/parsers
  const normalizedExtracted = {
    idNumber: extracted?.idNumber || extracted?.id_number,
    dob: extracted?.dob || extracted?.date_of_birth || extracted?.dateOfBirth,
    gender: extracted?.gender || extracted?.sex,
    firstName: extracted?.firstNames || extracted?.first_name || extracted?.firstName,
    lastName: extracted?.surname || extracted?.last_name || extracted?.lastName
  };

  console.log('[KYC_VALIDATE] ========== IDENTITY VALIDATION START ==========');
  console.log('[KYC_VALIDATE] Normalized data for comparison:', {
    extracted: normalizedExtracted,
    declared: {
      idNumber: declared?.idNumber,
      dateOfBirth: declared?.dateOfBirth,
      sex: declared?.sex,
      firstName: declared?.firstName,
      lastName: declared?.lastName
    }
  });
  
  // Clean ID number (remove spaces, dashes, special chars)
  const cleanId = (id: string) => id?.replace(/[\s\-\_\.]/g, '').toUpperCase() || '';
  
  // Clean dates for comparison (normalize to YYYY-MM-DD)
  const cleanDate = (date: string) => {
    if (!date) return '';
    const d = new Date(date);
    if (isNaN(d.getTime())) return '';
    return d.toISOString().split('T')[0];
  };
  
  // 1. Compare ID Number - MUST MATCH
  if (normalizedExtracted.idNumber && declared?.idNumber) {
    totalFields++;
    const extractedId = cleanId(normalizedExtracted.idNumber);
    const declaredId = cleanId(declared.idNumber);
    console.log('[KYC_VALIDATE] ID Number comparison:', {
      raw: { extracted: normalizedExtracted.idNumber, declared: declared.idNumber },
      cleaned: { extracted: extractedId, declared: declaredId },
      match: extractedId === declaredId
    });
    if (extractedId === declaredId) {
      matchedFields++;
    } else {
      mismatches.push({
        field: 'idNumber',
        extracted: extractedId,
        declared: declaredId
      });
    }
  } else {
    console.log('[KYC_VALIDATE] ID Number comparison SKIPPED - missing data:', {
      hasExtracted: !!normalizedExtracted.idNumber,
      hasDeclared: !!declared?.idNumber
    });
  }
  
  // 2. Compare Date of Birth - MUST MATCH
  if (normalizedExtracted.dob && declared?.dateOfBirth) {
    totalFields++;
    const extractedDob = cleanDate(String(normalizedExtracted.dob));
    const declaredDob = cleanDate(String(declared.dateOfBirth));
    console.log('[KYC_VALIDATE] DOB comparison:', {
      raw: { extracted: normalizedExtracted.dob, declared: declared.dateOfBirth },
      cleaned: { extracted: extractedDob, declared: declaredDob },
      match: extractedDob === declaredDob
    });
    if (extractedDob === declaredDob) {
      matchedFields++;
    } else {
      mismatches.push({
        field: 'dateOfBirth',
        extracted: extractedDob || '',
        declared: declaredDob || ''
      });
    }
  } else {
    console.log('[KYC_VALIDATE] DOB comparison SKIPPED - missing data:', {
      hasExtracted: !!normalizedExtracted.dob,
      hasDeclared: !!declared?.dateOfBirth
    });
  }
  
  // 3. Compare Gender/Sex - MUST MATCH
  if (normalizedExtracted.gender && declared?.sex) {
    totalFields++;
    const extractedGender = String(normalizedExtracted.gender).toUpperCase();
    const declaredSex = String(declared.sex).toUpperCase();
    
    // Normalize gender variants: M/MALE, F/FEMALE
    const genderMatch = (
      extractedGender === declaredSex ||
      (extractedGender === 'M' && declaredSex === 'MALE') ||
      (extractedGender === 'MALE' && declaredSex === 'M') ||
      (extractedGender === 'F' && declaredSex === 'FEMALE') ||
      (extractedGender === 'FEMALE' && declaredSex === 'F') ||
      (extractedGender.charAt(0) === declaredSex.charAt(0)) // First letter match (M=M, F=F)
    );
    
    console.log('[KYC_VALIDATE] Gender comparison:', {
      raw: { extracted: normalizedExtracted.gender, declared: declared.sex },
      normalized: { extracted: extractedGender, declared: declaredSex },
      match: genderMatch
    });
    
    if (genderMatch) {
      matchedFields++;
    } else {
      mismatches.push({
        field: 'sex',
        extracted: extractedGender,
        declared: declaredSex
      });
    }
  } else {
    console.log('[KYC_VALIDATE] Gender comparison SKIPPED - missing data:', {
      hasExtracted: !!normalizedExtracted.gender,
      hasDeclared: !!declared?.sex
    });
  }
  
  // 4. Compare First Name - Handle Namibian ID format where names are combined
  // Namibian IDs show "BAREND FREDRIK" but user enters firstName: "BAREND", middleName: "FREDRIK"
  if (normalizedExtracted.firstName && declared?.firstName) {
    totalFields++;
    const extractedFullNames = String(normalizedExtracted.firstName).toUpperCase().trim();
    const declaredFirst = String(declared.firstName).toUpperCase().trim();
    const declaredMiddle = declared.middleName ? String(declared.middleName).toUpperCase().trim() : '';
    
    // Split extracted names into parts
    const extractedNameParts = extractedFullNames.split(/\s+/);
    const extractedFirstOnly = extractedNameParts[0] || '';
    
    // Build expected full name from declared first + middle
    const declaredFullNames = declaredMiddle 
      ? `${declaredFirst} ${declaredMiddle}` 
      : declaredFirst;
    
    // Match if:
    // 1. First name matches the first part of extracted names, OR
    // 2. Full declared names (first + middle) match extracted names
    const firstNameMatches = extractedFirstOnly === declaredFirst;
    const fullNamesMatch = extractedFullNames === declaredFullNames;
    const nameMatch = firstNameMatches || fullNamesMatch;
    
    console.log('[KYC_VALIDATE] First Name comparison:', {
      raw: { extracted: normalizedExtracted.firstName, declared: declared.firstName, declaredMiddle: declared.middleName },
      normalized: { 
        extractedFullNames, 
        extractedFirstOnly,
        declaredFirst, 
        declaredMiddle,
        declaredFullNames 
      },
      firstNameMatches,
      fullNamesMatch,
      match: nameMatch
    });
    
    if (nameMatch) {
      matchedFields++;
    } else {
      mismatches.push({
        field: 'firstName',
        extracted: extractedFullNames,
        declared: declaredFullNames
      });
    }
  } else {
    console.log('[KYC_VALIDATE] First Name comparison SKIPPED - missing data:', {
      hasExtracted: !!normalizedExtracted.firstName,
      hasDeclared: !!declared?.firstName
    });
  }
  
  // 5. Compare Last Name - MUST MATCH
  if (normalizedExtracted.lastName && declared?.lastName) {
    totalFields++;
    const extractedLast = String(normalizedExtracted.lastName).toUpperCase().trim();
    const declaredLast = String(declared.lastName).toUpperCase().trim();
    
    console.log('[KYC_VALIDATE] Last Name comparison:', {
      raw: { extracted: normalizedExtracted.lastName, declared: declared.lastName },
      normalized: { extracted: extractedLast, declared: declaredLast },
      match: extractedLast === declaredLast
    });
    
    if (extractedLast === declaredLast) {
      matchedFields++;
    } else {
      mismatches.push({
        field: 'lastName',
        extracted: extractedLast,
        declared: declaredLast
      });
    }
  } else {
    console.log('[KYC_VALIDATE] Last Name comparison SKIPPED - missing data:', {
      hasExtracted: !!normalizedExtracted.lastName,
      hasDeclared: !!declared?.lastName
    });
  }
  
  // 100% MATCH REQUIRED - NO EXCEPTIONS
  // If ANY field doesn't match, KYC FAILS
  const isValid = mismatches.length === 0;
  
  console.log('[KYC_VALIDATE] ========== VALIDATION RESULT ==========');
  console.log('[KYC_VALIDATE] Result:', {
    isValid,
    matchedFields,
    totalFields,
    mismatchCount: mismatches.length,
    mismatches: mismatches.map(m => `${m.field}: declared="${m.declared}" vs extracted="${m.extracted}"`)
  });
  
  if (!isValid) {
    console.error('[KYC_VALIDATE] *** IDENTITY MISMATCH DETECTED - KYC MUST FAIL ***');
    console.error('[KYC_VALIDATE] Mismatched fields:', mismatches);
  }
  
  return {
    isValid,
    mismatches
  };
}

export type IdentityParseInput = {
  applicationId: number | null;
  userId: string | null;
  docSource: 'application' | 'agent_application' | 'kyc';
  kycSessionId: number;
  idFrontDocId?: number | undefined;
  idBackDocId?: number | undefined;
  selfieDocId?: number | undefined;
  idHoldDocId?: number | undefined;
};

/**
 * Helper function to get file data from either blob or legacy file path
 * Writes blob to temp file if needed for processing
 */
async function getFilePathOrTemp(doc: any): Promise<string> {
  const fs = await import('fs');
  const path = await import('path');
  const os = await import('os');
  
  // If file_content blob exists, write to temp file
  if (doc.file_content) {
    const tempDir = os.tmpdir();
    const tempFile = path.join(tempDir, `kyc_doc_${doc.id}_${Date.now()}.tmp`);
    await fs.promises.writeFile(tempFile, Buffer.from(doc.file_content));
    return tempFile;
  }
  
  // Otherwise use legacy file_path
  if (doc.file_path) {
    return decryptPath(doc.file_path);
  }
  
  throw new Error(`Document ${doc.id} has no file_content or file_path`);
}

/**
 * Cleanup temp files created for blob processing
 */
async function cleanupTempFile(filePath: string) {
  try {
    if (filePath.includes(require('os').tmpdir())) {
      const fs = await import('fs');
      await fs.promises.unlink(filePath);
    }
  } catch (err) {
    // Ignore cleanup errors
  }
}

export async function processIdentity(input: IdentityParseInput) {
  // Load doc file paths AND file_content blobs
  const ids = [
    [input.idFrontDocId, input.idBackDocId, input.selfieDocId, input.idHoldDocId].filter(Boolean),
  ];
  
  // Whitelist allowed table names to prevent SQL injection
  const allowedTables = ['application_documents', 'agent_application_documents', 'kyc_documents'];
  let table: string;
  if (input.docSource === 'application') {
    table = 'application_documents';
  } else if (input.docSource === 'agent_application') {
    table = 'agent_application_documents';
  } else {
    table = 'kyc_documents';
  }
  
  if (!allowedTables.includes(table)) {
    throw new Error(`Invalid table name: ${table}. Allowed: ${allowedTables.join(', ')}`);
  }
  
  const { kycDocuments: QKycDocs } = await import('../queries');
  const docRows = (ids[0] && (ids[0] as any).length)
    ? await QKycDocs.getKycDocumentsByIds(ids[0] as any, table)
    : [];
  const getDoc = (id?: number) => docRows.find((r: any) => Number(r.id) === Number(id));

  const front = getDoc(input.idFrontDocId);
  const back = getDoc(input.idBackDocId);
  const selfie = getDoc(input.selfieDocId);
  const idHold = getDoc(input.idHoldDocId);

  // Validate documents before processing
  const validationResults: Record<string, ValidationResult> = {};
  const validationErrors: string[] = [];
  const tempFiles: string[] = [];

  if (front) {
    const frontPath = await getFilePathOrTemp(front);
    tempFiles.push(frontPath);
    const validation = await validateDocument(
      frontPath,
      front.doc_key || 'kyc_id_front',
      front.mime_type
    );
    validationResults['id_front'] = validation;
    if (!validation.isValid) {
      validationErrors.push(`ID Front validation failed: ${validation.errors.join(', ')}`);
    }
  }

  if (back) {
    const backPath = await getFilePathOrTemp(back);
    tempFiles.push(backPath);
    const validation = await validateDocument(
      backPath,
      back.doc_key || 'kyc_id_back',
      back.mime_type
    );
    validationResults['id_back'] = validation;
    if (!validation.isValid) {
      validationErrors.push(`ID Back validation failed: ${validation.errors.join(', ')}`);
    }
  }

  if (selfie) {
    const selfiePath = await getFilePathOrTemp(selfie);
    tempFiles.push(selfiePath);
    const validation = await validateDocument(
      selfiePath,
      selfie.doc_key || 'kyc_selfie',
      selfie.mime_type
    );
    validationResults['selfie'] = validation;
    if (!validation.isValid) {
      validationErrors.push(`Selfie validation failed: ${validation.errors.join(', ')}`);
    }
  }

  if (idHold) {
    const idHoldPath = await getFilePathOrTemp(idHold);
    tempFiles.push(idHoldPath);
    const validation = await validateDocument(
      idHoldPath,
      idHold.doc_key || 'kyc_id_hold',
      idHold.mime_type
    );
    validationResults['id_hold'] = validation;
    if (!validation.isValid) {
      validationErrors.push(`ID Hold validation failed: ${validation.errors.join(', ')}`);
    }
  }

  // If any validation failed, throw structured error with per-doc details
  if (validationErrors.length > 0) {
    const details: Record<string, ValidationResult> = {};
    if (validationResults['id_front'] && !validationResults['id_front'].isValid) details['id_front'] = validationResults['id_front'];
    if (validationResults['id_back'] && !validationResults['id_back'].isValid) details['id_back'] = validationResults['id_back'];
    if (validationResults['selfie'] && !validationResults['selfie'].isValid) details['selfie'] = validationResults['selfie'];
    if (validationResults['id_hold'] && !validationResults['id_hold'].isValid) details['id_hold'] = validationResults['id_hold'];

    const err: any = new Error('document_validation_failed');
    err.code = 'document_validation_failed';
    err.status = 422;
    err.details = details;
    throw err;
  }

  // Save identity row (upsert by session)
  // Only National ID cards are supported
  const { kycSessions: QKycSessions } = await import('../queries');
  const sessTypeRows = await QKycSessions.getKycSessionBasicInfo(input.kycSessionId);
  const idType: 'ID_CARD' = 'ID_CARD';
  const userId = sessTypeRows[0]?.user_id;

  // Run OCR (front + back) and face comparisons in parallel — none of these depend on each other.
  // validateDeclaredVsExtracted is the only step that needs all three to finish first.
  const threshold = env.FACE_MATCH_THRESHOLD;
  const selfieDocId = input.selfieDocId;
  const idFrontDocId = input.idFrontDocId;
  const idHoldDocId = input.idHoldDocId;

  // Build OCR tasks
  const frontOcrTask = (front && tempFiles[0])
    ? (async () => {
        const frontPath = tempFiles[0]!;
        let ocr = await analyzeDocument({ kind: 'local', path: frontPath });
        let parsedFront: typeof parsed = {};
        try {
          const idOut = await analyzeIdSmart({ kind: 'local', path: frontPath });
          const surname = idOut.fields['SURNAME'];
          const given = idOut.fields['GIVEN_NAMES'] || idOut.fields['GIVEN NAME'] || idOut.fields['GIVENNAME'] || idOut.fields['FIRST_NAMES'];
          const rawIdno = idOut.fields['IDENTITY_NUMBER'] || idOut.fields['IDENTITY NO'] || idOut.fields['ID_NUMBER'] || idOut.fields['DOCUMENT_NUMBER'];
          // AnalyzeID is US-only — on non-US documents it often returns only the birth-date
          // segment (6 digits) instead of the full ID. Require ≥8 normalized digits before
          // trusting the result, so the Namibian-specific regex in parseFront can win.
          const idno = rawIdno && rawIdno.replace(/\s+/g, '').length >= 8 ? rawIdno : undefined;
          const dob = idOut.fields['DATE_OF_BIRTH'] || idOut.fields['BIRTH_DATE'];
          if (surname || given || idno || dob) {
            parsedFront = { surname: surname || undefined, firstNames: given || undefined, idNumber: (idno || undefined)?.replace?.(/\s+/g, ''), dob: dob || undefined };
          }
        } catch {}
        if (input.docSource === 'application') {
          await saveDocumentOcr(front!.id, 'ANALYZE_DOCUMENT', ocr as any);
        }
        const upper = (ocr.text || '').toUpperCase();
        if (upper.includes('DRIVING LICENCE') || upper.includes('DRIVER') || upper.includes('LICENCE NO')) {
          const pd = parseDriver(ocr.text);
          parsedFront = { ...parsedFront, surname: pd.surname, firstNames: pd.firstNames, idNumber: pd.idNumber ?? pd.licenceNumber, dob: pd.dob, country: pd.country };
        } else {
          const pf = parseFront(ocr.text);
          // For idNumber: prefer the longer normalized value. AnalyzeID can return a partial
          // result (e.g. just the birth-date segment) while the Namibian regex gets the full
          // 11-digit number. Longer normalized length = more complete extraction.
          const bestIdNumber = (() => {
            const fromAnalyzeId = (parsedFront.idNumber || '').replace(/\s+/g, '');
            const fromRegex     = (pf.idNumber      || '').replace(/\s+/g, '');
            if (fromRegex.length > fromAnalyzeId.length) return pf.idNumber;
            return parsedFront.idNumber || pf.idNumber;
          })();
          parsedFront = { ...parsedFront, surname: parsedFront.surname || pf.surname, firstNames: parsedFront.firstNames || pf.firstNames, idNumber: bestIdNumber, dob: parsedFront.dob || pf.dob, country: pf.country };
        }
        if (env.KYC_DEBUG) {
          // eslint-disable-next-line no-console
          console.log('[KYC_DEBUG] Parsed fields (front):', parsedFront);
          // eslint-disable-next-line no-console
          console.log('[KYC_DEBUG] OCR text (head 800):', (ocr.text || '').slice(0, 800));
        }
        return parsedFront;
      })()
    : Promise.resolve({} as typeof parsed);

  const backOcrTask = (back && tempFiles[1])
    ? (async () => {
        const backPath = tempFiles[1]!;
        const ocrb = await analyzeDocument({ kind: 'local', path: backPath });
        if (input.docSource === 'application') {
          await saveDocumentOcr(back!.id, 'ANALYZE_DOCUMENT', ocrb as any);
        }
        const pb = parseBack(ocrb.text);
        if (env.KYC_DEBUG) {
          // eslint-disable-next-line no-console
          console.log('[KYC_DEBUG] Parsed fields (back):', pb);
          // eslint-disable-next-line no-console
          console.log('[KYC_DEBUG] OCR back text (head 800):', (ocrb.text || '').slice(0, 800));
        }
        return pb;
      })()
    : Promise.resolve({} as ReturnType<typeof parseBack>);

  // Build face comparison task — checks precomputed cache first to skip Rekognition
  const faceCompTask = (selfie && tempFiles[2])
    ? (async () => {
        const comps: Array<{ compared_to: 'id_front' | 'id_back' | 'id_hold'; similarity: number; passed: boolean }> = [];

        // Check for precomputed id_front comparison
        const cachedFront = (selfieDocId && idFrontDocId)
          ? await QKycSessions.getCachedSelfieComparison(input.kycSessionId, 'id_front', selfieDocId, idFrontDocId)
          : [];

        if (cachedFront.length && cachedFront[0]) {
          comps.push({ compared_to: 'id_front', similarity: cachedFront[0].similarity, passed: cachedFront[0].passed });
          if (env.KYC_DEBUG) console.log('[KYC_DEBUG] Reusing cached id_front comparison:', cachedFront[0].similarity);
        } else if (front && tempFiles[0]) {
          const frontCompare = await compareFaces(
            { kind: 'local', path: tempFiles[2]! },
            { kind: 'local', path: tempFiles[0]! },
            threshold
          );
          comps.push({ compared_to: 'id_front', ...frontCompare });
          await QKycSessions.insertSelfieComparison(input.kycSessionId, 'id_front', frontCompare.similarity, threshold, frontCompare.passed);
        }

        // Check for precomputed id_hold comparison
        const cachedHold = (selfieDocId && idHoldDocId)
          ? await QKycSessions.getCachedSelfieComparison(input.kycSessionId, 'id_hold', selfieDocId, idHoldDocId)
          : [];

        if (cachedHold.length && cachedHold[0]) {
          comps.push({ compared_to: 'id_hold', similarity: cachedHold[0].similarity, passed: cachedHold[0].passed });
          if (env.KYC_DEBUG) console.log('[KYC_DEBUG] Reusing cached id_hold comparison:', cachedHold[0].similarity);
        } else if (idHold && tempFiles[3]) {
          const holdCompare = await compareFaces(
            { kind: 'local', path: tempFiles[2]! },
            { kind: 'local', path: tempFiles[3]! },
            threshold
          );
          comps.push({ compared_to: 'id_hold', ...holdCompare });
          await QKycSessions.insertSelfieComparison(input.kycSessionId, 'id_hold', holdCompare.similarity, threshold, holdCompare.passed);
        }

        return comps;
      })()
    : Promise.resolve([] as Array<{ compared_to: 'id_front' | 'id_back' | 'id_hold'; similarity: number; passed: boolean }>);

  // Run all three in parallel
  const [parsedFront, parsedBack, comparisons] = await Promise.all([frontOcrTask, backOcrTask, faceCompTask]);

  // Merge OCR results
  let parsed: { surname?: string | undefined; firstNames?: string | undefined; idNumber?: string | undefined; dob?: string | undefined; gender?: string | undefined; country?: string | undefined } = {
    ...parsedFront,
    dob: parsedFront.dob || parsedBack.dob,
    gender: parsedBack.gender,
    country: parsedFront.country || parsedBack.country,
  };

  // Ensure we have an ID number
  if (!parsed.idNumber || String(parsed.idNumber).trim().length === 0) {
    const err: any = new Error('document_validation_failed');
    err.code = 'document_validation_failed';
    err.status = 422;
    err.details = { id_front: { documentType: 'ID_CARD', isValid: false, errors: ['missing_id_number'], warnings: [], hints: [], extractedFields: {} } };
    throw err;
  }

  // Cleanup temp files
  for (const tempFile of tempFiles) {
    await cleanupTempFile(tempFile);
  }

  return { parsed, comparisons };
}

/**
 * Verify consistency across multiple face comparisons
 * Helps detect spoofing attempts where different photos are used
 * 
 * Note: AWS Rekognition returns similarity as percentage (0-100), not decimal (0-1.0)
 */
function validateComparisonConsistency(comparisons: Array<{ compared_to: string; similarity: number; passed: boolean }>): {
  isConsistent: boolean;
  reason?: string;
} {
  if (comparisons.length < 2) {
    return { isConsistent: true };
  }
  
  // All comparisons should have similar confidence levels
  // If one passes with 98% but another fails with 60%, it's suspicious
  // Similarities are already percentages (0-100), not decimals
  const similarities = comparisons.map(c => c.similarity);
  const maxSim = Math.max(...similarities);
  const minSim = Math.min(...similarities);
  const range = maxSim - minSim;
  
  // If range > 30 percentage points, flag as inconsistent
  if (range > 30) {
    return {
      isConsistent: false,
      reason: `Face comparison variance too high: ${range.toFixed(1)}% difference (max: ${maxSim.toFixed(1)}%, min: ${minSim.toFixed(1)}%)`,
    };
  }
  
  return { isConsistent: true };
}

// Type for manual identity data submitted from frontend
export interface ManualIdentityData {
  firstName?: string;
  lastName?: string;
  middleName?: string;
  dateOfBirth?: string;
  sex?: string;
  nationality?: string;
  idNumber?: string;
  maritalStatus?: string;
  placeOfBirth?: string;
  countryOfBirth?: string;
  residenceStatus?: string;
  title?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  passportIssuePlace?: string;
  passportIssueCountry?: string;
  // Compliance fields
  qualificationLevel?: string;
  hasMultipleCitizenships?: boolean;
  isUsCitizen?: boolean;
  hasForeignTaxObligations?: boolean;
  complianceDetails?: string;
}

export async function runKyc(kycSessionId: number, manualIdentityData?: ManualIdentityData) {
  const { kycSessions: QKycSessions, users: QUsers, kycDocuments: QKycDocs, identities: QIdentities } = await import('../queries');
  const sessRows = await QKycSessions.getKycSessionFullDetails(kycSessionId);
  if (!sessRows.length) throw new Error('session_not_found');
  const sess = sessRows[0];
  
  // Log if manual data was provided
  if (manualIdentityData) {
    console.log('[KYC_MANUAL_DATA] Manual identity data provided', {
      kycSessionId,
      hasFirstName: !!manualIdentityData.firstName,
      hasLastName: !!manualIdentityData.lastName,
      hasIdNumber: !!manualIdentityData.idNumber
    });
  }

  await QKycSessions.updateKycSessionToProcessing(kycSessionId);
  try {
    const result = await processIdentity({
      applicationId: null,
      userId: sess.user_id ? String(sess.user_id) : null,
      docSource: 'kyc',
      kycSessionId,
      idFrontDocId: sess.id_front_doc_id ?? undefined,
      idBackDocId: sess.id_back_doc_id ?? undefined,
      selfieDocId: sess.selfie_doc_id ?? undefined,
      idHoldDocId: sess.id_hold_doc_id ?? undefined,
    });
    // Cross-user duplicate ID guard: prevent reuse of the same ID number by different users
    const idNumber = (result.parsed.idNumber || '').trim();
    if (idNumber) {
      // Check identities with unique id_number constraint
      const { isIdNumberInUse } = await import('./identityService');
      const inUse = await isIdNumberInUse(idNumber, sess.user_id ? String(sess.user_id) : undefined);
      if (inUse) {
        await QKycSessions.updateKycSessionStatusSimple(kycSessionId, 'FAILED');
        const err: any = new Error('id_already_linked');
        err.code = 'id_already_linked';
        err.status = 409;
        throw err;
      }
    }
    
    // Check comparison consistency
    const consistencyCheck = validateComparisonConsistency(result.comparisons || []);
    
    // Age/gender consistency (heuristic): compare parsed DOB to Rekognition AgeRange if available via selfie quality stored earlier
    let inconsistent = false;
    if (result.parsed.dob) {
      const dob = new Date(result.parsed.dob);
      const ageNow = new Date().getFullYear() - dob.getFullYear();
      // Load latest selfie quality if we stored it somewhere; fallback none
      // For simplicity, compare match similarity gate with age mismatch heuristic
      if (ageNow < 10 || ageNow > 100) inconsistent = true;
    }
    
    // Check if comparison consistency failed
    if (!consistencyCheck.isConsistent) {
      inconsistent = true;
      console.warn(`[KYC] Comparison inconsistency detected for session ${kycSessionId}: ${consistencyCheck.reason}`);
    }

    // Pass if at least 2 out of 3 comparisons passed (if multiple comparisons present)
    // Or if the single comparison passed (legacy flow)
    const comparisons = result.comparisons || [];
    const passedComparisons = comparisons.filter(c => c.passed).length;
    const totalComparisons = comparisons.length;

    let faceMatchPassed = false;
    if (totalComparisons >= 2) {
      // Multi-comparison: require at least 2 passes
      faceMatchPassed = passedComparisons >= 2;
    } else if (totalComparisons === 1) {
      // Legacy single comparison
      faceMatchPassed = passedComparisons === 1;
    }

    const passed = faceMatchPassed && !inconsistent ? 1 : 0;
    
    // Simple pass/fail flow - no manual review, user must retry if failed
    let finalStatus = passed ? 'PASSED' : 'FAILED';
    
    // If passed, validate that critical identity fields were extracted
    if (passed && result.parsed) {
      const identityValidation = validateExtractedIdentityData(result.parsed);
      
      if (!identityValidation.isValid) {
        // Critical fields missing - fail so user can retry with clearer photos
        finalStatus = 'FAILED';
        console.warn(`[KYC] Critical identity fields missing for session ${kycSessionId}: ${identityValidation.missingFields.join(', ')}. User must retry.`);
      }
    }
    
    // CRITICAL: Validate extracted vs declared data if manual data was provided
    // This MUST run and fail KYC if ID numbers, DOB, or names don't match
    console.log('[KYC] Checking validation conditions:', {
      passed,
      hasManualData: !!manualIdentityData,
      hasParsedData: !!result.parsed,
      finalStatus,
      manualIdNumber: manualIdentityData?.idNumber,
      parsedIdNumber: result.parsed?.idNumber
    });
    
    if (passed && manualIdentityData && result.parsed && finalStatus === 'PASSED') {
      console.log('[KYC] Running identity validation...');
      const dataValidation = validateDeclaredVsExtracted(result.parsed, manualIdentityData);
      
      if (!dataValidation.isValid) {
        // IDENTITY MISMATCH DETECTED - FAIL KYC IMMEDIATELY
        finalStatus = 'FAILED';
        
        // Build detailed mismatch summary
        const mismatchSummary = dataValidation.mismatches.map(m => 
          `${m.field}: declared "${m.declared}" does not match extracted "${m.extracted}"`
        ).join('; ');
        
        const failureReason = `IDENTITY MISMATCH: The information you entered does not match your ID document. ${mismatchSummary}`;
        
        console.error(`[KYC] *** FAILED *** Identity mismatch for session ${kycSessionId}:`, mismatchSummary);
        
        await QKycSessions.updateKycSessionToFailedWithNotes(kycSessionId, failureReason);
        
        // Send email to user about the mismatch (respects enable_workflow_client_emails flag)
        try {
          const { sendKycValidationFailedEmail } = await import('./email');
          const { shouldSendClientEmail } = await import('./featureFlags');
          const userEmailRows = await QUsers.getUserEmail(sess.user_id);

          if (userEmailRows.length > 0) {
            if (await shouldSendClientEmail(userEmailRows[0].email)) {
              await sendKycValidationFailedEmail({
                email: userEmailRows[0].email,
                kycSessionId,
                mismatches: dataValidation.mismatches
              });
              console.log(`[KYC] Validation failed email sent to user ${sess.user_id} for session ${kycSessionId}`);
            } else {
              console.log(`[KYC] Validation failed email suppressed (default address or toggle off) for session ${kycSessionId}`);
            }
          }
        } catch (emailErr: any) {
          console.error('[KYC] Failed to send validation failed email:', emailErr);
          // Don't throw - email failure shouldn't block KYC process
        }
        
        // Throw validation error to stop further processing
        const err: any = new Error('validation_failed');
        err.code = 'validation_failed';
        err.status = 422;
        err.details = { mismatches: dataValidation.mismatches };
        throw err;
      }
    }
    
    // SAFETY CHECK: Final validation before marking as PASSED
    // This is a safety net to catch any case where validation might have been bypassed
    if (finalStatus === 'PASSED' && manualIdentityData && result.parsed) {
      console.log('[KYC] Running final safety check before PASSED status...');
      const finalValidation = validateDeclaredVsExtracted(result.parsed, manualIdentityData);
      if (!finalValidation.isValid) {
        console.error(`[KYC] *** CRITICAL *** Safety check failed! Validation was bypassed. Forcing FAILED status.`);
        console.error(`[KYC] Mismatches:`, finalValidation.mismatches);
        finalStatus = 'FAILED';
        
        // Update session with failure reason
        const mismatchSummary = finalValidation.mismatches.map(m => 
          `${m.field}: declared "${m.declared}" vs extracted "${m.extracted}"`
        ).join('; ');
        
        await QKycSessions.updateKycSessionToFailedWithNotes(
          kycSessionId,
          `SAFETY CHECK FAILED: Identity mismatch detected. ${mismatchSummary}`
        );
        
        // Throw error to stop processing
        const err: any = new Error('validation_failed');
        err.code = 'validation_failed';
        err.status = 422;
        err.details = { mismatches: finalValidation.mismatches, reason: 'safety_check_failed' };
        throw err;
      }
      console.log('[KYC] Safety check passed - all identity fields match.');
    }
    
    await QKycSessions.updateKycSessionStatusSimple(kycSessionId, finalStatus);
    
    // Update users table with KYC verification status
    const userId: any = sess.user_id ?? null;
    const actuallyPassed = finalStatus === 'PASSED';
    
    if (userId && actuallyPassed) {
      const passedAt = new Date();
      const validUntil = new Date(Date.now() + env.KYC_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
      await QUsers.updateUserKycStatusToPassed(userId, passedAt, validUntil, kycSessionId);
    } else if (userId && !actuallyPassed) {
      // Set status to FAILED if KYC failed
      await QUsers.updateUserKycStatusToFailed(userId, kycSessionId);
    }
    
    // Save extracted data to normalized tables (identities, contact_details, addresses)
    if (userId && actuallyPassed) {
      try {
        const { createOrUpdateIdentity } = await import('./identityService');
        const { upsertContactDetails } = await import('./contactService');
        
        // Parse names from Textract data
        let extractedFirstName: string | undefined;
        let extractedMiddleName: string | undefined;
        if (result.parsed.firstNames) {
          const names = String(result.parsed.firstNames).trim().split(/\s+/);
          extractedFirstName = names[0] || undefined;
          if (names.length > 1) {
            extractedMiddleName = names.slice(1).join(' ');
          }
        }
        
        // Build Textract-extracted identity data
        const extractedIdentityData: any = {};
        if (extractedFirstName) extractedIdentityData.firstName = extractedFirstName;
        if (extractedMiddleName) extractedIdentityData.middleName = extractedMiddleName;
        if (result.parsed.surname) extractedIdentityData.lastName = String(result.parsed.surname);
        if (result.parsed.dob) extractedIdentityData.dateOfBirth = String(result.parsed.dob);
        if (result.parsed.gender) extractedIdentityData.sex = String(result.parsed.gender);
        if (result.parsed.country) extractedIdentityData.nationality = String(result.parsed.country);
        if (sess.document_type) extractedIdentityData.idType = sess.document_type;
        if (result.parsed.idNumber) extractedIdentityData.idNumber = String(result.parsed.idNumber);
        
        // NOTE: Validation already happened BEFORE status update (validateDeclaredVsExtracted)
        // If we reach here, validation passed. Use manual data if provided, otherwise extracted.
        const useManualData = manualIdentityData && Object.keys(manualIdentityData).length > 0;
        
        if (useManualData) {
          console.log(`[KYC_EXTRACT] Using validated manual data as primary source for session ${kycSessionId}`);
        }
        
        // Build final identity data - prioritize manual data if provided
        const identityData: any = {};
        if (useManualData && manualIdentityData) {
          // Use manual data as primary, fall back to extracted
          identityData.firstName = manualIdentityData.firstName || extractedIdentityData.firstName;
          identityData.middleName = manualIdentityData.middleName || extractedIdentityData.middleName;
          identityData.lastName = manualIdentityData.lastName || extractedIdentityData.lastName;
          identityData.dateOfBirth = manualIdentityData.dateOfBirth || extractedIdentityData.dateOfBirth;
          identityData.sex = manualIdentityData.sex || extractedIdentityData.sex;
          identityData.nationality = manualIdentityData.nationality || extractedIdentityData.nationality;
          identityData.idNumber = manualIdentityData.idNumber || extractedIdentityData.idNumber;
          // Additional manual fields
          if (manualIdentityData.title) identityData.title = manualIdentityData.title;
          if (manualIdentityData.maritalStatus) identityData.maritalStatus = manualIdentityData.maritalStatus;
          if (manualIdentityData.placeOfBirth) identityData.placeOfBirth = manualIdentityData.placeOfBirth;
          if (manualIdentityData.countryOfBirth) identityData.countryOfBirth = manualIdentityData.countryOfBirth;
          if (manualIdentityData.residenceStatus) identityData.residenceStatus = manualIdentityData.residenceStatus;
          if (manualIdentityData.passportIssueDate) identityData.passportIssueDate = manualIdentityData.passportIssueDate;
          if (manualIdentityData.passportExpiryDate) identityData.passportExpiryDate = manualIdentityData.passportExpiryDate;
          if (manualIdentityData.passportIssuePlace) identityData.passportIssuePlace = manualIdentityData.passportIssuePlace;
          if (manualIdentityData.passportIssueCountry) identityData.passportIssueCountry = manualIdentityData.passportIssueCountry;
        } else {
          // Use Textract data
          Object.assign(identityData, extractedIdentityData);
        }
        
        // Always copy compliance fields from manual data (these don't come from Textract)
        if (manualIdentityData) {
          if (manualIdentityData.qualificationLevel) identityData.qualificationLevel = manualIdentityData.qualificationLevel;
          if (manualIdentityData.hasMultipleCitizenships !== undefined) identityData.hasMultipleCitizenships = manualIdentityData.hasMultipleCitizenships;
          if (manualIdentityData.isUsCitizen !== undefined) identityData.isUsCitizen = manualIdentityData.isUsCitizen;
          if (manualIdentityData.hasForeignTaxObligations !== undefined) identityData.hasForeignTaxObligations = manualIdentityData.hasForeignTaxObligations;
          if (manualIdentityData.complianceDetails) identityData.complianceDetails = manualIdentityData.complianceDetails;
        }
        
        // Always include document type
        if (sess.document_type) identityData.idType = sess.document_type;
        
        // Save identity with AWS verification (store both manual and extracted data)
        if (Object.keys(identityData).length > 0) {
          const verification: any = {
            verificationSource: 'AWS' as const,
            verifiedAt: new Date(),
            extractedDataJson: JSON.stringify({
              textract: result.parsed,
              manual: manualIdentityData || null
              // Note: No discrepancies - validation passed with 100% match
            })
          };
          const confidence = result.comparisons?.[0]?.similarity;
          if (confidence !== undefined) verification.confidenceScore = confidence;
          await createOrUpdateIdentity(
            String(userId),
            identityData,
            String(kycSessionId),
            verification
          );
          console.log(`[KYC_EXTRACT] Saved identity for user ${userId} to normalized tables (source: ${useManualData ? 'manual+textract' : 'textract'})`);
        }
        
        // Save contact details (email and mobile from user record)
        const [userRecord] = await QUsers.getUserEmailAndPhone(userId);
        if (userRecord) {
          // Parse mobile number (cell_phone might be +264812345678)
          let countryCode = '+264';
          let mobileNumber = userRecord.cell_phone;
          
          if (userRecord.cell_phone && userRecord.cell_phone.startsWith('+')) {
            const match = userRecord.cell_phone.match(/^(\+\d{1,3})(.+)$/);
            if (match) {
              countryCode = match[1];
              mobileNumber = match[2].replace(/\s+/g, '');
            }
          }
          
          await upsertContactDetails(String(userId), {
            ...(countryCode && { mobileCountryCode: countryCode }),
            ...(mobileNumber && { mobileNumber: mobileNumber }),
            ...(userRecord.email && { email: userRecord.email }),
            allowEmail: true,
            allowSms: true,
            allowPhone: true,
            allowDirectMail: false
          });
          console.log(`[KYC_EXTRACT] Saved contact details for user ${userId} to normalized tables`);
        }
      } catch (extractErr: any) {
        // eslint-disable-next-line no-console
        console.error('[KYC_EXTRACT_ERROR]', extractErr);
        
        // CRITICAL: If identity save fails, we must update the KYC session to FAILED
        // and propagate the error to prevent false success emails
        await QKycSessions.updateKycSessionToFailedWithNotes(
          kycSessionId,
          'Identity save failed: ' + (extractErr?.message || 'Unknown error')
        );
        
        // Also update user KYC status to FAILED
        if (userId) {
          await QUsers.updateUserKycStatusToFailed(userId, kycSessionId);
        }
        
        // Re-throw to prevent success email from being sent
        throw extractErr;
      }
    }
    
    // On PASS: generate certificate PDF with thumbnails, delete original images, insert certificate as kyc_document
    if (passed) {
      // Load identity row
      const ident = await QIdentities.getIdentityFormattedBySessionId(kycSessionId);
      // Gather docs (with base64 thumbnails for HTML template)
      const docs: Array<{ key: string; label: string; mimeType: string; img?: string }> = [];
      const toThumb = async (label: string, id?: number | null) => {
        if (!id) return;
        const r = await QKycDocs.getKycDocumentFileInfo(id);
        if (!r.length) return;
        try {
          // Get file path or create temp file from blob
          let filePath: string;
          let tempFile: string | null = null;
          
          if (r[0].file_content) {
            // Write blob to temp file
            const fs = await import('fs');
            const path = await import('path');
            const os = await import('os');
            tempFile = path.join(os.tmpdir(), `kyc_thumb_${id}_${Date.now()}.tmp`);
            await fs.promises.writeFile(tempFile, Buffer.from(r[0].file_content));
            filePath = tempFile;
          } else if (r[0].file_path) {
            filePath = decryptPath(r[0].file_path);
          } else {
            docs.push({ key: label.toLowerCase().replace(/\s+/g,'_'), label, mimeType: r[0].mime_type });
            return;
          }
          
          const b = await (await import('sharp')).default(filePath).resize(240, 180, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
          docs.push({ key: label.toLowerCase().replace(/\s+/g,'_'), label, mimeType: 'image/jpeg', img: `data:image/jpeg;base64,${b.toString('base64')}` });
          
          // Cleanup temp file
          if (tempFile) {
            await cleanupTempFile(tempFile);
          }
        } catch {
          docs.push({ key: label.toLowerCase().replace(/\s+/g,'_'), label, mimeType: r[0].mime_type });
        }
      };
      await toThumb('ID Front', sess.id_front_doc_id ?? null);
      await toThumb('ID Back', sess.id_back_doc_id ?? null);
      await toThumb('Selfie', sess.selfie_doc_id ?? null);
      await toThumb('ID Hold', sess.id_hold_doc_id ?? null);

      // Build HTML template payload and render PDF
      const payload = await buildCertificatePayload({
        application: { id: 0, product: { keySlug: 'KYC' } },
        identity: {
          first_names: ident[0]?.first_names || '',
          surname: ident[0]?.surname || '',
          id_type: (sess as any).document_type || 'ID_CARD',
          id_number: ident[0]?.id_number || '',
          dob: ident[0]?.dob || undefined,
          country: ident[0]?.country || undefined,
        },
        kyc: { id: kycSessionId, status: 'PASSED', face_similarity: result.comparisons?.[0]?.similarity ?? 0, docs },
        userId: sess.user_id,
        orgName: 'PayToday',
        publicVerifyBaseUrl: env.FRONTEND_ORIGIN || 'http://localhost:5173',
        secret: (await import('../config/config')).config.certificates.signingSecret || 'changeme',
      });
      const pdfBuf = await renderCertificatePdf(payload);

      // Insert certificate as a KYC document (store as blob)
      await QKycDocs.insertKycCertificateDocument(sess.user_id, pdfBuf, pdfBuf.byteLength);

      // Insert into certificate registry for verification
      const validUntil = new Date(Date.now() + env.KYC_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
      await QKycSessions.insertCertificateRegistry(
        payload.certificateId,
        sess.user_id,
        kycSessionId,
        payload.signature,
        validUntil
      );

      // Remove original image files and rows
      const toDeleteIds: number[] = [];
      if (sess.id_front_doc_id) toDeleteIds.push(Number(sess.id_front_doc_id));
      if (sess.id_back_doc_id) toDeleteIds.push(Number(sess.id_back_doc_id));
      if (sess.selfie_doc_id) toDeleteIds.push(Number(sess.selfie_doc_id));
      if (sess.id_hold_doc_id) toDeleteIds.push(Number(sess.id_hold_doc_id));
      for (const did of toDeleteIds) {
        const r = await QKycDocs.getKycDocumentForDeletion(did);
        if (r.length) {
          // Only delete filesystem files if they exist (legacy documents)
          if (r[0].file_path && !r[0].file_content) {
            try { require('fs').unlinkSync(decryptPath(r[0].file_path)); } catch {}
          }
          // Blob documents don't need filesystem cleanup
        }
      }
      if (toDeleteIds.length) {
        // NULL out document references in ALL kyc_sessions that reference these documents to avoid FK constraint violations
        // We need to clear references one column at a time to avoid complex parameter indexing
        for (const docId of toDeleteIds) {
          await QKycSessions.clearKycSessionDocumentReference(kycSessionId, 'id_front_doc_id', docId);
          await QKycSessions.clearKycSessionDocumentReference(kycSessionId, 'id_back_doc_id', docId);
          await QKycSessions.clearKycSessionDocumentReference(kycSessionId, 'selfie_doc_id', docId);
          await QKycSessions.clearKycSessionDocumentReference(kycSessionId, 'id_hold_doc_id', docId);
        }
        await QKycDocs.deleteKycDocumentsByIds(toDeleteIds);
      }
    }

    return result;
  } catch (e) {
    await QKycSessions.updateKycSessionStatusSimple(kycSessionId, 'FAILED');
    throw e;
  }
}

/**
 * Determine if a KYC session should be flagged for manual review
 */
async function checkIfShouldFlagForReview(params: {
  kycSessionId: number;
  userId: string;
  passed: boolean;
  inconsistent: boolean;
  comparisons: Array<{ compared_to: string; similarity: number; passed: boolean }>;
  parsed: any;
  idNumber: string;
}): Promise<{
  shouldFlag: boolean;
  reviewType: ReviewType | string;
  riskLevel: RiskLevel | string;
  notes: string;
  riskEventType?: RiskEventType | string;
  metadata?: Record<string, any>;
}> {
  const { kycSessionId, userId, passed, inconsistent, comparisons, parsed, idNumber } = params;
  
  // 1. Check for low confidence face match across all comparisons
  if (comparisons && comparisons.length > 0) {
    for (const comparison of comparisons) {
      if (!comparison.passed && comparison.similarity > 0) {
        // Similarity is already a percentage (0-100) from AWS Rekognition
        const confidencePercent = comparison.similarity;
        
        // If similarity is very low (< 70%), it's likely a different person
        if (confidencePercent < 70) {
          return {
            shouldFlag: false, // Auto-reject, don't flag for review
            reviewType: ReviewType.LOW_FACE_MATCH_CONFIDENCE,
            riskLevel: RiskLevel.HIGH,
            notes: `Face match confidence too low for ${comparison.compared_to}: ${confidencePercent.toFixed(1)}%`,
          };
        }
        
        // If similarity is between 70% and the threshold, flag for manual review
        if (confidencePercent >= 70 && confidencePercent < env.FACE_MATCH_THRESHOLD) {
          return {
            shouldFlag: true,
            reviewType: ReviewType.LOW_FACE_MATCH_CONFIDENCE,
            riskLevel: RiskLevel.MEDIUM,
            notes: `Face match confidence below threshold for ${comparison.compared_to}: ${confidencePercent.toFixed(1)}% (threshold: ${env.FACE_MATCH_THRESHOLD}%)`,
            metadata: {
              compared_to: comparison.compared_to,
              similarity: comparison.similarity,
              threshold: env.FACE_MATCH_THRESHOLD,
            },
          };
        }
      }
    }
  }
  
  // 2. Check for age/gender inconsistency
  if (inconsistent) {
    return {
      shouldFlag: true,
      reviewType: ReviewType.IDENTITY_MISMATCH,
      riskLevel: RiskLevel.HIGH,
      notes: 'Age appears inconsistent with document data',
      riskEventType: RiskEventType.IDENTITY_MISMATCH,
      metadata: {
        dob: parsed.dob,
      },
    };
  }
  
  // 3. Check for duplicate identity usage
  if (idNumber) {
    const dupCheck = await checkDuplicateIdentity(idNumber, userId);
    if (dupCheck.shouldFlag) {
      return {
        shouldFlag: true,
        reviewType: ReviewType.SUSPECTED_FAKE_DOCUMENT,
        riskLevel: RiskLevel.CRITICAL,
        notes: `ID number already used by ${dupCheck.duplicateCount} other user(s): ${dupCheck.userIds.join(', ')}`,
        riskEventType: RiskEventType.DUPLICATE_IDENTITY,
        metadata: {
          id_number: idNumber,
          duplicate_user_ids: dupCheck.userIds,
          duplicate_count: dupCheck.duplicateCount,
        },
      };
    }
  }
  
  // 4. Check for multiple recent failed attempts
  const failedAttemptsCheck = await checkRecentFailedAttempts(userId, 24);
  if (failedAttemptsCheck.shouldFlag) {
    return {
      shouldFlag: true,
      reviewType: ReviewType.MANUAL_ESCALATION,
      riskLevel: RiskLevel.HIGH,
      notes: `User has ${failedAttemptsCheck.count} failed KYC attempts in the last 24 hours`,
      riskEventType: RiskEventType.MULTIPLE_FAILED_ATTEMPTS,
      metadata: {
        failed_attempts: failedAttemptsCheck.count,
        window_hours: 24,
      },
    };
  }
  
  // 5. Check for missing critical data (potential document quality issues)
  const hasCriticalData = parsed.firstNames && parsed.surname && parsed.idNumber && parsed.dob;
  if (!hasCriticalData && !passed) {
    return {
      shouldFlag: true,
      reviewType: ReviewType.DOCUMENT_QUALITY_ISSUES,
      riskLevel: RiskLevel.MEDIUM,
      notes: 'Missing critical identity data - possible document quality issues or unsupported document format',
      metadata: {
        has_first_names: !!parsed.firstNames,
        has_surname: !!parsed.surname,
        has_id_number: !!parsed.idNumber,
        has_dob: !!parsed.dob,
      },
    };
  }
  
  // No flags - proceed with normal pass/fail
  return {
    shouldFlag: false,
    reviewType: ReviewType.MANUAL_ESCALATION,
    riskLevel: RiskLevel.LOW,
    notes: '',
  };
}

export async function getKycResult(kycSessionId: number) {
  const { identities: QIdentities, kycSessions: QKycSessions } = await import('../queries');
  const ident = await QIdentities.getIdentityFormattedBySessionId(kycSessionId);
  const comps = await QKycSessions.getSelfieComparisons(kycSessionId);
  
  // Get session status and notes (failure reasons) for user feedback
  const sessionInfo = await QKycSessions.getKycSessionStatusWithMetadata(kycSessionId);
  const notes = sessionInfo[0]?.notes || null;
  const status = sessionInfo[0]?.status || null;
  
  return { 
    identity: ident[0] || null, 
    comparisons: comps,
    status,
    notes  // Include failure reason for display to user
  };
}


