import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { idempotency } from '../middleware/idempotency';
import { requireRecentKyc } from '../middleware/kycPolicy';
import { AppDataSource } from '../config/typeorm.ops';
import { analyzeDocument, saveDocumentOcr } from '../services/textract';
import { decryptPath } from '../services/paths';
import { parseAddressProof } from '../services/parsers/addressProof';
import { env } from '../config/env';
import { startQueriesAnalysis, pollQueriesResult, extractQueryAnswers } from '../services/textractQueries';
import { parseDateToISO } from '../services/normalize';
import { s3 } from '../config/aws';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';

const router = Router();

const bodySchema = z.object({ applicationDocumentId: z.coerce.number().int().positive() });

router.post('/applications/:id/address-proof/analyze', requireAuth, requireOwnerOrRole(), requireRecentKyc, idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = bodySchema.safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const doc = await AppDataSource.query(
      'SELECT TOP 1 id, application_id, file_path FROM application_documents WHERE id=@0',
      [body.data.applicationDocumentId]
    );
    if (!doc.length) return res.status(404).json({ error: 'document_not_found' });
    if (Number(doc[0].application_id) !== Number(params.data.id)) return res.status(400).json({ error: 'document_wrong_application' });

    let fields: ReturnType<typeof parseAddressProof>;
    let usedQueries = false;
    try {
      const ref = JSON.parse(doc[0].file_path);
      if (env.USE_TEXTRACT_QUERIES && ref && ref.kind === 's3' && ref.bucket && ref.key) {
        usedQueries = true;
        const queries = [
          { alias: 'name', text: 'What is the customer name?' },
          { alias: 'address', text: 'What is the full address?' },
          { alias: 'provider', text: 'Who is the provider or issuer?' },
          { alias: 'issueDate', text: 'What is the issue date?' }
        ];
        const jobId = await startQueriesAnalysis(ref.bucket, ref.key, queries);
        const result = await pollQueriesResult(jobId);
        if (result.status !== 'SUCCEEDED') throw new Error('textract_queries_failed');
        const answers = extractQueryAnswers(result.blocks);
        const t = (k: string) => (answers[k]?.text || '').trim();
        fields = {
          name: t('name') || undefined,
          address: t('address') || undefined,
          provider: t('provider') || undefined,
          issueDate: parseDateToISO(t('issueDate')) || undefined,
        } as any;
        if (env.DELETE_SOURCE_AFTER_ANALYSIS) {
          try { await s3.send(new DeleteObjectCommand({ Bucket: ref.bucket, Key: ref.key })); } catch {}
        }
      } else {
        throw new Error('no_s3_ref');
      }
    } catch {
      const ocr = await analyzeDocument({ kind: 'local', path: decryptPath(doc[0].file_path) });
      await saveDocumentOcr(doc[0].id, 'ANALYZE_DOCUMENT', ocr, { kind: 'address_proof' });
      fields = parseAddressProof(ocr.text);
    }

    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      const updates: Array<{ key: string; value: unknown }> = [];
      if (fields.name) updates.push({ key: 'address.full_name', value: fields.name });
      if (fields.address) updates.push({ key: 'address.line', value: fields.address });
      if (fields.provider) updates.push({ key: 'address.provider', value: fields.provider });
      if (fields.issueDate) updates.push({ key: 'address.issue_date', value: fields.issueDate });
      if (fields.type) updates.push({ key: 'address.doc_type', value: fields.type });
      for (const u of updates) {
        const exists = await qr.query('SELECT TOP 1 1 FROM application_answers WHERE application_id=@0 AND field_key=@1', [params.data.id, u.key]);
        const val = JSON.stringify(u.value);
        if (exists && exists.length) {
          await qr.query('UPDATE application_answers SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1', [params.data.id, u.key, val]);
        } else {
          await qr.query('INSERT INTO application_answers (application_id, field_key, field_value) VALUES (@0, @1, @2)', [params.data.id, u.key, val]);
        }
      }
      // Upsert user_addresses (RESIDENTIAL) with extracted address if available
      const { lookupApplication } = await import('../utils/applicationLookup');
      const result = await lookupApplication(params.data.id, 'user_id');
      const app = result ? [result.app] : [];
      if (app.length && (fields.address || fields.name)) {
        const userId = app[0].user_id;
        const addrLine = fields.address || null;
        const addrExists = await qr.query('SELECT TOP 1 1 FROM user_addresses WHERE user_id=@0 AND kind=\'RESIDENTIAL\'', [userId]);
        if (addrExists && addrExists.length) {
          await qr.query('UPDATE user_addresses SET line1=@1, updated_at=GETUTCDATE() WHERE user_id=@0 AND kind=\'RESIDENTIAL\'', [userId, addrLine]);
        } else {
          await qr.query('INSERT INTO user_addresses (user_id, kind, line1, city, country, is_primary) VALUES (@0, \'RESIDENTIAL\', @1, NULL, NULL, 1)', [userId, addrLine]);
        }
      }
      await qr.commitTransaction();
    } catch (e) {
      await qr.rollbackTransaction();
      throw e;
    } finally {
      await qr.release();
    }

    res.json({ ok: true, extracted: fields, mode: usedQueries ? 'queries' : 'regex' });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'address_analyze_failed' });
  }
});

export default router;


