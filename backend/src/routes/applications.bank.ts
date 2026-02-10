import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';
import { idempotency } from '../middleware/idempotency';
import { requireRecentKyc } from '../middleware/kycPolicy';
import { AppDataSource } from '../config/typeorm.ops';
import { analyzeDocument, saveDocumentOcr } from '../services/textract';
import { decryptPath } from '../services/paths';
import { parseBankStatement } from '../services/parsers/bankStatement';
import { env } from '../config/env';
import { startQueriesAnalysis, pollQueriesResult, extractQueryAnswers } from '../services/textractQueries';
import { parseDateToISO, normalizeAmount } from '../services/normalize';
import { s3 } from '../config/aws';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { documents as QDocuments } from '../queries';
import { applications as QApplications } from '../queries';

const router = Router();

const bodySchema = z.object({ applicationDocumentId: z.coerce.number().int().positive() });

router.post('/applications/:id/bank-statement/analyze', requireAuth, requireOwnershipOrPermission('application', (req) => req.params.id!, 'applications.update'), requireRecentKyc, idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = bodySchema.safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    const doc = await QDocuments.getApplicationDocumentById(body.data.applicationDocumentId);
    if (!doc.length) return res.status(404).json({ error: 'document_not_found' });
    if (Number(doc[0].application_id) !== Number(params.data.id)) return res.status(400).json({ error: 'document_wrong_application' });

    let fields: ReturnType<typeof parseBankStatement>;
    let usedQueries = false;
    try {
      const ref = JSON.parse(doc[0].file_path);
      if (env.USE_TEXTRACT_QUERIES && ref && ref.kind === 's3' && ref.bucket && ref.key) {
        usedQueries = true;
        const queries = [
          { alias: 'accountHolder', text: 'What is the account holder name?' },
          { alias: 'accountNumber', text: 'What is the account number?' },
          { alias: 'periodStart', text: 'What is the statement period start date?' },
          { alias: 'periodEnd', text: 'What is the statement period end date?' },
          { alias: 'openingBalance', text: 'What is the opening balance?' },
          { alias: 'closingBalance', text: 'What is the closing balance?' }
        ];
        const jobId = await startQueriesAnalysis(ref.bucket, ref.key, queries);
        const result = await pollQueriesResult(jobId);
        if (result.status !== 'SUCCEEDED') throw new Error('textract_queries_failed');
        const answers = extractQueryAnswers(result.blocks);
        const t = (k: string) => (answers[k]?.text || '').trim();
        fields = {
          accountHolder: t('accountHolder') || undefined,
          accountNumber: t('accountNumber') || undefined,
          periodStart: parseDateToISO(t('periodStart')) || undefined,
          periodEnd: parseDateToISO(t('periodEnd')) || undefined,
          openingBalance: normalizeAmount(t('openingBalance')),
          closingBalance: normalizeAmount(t('closingBalance')),
        } as any;
        if (env.DELETE_SOURCE_AFTER_ANALYSIS && s3) {
          try { await s3.send(new DeleteObjectCommand({ Bucket: ref.bucket, Key: ref.key })); } catch {}
        }
      } else {
        throw new Error('no_s3_ref');
      }
    } catch {
      const ocr = await analyzeDocument({ kind: 'local', path: decryptPath(doc[0].file_path) });
      await saveDocumentOcr(doc[0].id, 'ANALYZE_DOCUMENT', ocr, { kind: 'bank_statement' });
      fields = parseBankStatement(ocr.text);
    }

    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      const updates: Array<{ key: string; value: unknown }> = [];
      if (fields.bankName) updates.push({ key: 'bank.bank_name', value: fields.bankName });
      if (fields.accountNumber) updates.push({ key: 'bank.account_number', value: fields.accountNumber });
      if (fields.accountHolder) updates.push({ key: 'bank.account_holder', value: fields.accountHolder });
      if (fields.periodStart) updates.push({ key: 'bank.period_start', value: fields.periodStart });
      if (fields.periodEnd) updates.push({ key: 'bank.period_end', value: fields.periodEnd });
      for (const u of updates) {
        const val = JSON.stringify(u.value);
        const exists = await QApplications.checkApplicationAnswerExists(
          params.data.id,
          u.key,
          false,
          qr
        );
        if (exists && exists.length) {
          await QApplications.updateApplicationAnswer(
            params.data.id,
            u.key,
            val,
            false,
            qr
          );
        } else {
          await QApplications.insertApplicationAnswer(
            params.data.id,
            u.key,
            val,
            false,
            qr
          );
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
    res.status(500).json({ error: 'bank_analyze_failed' });
  }
});

export default router;


