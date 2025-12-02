import { AppDataSource } from '../config/typeorm.ops';
import { analyzeDocument, analyzeIdSmart, saveDocumentOcr } from './textract';
import { parseFront, parseBack } from './parsers/namibiaId';
import { parseDriver } from './parsers/namibiaDriver';
import { compareFaces } from './rekognition';
import { env } from '../config/env';
import { decryptPath } from '../services/paths';
import { validateDocument, type ValidationResult } from './documentValidation';
import { normalizeIdentityData } from './normalizeIdentity';
import { buildCertificatePayload, renderCertificatePdf } from './certificates';
import { 
  createKycReview, 
  createRiskEvent, 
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
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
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
  
  const docRows = (ids[0] && (ids[0] as any).length)
    ? await AppDataSource.query(
        `SELECT id, file_path, file_content, mime_type, doc_key FROM ${table} WHERE id IN (${(ids[0] as any).map((_: any, i: number) => `@${i}`).join(', ')})`,
        ids[0] as any
      )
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

  // OCR + parse front/back
  let parsed: { surname?: string | undefined; firstNames?: string | undefined; idNumber?: string | undefined; dob?: string | undefined; gender?: string | undefined; country?: string | undefined } = {};
  if (front && tempFiles[0]) {
    const frontPath = tempFiles[0]; // Already created above during validation
    let ocr = await analyzeDocument({ kind: 'local', path: frontPath });
    // Try AnalyzeID when available; fall back to OCR
    try {
      const idOut = await analyzeIdSmart({ kind: 'local', path: frontPath });
      // Map common keys if present
      const surname = idOut.fields['SURNAME'];
      const given = idOut.fields['GIVEN_NAMES'] || idOut.fields['GIVEN NAME'] || idOut.fields['GIVENNAME'] || idOut.fields['FIRST_NAMES'];
      const idno = idOut.fields['IDENTITY_NUMBER'] || idOut.fields['IDENTITY NO'] || idOut.fields['ID_NUMBER'] || idOut.fields['DOCUMENT_NUMBER'];
      const dob = idOut.fields['DATE_OF_BIRTH'] || idOut.fields['BIRTH_DATE'];
      if (surname || given || idno || dob) {
        parsed = { ...parsed, surname: surname || parsed.surname, firstNames: given || parsed.firstNames, idNumber: (idno || parsed.idNumber)?.replace?.(/\s+/g, ''), dob: dob || parsed.dob };
      }
    } catch {}
    if (input.docSource === 'application') {
      await saveDocumentOcr(front.id, 'ANALYZE_DOCUMENT', ocr as any);
    }
    // Detect if it's a driver's licence (heuristic); otherwise parse as ID card
    const upper = (ocr.text || '').toUpperCase();
    if (upper.includes('DRIVING LICENCE') || upper.includes('DRIVER') || upper.includes('LICENCE NO')) {
      const pd = parseDriver(ocr.text);
      parsed = { ...parsed, surname: pd.surname, firstNames: pd.firstNames, idNumber: pd.idNumber ?? pd.licenceNumber, dob: pd.dob, country: pd.country };
    } else {
      const pf = parseFront(ocr.text);
      parsed = { ...parsed, surname: pf.surname, firstNames: pf.firstNames, idNumber: pf.idNumber, dob: pf.dob, country: pf.country };
    }
    if (env.KYC_DEBUG) {
      // eslint-disable-next-line no-console
      console.log('[KYC_DEBUG] Parsed fields (front):', parsed);
      // eslint-disable-next-line no-console
      console.log('[KYC_DEBUG] OCR text (head 800):', (ocr.text || '').slice(0, 800));
    }
  }
  if (back && tempFiles[1]) {
    const backPath = tempFiles[1]; // Already created above during validation
    const ocrb = await analyzeDocument({ kind: 'local', path: backPath });
    if (input.docSource === 'application') {
      await saveDocumentOcr(back.id, 'ANALYZE_DOCUMENT', ocrb as any);
    }
    const pb = parseBack(ocrb.text);
    parsed = { ...parsed, dob: parsed.dob || pb.dob, gender: pb.gender, country: parsed.country || pb.country };
    if (env.KYC_DEBUG) {
      // eslint-disable-next-line no-console
      console.log('[KYC_DEBUG] Parsed fields (back):', parsed);
      // eslint-disable-next-line no-console
      console.log('[KYC_DEBUG] OCR back text (head 800):', (ocrb.text || '').slice(0, 800));
    }
  }

  // Save identity row (upsert by session)
  // Determine id_type from session.document_type and user_id
  const sessTypeRows = await AppDataSource.query('SELECT TOP 1 user_id, document_type FROM kyc_sessions WHERE id=@0', [input.kycSessionId]);
  const idType: 'ID_CARD'|'DRIVER_LICENCE'|'PASSPORT' = (sessTypeRows[0]?.document_type || 'ID_CARD');
  const userId = sessTypeRows[0]?.user_id;
  
  // Ensure we have an id number for identity-bearing documents
  if ((idType === 'ID_CARD' || idType === 'DRIVER_LICENCE' || idType === 'PASSPORT') && (!parsed.idNumber || String(parsed.idNumber).trim().length === 0)) {
    const err: any = new Error('document_validation_failed');
    err.code = 'document_validation_failed';
    err.status = 422;
    err.details = { id_front: { documentType: idType, isValid: false, errors: ['missing_id_number'], warnings: [], hints: [], extractedFields: {} } };
    throw err;
  }
  
  // Enhanced face comparisons: selfie vs id_front, id_back, id_hold
  const comparisons: Array<{ compared_to: 'id_front' | 'id_back' | 'id_hold'; similarity: number; passed: boolean }> = [];

  if (selfie && tempFiles[2]) {
    // Compare selfie vs id_front
    if (front && tempFiles[0]) {
      const frontCompare = await compareFaces(
        { kind: 'local', path: tempFiles[2] },
        { kind: 'local', path: tempFiles[0] },
        env.FACE_MATCH_THRESHOLD
      );
      comparisons.push({ compared_to: 'id_front', ...frontCompare });
    }
    
    // Note: ID back comparison removed - Namibian IDs don't have photos on the back
    // Only text information (DOB, address, etc.) is present
    
    // Compare selfie vs id_hold
    if (idHold && tempFiles[3]) {
      const holdCompare = await compareFaces(
        { kind: 'local', path: tempFiles[2] },
        { kind: 'local', path: tempFiles[3] },
        env.FACE_MATCH_THRESHOLD
      );
      comparisons.push({ compared_to: 'id_hold', ...holdCompare });
    }
    
    // Save all comparisons
    for (const comp of comparisons) {
      await AppDataSource.query(
        `INSERT INTO selfie_comparisons (kyc_session_id, compared_to, similarity, threshold, passed)
         VALUES (@0, @1, @2, @3, @4)`,
        [input.kycSessionId, comp.compared_to, comp.similarity, env.FACE_MATCH_THRESHOLD, comp.passed ? 1 : 0]
      );
    }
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
}

export async function runKyc(kycSessionId: number, manualIdentityData?: ManualIdentityData) {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const sessRows = await AppDataSource.query(
    `SELECT TOP 1 id, user_id, selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id, document_type
     FROM kyc_sessions WHERE id=@0`,
    [kycSessionId]
  );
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

  await AppDataSource.query(`UPDATE kyc_sessions SET status='PROCESSING' WHERE id=@0`, [kycSessionId]);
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
        await AppDataSource.query(`UPDATE kyc_sessions SET status='FAILED', updated_at=GETUTCDATE() WHERE id=@0`, [kycSessionId]);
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
    
    // Automated Review Flagging Logic
    const flagParams: any = {
      kycSessionId,
      userId: sess.user_id,
      passed: passed === 1,
      inconsistent,
      parsed: result.parsed,
      idNumber,
      comparisons
    };
    const shouldFlagForReview = await checkIfShouldFlagForReview(flagParams);
    
    if (shouldFlagForReview.shouldFlag) {
      // Update status to PENDING_REVIEW instead of FAILED
      await AppDataSource.query(
        `UPDATE kyc_sessions SET status=@0, updated_at=GETUTCDATE() WHERE id=@1`,
        ['PENDING_REVIEW', kycSessionId]
      );
      
      // Create review record
      await createKycReview({
        kycSessionId,
        reviewType: shouldFlagForReview.reviewType,
        riskLevel: shouldFlagForReview.riskLevel,
        notes: shouldFlagForReview.notes
      });
      
      // Create risk event if high risk
      if (shouldFlagForReview.riskLevel === RiskLevel.HIGH || shouldFlagForReview.riskLevel === RiskLevel.CRITICAL) {
        const riskEventParams: any = {
          kycSessionId,
          eventType: shouldFlagForReview.riskEventType || RiskEventType.SUSPICIOUS_PATTERN,
          riskLevel: shouldFlagForReview.riskLevel,
          description: shouldFlagForReview.notes || 'KYC session flagged for manual review',
          source: 'automated_kyc'
        };
        if (shouldFlagForReview.metadata) riskEventParams.metadata = shouldFlagForReview.metadata;
        await createRiskEvent(riskEventParams);
      }
    } else {
      // Normal pass/fail flow
      // If passed, validate that critical identity fields were extracted
      let finalStatus = passed ? 'PASSED' : 'FAILED';
      
      if (passed && result.parsed) {
        const identityValidation = validateExtractedIdentityData(result.parsed);
        
        if (!identityValidation.isValid) {
          // Critical fields missing - flag for manual review instead of passing
          finalStatus = 'PENDING_REVIEW';
          
          console.warn(`[KYC] Critical identity fields missing for session ${kycSessionId}: ${identityValidation.missingFields.join(', ')}`);
          
          // Create review record for incomplete identity data
          await createKycReview({
            kycSessionId,
            reviewType: ReviewType.MANUAL_ESCALATION, // Use MANUAL_ESCALATION instead of INCOMPLETE_EXTRACTION
            riskLevel: RiskLevel.MEDIUM,
            notes: `Automated identity extraction incomplete. Missing fields: ${identityValidation.missingFields.join(', ')}. Manual verification required.`
          });
        }
      }
      
      await AppDataSource.query(
        `UPDATE kyc_sessions SET status=@0, updated_at=GETUTCDATE() WHERE id=@1`,
        [finalStatus, kycSessionId]
      );
      
      // Update users table with KYC verification status
      const userId: any = sess.user_id ?? null;
      const actuallyPassed = passed && finalStatus === 'PASSED'; // Only truly passed if status is PASSED (not PENDING_REVIEW)
      
      if (userId && actuallyPassed) {
        const passedAt = new Date();
        const validUntil = new Date(Date.now() + env.KYC_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
        await AppDataSource.query(
          `UPDATE users
           SET kyc_status='PASSED', kyc_passed_at=@1, kyc_valid_until=@2, last_kyc_session_id=@3
           WHERE id=@0`,
          [userId, passedAt, validUntil, kycSessionId]
        );
      } else if (userId && !passed) {
        // Set status to FAILED if KYC failed
        await AppDataSource.query(
          `UPDATE users
           SET kyc_status='FAILED', last_kyc_session_id=@1
           WHERE id=@0`,
          [userId, kycSessionId]
        );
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
        
        // Compare manual data with Textract data if manual data was provided
        let discrepancies: Array<{ field: string; manual: string | undefined; extracted: string | undefined }> = [];
        let useManualData = false;
        
        if (manualIdentityData && Object.keys(manualIdentityData).length > 0) {
          console.log(`[KYC_COMPARE] Comparing manual data with Textract extraction for session ${kycSessionId}`);
          
          // Fields to compare
          const fieldsToCompare: Array<{ key: keyof ManualIdentityData; extractedKey: string }> = [
            { key: 'firstName', extractedKey: 'firstName' },
            { key: 'lastName', extractedKey: 'lastName' },
            { key: 'middleName', extractedKey: 'middleName' },
            { key: 'dateOfBirth', extractedKey: 'dateOfBirth' },
            { key: 'sex', extractedKey: 'sex' },
            { key: 'nationality', extractedKey: 'nationality' },
            { key: 'idNumber', extractedKey: 'idNumber' }
          ];
          
          let matchCount = 0;
          let totalFields = 0;
          
          for (const { key, extractedKey } of fieldsToCompare) {
            const manualValue = manualIdentityData[key]?.toString().trim().toUpperCase();
            const extractedValue = extractedIdentityData[extractedKey]?.toString().trim().toUpperCase();
            
            // Only count fields where at least one has a value
            if (manualValue || extractedValue) {
              totalFields++;
              
              // Normalize ID number comparison (remove spaces)
              const normalizedManual = key === 'idNumber' ? manualValue?.replace(/\s+/g, '') : manualValue;
              const normalizedExtracted = extractedKey === 'idNumber' ? extractedValue?.replace(/\s+/g, '') : extractedValue;
              
              if (normalizedManual === normalizedExtracted || 
                  (normalizedManual && normalizedExtracted && normalizedExtracted.includes(normalizedManual))) {
                matchCount++;
              } else if (manualValue && extractedValue && manualValue !== extractedValue) {
                discrepancies.push({
                  field: key,
                  manual: manualIdentityData[key]?.toString(),
                  extracted: extractedIdentityData[extractedKey]?.toString()
                });
              }
            }
          }
          
          const matchPercentage = totalFields > 0 ? (matchCount / totalFields) * 100 : 0;
          console.log(`[KYC_COMPARE] Match result: ${matchPercentage.toFixed(1)}% (${matchCount}/${totalFields} fields match)`);
          
          if (discrepancies.length > 0) {
            console.log(`[KYC_COMPARE] Discrepancies found:`, discrepancies);
            // Store discrepancies in notes for review
            await AppDataSource.query(
              `UPDATE kyc_sessions SET notes=@1 WHERE id=@0`,
              [kycSessionId, `Data discrepancies found: ${JSON.stringify(discrepancies)}`]
            );
          }
          
          // Use manual data as primary source (per user preference)
          useManualData = true;
          console.log(`[KYC_COMPARE] Using manual data as primary source (user preference)`);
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
        
        // Always include document type
        if (sess.document_type) identityData.idType = sess.document_type;
        
        // Save identity with AWS verification (store both manual and extracted data)
        if (Object.keys(identityData).length > 0) {
          const verification: any = {
            verificationSource: 'AWS' as const,
            verifiedAt: new Date(),
            extractedDataJson: JSON.stringify({
              textract: result.parsed,
              manual: manualIdentityData || null,
              discrepancies: discrepancies.length > 0 ? discrepancies : null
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
        const [userRecord] = await AppDataSource.query(
          'SELECT email, cell_phone FROM users WHERE id=@0',
          [userId]
        );
        if (userRecord) {
          // Parse mobile number (cell_phone might be +264812345678)
          let countryCode = '+264';
          let mobileNumber = userRecord.cell_phone;
          
          if (userRecord.cell_phone && userRecord.cell_phone.startsWith('+')) {
            const match = userRecord.cell_phone.match(/^(\+\d{1,4})(.+)$/);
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
        await AppDataSource.query(
          `UPDATE kyc_sessions SET status='FAILED', notes=@1, updated_at=GETUTCDATE() WHERE id=@0`,
          [kycSessionId, 'Identity save failed: ' + (extractErr?.message || 'Unknown error')]
        );
        
        // Also update user KYC status to FAILED
        if (userId) {
          await AppDataSource.query(
            `UPDATE users SET kyc_status='FAILED', last_kyc_session_id=@1 WHERE id=@0`,
            [userId, kycSessionId]
          );
        }
        
        // Re-throw to prevent success email from being sent
        throw extractErr;
      }
      }
    }
    
    // On PASS: generate certificate PDF with thumbnails, delete original images, insert certificate as kyc_document
    if (passed) {
      // Load identity row
      const ident = await AppDataSource.query(
        'SELECT TOP 1 last_name AS surname, first_name AS first_names, id_type, id_number, date_of_birth AS dob, nationality AS country, sex AS gender FROM identities WHERE kyc_session_id=@0',
        [kycSessionId]
      );
      // Gather docs (with base64 thumbnails for HTML template)
      const docs: Array<{ key: string; label: string; mimeType: string; img?: string }> = [];
      const toThumb = async (label: string, id?: number | null) => {
        if (!id) return;
        const r = await AppDataSource.query('SELECT TOP 1 file_path, file_content, mime_type FROM kyc_documents WHERE id=@0', [id]);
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
        orgName: 'PayToday',
        publicVerifyBaseUrl: env.FRONTEND_ORIGIN || 'http://localhost:5173',
        secret: (await import('../config/config')).config.certificates.signingSecret || 'changeme',
      });
      const pdfBuf = await renderCertificatePdf(payload);

      // Insert certificate as a KYC document (store as blob)
      await AppDataSource.query(
        `INSERT INTO kyc_documents (user_id, doc_key, file_path, file_content, mime_type, size_bytes)
         OUTPUT INSERTED.id VALUES (@0, 'kyc_certificate', '', @1, 'application/pdf', @2)`,
        [sess.user_id, pdfBuf, pdfBuf.byteLength]
      );

      // Remove original image files and rows
      const toDeleteIds: number[] = [];
      if (sess.id_front_doc_id) toDeleteIds.push(Number(sess.id_front_doc_id));
      if (sess.id_back_doc_id) toDeleteIds.push(Number(sess.id_back_doc_id));
      if (sess.selfie_doc_id) toDeleteIds.push(Number(sess.selfie_doc_id));
      if (sess.id_hold_doc_id) toDeleteIds.push(Number(sess.id_hold_doc_id));
      for (const did of toDeleteIds) {
        const r = await AppDataSource.query('SELECT TOP 1 file_path, file_content FROM kyc_documents WHERE id=@0', [did]);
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
          await AppDataSource.query(
            `UPDATE kyc_sessions SET id_front_doc_id = NULL WHERE id_front_doc_id = @0`,
            [docId]
          );
          await AppDataSource.query(
            `UPDATE kyc_sessions SET id_back_doc_id = NULL WHERE id_back_doc_id = @0`,
            [docId]
          );
          await AppDataSource.query(
            `UPDATE kyc_sessions SET selfie_doc_id = NULL WHERE selfie_doc_id = @0`,
            [docId]
          );
          await AppDataSource.query(
            `UPDATE kyc_sessions SET id_hold_doc_id = NULL WHERE id_hold_doc_id = @0`,
            [docId]
          );
        }
        const docIdPlaceholders = toDeleteIds.map((_, i) => `@${i}`).join(',');
        await AppDataSource.query(`DELETE FROM kyc_documents WHERE id IN (${docIdPlaceholders})`, toDeleteIds);
      }
    }

    return result;
  } catch (e) {
    await AppDataSource.query(`UPDATE kyc_sessions SET status='FAILED', updated_at=GETUTCDATE() WHERE id=@0`, [kycSessionId]);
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
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  const ident = await AppDataSource.query(
    `SELECT TOP 1 last_name AS surname, first_name AS first_names, id_type, id_number, date_of_birth AS dob, nationality AS country, sex AS gender FROM identities WHERE kyc_session_id=@0`,
    [kycSessionId]
  );
  const comps = await AppDataSource.query(
    `SELECT compared_to, similarity, threshold, passed FROM selfie_comparisons WHERE kyc_session_id=@0 ORDER BY id DESC`,
    [kycSessionId]
  );
  return { identity: ident[0] || null, comparisons: comps };
}


