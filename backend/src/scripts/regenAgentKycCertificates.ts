/**
 * One-off script: re-generates KYC certificates for all clients whose KYC
 * was approved via the agent manual verification flow (verification_method = 'AGENT_MANUAL').
 *
 * Use this after changes to the certificate template or the document-embedding
 * logic to bring existing agent-KYC'd clients up to date.
 *
 * Safe to run multiple times — old kyc_certificate docs and certificate_registry
 * entries are deleted for the session before re-generation.
 *
 * Flags:
 *   --dry-run   Print which sessions would be processed, but make no changes.
 *   --session   Process a single session ID only (e.g. --session 42)
 *
 * Usage:
 *   yarn regen:agent-kyc-certs
 *   yarn regen:agent-kyc-certs -- --dry-run
 *   yarn regen:agent-kyc-certs -- --session 42
 *
 * Or after building:
 *   node dist/scripts/regenAgentKycCertificates.js
 */
import { AppDataSource } from '../config/typeorm.ops';
import { generateCertificate } from '../services/certificate';

const isDryRun = process.argv.includes('--dry-run');
const sessionArg = process.argv.indexOf('--session');
const singleSessionId = sessionArg !== -1 ? Number(process.argv[sessionArg + 1]) : null;

async function deleteExistingCertificate(userId: number, sessionId: number): Promise<void> {
  await AppDataSource.query(
    `DELETE FROM kyc_documents WHERE user_id = @0 AND doc_key = 'kyc_certificate'`,
    [userId]
  );
  await AppDataSource.query(
    `DELETE FROM certificate_registry WHERE kyc_session_id = @0`,
    [sessionId]
  );
}

async function main() {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  let sessions: Array<{ id: number; user_id: number; document_type: string }>;

  if (singleSessionId) {
    sessions = await AppDataSource.query(
      `SELECT id, user_id, document_type
       FROM kyc_sessions
       WHERE id = @0
         AND status = 'PASSED'
         AND verification_method = 'AGENT_MANUAL'`,
      [singleSessionId]
    );
  } else {
    sessions = await AppDataSource.query(
      `SELECT id, user_id, document_type
       FROM kyc_sessions
       WHERE status = 'PASSED'
         AND verification_method = 'AGENT_MANUAL'
       ORDER BY id`
    );
  }

  console.log(`Found ${sessions.length} agent-KYC session(s) to reprocess${isDryRun ? ' (DRY RUN — no changes)' : ''}`);

  if (sessions.length === 0) {
    console.log('Nothing to do.');
    await AppDataSource.destroy();
    return;
  }

  for (const s of sessions) {
    const docType = s.document_type === 'PASSPORT' ? 'PASSPORT'
      : s.document_type === 'DRIVER_LICENCE' ? 'DRIVERS'
      : 'NATIONAL_ID';

    console.log(`Session ${s.id}  user ${s.user_id}  doc_type=${s.document_type}`);

    if (isDryRun) continue;
  }

  if (isDryRun) {
    await AppDataSource.destroy();
    return;
  }

  const identityRows: Array<{
    session_id: number;
    user_id: number;
    first_name: string;
    last_name: string;
    id_number: string;
    date_of_birth: string;
    nationality: string;
  }> = await AppDataSource.query(
    `SELECT i.kyc_session_id AS session_id, i.user_id, i.first_name, i.last_name,
            i.id_number, i.date_of_birth, i.nationality
     FROM identities i
     WHERE i.kyc_session_id IN (
       SELECT id FROM kyc_sessions
       WHERE status = 'PASSED' AND verification_method = 'AGENT_MANUAL'
       ${singleSessionId ? `AND id = ${singleSessionId}` : ''}
     )`
  );

  const identityBySession = new Map(identityRows.map((r) => [r.session_id, r]));

  let success = 0;
  let failed = 0;
  let skipped = 0;

  for (const s of sessions) {
    const identity = identityBySession.get(s.id);
    if (!identity) {
      console.warn(`  Session ${s.id}: no identity record found — skipping`);
      skipped++;
      continue;
    }

    const docType = s.document_type === 'PASSPORT' ? 'PASSPORT' as const
      : s.document_type === 'DRIVER_LICENCE' ? 'DRIVERS' as const
      : 'NATIONAL_ID' as const;

    try {
      await deleteExistingCertificate(s.user_id, s.id);

      await generateCertificate({
        kycSessionId: s.id,
        documentType: docType,
        details: {
          firstName: identity.first_name,
          lastName: identity.last_name,
          idNumber: identity.id_number,
          dateOfBirth: identity.date_of_birth,
          nationality: identity.nationality,
        },
      });

      console.log(`  Session ${s.id}: certificate generated`);
      success++;
    } catch (err: any) {
      console.error(`  Session ${s.id}: FAILED — ${err.message}`);
      failed++;
    }
  }

  console.log(`\nCompleted: ${success} succeeded, ${failed} failed, ${skipped} skipped (no identity)`);

  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
