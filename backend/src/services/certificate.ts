import fs from 'fs';
import fsp from 'node:fs/promises';
import path from 'path';
import Mustache from 'mustache';
import puppeteer from 'puppeteer';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { encryptPath } from '../services/paths';
import { escapeHtml } from '../utils/sanitize';
import { buildCertificatePayload, renderCertificatePdf } from './certificates';
import { config } from '../config/config';

type DocType = 'NATIONAL_ID' | 'PASSPORT' | 'DRIVERS';

type Inputs = {
  kycSessionId: number;
  documentType: DocType;
  selfiePath?: string | undefined;
  idFrontPath?: string | undefined;
  idBackPath?: string | undefined;
  passportPath?: string | undefined;
  details: Record<string, unknown>; // extracted identity details
};

export async function generateCertificate(input: Inputs): Promise<{ filePath: string; mimeType: string; sizeBytes: number }> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Ensure only for passed sessions
  const sess = await AppDataSource.query('SELECT TOP 1 id, status, user_id FROM kyc_sessions WHERE id=@0', [input.kycSessionId]);
  if (!sess.length || sess[0].status !== 'PASSED') {
    throw new Error('kyc_not_passed');
  }

  const userId = sess[0].user_id;
  
  // Use the new certificate generation approach
  const payload = await buildCertificatePayload({
    application: { id: 0, product: { keySlug: 'KYC' } },
    identity: {
      first_names: (input.details as any)?.firstName || (input.details as any)?.first_names || '',
      surname: (input.details as any)?.lastName || (input.details as any)?.surname || '',
      id_type: input.documentType as any,
      id_number: (input.details as any)?.idNumber || (input.details as any)?.id_number || '',
      dob: (input.details as any)?.dateOfBirth || (input.details as any)?.dob,
      country: (input.details as any)?.nationality || (input.details as any)?.country,
    },
    kyc: {
      id: input.kycSessionId,
      status: 'PASSED',
      face_similarity: (input as any)?.face_similarity ?? 0,
      docs: [],
    },
    userId,
    orgName: 'PayToday',
    publicVerifyBaseUrl: env.FRONTEND_ORIGIN || 'http://localhost:5173',
    secret: config.certificates.signingSecret || 'changeme',
  });

  // Generate PDF using the new renderer
  const pdfBuffer = await renderCertificatePdf(payload);

  // Save to file system
  const storageRoot = env.STORAGE_ROOT;
  const certDir = path.join(storageRoot, 'certificates');
  fs.mkdirSync(certDir, { recursive: true });
  const filePath = path.join(certDir, `kyc_cert_${input.kycSessionId}_${Date.now()}.pdf`);
  await fsp.writeFile(filePath, pdfBuffer);

  const stat = fs.statSync(filePath);
  const mimeType = 'application/pdf';
  const sizeBytes = stat.size;

  // Persist certificate as a user-scoped KYC document
  const encPath = encryptPath(filePath);
  await AppDataSource.query(
    `INSERT INTO kyc_documents (user_id, doc_key, file_path, mime_type, size_bytes)
     VALUES (@0,@1,@2,@3,@4)`,
    [userId, 'kyc_certificate', encPath, mimeType, sizeBytes]
  );

  // Insert into certificate registry for verification
  const validUntil = new Date(Date.now() + env.KYC_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
  await AppDataSource.query(
    `INSERT INTO certificate_registry 
     (certificate_id, user_id, kyc_session_id, signature_hash, issued_at, valid_until)
     VALUES (@0, @1, @2, @3, GETUTCDATE(), @4)`,
    [payload.certificateId, userId, input.kycSessionId, payload.signature, validUntil]
  );

  return { filePath, mimeType, sizeBytes };
}


