import { runQuery, SqlParams } from './base';

/**
 * Get certificate details for verification by certificate ID
 * @param certificateId - The UUID certificate ID from the certificate
 * @returns Certificate details with user identity and KYC session info
 */
export async function getCertificateForVerification(certificateId: string): Promise<any[]> {
  const sql = `
    SELECT 
      cr.certificate_id,
      cr.user_id,
      cr.kyc_session_id,
      cr.signature_hash,
      cr.issued_at,
      cr.valid_until,
      cr.revoked_at,
      cr.revoked_reason,
      i.first_name,
      i.last_name,
      i.id_number,
      ks.status as kyc_status
    FROM certificate_registry cr
    LEFT JOIN identities i ON i.user_id = cr.user_id
    LEFT JOIN kyc_sessions ks ON ks.id = cr.kyc_session_id
    WHERE cr.certificate_id = @0
  `;
  const params: SqlParams = [certificateId];
  return runQuery<any[]>(sql, params);
}

/**
 * Insert a certificate registry record
 */
export async function insertCertificateRegistry(params: {
  certificateId: string;
  userId: string | number;
  kycSessionId: number;
  signatureHash: string;
  validUntil: Date;
}): Promise<void> {
  await runQuery<any>(
    `INSERT INTO certificate_registry (certificate_id, user_id, kyc_session_id, signature_hash, issued_at, valid_until)
     VALUES (@0, @1, @2, @3, GETUTCDATE(), @4)`,
    [params.certificateId, params.userId, params.kycSessionId, params.signatureHash, params.validUntil]
  );
}

/**
 * Get KYC certificate document for a user
 * @param userId - The user ID
 * @returns Latest KYC certificate document
 */
export async function getKycCertificateDocument(userId: number): Promise<any[]> {
  const sql = `
    SELECT TOP 1 id, file_content, mime_type, size_bytes, created_at
    FROM kyc_documents
    WHERE user_id = @0 AND doc_key = 'kyc_certificate'
    ORDER BY created_at DESC
  `;
  const params: SqlParams = [userId];
  return runQuery<any[]>(sql, params);
}

