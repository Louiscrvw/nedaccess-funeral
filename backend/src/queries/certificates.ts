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

