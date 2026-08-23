/**
 * Admin Income Verifications Routes
 * 
 * Endpoints for ops team to review flagged income verifications.
 */

import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import {
  requireIncomeVerificationAccess,
  requireApplicationAccess,
} from '../middleware/productAccess';
import { incomeVerifications as QIncomeVerifications } from '../queries';
import { verifyIncome, getVerificationResult } from '../services/incomeVerification';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { getIntegrationConfig } from '../services/integrationConfig';
import { env } from '../config/env';

const router = Router();

// The `raw_table_data` column holds the *entire* raw AWS Textract Blocks array
// (PAGE/LINE/WORD/TABLE/CELL/KEY_VALUE_SET/SIGNATURE/QUERY blocks, each with full
// Geometry polygons, Confidence, etc.) — kept in full for audit/debugging. The
// admin "Raw AWS Textract Table Data" viewer only ever renders TABLE/CELL/WORD
// blocks, and only needs each WORD's text + left-position and each TABLE/CELL's
// child relationships, so we strip everything else before it goes over the wire.
function filterRawTableBlocksForDisplay(blocks: any[] | null): any[] | null {
  if (!blocks) return null;
  return blocks
    .filter((b: any) => b.BlockType === 'TABLE' || b.BlockType === 'CELL' || b.BlockType === 'WORD')
    .map((b: any) => {
      if (b.BlockType === 'WORD') {
        return {
          Id: b.Id,
          BlockType: b.BlockType,
          Text: b.Text,
          Geometry: { BoundingBox: { Left: b.Geometry?.BoundingBox?.Left ?? 0 } },
        };
      }
      return {
        Id: b.Id,
        BlockType: b.BlockType,
        RowIndex: b.RowIndex,
        ColumnIndex: b.ColumnIndex,
        Relationships: (b.Relationships || [])
          .filter((r: any) => r.Type === 'CHILD')
          .map((r: any) => ({ Type: 'CHILD', Ids: r.Ids })),
      };
    });
}

// Access control: admin (full) or ops users with at least one of the
// INCOME_VERIFICATION_PRODUCT_KEYS granted in user_product_access.
// `requireIncomeVerificationAccess` attaches `req.authorizedProductIds` for
// OPS users; `undefined` means "all" (admins). Queries enforce the same
// filter at the SQL level so direct ID lookups can't bypass it.

/**
 * GET /admin/income-verifications
 * List income verifications with filters
 */
router.get('/admin/income-verifications', requireAuth, requireIncomeVerificationAccess, async (req, res) => {
  try {
    const querySchema = z.object({
      status: z.enum(['PENDING', 'PASSED', 'FLAGGED', 'REVIEWED', 'ERROR']).optional(),
      fromDate: z.string().optional(),
      toDate: z.string().optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
      offset: z.coerce.number().int().min(0).default(0),
    });
    
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_query', issues: parsed.error.issues });
    }
    
    const { status, fromDate, toDate, limit, offset } = parsed.data;
    
    const filters: { status?: string; fromDate?: Date; toDate?: Date } = {};
    if (status) filters.status = status;
    if (fromDate) filters.fromDate = new Date(fromDate);
    if (toDate) filters.toDate = new Date(toDate);

    const authorizedProductIds = req.authorizedProductIds;

    const [rows, countResult] = await Promise.all([
      QIncomeVerifications.list(filters, limit, offset, authorizedProductIds),
      QIncomeVerifications.count(filters, authorizedProductIds),
    ]);
    
    const total = countResult[0]?.count ?? 0;
    
    // Transform rows
    const verifications = rows.map((row: any) => ({
      id: row.id,
      applicationId: row.application_id,
      userId: row.user_id,
      userEmail: row.user_email,
      incomeType: row.income_type,
      declaredIncome: row.declared_income ? parseFloat(row.declared_income) : null,
      extractedAverage: row.extracted_average ? parseFloat(row.extracted_average) : null,
      variancePercent: row.variance_percent ? parseFloat(row.variance_percent) : null,
      detectedBank: row.detected_bank,
      nameMatchStatus: row.name_match_status,
      status: row.status,
      flags: row.flags ? JSON.parse(row.flags) : [],
      unpaidDebitOrderCount: row.unpaid_debit_order_count ?? 0,
      unpaidDebitOrders: row.unpaid_debit_orders ? JSON.parse(row.unpaid_debit_orders) : [],
      reviewNotes: row.review_notes,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      createdAt: row.created_at,
    }));
    
    await audit({
      actorId: String(req.user!.id),
      action: 'income_verification.list',
      resourceType: 'income_verifications',
      resourceId: 'list',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, filters: { status, fromDate, toDate }, count: verifications.length },
    });
    return res.json({
      verifications,
      pagination: {
        total,
        limit,
        offset,
        hasMore: offset + verifications.length < total,
      },
    });
  } catch (err) {
    logger.error('List income verifications failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'list_failed' });
  }
});

