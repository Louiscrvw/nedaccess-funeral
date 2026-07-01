/**
 * Admin Invoice Verifications Routes
 *
 * Endpoints for ops team to review flagged invoice (vehicle quote) verifications.
 */

import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { invoiceVerifications as QInvoiceVerifications } from '../queries';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';

const router = Router();

/**
 * GET /admin/applications/:id/invoice-verification
 * Get invoice verification for a specific application (most recent)
 */
router.get(
  '/admin/applications/:id/invoice-verification',
  requireAuth,
  requireRole('admin', 'ops'),
  async (req, res) => {
    try {
      const applicationId = Number(req.params.id);
      if (isNaN(applicationId) || applicationId <= 0) {
        return res.status(400).json({ error: 'invalid_id' });
      }

      const rows = await QInvoiceVerifications.getByApplicationId(applicationId);
      if (!rows || rows.length === 0 || !rows[0]) {
        return res.status(404).json({ error: 'not_found', message: 'No invoice verification found for this application' });
      }

      const row = rows[0];

      await audit({
        actorId: String(req.user!.id),
        action: 'invoice_verification.view',
        resourceType: 'application',
        resourceId: String(applicationId),
        applicationId: String(applicationId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, status: row.status },
      });

      return res.json({
        verification: {
          id: row.id,
          applicationId: row.application_id,
          documentOcrId: row.document_ocr_id,
          declaredMake: row.declared_make,
          declaredModel: row.declared_model,
          declaredYear: row.declared_year,
          declaredPrice: row.declared_price ? parseFloat(row.declared_price) : null,
          declaredSupplier: row.declared_supplier,
          extractedMake: row.extracted_make,
          extractedModel: row.extracted_model,
          extractedYear: row.extracted_year,
          extractedPrice: row.extracted_price ? parseFloat(row.extracted_price) : null,
          extractedSupplier: row.extracted_supplier,
          extractedInvoiceNumber: row.extracted_invoice_number,
          extractedInvoiceDate: row.extracted_invoice_date,
          extractedVin: row.extracted_vin,
          priceVariancePercent: row.price_variance_percent ? parseFloat(row.price_variance_percent) : null,
          makeMatchStatus: row.make_match_status,
          modelMatchStatus: row.model_match_status,
          yearMatchStatus: row.year_match_status,
          supplierMatchStatus: row.supplier_match_status,
          flags: row.flags ? JSON.parse(row.flags) : [],
          status: row.status,
          reviewNotes: row.review_notes,
          reviewedBy: row.reviewed_by,
          reviewedAt: row.reviewed_at,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        },
      });
    } catch (err) {
      logger.error('Get application invoice verification failed', { err, userId: req.user?.id, path: req.path });
      return res.status(500).json({ error: 'get_failed' });
    }
  }
);

/**
 * POST /admin/invoice-verifications/:id/review
 * Mark invoice verification as reviewed with notes
 */
router.post(
  '/admin/invoice-verifications/:id/review',
  requireAuth,
  requireRole('admin', 'ops'),
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (isNaN(id) || id <= 0) {
        return res.status(400).json({ error: 'invalid_id' });
      }

      const { status, reviewNotes } = req.body;
      if (!status || !['REVIEWED', 'PASSED', 'FLAGGED'].includes(status)) {
        return res.status(400).json({ error: 'invalid_status' });
      }

      const existing = await QInvoiceVerifications.getById(id);
      if (!existing || existing.length === 0 || !existing[0]) {
        return res.status(404).json({ error: 'not_found' });
      }

      const row = existing[0];
      const userId = (req as any).user?.id || (req as any).user?.userId;

      await QInvoiceVerifications.updateReview(id, userId, status, reviewNotes || null);

      await audit({
        actorId: String(userId),
        action: 'invoice.verification.reviewed',
        resourceType: 'invoice_verification',
        resourceId: String(id),
        applicationId: row.application_id ? String(row.application_id) : null,
        meta: { status, hasNotes: !!reviewNotes },
      });

      return res.json({ ok: true, message: 'Invoice verification updated' });
    } catch (err) {
      logger.error('Review invoice verification failed', { err, userId: req.user?.id, path: req.path });
      return res.status(500).json({ error: 'review_failed' });
    }
  }
);

