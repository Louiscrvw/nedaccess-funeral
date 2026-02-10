import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';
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
import { documents as QDocuments } from '../queries';
import { applications as QApplications } from '../queries';
import { userProfiles as QUserProfiles } from '../queries';

const router = Router();

const bodySchema = z.object({ applicationDocumentId: z.coerce.number().int().positive() });

router.post('/applications/:id/address-proof/analyze', requireAuth, requireOwnershipOrPermission('application', (req) => req.params.id!, 'applications.update'), requireRecentKyc, idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = bodySchema.safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    const doc = await QDocuments.getApplicationDocumentById(body.data.applicationDocumentId);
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
        if (env.DELETE_SOURCE_AFTER_ANALYSIS && s3) {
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
      // Upsert user_addresses (RESIDENTIAL) with extracted address if available
      const { lookupApplication } = await import('../queries/applications');
      const result = await lookupApplication(params.data.id, 'user_id');
      const app = result ? [result.app] : [];
      if (app.length && (fields.address || fields.name)) {
        const userId = app[0].user_id;
        const addrLine = fields.address || '';
        const addrExists = await QUserProfiles.getUserAddressExists(userId, 'RESIDENTIAL', qr);
        if (addrExists && addrExists.length) {
          await QUserProfiles.updateUserAddress(userId, 'RESIDENTIAL', addrLine, qr);
        } else {
          await QUserProfiles.insertUserAddress(userId, 'RESIDENTIAL', addrLine, null, null, true, qr);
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


