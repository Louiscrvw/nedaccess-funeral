import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import sharp from 'sharp';

type CertInput = {
  outputPath: string;
  user: { id: string; email?: string | null };
  identity: { surname?: string | null; first_names?: string | null; id_type?: string | null; id_number?: string | null; dob?: string | null; country?: string | null; gender?: string | null };
  kyc: { sessionId: number; verifiedAt: Date; confidence?: number | null };
  images: Array<{ label: string; localPath: string }>;
};

export async function generateKycCertificate(input: CertInput): Promise<string> {
  const { outputPath, user, identity, kyc, images } = input;
  const dir = path.dirname(outputPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  const doc = new PDFDocument({ size: 'A4', margin: 40 });
  const stream = fs.createWriteStream(outputPath);
  doc.pipe(stream);

  // Header
  doc.fontSize(20).text('KYC Verification Certificate', { align: 'center' });
  doc.moveDown();
  doc.fontSize(10).text(`User ID: ${user.id}`);
  if (user.email) doc.text(`Email: ${user.email}`);
  doc.text(`KYC Session: ${kyc.sessionId}`);
  doc.text(`Verified At: ${kyc.verifiedAt.toISOString()}`);
  if (kyc.confidence != null) doc.text(`Liveness Confidence: ${kyc.confidence}%`);
  doc.moveDown();

  // Identity
  doc.fontSize(12).text('Identity');
  doc.fontSize(10);
  const line = (k: string, v?: string | null) => { if (v) doc.text(`${k}: ${v}`); };
  line('Surname', identity.surname);
  line('First Names', identity.first_names);
  line('ID Type', identity.id_type);
  line('ID Number', identity.id_number);
  line('Date of Birth', identity.dob);
  line('Country', identity.country);
  line('Gender', identity.gender);
  doc.moveDown();

  // Images thumbs on main page
  if (images.length) {
    doc.fontSize(12).text('Thumbnails');
    doc.moveDown(0.5);
    const thumbSize = 160;
    const gap = 20;
    let x = doc.x;
    let y = doc.y;
    for (const img of images) {
      const buf = await sharp(img.localPath).resize(thumbSize, thumbSize, { fit: 'cover' }).jpeg({ quality: 70 }).toBuffer();
      doc.image(buf, x, y, { width: thumbSize, height: thumbSize });
      doc.fontSize(9).text(img.label, x, y + thumbSize + 4, { width: thumbSize, align: 'center' });
      x += thumbSize + gap;
      if (x + thumbSize > doc.page.width - doc.page.margins.right) {
        x = doc.x;
        y += thumbSize + 28;
      }
    }
  }

  doc.end();
  await new Promise<void>((res) => stream.on('finish', () => res()));
  return outputPath;
}