/**
 * PATCH /admin/invoice-verifications/:id/correct
 * Apply manual corrections to extracted OCR values and re-run the comparison.
 * The existing record is updated in-place — no new row is created.
 */
router.patch(
  '/admin/invoice-verifications/:id/correct',
  requireAuth,
  requireRole('admin', 'ops'),
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (isNaN(id) || id <= 0) {
        return res.status(400).json({ error: 'invalid_id' });
      }

      const existing = await QInvoiceVerifications.getById(id);
      if (!existing || existing.length === 0 || !existing[0]) {
        return res.status(404).json({ error: 'not_found' });
      }

      const row = existing[0];
      const userId = (req as any).user?.id || (req as any).user?.userId;

      // Accept corrected extracted values (ops supplies only the fields they want to change)
      const {
        correctedMake,
        correctedModel,
        correctedYear,
        correctedPrice,
        correctedSupplier,
        notes,
      } = req.body as {
        correctedMake?: string;
        correctedModel?: string;
        correctedYear?: number;
        correctedPrice?: number;
        correctedSupplier?: string;
        notes?: string;
      };

      // Merge corrections over the existing extracted values
      const newMake     = correctedMake     ?? row.extracted_make     ?? '';
      const newModel    = correctedModel    ?? row.extracted_model    ?? '';
      const newYear     = correctedYear     ?? (row.extracted_year   ? Number(row.extracted_year)  : null);
      const newPrice    = correctedPrice    ?? (row.extracted_price  ? parseFloat(row.extracted_price) : null);
      const newSupplier = correctedSupplier ?? row.extracted_supplier ?? '';

      // Re-run comparison using the declared form values from the existing record
      const { runComparison } = await import('../services/invoiceVerification');
      const formData = {
        make:     row.declared_make     ?? '',
        model:    row.declared_model    ?? '',
        year:     row.declared_year     ? Number(row.declared_year)  : null,
        price:    row.declared_price    ? parseFloat(row.declared_price) : null,
        supplier: row.declared_supplier ?? '',
      };

      const comparison = runComparison(formData, {
        make: newMake,
        model: newModel,
        year: newYear,
        price: newPrice,
        supplier: newSupplier,
        invoiceNumber: '',
        invoiceDate: '',
        vin: '',
        confidence: { make: 100, model: 100, year: 100, price: 100, supplier: 100 },
      });

      await QInvoiceVerifications.updateMatchResults(id, {
        extractedMake: newMake || null,
        extractedModel: newModel || null,
        extractedYear: newYear,
        extractedPrice: newPrice,
        extractedSupplier: newSupplier || null,
        priceVariancePercent: comparison.priceVariancePercent,
        makeMatchStatus: comparison.matches.make,
        modelMatchStatus: comparison.matches.model,
        yearMatchStatus: comparison.matches.year ? 'MATCH' : 'MISMATCH',
        supplierMatchStatus: comparison.matches.supplier,
        flags: comparison.flags.length > 0 ? JSON.stringify(comparison.flags) : null,
        status: comparison.status,
        reviewedBy: Number(userId),
        reviewNotes: notes ?? null,
      });

      await audit({
        actorId: String(userId),
        action: 'invoice.verification.corrected',
        resourceType: 'invoice_verification',
        resourceId: String(id),
        applicationId: row.application_id ? String(row.application_id) : null,
        meta: {
          newStatus: comparison.status,
          fieldsChanged: Object.fromEntries(
            [
              ['make',     correctedMake],
              ['model',    correctedModel],
              ['year',     correctedYear],
              ['price',    correctedPrice],
              ['supplier', correctedSupplier],
            ].filter(([, v]) => v !== undefined)
          ),
        },
      });

      return res.json({
        ok: true,
        status: comparison.status,
        matches: comparison.matches,
        flags: comparison.flags,
      });
    } catch (err) {
      logger.error('Correct invoice verification failed', { err, userId: req.user?.id, path: req.path });
      return res.status(500).json({ error: 'correction_failed' });
    }
  }
);

export default router;
