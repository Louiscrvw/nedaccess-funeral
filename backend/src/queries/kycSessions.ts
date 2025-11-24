import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get existing incomplete KYC sessions for a user
 * @param userId - User ID
 * @returns Array of session rows with id, session_id, status, created_at
 */
export async function getIncompleteKycSessions(userId: string | number) {
  return runQuery<any>(
    `SELECT id, session_id, status, created_at
     FROM kyc_sessions 
     WHERE user_id = @0 
       AND status IN ('CREATED', 'PENDING', 'PROCESSING')
     ORDER BY created_at DESC`,
    [userId]
  );
}

/**
 * Update KYC session to null out document references and expire it
 * @param sessionId - Session ID
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function expireKycSession(sessionId: number | string, runner?: QueryRunner) {
  return runQuery<any>(
    `UPDATE kyc_sessions 
     SET id_front_doc_id = NULL, 
         id_back_doc_id = NULL, 
         selfie_doc_id = NULL,
         id_hold_doc_id = NULL,
         status = 'EXPIRED',
         updated_at = GETUTCDATE()
     WHERE id = @0`,
    [sessionId],
    runner
  );
}

/**
 * Insert new KYC session
 * @param params - Session parameters
 * @param runner - Optional query runner for transactions
 * @returns Inserted row with id
 */
export async function insertKycSession(params: {
  userId: string | number;
  sessionId: string;
  kind: string;
  status: string;
  expiresAt: Date;
  documentType: string;
}, runner?: QueryRunner) {
  return runQuery<any>(
    `INSERT INTO kyc_sessions (user_id, session_id, kind, status, expires_at, document_type) OUTPUT INSERTED.id VALUES (@0, @1, @2, @3, @4, @5)`,
    [params.userId, params.sessionId, params.kind, params.status, params.expiresAt, params.documentType],
    runner
  );
}

/**
 * Get KYC session by ID with basic info
 * @param sessionId - Session ID
 * @returns Session row with id, expires_at, status
 */
export async function getKycSessionById(sessionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, expires_at, status FROM kyc_sessions WHERE id=@0 ORDER BY id',
    [sessionId]
  );
}

/**
 * Update KYC session status to FAILED
 * @param sessionId - Session ID
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateKycSessionStatusToFailed(sessionId: number | string, runner?: QueryRunner) {
  return runQuery<any>(
    `UPDATE kyc_sessions SET status='FAILED' WHERE id=@0`,
    [sessionId],
    runner
  );
}

/**
 * Update expired KYC sessions to FAILED status
 * @returns Update result
 */
export async function updateExpiredKycSessions() {
  return runQuery<any>(
    `UPDATE kyc_sessions 
     SET status = 'FAILED' 
     WHERE status IN ('CREATED', 'PENDING', 'PROCESSING') 
       AND expires_at IS NOT NULL 
       AND expires_at <= GETUTCDATE()`
  );
}

/**
 * Get active KYC session for user
 * @param userId - User ID
 * @returns Session row with id, session_id, status, expires_at, document_type, created_at, updated_at, document IDs
 */
export async function getActiveKycSession(userId: string | number) {
  return runQuery<any>(
    `SELECT TOP 1 id, session_id, status, expires_at, document_type, created_at, updated_at,
            selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id
     FROM kyc_sessions 
     WHERE user_id = @0 
       AND status IN ('CREATED', 'PENDING', 'PROCESSING')
       AND (expires_at IS NULL OR expires_at > GETUTCDATE())
     ORDER BY created_at DESC`,
    [userId]
  );
}

/**
 * Count failed KYC sessions
 * @returns Count result
 */
export async function countFailedKycSessions() {
  return runQuery<any>(
    `SELECT COUNT(*) as count FROM kyc_sessions WHERE status = 'FAILED'`
  );
}


/**
 * Update KYC session to attach a document
 * @param sessionId - Session ID
 * @param columnName - Column name (selfie_doc_id, id_front_doc_id, etc.) - must be whitelisted
 * @param documentId - Document ID to attach
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateKycSessionAttachDocument(
  sessionId: number | string,
  columnName: string,
  documentId: number | string,
  runner?: QueryRunner
) {
  // Note: Column name should be validated/whitelisted before calling this function
  return runQuery<any>(
    `UPDATE kyc_sessions SET ${columnName}=@0 WHERE id=@1`,
    [documentId, sessionId],
    runner
  );
}

/**
 * Get KYC session with document IDs
 * @param sessionId - Session ID
 * @returns Session row with document_type and all document IDs
 */
