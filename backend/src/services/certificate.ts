import fs from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { buildCertificatePayload, renderCertificatePdf } from './certificates';
import { config } from '../config/config';
import * as QKycSessions from '../queries/kycSessions';
import * as QKycDocuments from '../queries/kycDocuments';

type DocType = 'NATIONAL_ID' | 'PASSPORT' | 'DRIVERS';

type Inputs = {
  kycSessionId: number;
  documentType?: DocType;
  details: Record<string, unknown>;
};

type ProcessedDoc = {
  key: string;
  label: string;
  mimeType: string;
  img?: string;
  pdfBuffer?: Buffer;
};

const DOC_LABELS: Record<string, string> = {
  selfie: 'Selfie',
  id_front: 'ID Front',
  id_back: 'ID Back',
  id_hold: 'ID Held',
  passport: 'Passport',
};

async function readDocContent(docId: number): Promise<{ content: Buffer; mimeType: string } | null> {
  const rowsResult: unknown = await QKycDocuments.getKycDocumentContentById(docId);
  const rows: any[] = Array.isArray(rowsResult) ? rowsResult : [];
  if (!rows.length || !rows[0]) return null;

  const row = rows[0];
  const mimeType: string = row.mime_type || 'application/octet-stream';

  if (row.file_content) {
    return { content: Buffer.from(row.file_content), mimeType };
  }

  if (row.file_path) {
    try {
      const content = await fs.readFile(row.file_path);
      return { content, mimeType };
    } catch {
      return null;
    }
  }

  return null;
}

async function processDoc(role: string, docId: number | null | undefined): Promise<ProcessedDoc | null> {
  if (!docId) return null;

  const label = DOC_LABELS[role] ?? role;
  const result = await readDocContent(docId);
  if (!result) return null;

  const { content, mimeType } = result;

  if (mimeType === 'application/pdf') {
    return {
      key: role,
      label,
      mimeType,
      pdfBuffer: content,
    };
  }

  const base64 = content.toString('base64');
  const img = `data:${mimeType};base64,${base64}`;
  return { key: role, label, mimeType, img };
}

async function mergePdfs(certBuffer: Buffer, pdfDocs: ProcessedDoc[]): Promise<Buffer> {
  const merged = await PDFDocument.create();

  const certPdf = await PDFDocument.load(certBuffer);
  const certPages = await merged.copyPages(certPdf, certPdf.getPageIndices());
  certPages.forEach((p) => merged.addPage(p));

  for (const doc of pdfDocs) {
    if (!doc.pdfBuffer) continue;
    const appended = await PDFDocument.load(doc.pdfBuffer);
    const pages = await merged.copyPages(appended, appended.getPageIndices());
    pages.forEach((p) => merged.addPage(p));
  }

  const bytes = await merged.save();
  return Buffer.from(bytes);
}

export async function generateCertificate(input: Inputs): Promise<{ filePath: string; mimeType: string; sizeBytes: number }> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  const sess = await AppDataSource.query(
    'SELECT TOP 1 id, status, user_id FROM kyc_sessions WHERE id=@0',
    [input.kycSessionId]
  );
  if (!sess.length || sess[0].status !== 'PASSED') {
    throw new Error('kyc_not_passed');
  }
  const userId = sess[0].user_id;

  const sessDocsResult: unknown = await QKycSessions.getKycSessionForCertificate(input.kycSessionId);
  const sessDocs: any[] = Array.isArray(sessDocsResult) ? sessDocsResult : [];
  const sessDoc = sessDocs[0] ?? {};

  const sessionDocType: string = sessDoc.document_type ?? '';
  const resolvedDocType: DocType = input.documentType
    ?? (sessionDocType === 'PASSPORT' ? 'PASSPORT'
      : sessionDocType === 'DRIVER_LICENCE' ? 'DRIVERS'
      : 'NATIONAL_ID');

  const docRoles: Array<{ role: string; id: number | null }> = [
    { role: 'selfie', id: sessDoc.selfie_doc_id ?? null },
    { role: 'id_front', id: sessDoc.id_front_doc_id ?? null },
    { role: 'id_back', id: sessDoc.id_back_doc_id ?? null },
    { role: 'id_hold', id: sessDoc.id_hold_doc_id ?? null },
  ];

  if (resolvedDocType === 'PASSPORT') {
    docRoles.push({ role: 'passport', id: sessDoc.id_front_doc_id ?? null });
  }

  const processed = await Promise.all(
    docRoles.map(({ role, id }) => processDoc(role, id))
  );
  const validDocs = processed.filter((d): d is ProcessedDoc => d !== null);

  const pdfDocs = validDocs.filter((d) => d.pdfBuffer);
  const docsForPayload = validDocs.map((d) => {
    const entry: { key: string; label: string; mimeType: string; img?: string; isPdf?: boolean } = {
      key: d.key,
      label: d.label,
      mimeType: d.mimeType,
    };
    if (d.img) entry.img = d.img;
    if (d.pdfBuffer) entry.isPdf = true;
    return entry;
  });

  const payload = await buildCertificatePayload({
    application: { id: 0, product: { keySlug: 'KYC' } },
    identity: {
      first_names: (input.details as any)?.firstName || (input.details as any)?.first_names || '',
      surname: (input.details as any)?.lastName || (input.details as any)?.surname || '',
      id_type: resolvedDocType as any,
      id_number: (input.details as any)?.idNumber || (input.details as any)?.id_number || '',
      dob: (input.details as any)?.dateOfBirth || (input.details as any)?.dob,
      country: (input.details as any)?.nationality || (input.details as any)?.country,
    },
    kyc: {
      id: input.kycSessionId,
      status: 'PASSED',
      face_similarity: (input as any)?.face_similarity ?? 0,
      docs: docsForPayload,
    },
    userId,
    orgName: 'PayToday',
    publicVerifyBaseUrl: env.FRONTEND_ORIGIN || 'http://localhost:5173',
    secret: config.certificates.signingSecret || 'changeme',
  });

  let pdfBuffer = await renderCertificatePdf(payload);

  if (pdfDocs.length > 0) {
    pdfBuffer = await mergePdfs(pdfBuffer, pdfDocs);
  }

  const mimeType = 'application/pdf';
  const sizeBytes = pdfBuffer.length;

  await AppDataSource.query(
    `INSERT INTO kyc_documents (user_id, doc_key, file_content, mime_type, size_bytes)
     VALUES (@0, @1, @2, @3, @4)`,
    [userId, 'kyc_certificate', pdfBuffer, mimeType, sizeBytes]
  );

  const validUntil = new Date(Date.now() + env.KYC_VALIDITY_DAYS * 24 * 60 * 60 * 1000);
  await AppDataSource.query(
    `INSERT INTO certificate_registry 
     (certificate_id, user_id, kyc_session_id, signature_hash, issued_at, valid_until)
     VALUES (@0, @1, @2, @3, GETUTCDATE(), @4)`,
    [payload.certificateId, userId, input.kycSessionId, payload.signature, validUntil]
  );

  return { filePath: `certificate_${payload.certificateId}.pdf`, mimeType, sizeBytes };
}
