import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import Mustache from 'mustache';
import QRCode from 'qrcode';
import { format } from 'date-fns';
import puppeteer from 'puppeteer';
import { env } from '../config/env';

export type KycCertificatePayload = {
  certificateId: string;
  applicationId: number;
  productKey: string;
  application?: { id: number; productKey: string };
  issuedAtISO: string;
  issuedAtPretty: string;
  organisation: { name: string; website?: string };
  applicant: {
    fullName: string;
    idType: 'ID_CARD' | 'PASSPORT' | 'DRIVERS';
    idNumber: string;
    dateOfBirth?: string;
    nationality?: string;
  };
  kyc: {
    sessionId: number;
    status: 'PASSED';
    faceMatch: { similarity: number | string; threshold: number | string };
    selfieQuality?: { brightness?: number; sharpness?: number; eyesOpen?: boolean };
    docs: Array<{ key: string; label: string; mimeType: string; img?: string; isPdf?: boolean }>;
    hasPdfDocs?: boolean;
    notes?: string;
  };
  verifyUrl: string;
  qrPngDataUrl: string;
  signature: string;
  maskedIdNumber: string;
  brand?: { primary?: string; secondary?: string; accent?: string };
};

function maskIdNumber(id: string): string {
  if (!id) return '';
  const last4 = id.slice(-4);
  return '•'.repeat(Math.max(0, id.length - 4)) + last4;
}

export async function buildCertificatePayload(params: {
  application: { id: number; product: { keySlug: string } };
  identity: { first_names: string; surname: string; id_type: 'ID_CARD'|'PASSPORT'|'DRIVERS'; id_number: string; dob?: string; country?: string };
  kyc: { id: number; status: 'PASSED'; face_similarity: number; selfieQuality?: any; notes?: string; docs: Array<{ key: string; label: string; mimeType: string; img?: string }> };
  userId: number;
  orgName: string;
  publicVerifyBaseUrl: string;
  secret: string;
}): Promise<KycCertificatePayload> {
  const certificateId = crypto.randomUUID();
  const signature = crypto.createHmac('sha256', params.secret).update(`${certificateId}.${params.kyc.id}.${params.userId}`).digest('hex');
  const verifyUrl = `${params.publicVerifyBaseUrl.replace(/\/$/, '')}/cert/${certificateId}?sig=${signature}`;
  const qrText = verifyUrl; // QR code and verification URL are now identical
  const qrPngDataUrl = await QRCode.toDataURL(qrText, { margin: 3, scale: 6 });
  const issuedAtISO = new Date().toISOString();
  const issuedAtPretty = format(new Date(), 'dd MMM yyyy, HH:mm');
  const threshold = env.FACE_MATCH_THRESHOLD;
  const similarity = Math.round((params.kyc.face_similarity ?? 0) * 10) / 10;
  const applicantBase: any = {
    fullName: `${params.identity.first_names} ${params.identity.surname}`.trim(),
    idType: params.identity.id_type,
    idNumber: params.identity.id_number,
  };
  if (params.identity.dob) applicantBase.dateOfBirth = params.identity.dob;
  if (params.identity.country) applicantBase.nationality = params.identity.country;

  const docs = params.kyc.docs || [];
  const kycBase: any = {
    sessionId: params.kyc.id,
    status: 'PASSED',
    faceMatch: { similarity, threshold },
    docs,
    hasPdfDocs: docs.some((d: any) => d.isPdf) || undefined,
  };
  if (params.kyc.selfieQuality) kycBase.selfieQuality = params.kyc.selfieQuality;
  if (params.kyc.notes) kycBase.notes = params.kyc.notes;

  const payload: KycCertificatePayload = {
    certificateId,
    applicationId: params.application.id,
    productKey: params.application.product.keySlug,
    application: { id: params.application.id, productKey: params.application.product.keySlug },
    issuedAtISO,
    issuedAtPretty,
    organisation: { name: params.orgName },
    applicant: applicantBase,
    kyc: kycBase,
    verifyUrl,
    qrPngDataUrl,
    signature,
    maskedIdNumber: maskIdNumber(params.identity.id_number || ''),
    brand: { primary: '#2D21E9', secondary: '#1AFFD5', accent: '#920FD4' },
  };
  return payload;
}

export async function renderCertificatePdf(payload: KycCertificatePayload): Promise<Buffer> {
  // Use __dirname to get the correct path relative to the compiled dist directory
  const templatePath = path.join(__dirname, '..', 'templates', 'kyc-certificate.html');
  const template = await fs.readFile(templatePath, 'utf8');
  const html = Mustache.render(template, payload);
  const browser = await puppeteer.launch({ args: ['--no-sandbox','--disable-setuid-sandbox'] });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'networkidle0' });
    const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '6mm', right: '6mm', bottom: '6mm', left: '6mm' } });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}


