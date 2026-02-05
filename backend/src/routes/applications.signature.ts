import { Router, Request, Response } from 'express';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { verifyApplicationOwnership } from '../middleware/applicationOwnership';
import { applications as QApplications } from '../queries';
import { AppDataSource } from '../config/typeorm.ops';

const router = Router();

// Preview signature document (before submission)
// Simplified: Only requireAuth, no ownership checks for preview (read-only operation)
router.get(
  '/:id/signature-preview',
  requireAuth,
  async (req: Request, res: Response) => {
    const startTime = Date.now();
    try {
      const applicationId = parseInt(req.params.id || '0', 10);
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Starting preview for application ${applicationId}`);
      
      // Get application to determine product
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Looking up application... (elapsed: ${Date.now() - startTime}ms)`);
      const result = await QApplications.lookupApplication(applicationId, 'id, product_id');
      if (!result) {
        return res.status(404).json({ error: 'application_not_found' });
      }
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Application found (elapsed: ${Date.now() - startTime}ms)`);
      
      const productId = result.app.product_id;
      if (!productId) {
        return res.status(400).json({ error: 'no_product_id' });
      }
      
      // Get product key from product_id
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Fetching product key... (elapsed: ${Date.now() - startTime}ms)`);
      if (!AppDataSource.isInitialized) await AppDataSource.initialize();
      const productRows = await AppDataSource.query(
        'SELECT key_slug FROM products WHERE id = @0',
        [productId]
      );
      
      if (productRows.length === 0) {
        return res.status(404).json({ error: 'product_not_found' });
      }
      
      const productKey = productRows[0].key_slug;
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Product key: ${productKey} (elapsed: ${Date.now() - startTime}ms)`);

      // Collect current answers
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Collecting form answers... (elapsed: ${Date.now() - startTime}ms)`);
      const { collectCurrentAnswers } = await import('../services/validation');
      const formData = await collectCurrentAnswers(applicationId);
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Form answers collected (elapsed: ${Date.now() - startTime}ms)`);

      // Generate preview
      console.log(`[SIGNATURE_PREVIEW_ROUTE] Generating PDF preview... (elapsed: ${Date.now() - startTime}ms)`);
      const { previewSignatureDocument } = await import('../services/signatureDocuments');
      const pdfBuffer = await previewSignatureDocument(applicationId, productKey, formData);
      console.log(`[SIGNATURE_PREVIEW_ROUTE] PDF generated (elapsed: ${Date.now() - startTime}ms)`);

      if (!pdfBuffer) {
        return res.status(404).json({ error: 'no_signature_template_or_missing_data' });
      }

      // Return PDF
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'inline; filename="signature-preview.pdf"');
      res.setHeader('Content-Length', pdfBuffer.length);
      res.send(pdfBuffer);
    } catch (err) {
      console.error('[SIGNATURE_PREVIEW] Error:', err);
      res.status(500).json({ error: 'preview_failed' });
    }
  }
);

export default router;
