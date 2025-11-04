import { DetectDocumentTextCommand, AnalyzeDocumentCommand, AnalyzeIDCommand } from '@aws-sdk/client-textract';
import { getTextract } from '../config/aws';
import type { FileRef } from '../storage/FileSource';
import { getFileSource } from '../storage';
import { env } from '../config/env';
import { config } from '../config/config';
import { AppDataSource } from '../config/typeorm.ops';
import fs from 'fs';
import path from 'path';

export type OcrResult = { text: string; pages: number; kv?: Record<string, string>; raw?: any };

const MAX_SYNC_PAGES = env.KYC_MAX_SYNC_PAGES ?? 5;

function concatText(lines?: Array<{ Text?: string }>): string {
  if (!lines) return '';
  return lines.map((l) => l.Text || '').filter(Boolean).join('\n');
}

export async function detectText(ref: FileRef): Promise<OcrResult> {
  const bytes = await getFileSource().getBytes(ref);
  const t0 = Date.now();
  const textract = await getTextract();
  const out = await textract.send(new DetectDocumentTextCommand({ Document: { Bytes: bytes } }));
  const dt = Date.now() - t0;
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[OCR] detectText ms=', dt);
  }
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[KYC_DEBUG] Textract DetectDocumentText raw:', JSON.stringify(out, null, 2));
    try {
      const p = path.join(process.cwd(), 'storage', `textract-detect-${Date.now()}.json`);
      fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
    } catch {}
  }
  const text = concatText(
    out.Blocks?.filter((b) => b.BlockType === 'LINE' && typeof b.Text === 'string').map((b) => ({ Text: b.Text as string }))
  );
  // DetectDocumentText returns a single page for images; for simple purposes treat as 1 page
  return { text, pages: 1, raw: out };
}

export async function analyzeDocument(ref: FileRef): Promise<OcrResult> {
  const bytes = await getFileSource().getBytes(ref);
  const t0 = Date.now();
  const textract = await getTextract();
  const out = await textract.send(
    new AnalyzeDocumentCommand({
      Document: { Bytes: bytes },
      FeatureTypes: ['FORMS', 'TABLES'],
    })
  );
  const dt = Date.now() - t0;
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[OCR] analyzeDocument ms=', dt, 'blocks=', (out.Blocks || []).length);
  }
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[KYC_DEBUG] Textract AnalyzeDocument raw:', JSON.stringify(out, null, 2));
    try {
      const p = path.join(process.cwd(), 'storage', `textract-analyze-${Date.now()}.json`);
      fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
    } catch {}
  }

  // Page count estimation (Textract AnalyzeDocument doesn't return page count directly for images)
  const pages = 1;

  if (pages > MAX_SYNC_PAGES) {
    throw new Error('too_many_pages');
  }

  const text = concatText(
    out.Blocks?.filter((b) => b.BlockType === 'LINE' && typeof b.Text === 'string').map((b) => ({ Text: b.Text as string }))
  );

  const kv: Record<string, string> = {};
  const blocks = out.Blocks || [];
  const blockMap = new Map<string, any>();
  for (const b of blocks) if (b.Id) blockMap.set(b.Id, b);

  // Extract key-values
  for (const b of blocks) {
    if (b.BlockType === 'KEY_VALUE_SET' && b.EntityTypes?.includes('KEY')) {
      // find child text for KEY
      const keyTextParts: string[] = [];
      for (const rel of b.Relationships || []) {
        if (rel.Type === 'CHILD') {
          for (const cid of rel.Ids || []) {
            const cb = blockMap.get(cid);
            if (cb?.BlockType === 'WORD' && cb.Text) keyTextParts.push(cb.Text);
          }
        }
        if (rel.Type === 'VALUE') {
          for (const vid of rel.Ids || []) {
            const vb = blockMap.get(vid);
            if (!vb) continue;
            const valParts: string[] = [];
            for (const vrel of vb.Relationships || []) {
              if (vrel.Type === 'CHILD') {
                for (const w of vrel.Ids || []) {
                  const wb = blockMap.get(w);
                  if (wb?.BlockType === 'WORD' && wb.Text) valParts.push(wb.Text);
                }
              }
            }
            const k = keyTextParts.join(' ').trim();
            const v = valParts.join(' ').trim();
            if (k) kv[k] = v;
          }
        }
      }
    }
  }

  return { text, pages, kv, raw: out };
}

export async function analyzeIdSmart(ref: FileRef): Promise<{ fields: Record<string, string>; raw?: any }> {
  // Best-effort: if AnalyzeID is not permitted or fails, surface error to caller to fallback
  const bytes = await getFileSource().getBytes(ref);
  const textract = await getTextract();
  const out = await textract.send(new AnalyzeIDCommand({ DocumentPages: [{ Bytes: bytes }] }));
  if (config.kyc.debug) {
    // eslint-disable-next-line no-console
    console.log('[KYC_DEBUG] Textract AnalyzeID raw:', JSON.stringify(out, null, 2));
    try {
      const p = path.join(process.cwd(), 'storage', `textract-analyzeid-${Date.now()}.json`);
      fs.writeFileSync(p, JSON.stringify(out, null, 2), 'utf8');
    } catch {}
  }
  const fields: Record<string, string> = {};
  for (const doc of out.IdentityDocuments || []) {
    for (const f of doc.IdentityDocumentFields || []) {
      const key = (f.Type?.Text || '').toUpperCase();
      const val = (f.ValueDetection?.Text || '').trim();
      if (key && val) fields[key] = val;
    }
  }
  return { fields, raw: out };
}

export async function saveDocumentOcr(
  applicationDocumentId: number,
  mode: 'DETECT_TEXT' | 'ANALYZE_DOCUMENT',
  result: OcrResult,
  features?: Record<string, unknown> | null,
) {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  await AppDataSource.query(
    `INSERT INTO document_ocr (application_document_id, textract_mode, page_count, text, kv_pairs, features)
     VALUES (@0, @1, @2, @3, @4, @5)`,
    [
      applicationDocumentId,
      mode,
      result.pages ?? null,
      result.text ?? null,
      JSON.stringify(result.kv || {}),
      JSON.stringify(features ?? null),
    ]
  );
}