/**
 * GET /admin/income-verifications/stats
 * Get verification statistics
 */
router.get('/admin/income-verifications/stats', requireAuth, requireIncomeVerificationAccess, async (req, res) => {
  try {
    const authorizedProductIds = req.authorizedProductIds;
    const [flaggedCount, pendingCount, passedCount, errorCount] = await Promise.all([
      QIncomeVerifications.count({ status: 'FLAGGED' }, authorizedProductIds),
      QIncomeVerifications.count({ status: 'PENDING' }, authorizedProductIds),
      QIncomeVerifications.count({ status: 'PASSED' }, authorizedProductIds),
      QIncomeVerifications.count({ status: 'ERROR' }, authorizedProductIds),
    ]);
    
    await audit({
      actorId: String(req.user!.id),
      action: 'income_verification.stats.view',
      resourceType: 'income_verifications',
      resourceId: 'stats',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({
      stats: {
        flagged: flaggedCount[0]?.count ?? 0,
        pending: pendingCount[0]?.count ?? 0,
        passed: passedCount[0]?.count ?? 0,
        error: errorCount[0]?.count ?? 0,
      },
    });
  } catch (err) {
    logger.error('Get verification stats failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'stats_failed' });
  }
});

/**
 * GET /admin/income-verifications/:id
 * Get detailed verification result
 */
router.get('/admin/income-verifications/:id', requireAuth, requireIncomeVerificationAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (isNaN(id) || id <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    
    const rows = await QIncomeVerifications.getById(id, req.authorizedProductIds);
    if (!rows || rows.length === 0) {
      return res.status(404).json({ error: 'not_found' });
    }
    
    const row = rows[0];
    if (!row) {
      return res.status(404).json({ error: 'not_found' });
    }
    
    await audit({
      actorId: String(req.user!.id),
      action: 'income_verification.view',
      resourceType: 'income_verification',
      resourceId: String(id),
      applicationId: row.application_id ? String(row.application_id) : null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({
      verification: {
        id: row.id,
        applicationId: row.application_id,
        documentOcrId: row.document_ocr_id,
        incomeType: row.income_type,
        declaredIncome: row.declared_income ? parseFloat(row.declared_income) : null,
        extractedAverage: row.extracted_average ? parseFloat(row.extracted_average) : null,
        variancePercent: row.variance_percent ? parseFloat(row.variance_percent) : null,
        monthlyCredits: row.monthly_credits ? JSON.parse(row.monthly_credits) : [],
        detectedBank: row.detected_bank,
        nameMatchStatus: row.name_match_status,
        declaredName: row.declared_name,
        extractedName: row.extracted_name,
        status: row.status,
        flags: row.flags ? JSON.parse(row.flags) : [],
        unpaidDebitOrderCount: row.unpaid_debit_order_count ?? 0,
        unpaidDebitOrders: row.unpaid_debit_orders ? JSON.parse(row.unpaid_debit_orders) : [],
        reviewNotes: row.review_notes,
        reviewedBy: row.reviewed_by,
        reviewedAt: row.reviewed_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    });
  } catch (err) {
    logger.error('Get verification details failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_failed' });
  }
});

/**
 * GET /admin/applications/:id/income-verification
 * Get verification for a specific application
 */
router.get('/admin/applications/:id/income-verification', requireAuth, requireIncomeVerificationAccess, requireApplicationAccess, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    if (isNaN(applicationId) || applicationId <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    
    const result = await getVerificationResult(applicationId);
    if (!result) {
      return res.status(404).json({ error: 'not_found', message: 'No verification found for this application' });
    }
    
    // Audit log for financial data access (compliance)
    await audit({
      actorId: String(req.user!.id),
      action: 'income_verification.view',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        hasVerification: true,
        status: result.status,
        requestId: req.id,
      },
    });
    
    return res.json({ verification: result });
  } catch (err) {
    logger.error('Get application verification failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_failed' });
  }
});

/**
 * POST /admin/income-verifications/:id/review
 * Mark verification as reviewed with notes
 */
router.post('/admin/income-verifications/:id/review', requireAuth, requireIncomeVerificationAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (isNaN(id) || id <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    
    const bodySchema = z.object({
      status: z.enum(['REVIEWED', 'PASSED', 'FLAGGED']),
      reviewNotes: z.string().max(2000).optional(),
    });
    
    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_body', issues: parsed.error.issues });
    }
    
    const { status, reviewNotes } = parsed.data;
    const userId = (req as any).user?.userId;
    
    // Check verification exists (and is in scope for OPS)
    const existing = await QIncomeVerifications.getById(id, req.authorizedProductIds);
    if (!existing || existing.length === 0 || !existing[0]) {
      return res.status(404).json({ error: 'not_found' });
    }
    
    const existingRecord = existing[0];
    
    // Update verification
    await QIncomeVerifications.updateReview(id, userId, status, reviewNotes || null);
    
    // Audit log
    await audit({
      actorId: String(userId),
      action: 'income.verification.reviewed',
      resourceType: 'income_verification',
      resourceId: String(id),
      applicationId: String(existingRecord.application_id),
      meta: { status, hasNotes: !!reviewNotes },
    });
    
    return res.json({ ok: true, message: 'Verification updated' });
  } catch (err) {
    logger.error('Review verification failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'review_failed' });
  }
});

