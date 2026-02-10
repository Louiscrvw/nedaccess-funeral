import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';
import { idempotency } from '../middleware/idempotency';
import { AppDataSource } from '../config/typeorm.ops';
import { analyzeDocument, saveDocumentOcr } from '../services/textract';
import { decryptPath } from '../services/paths';
import { parsePayslip } from '../services/parsers/payslip';
import { env } from '../config/env';
import { startQueriesAnalysis, pollQueriesResult, extractQueryAnswers } from '../services/textractQueries';
import { normalizeAmount, parseDateToISO } from '../services/normalize';
import { s3 } from '../config/aws';
import { DeleteObjectCommand } from '@aws-sdk/client-s3';
import { documents as QDocuments } from '../queries';
import { applications as QApplications } from '../queries';

const router = Router();

const bodySchema = z.object({ applicationDocumentId: z.coerce.number().int().positive() });

router.post('/applications/:id/payslip/analyze', requireAuth, requireOwnershipOrPermission('application', (req) => req.params.id!, 'applications.update'), idempotency(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = bodySchema.safeParse(req.body);
  if (!params.success || !body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    const doc = await QDocuments.getApplicationDocumentById(body.data.applicationDocumentId);
    if (!doc.length) return res.status(404).json({ error: 'document_not_found' });
    if (Number(doc[0].application_id) !== Number(params.data.id)) return res.status(400).json({ error: 'document_wrong_application' });

    // Detect S3 ref vs local path
    let fields: ReturnType<typeof parsePayslip>;
    let usedQueries = false;
    try {
      const ref = JSON.parse(doc[0].file_path);
      if (env.USE_TEXTRACT_QUERIES && ref && ref.kind === 's3' && ref.bucket && ref.key) {
        usedQueries = true;
        const queries = [
          { alias: 'employer', text: 'What is the employer or company name?' },
          { alias: 'employeeName', text: 'What is the employee name?' },
          { alias: 'grossPay', text: 'What is the gross pay for the month?' },
          { alias: 'netPay', text: 'What is the net pay for the month?' },
          { alias: 'period', text: 'What is the pay period or period range?' },
          { alias: 'payDate', text: 'What is the payment date or pay date?' },
          { alias: 'taxation', text: 'What is the taxation (PAYE) amount for the month?' },
          { alias: 'pension_provident', text: 'What is the pension or provident deduction for the month?' },
          { alias: 'medical_aid', text: 'What is the medical aid deduction for the month?' },
          { alias: 'assurance', text: 'What is the assurance/life cover deduction for the month?' },
          { alias: 'garnishee_orders', text: 'What are the garnishee orders amount for the month?' },
          { alias: 'other_deductions', text: 'What are the other deductions amount for the month?' }
        ];
        const jobId = await startQueriesAnalysis(ref.bucket, ref.key, queries);
        const result = await pollQueriesResult(jobId);
        if (result.status !== 'SUCCEEDED') throw new Error('textract_queries_failed');
        const answers = extractQueryAnswers(result.blocks);
        const toText = (k: string) => (answers[k]?.text || '').trim();
        fields = {
          employer: toText('employer') || undefined,
          employeeName: toText('employeeName') || undefined,
          grossPay: normalizeAmount(toText('grossPay')),
          netPay: normalizeAmount(toText('netPay')),
          period: toText('period') || undefined,
          payDate: parseDateToISO(toText('payDate')) || undefined,
          taxation: normalizeAmount(toText('taxation')),
          pensionProvident: normalizeAmount(toText('pension_provident')),
          medicalAid: normalizeAmount(toText('medical_aid')),
          assurance: normalizeAmount(toText('assurance')),
          garnisheeOrders: normalizeAmount(toText('garnishee_orders')),
          otherDeductions: normalizeAmount(toText('other_deductions')),
        } as any;
        if (env.DELETE_SOURCE_AFTER_ANALYSIS && s3) {
          try { await s3.send(new DeleteObjectCommand({ Bucket: ref.bucket, Key: ref.key })); } catch {}
        }
      } else {
        throw new Error('no_s3_ref');
      }
    } catch {
      const ocr = await analyzeDocument({ kind: 'local', path: decryptPath(doc[0].file_path) });
      await saveDocumentOcr(doc[0].id, 'ANALYZE_DOCUMENT', ocr, { kind: 'payslip' });
      fields = parsePayslip(ocr.text);
    }
    // Observability: simple confidence metric (share of filled fields)
    const observedKeys = [
      'employer','employeeName','grossPay','netPay','payDate','period',
      'taxation','unionFees','pensionProvident','medicalAid','assurance',
      'payslipAdminOrders','garnisheeOrders','otherDeductions','housingDeductions',
      'vehicleDeductions','nonCurrentMonthDeductions'
    ] as const;
    const totalKeys = observedKeys.length;
    const nonEmpty = observedKeys.reduce((n,k)=> (fields as any)[k] !== undefined && (fields as any)[k] !== '' ? n+1 : n, 0);
    const confidence = Math.round((nonEmpty/totalKeys)*100);
    const { config } = await import('../config/config');
    if (config.kyc.debug) {
      // eslint-disable-next-line no-console
      console.log('[ANALYZE][payslip] keysFilled=', nonEmpty,'/',totalKeys,'~',confidence+'%');
    }

    // Persist extracted fields into application_answers (best-effort)
    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    try {
      const updates: Array<{ key: string; value: unknown }> = [];
      if (fields.employer) updates.push({ key: 'employment.employer', value: fields.employer });
      if (fields.employeeName) updates.push({ key: 'employment.employee_name', value: fields.employeeName });
      if (fields.grossPay !== undefined) updates.push({ key: 'income.gross', value: fields.grossPay });
      if (fields.netPay !== undefined) updates.push({ key: 'income.net', value: fields.netPay });
      if (fields.payDate) updates.push({ key: 'income.pay_date', value: fields.payDate });
      if (fields.period) updates.push({ key: 'income.period', value: fields.period });
      if (fields.taxation !== undefined) updates.push({ key: 'payslip.taxation', value: fields.taxation });
      if (fields.unionFees !== undefined) updates.push({ key: 'payslip.union_fees', value: fields.unionFees });
      if (fields.pensionProvident !== undefined) updates.push({ key: 'payslip.pension_provident', value: fields.pensionProvident });
      if (fields.medicalAid !== undefined) updates.push({ key: 'payslip.medical_aid', value: fields.medicalAid });
      if (fields.assurance !== undefined) updates.push({ key: 'payslip.assurance', value: fields.assurance });
      if (fields.payslipAdminOrders !== undefined) updates.push({ key: 'payslip.payslip_admin_orders', value: fields.payslipAdminOrders });
      if (fields.garnisheeOrders !== undefined) updates.push({ key: 'payslip.garnishee_orders', value: fields.garnisheeOrders });
      if (fields.otherDeductions !== undefined) updates.push({ key: 'payslip.other_deductions', value: fields.otherDeductions });
      if (fields.housingDeductions !== undefined) updates.push({ key: 'payslip.housing_deductions', value: fields.housingDeductions });
      if (fields.vehicleDeductions !== undefined) updates.push({ key: 'payslip.vehicle_deductions', value: fields.vehicleDeductions });
      if (fields.nonCurrentMonthDeductions !== undefined) updates.push({ key: 'payslip.non_current_month_deductions', value: fields.nonCurrentMonthDeductions });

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

    res.json({ ok: true, extracted: fields, confidence, mode: usedQueries ? 'queries' : 'regex' });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'payslip_analyze_failed' });
  }
});

export default router;
