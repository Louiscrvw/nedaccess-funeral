import fs from 'fs';
import fsp from 'node:fs/promises';
import path from 'path';
import Mustache from 'mustache';
import puppeteer from 'puppeteer';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { encryptPath } from '../services/paths';
import { escapeHtml } from '../utils/sanitize';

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
  const sess = await AppDataSource.query('SELECT TOP 1 id, status FROM kyc_sessions WHERE id=@0', [input.kycSessionId]);
  if (!sess.length || sess[0].status !== 'PASSED') {
    throw new Error('kyc_not_passed');
  }

  const storageRoot = env.STORAGE_ROOT;
  const certDir = path.join(storageRoot, 'certificates');
  fs.mkdirSync(certDir, { recursive: true });
  const filePath = path.join(certDir, `kyc_cert_${input.kycSessionId}_${Date.now()}.pdf`);

  // Build Mustache payload expected by templates/kyc-certificate.html
  // SECURITY: Escape all user-provided data to prevent XSS in PDF
  const issuedAt = new Date();
  const issuedAtPretty = issuedAt.toISOString().slice(0,16).replace('T',' ');
  const templatePath = path.join(process.cwd(), 'templates', 'kyc-certificate.html');
  const template = await fsp.readFile(templatePath, 'utf8');
  
  // Extract and escape user-provided values
  const firstName = escapeHtml((input.details as any)?.first_names ?? '');
  const surname = escapeHtml((input.details as any)?.surname ?? '');
  const fullName = `${firstName} ${surname}`.trim() || '—';
  const idType = escapeHtml((input.details as any)?.id_type ?? input.documentType ?? 'ID_CARD');
  const dateOfBirth = escapeHtml((input.details as any)?.dob ?? '');
  const nationality = escapeHtml((input.details as any)?.country ?? '');
  const rawIdNumber = ((input.details as any)?.id_number ?? '').toString();
  const maskedIdNumber = rawIdNumber.replace(/.(?=.{4})/g, '•');
  
  const payload = {
    certificateId: `KYC-${input.kycSessionId}-${Date.now()}`,
    issuedAtPretty,
    applicant: {
      fullName,
      idType,
      dateOfBirth,
      nationality,
    },
    maskedIdNumber,
    kyc: {
      sessionId: input.kycSessionId,
      notes: '',
      faceMatch: { similarity: (input as any)?.face_similarity ?? '', threshold: (env.FACE_MATCH_THRESHOLD ?? 85) },
      docs: [
        ...(input.selfiePath ? [{ img: `file://${path.resolve(input.selfiePath)}`, label: 'Selfie' }] : []),
        ...(input.idFrontPath ? [{ img: `file://${path.resolve(input.idFrontPath)}`, label: 'ID Front' }] : []),
        ...(input.idBackPath ? [{ img: `file://${path.resolve(input.idBackPath)}`, label: 'ID Back' }] : []),
        ...(input.passportPath ? [{ img: `file://${path.resolve(input.passportPath)}`, label: 'Passport' }] : []),
      ],
    },
    organisation: { name: 'Pay Today', authoriserName: 'Compliance Officer', authoriserRole: 'KYC / AML' },
    verifyUrl: 'https://verifytoday.io',
    signature: '—',
    qrPngDataUrl: '',
  } as any;

  const html = Mustache.render(template, payload);
  const browser = await puppeteer.launch({ args: ['--no-sandbox','--disable-setuid-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdfBuffer = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '12mm', right: '12mm', bottom: '12mm', left: '12mm' } });
    await fsp.writeFile(filePath, pdfBuffer);
  } finally {
    await browser.close();
  }

  const stat = fs.statSync(filePath);
  const mimeType = 'application/pdf';
  const sizeBytes = stat.size;

  // Persist certificate as a user-scoped KYC document
  const sessRows = await AppDataSource.query('SELECT TOP 1 user_id FROM kyc_sessions WHERE id=@0', [input.kycSessionId]);
  const userId = sessRows.length ? String(sessRows[0].user_id) : null;
  if (userId) {
    const encPath = encryptPath(filePath);
    await AppDataSource.query(
      `INSERT INTO kyc_documents (user_id, doc_key, file_path, mime_type, size_bytes)
       VALUES (@0,@1,@2,@3,@4)`,
      [userId, 'kyc_certificate', encPath, mimeType, sizeBytes]
    );
  }

  return { filePath, mimeType, sizeBytes };
}