/**
 * GET /admin/applications/:applicationId/income-verification
 * Get income verification for a specific application (latest)
 */
router.get('/admin/applications/:applicationId/income-verification', requireAuth, requireIncomeVerificationAccess, async (req, res) => {
  try {
    const applicationId = Number(req.params.applicationId);
    if (isNaN(applicationId) || applicationId <= 0) {
      return res.status(400).json({ error: 'invalid_application_id' });
    }
    
    // Get latest verification for this application (filtered by authorized products for OPS)
    const rows = await QIncomeVerifications.getByApplicationId(applicationId, req.authorizedProductIds);
    
    if (!rows || rows.length === 0) {
      return res.status(404).json({ error: 'not_found', message: 'No income verification found for this application' });
    }
    
    const row = rows[0]; // Latest verification
    if (!row) {
      return res.status(404).json({ error: 'not_found', message: 'No income verification found for this application' });
    }
    
    await audit({
      actorId: String(req.user!.id),
      action: 'income_verification.view',
      resourceType: 'income_verification',
      resourceId: String(row.id),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, applicationId },
    });
    return res.json({
      verification: {
        id: row.id,
        applicationId: row.application_id,
        documentOcrId: row.document_ocr_id,
        incomeType: row.income_type,
        declaredIncome: row.declared_income ? parseFloat(row.declared_income) : null,
        extractedAverage: row.extracted_average ? parseFloat(row.extracted_average) : null,
        variancePercent: row.variance_percent ? parseFloat(row.variance_percent) : null,
        monthlyCredits: row.monthly_credits ? JSON.parse(row.monthly_credits) : [],
        detectedBank: row.detected_bank,
        nameMatchStatus: row.name_match_status,
        declaredName: row.declared_name,
        extractedName: row.extracted_name,
        status: row.status,
        flags: row.flags ? JSON.parse(row.flags) : [],
        unpaidDebitOrderCount: row.unpaid_debit_order_count ?? 0,
        unpaidDebitOrders: row.unpaid_debit_orders ? JSON.parse(row.unpaid_debit_orders) : [],
        reviewNotes: row.review_notes,
        reviewedBy: row.reviewed_by,
        reviewedAt: row.reviewed_at,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      },
    });
  } catch (err) {
    logger.error('Get application income verification failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'fetch_failed' });
  }
});

/**
 * POST /admin/applications/:id/income-verification/retry
 * Re-run income verification for an application
 */
router.post('/admin/applications/:id/income-verification/retry', requireAuth, requireIncomeVerificationAccess, requireApplicationAccess, async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    if (isNaN(applicationId) || applicationId <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    
    const userId = (req as any).user?.userId;
    
    // Run verification
    const result = await verifyIncome(applicationId);
    
    // Audit log
    await audit({
      actorId: String(userId),
      action: 'income.verification.retried',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      meta: { status: result.status },
    });
    
    return res.json({ ok: true, result });
  } catch (err) {
    logger.error('Retry verification failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'retry_failed' });
  }
});

/**
 * GET /admin/income-verifications/:id/transactions
 * Get transaction data for debugging (all banks)
 * Returns raw AWS Textract blocks and parsed transactions
 */
