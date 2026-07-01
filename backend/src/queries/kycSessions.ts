import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams, withTransaction } from './base';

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
 * Count KYC sessions that were actually submitted for processing in the last 24 hours.
 * Only counts sessions that reached the worker (PROCESSING, FAILED, PASSED, PENDING_REVIEW)
 * so that abandoned / expired sessions don't penalise the user.
 * @param userId - User ID
 * @returns Count result with cnt column
 */
export async function countSubmittedKycSessionsLast24Hours(userId: string | number) {
  return runQuery<any>(
    `SELECT COUNT(1) AS cnt FROM kyc_sessions
     WHERE user_id = @0
       AND status IN ('PROCESSING', 'FAILED', 'PASSED', 'PENDING_REVIEW')
       AND created_at >= DATEADD(DAY, -1, GETUTCDATE())`,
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
    'SELECT TOP 1 id, user_id, status, document_type, selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id FROM kyc_sessions WHERE id=@0 ORDER BY id',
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
 * Get the updated_at timestamp of the latest PASSED KYC session for a user
 * Used by kycPolicy middleware to check KYC recency
 */
export async function getLatestPassedKycSessionDate(userId: string | number): Promise<{ updated_at: string }[]> {
  return runQuery<any>(
    `SELECT TOP 1 ks.updated_at
     FROM kyc_sessions ks
     WHERE ks.user_id=@0 AND ks.status='PASSED'
     ORDER BY ks.updated_at DESC`,
    [userId]
  );
}

/**
 * Check if user has any PASSED KYC session (for agent.ts KYC bypass check)
 */
export async function hasPassedKycSession(userId: string | number): Promise<{ status: string }[]> {
  return runQuery<any>(
    `SELECT TOP 1 status FROM kyc_sessions
     WHERE user_id=@0 AND status='PASSED'
     ORDER BY created_at DESC`,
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
 * Get selfie comparisons by user ID (for integration)
 */
export async function getSelfieComparisonsByUserId(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT compared_to, similarity, threshold, passed 
		FROM selfie_comparisons 
		WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id=@0) 
		ORDER BY id DESC`,
		[userId]
	);
}

/**
 * Get KYC session by ID and user ID (for liveness)
 */
/**
 * Get all KYC sessions for a user (for data export)
 */
export async function getKycSessionsByUserId(userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT 
			id,
			session_id,
			status,
			document_type,
			created_at,
			updated_at
		FROM kyc_sessions 
		WHERE user_id = @0 
		ORDER BY created_at DESC`,
		[userId]
	);
}

export async function getKycSessionByIdAndUserId(kycSessionId: number | string, userId: number | string): Promise<any[]> {
	return runQuery<any>(
		`SELECT TOP 1 * FROM kyc_sessions WHERE id=@0 AND user_id=@1 AND kind='LIVENESS'`,
		[kycSessionId, userId]
	);
}

/**
 * Insert KYC session for liveness
 */
export async function insertKycSessionForLiveness(params: {
	userId: string | number;
	sessionId: string;
	status: string;
	expiresAt: Date;
}): Promise<{ id: number }[]> {
	return runQuery<any>(
		`INSERT INTO kyc_sessions (user_id, session_id, kind, status, expires_at) OUTPUT INSERTED.id
		VALUES (@0, @1, 'LIVENESS', @2, @3)`,
		[params.userId, params.sessionId, params.status, params.expiresAt]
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

/**
 * Get KYC session with full details for processing
 * @param sessionId - Session ID
 * @returns Session row with id, user_id, selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id, document_type
 */
export async function getKycSessionFullDetails(sessionId: number | string) {
  return runQuery<any>(
    `SELECT TOP 1 id, user_id, selfie_doc_id, id_front_doc_id, id_back_doc_id, id_hold_doc_id, document_type
     FROM kyc_sessions WHERE id=@0`,
    [sessionId]
  );
}

/**
 * Get KYC session basic info (user_id and document_type)
 * @param sessionId - Session ID
 * @returns Session row with user_id, document_type
 */
export async function getKycSessionBasicInfo(sessionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 user_id, document_type FROM kyc_sessions WHERE id=@0',
    [sessionId]
  );
}

/**
 * NULL out doc FK references from every non-PASSED / non-PENDING_REVIEW session for a user.
 * Must be called before deleting kyc_documents to avoid FK constraint violations.
 * Sessions that have already PASSED are left untouched so their document references survive.
 */
export async function nullifyNonPassedSessionDocRefs(userId: string | number, runner?: QueryRunner) {
  return runQuery<any>(
    `UPDATE kyc_sessions
     SET id_front_doc_id = NULL,
         id_back_doc_id  = NULL,
         selfie_doc_id   = NULL,
         id_hold_doc_id  = NULL,
         updated_at      = GETUTCDATE()
     WHERE user_id = @0
       AND status NOT IN ('PASSED', 'PENDING_REVIEW')
       AND (id_front_doc_id IS NOT NULL
            OR id_back_doc_id  IS NOT NULL
            OR selfie_doc_id   IS NOT NULL
            OR id_hold_doc_id  IS NOT NULL)`,
    [userId],
    runner
  );
}

/**
 * Update KYC session status to PROCESSING
 * @param sessionId - Session ID
 * @returns Update result
 */
export async function updateKycSessionToProcessing(sessionId: number | string) {
  return runQuery<any>(
    `UPDATE kyc_sessions SET status='PROCESSING' WHERE id=@0`,
    [sessionId]
  );
}

/**
 * Update KYC session status to FAILED with notes
 * @param sessionId - Session ID
 * @param notes - Failure notes/reason
 * @returns Update result
 */
export async function updateKycSessionToFailedWithNotes(sessionId: number | string, notes: string) {
  return runQuery<any>(
    `UPDATE kyc_sessions SET status='FAILED', notes=@1, updated_at=GETUTCDATE() WHERE id=@0`,
    [sessionId, notes]
  );
}

/**
 * Insert selfie comparison result
 * @param sessionId - KYC session ID
 * @param comparedTo - What was compared (e.g., 'id_front', 'id_back')
 * @param similarity - Similarity score (0-100)
 * @param threshold - Threshold used for pass/fail
 * @param passed - Whether comparison passed (boolean converted to 0/1)
 * @returns Insert result
 */
export async function insertSelfieComparison(
  sessionId: number,
  comparedTo: string,
  similarity: number,
  threshold: number,
  passed: boolean
) {
  return runQuery<any>(
    `INSERT INTO selfie_comparisons (kyc_session_id, compared_to, similarity, threshold, passed)
     VALUES (@0, @1, @2, @3, @4)`,
    [sessionId, comparedTo, similarity, threshold, passed ? 1 : 0]
  );
}

/**
 * Clear specific document reference from KYC session (set to NULL)
 * @param sessionId - Session ID
 * @param columnName - Document column (id_front_doc_id, id_back_doc_id, selfie_doc_id, id_hold_doc_id)
 * @param documentId - Document ID to clear
 * @returns Update result
 */
export async function clearKycSessionDocumentReference(
  sessionId: number | string,
  columnName: 'id_front_doc_id' | 'id_back_doc_id' | 'selfie_doc_id' | 'id_hold_doc_id',
  documentId: number
) {
  // Note: Using dynamic column name with validation
  const validColumns = ['id_front_doc_id', 'id_back_doc_id', 'selfie_doc_id', 'id_hold_doc_id'];
  if (!validColumns.includes(columnName)) {
    throw new Error(`Invalid column name: ${columnName}`);
  }
  return runQuery<any>(
    `UPDATE kyc_sessions SET ${columnName} = NULL WHERE ${columnName} = @0`,
    [documentId]
  );
}

/**
 * Get selfie comparisons for KYC session
 * @param sessionId - KYC session ID
 * @returns Array of comparison rows with compared_to, similarity, threshold, passed
 */
export async function getSelfieComparisons(sessionId: number) {
  return runQuery<any>(
    `SELECT compared_to, similarity, threshold, passed FROM selfie_comparisons WHERE kyc_session_id=@0 ORDER BY id DESC`,
    [sessionId]
  );
}

/**
 * Insert selfie comparison with source and target document IDs (for precomputed cache)
 * @param sessionId - KYC session ID
 * @param comparedTo - Comparison label (e.g. 'id_front', 'id_hold')
 * @param similarity - Similarity score (0-100)
 * @param threshold - Pass threshold
 * @param passed - Whether comparison passed
 * @param selfieDocId - ID of the source (selfie) kyc_document row
 * @param targetDocId - ID of the target (id_front / id_hold) kyc_document row
 */
export async function insertSelfieComparisonWithDocIds(
  sessionId: number,
  comparedTo: string,
  similarity: number,
  threshold: number,
  passed: boolean,
  selfieDocId: number,
  targetDocId: number
) {
  return runQuery<any>(
    `INSERT INTO selfie_comparisons (kyc_session_id, compared_to, similarity, threshold, passed, selfie_doc_id, target_doc_id)
     VALUES (@0, @1, @2, @3, @4, @5, @6)`,
    [sessionId, comparedTo, similarity, threshold, passed ? 1 : 0, selfieDocId, targetDocId]
  );
}

/**
 * Get cached selfie comparison for specific document IDs
 * Used by processIdentity to skip re-running Rekognition when precomputed results exist
 * @param sessionId - KYC session ID
 * @param comparedTo - Comparison label
 * @param selfieDocId - Expected source document ID
 * @param targetDocId - Expected target document ID
 */
export async function getCachedSelfieComparison(
  sessionId: number,
  comparedTo: string,
  selfieDocId: number,
  targetDocId: number
) {
  return runQuery<any>(
    `SELECT TOP 1 compared_to, similarity, threshold, passed
     FROM selfie_comparisons
     WHERE kyc_session_id = @0
       AND compared_to = @1
       AND selfie_doc_id = @2
       AND target_doc_id = @3
     ORDER BY id DESC`,
    [sessionId, comparedTo, selfieDocId, targetDocId]
  );
}

/**
 * Insert certificate into certificate registry
 * @param certificateId - Certificate ID (UUID)
 * @param userId - User ID
 * @param kycSessionId - KYC session ID
 * @param signatureHash - Certificate signature hash
 * @param validUntil - Certificate valid until date
 * @returns Insert result
 */
export async function insertCertificateRegistry(
  certificateId: string,
  userId: number,
  kycSessionId: number,
  signatureHash: string,
  validUntil: Date
) {
  return runQuery<any>(
    `INSERT INTO certificate_registry
     (certificate_id, user_id, kyc_session_id, signature_hash, issued_at, valid_until)
     VALUES (@0, @1, @2, @3, GETUTCDATE(), @4)`,
    [certificateId, userId, kycSessionId, signatureHash, validUntil]
  );
}

/**
 * Check if liveness verification exists for KYC session
 * @param kycSessionId - KYC session ID
 * @returns Liveness verification record with id if exists
 */
export async function checkLivenessVerificationExists(kycSessionId: number) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM liveness_verifications WHERE kyc_session_id=@0',
    [kycSessionId]
  );
}

/**
 * Update liveness verification record
 * @param params - Update parameters
 * @returns Update result
 */
export async function updateLivenessVerification(params: {
  kycSessionId: number;
  status: string;
  confidenceScore: number;
  confidenceThreshold: number;
  selfieSimilarity: number | null;
  idFrontSimilarity: number | null;
  metadata: string;
  verifiedAt?: boolean;
}) {
  const sql = `UPDATE liveness_verifications
     SET status=@0, confidence_score=@1, confidence_threshold=@2,
         selfie_similarity=@3, id_front_similarity=@4,
         liveness_metadata=@5, ${params.verifiedAt ? 'verified_at=GETUTCDATE(),' : ''}
         updated_at=GETUTCDATE()
     WHERE kyc_session_id=@6`;
  return runQuery<any>(
    sql,
    [
      params.status,
      params.confidenceScore,
      params.confidenceThreshold,
      params.selfieSimilarity,
      params.idFrontSimilarity,
      params.metadata,
      params.kycSessionId
    ]
  );
}

/**
 * Insert liveness verification record
 * @param params - Insert parameters
 * @returns Insert result
 */
export async function insertLivenessVerification(params: {
  kycSessionId: number;
  awsSessionId: string;
  status: string;
  confidenceScore: number;
  confidenceThreshold: number;
  selfieSimilarity: number | null;
  idFrontSimilarity: number | null;
  metadata: string;
  verifiedAt: boolean;
}) {
  return runQuery<any>(
    `INSERT INTO liveness_verifications
     (kyc_session_id, aws_session_id, status, confidence_score, confidence_threshold,
      selfie_similarity, id_front_similarity, liveness_metadata, verified_at)
     VALUES (@0, @1, @2, @3, @4, @5, @6, @7, ${params.verifiedAt ? 'GETUTCDATE()' : 'NULL'})`,
    [
      params.kycSessionId,
      params.awsSessionId,
      params.status,
      params.confidenceScore,
      params.confidenceThreshold,
      params.selfieSimilarity,
      params.idFrontSimilarity,
      params.metadata
    ]
  );
}

/**
 * Get liveness verification by KYC session ID
 * @param kycSessionId - KYC session ID
 * @returns Liveness verification record
 */
export async function getLivenessVerificationBySessionId(kycSessionId: number) {
  return runQuery<any>(
    'SELECT TOP 1 * FROM liveness_verifications WHERE kyc_session_id=@0',
    [kycSessionId]
  );
}

/**
 * Count old KYC sessions for cleanup
 * @param olderThanDate - Date threshold
 * @returns Count result
 */
export async function countOldKycSessions(olderThanDate: Date) {
  return runQuery<any>(
    `SELECT COUNT(*) as count
     FROM kyc_sessions
     WHERE status IN ('PASSED', 'FAILED', 'REJECTED')
       AND updated_at < @0`,
    [olderThanDate]
  );
}

/**
 * Delete old KYC sessions after clearing child references that block deletion.
 * Uses a transaction to NULL out identities.kyc_session_id and delete
 * certificate_registry rows before removing the sessions themselves.
 * Other child tables (kyc_documents, kyc_reviews, etc.) use ON DELETE CASCADE.
 */
export async function deleteOldKycSessions(olderThanDate: Date): Promise<number> {
  return withTransaction(async (queryRunner) => {
    const sessionFilter = `
      SELECT id FROM kyc_sessions
      WHERE status IN ('PASSED', 'FAILED', 'REJECTED')
        AND updated_at < @0`;

    await queryRunner.query(
      `UPDATE identities SET kyc_session_id = NULL
       WHERE kyc_session_id IN (${sessionFilter})`,
      [olderThanDate]
    );

    await queryRunner.query(
      `DELETE FROM certificate_registry
       WHERE kyc_session_id IN (${sessionFilter})`,
      [olderThanDate]
    );

    const result = await queryRunner.query(
      `DELETE FROM kyc_sessions
       WHERE status IN ('PASSED', 'FAILED', 'REJECTED')
         AND updated_at < @0`,
      [olderThanDate]
    );

    return result?.rowsAffected?.[0] ?? 0;
  });
}

/**
 * Update stuck KYC sessions to FAILED (processing too long)
 * @param olderThanDate - Date threshold for stuck sessions
 * @returns Update result
 */
export async function updateStuckKycSessions(olderThanDate: Date) {
  return runQuery<any>(
    `UPDATE kyc_sessions
     SET status = 'FAILED'
     WHERE status = 'PROCESSING'
       AND updated_at < @0`,
    [olderThanDate]
  );
}

/**
 * Count stuck KYC sessions
 * @param olderThanDate - Date threshold
 * @returns Count result
 */
export async function countStuckKycSessions(olderThanDate: Date) {
  return runQuery<any>(
    `SELECT COUNT(*) as count
     FROM kyc_sessions
     WHERE status = 'PROCESSING'
       AND updated_at < @0`,
    [olderThanDate]
  );
}

/**
 * Count expired KYC sessions (for preview)
 * @returns Count result
 */
export async function countExpiredKycSessionsForPreview() {
  return runQuery<any>(
    `SELECT COUNT(*) as count
     FROM kyc_sessions
     WHERE status IN ('CREATED', 'PENDING', 'PROCESSING')
       AND expires_at IS NOT NULL
       AND expires_at <= GETUTCDATE()`
  );
}

/**
 * Reset all KYC data for a user in a single transaction.
 * Wipes the KYC session(s), all associated documents, identity record,
 * certificate, and resets kyc_status to NONE on the users row.
 * Contact, address, and employment data are preserved.
 *
 * Transaction order is important due to FK constraints:
 * 1. NULL all doc FK refs on kyc_sessions (before deleting kyc_documents)
 * 2. Delete kyc_documents (including kyc_certificate doc)
 * 3. NULL kyc_session_id on identities, then delete identity rows
 * 4. Delete certificate_registry rows
 * 5. Delete selfie_comparisons, liveness_verifications, kyc_reviews (child rows)
 * 6. Delete kyc_sessions rows
 * 7. Reset users.kyc_status to NONE
 */
export async function resetKycForUser(userId: string | number): Promise<void> {
  await withTransaction(async (runner) => {
    // Step 1: NULL all document FK references on sessions for this user
    await runner.query(
      `UPDATE kyc_sessions
       SET id_front_doc_id = NULL,
           id_back_doc_id = NULL,
           selfie_doc_id = NULL,
           id_hold_doc_id = NULL
       WHERE user_id = @0`,
      [userId]
    );

    // Step 2: Delete all kyc_documents for user (id_front, id_back, selfie, kyc_certificate, temp_uploads)
    await runner.query(
      `DELETE FROM kyc_documents WHERE user_id = @0`,
      [userId]
    );

    // Step 3: NULL identity kyc_session_id FK, then delete identity rows
    await runner.query(
      `UPDATE identities SET kyc_session_id = NULL WHERE user_id = @0`,
      [userId]
    );
    await runner.query(
      `DELETE FROM identities WHERE user_id = @0`,
      [userId]
    );

    // Step 4: Delete certificate_registry rows
    await runner.query(
      `DELETE FROM certificate_registry
       WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @0)`,
      [userId]
    );

    // Step 5: Delete child rows referencing sessions
    await runner.query(
      `DELETE FROM selfie_comparisons
       WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @0)`,
      [userId]
    );
    await runner.query(
      `DELETE FROM liveness_verifications
       WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @0)`,
      [userId]
    );
    await runner.query(
      `DELETE FROM kyc_reviews
       WHERE kyc_session_id IN (SELECT id FROM kyc_sessions WHERE user_id = @0)`,
      [userId]
    );

    // Step 6: Delete kyc_sessions
    await runner.query(
      `DELETE FROM kyc_sessions WHERE user_id = @0`,
      [userId]
    );

    // Step 7: Reset user KYC status
    await runner.query(
      `UPDATE users
       SET kyc_status = 'NONE',
           kyc_passed_at = NULL,
           kyc_valid_until = NULL,
           last_kyc_session_id = NULL,
           updated_at = GETUTCDATE()
       WHERE id = @0`,
      [userId]
    );
  });
}

/**
 * Update KYC session status and notes, but only if current status is not FAILED
 */
export async function updateKycSessionStatusGuarded(
  sessionId: number | string,
  status: string,
  notes: string
): Promise<void> {
  await runQuery<any>(
    `UPDATE kyc_sessions SET status=@0, notes=@1 WHERE id=@2 AND status != 'FAILED'`,
    [status, notes, sessionId]
  );
}

/**
 * Get the latest KYC session for an application (for certificate generation)
 */
export async function getLatestKycSessionByApplicationId(applicationId: number): Promise<any[]> {
  return runQuery<any[]>(
    `SELECT TOP 1 id, status, notes, created_at
     FROM kyc_sessions WHERE application_id=@0 ORDER BY created_at DESC`,
    [applicationId]
  );
}

/**
 * Get the top selfie similarity score for a KYC session
 */
export async function getTopSelfieComparison(kycSessionId: number): Promise<any[]> {
  return runQuery<any[]>(
    `SELECT TOP 1 similarity FROM selfie_comparisons WHERE kyc_session_id=@0 ORDER BY similarity DESC`,
    [kycSessionId]
  );
}