export async function getKycSessionWithDocuments(sessionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 document_type, selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id, user_id FROM kyc_sessions WHERE id=@0',
    [sessionId]
  );
}

/**
 * Count KYC session attempts for user in last 24 hours
 * @param userId - User ID
 * @returns Count result
 */
export async function countKycSessionAttemptsLast24Hours(userId: string | number) {
  return runQuery<any>(
    `SELECT COUNT(1) AS cnt FROM kyc_sessions WHERE user_id=@0 AND created_at >= DATEADD(DAY, -1, GETUTCDATE())`,
    [userId]
  );
}

/**
 * Update KYC session status and processed_at timestamp
 * @param sessionId - Session ID
 * @param status - New status
 * @param processedAt - Processed timestamp
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateKycSessionStatus(
  sessionId: number | string,
  status: string,
  processedAt: Date,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE kyc_sessions SET status=@0, processed_at=@1 WHERE id=@2',
    [status, processedAt, sessionId],
    runner
  );
}

/**
 * Get KYC session status
 * @param sessionId - Session ID
 * @returns Session row with status
 */
export async function getKycSessionStatus(sessionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 status FROM kyc_sessions WHERE id=@0',
    [sessionId]
  );
}

/**
 * Update KYC session status and notes
 * @param sessionId - Session ID
 * @param status - New status
 * @param notes - Notes/error message
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateKycSessionStatusWithNotes(
  sessionId: number | string,
  status: string,
  notes: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE kyc_sessions SET status=@0, notes=@1 WHERE id=@2',
    [status, notes, sessionId],
    runner
  );
}

/**
 * Get KYC session status with metadata
 * @param sessionId - Session ID
 * @returns Session row with status, processed_at, notes, created_at
 */
export async function getKycSessionStatusWithMetadata(sessionId: number | string) {
  return runQuery<any>(
    `SELECT status, processed_at, notes, created_at 
     FROM kyc_sessions WHERE id=@0`,
    [sessionId]
  );
}

/**
 * Update KYC session document type
 * @param sessionId - Session ID
 * @param documentType - Document type (ID_CARD, DRIVER_LICENCE, PASSPORT)
 * @param runner - Optional query runner for transactions
 * @returns Update result with id
 */
export async function updateKycSessionDocumentType(
  sessionId: number | string,
  documentType: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE kyc_sessions SET document_type=@0 OUTPUT INSERTED.id WHERE id=@1',
    [documentType, sessionId],
    runner
  );
}

/**
 * Get KYC session with document IDs for certificate generation
 * @param sessionId - Session ID
 * @returns Session row with id, user_id, status, and document IDs
 */
export async function getKycSessionForCertificate(sessionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, user_id, status, selfie_doc_id, id_front_doc_id, id_back_doc_id FROM kyc_sessions WHERE id=@0 ORDER BY id',
    [sessionId]
  );
}

/**
 * Get latest passed KYC session for user
 * @param userId - User ID
 * @returns Session row with id
 */
export async function getLatestPassedKycSession(userId: string | number) {
  return runQuery<any>(
    `SELECT TOP 1 id FROM kyc_sessions WHERE user_id=@0 AND status='PASSED' ORDER BY updated_at DESC`,
    [userId]
  );
}

/**
 * Update KYC session status (simple version without processed_at)
 * @param sessionId - Session ID
 * @param status - New status
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateKycSessionStatusSimple(
  sessionId: number | string,
  status: string,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE kyc_sessions SET status=@0, updated_at=GETUTCDATE() WHERE id=@1',
    [status, sessionId],
    runner
  );
}

/**
 * Get KYC session with user_id
 * @param sessionId - Session ID
 * @returns Session row with id, user_id
 */
export async function getKycSessionWithUserId(sessionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id, user_id FROM kyc_sessions WHERE id=@0',
    [sessionId]
  );
}