router.get('/admin/income-verifications/:id/transactions', requireAuth, requireIncomeVerificationAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id || isNaN(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    
    // Get data using query function (NO INLINE SQL); product-scoped for OPS
    const rows = await QIncomeVerifications.getTransactionData(id, req.authorizedProductIds);
    
    if (!rows || rows.length === 0) {
      return res.status(404).json({ error: 'not_found' });
    }
    
    const data = rows[0];
    if (!data) {
      return res.status(404).json({ error: 'not_found' });
    }
    
    // If allTransactions is empty but we have rawTableData, re-parse it (for existing records)
    let allTransactions = data.allTransactions || [];
    if (allTransactions.length === 0 && data.rawTableData && data.rawTableData.length > 0) {
      logger.info('Re-parsing transactions from raw table data', { verificationId: id, userId: req.user?.id });
      try {
        const { parseBankStatementForVerification } = await import('../services/bankStatementParser');
        const parsed = parseBankStatementForVerification(data.rawTableData, data.detectedBank);
        allTransactions = parsed.transactions;
      } catch (err) {
        logger.error('Failed to re-parse transactions', { err, userId: req.user?.id });
      }
    }
    
    // Build calculation breakdown in route (business logic, not SQL)
    const monthlyCredits = data.monthlyCredits || [];
    
    const credits = allTransactions.filter((t: any) => t.type === 'credit');
    const debits = allTransactions.filter((t: any) => t.type === 'debit');

    // calculation_metadata (added 2026-07-19) carries the true per-month weight/exclusion
    // trace from the two-tier outlier scheme. Older records saved before this column
    // existed won't have it — fall back to the legacy (potentially misleading, since it
    // can't express hard-exclusion) simple sum/count view in that case.
    const hasDetailedBreakdown = !!data.calculationMetadata?.streams?.length;

    // Live value so the admin banner can't drift from what's configured in system_settings
    const unpaidDebitOrderThreshold = await getIntegrationConfig(
      'income_verification_unpaid_debit_order_threshold',
      env.INCOME_VERIFICATION_UNPAID_DEBIT_ORDER_THRESHOLD
    ) as number;

    const calculationBreakdown = {
      bankDetected: data.detectedBank,
      totalTransactions: allTransactions.length,
      totalCredits: credits.length,
      totalDebits: debits.length,
      monthsFound: monthlyCredits.length,
      largestPerMonth: monthlyCredits,
      hasDetailedBreakdown,
      streams: hasDetailedBreakdown ? data.calculationMetadata.streams : undefined,
      payCycleConfig: hasDetailedBreakdown ? data.calculationMetadata.payCycleConfig : undefined,
      outlierConfig: hasDetailedBreakdown ? data.calculationMetadata.outlierConfig : undefined,
      averageCalculation: {
        sum: monthlyCredits.reduce((s: number, c: any) => s + (c.amount || 0), 0),
        count: monthlyCredits.length,
        average: data.extractedAverage
      }
    };
    
    await audit({
      actorId: String(req.user!.id),
      action: 'income_verification.transactions.view',
      resourceType: 'income_verification',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({
      allTransactions,
      monthlyCredits: data.monthlyCredits,
      calculationBreakdown,
      detectedBank: data.detectedBank,
      unpaidDebitOrderCount: data.unpaidDebitOrderCount,
      unpaidDebitOrders: data.unpaidDebitOrders,
      unpaidDebitOrderThreshold,
    });
  } catch (err) {
    logger.error('Failed to get transaction data', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'server_error' });
  }
});

/**
 * GET /admin/income-verifications/:id/raw-table-data
 * Raw AWS Textract table blocks, fetched lazily (only when the admin actually
 * expands the "Raw AWS Textract Table Data" card) to avoid shipping the full
 * Textract Blocks dump on every /transactions load.
 */
router.get('/admin/income-verifications/:id/raw-table-data', requireAuth, requireIncomeVerificationAccess, async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!id || isNaN(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    // Get data using query function (NO INLINE SQL); product-scoped for OPS
    const rows = await QIncomeVerifications.getTransactionData(id, req.authorizedProductIds);
    const data = rows?.[0];
    if (!data) {
      return res.status(404).json({ error: 'not_found' });
    }

    await audit({
      actorId: String(req.user!.id),
      action: 'income_verification.raw_table_data.view',
      resourceType: 'income_verification',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });

    return res.json({
      rawTableData: filterRawTableBlocksForDisplay(data.rawTableData),
    });
  } catch (err) {
    logger.error('Failed to get raw table data', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'server_error' });
  }
});

export default router;

