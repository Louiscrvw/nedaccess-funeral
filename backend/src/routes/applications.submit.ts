import { Router } from 'express';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { requireAgentOrOwner, skipKycForAgents } from '../middleware/agent';
import { requireProfileComplete } from '../middleware/profilePolicy';
import { AppDataSource } from '../config/typeorm.ops';
import { fetchFormByProductId } from '../services/forms';
import { collectCurrentAnswers, evaluateRequirements } from '../services/validation';
import { buildApplicationSummary } from '../services/applicationSummary';
import { audit } from '../services/audit';
import { validateBusinessRules } from '../services/businessRules';

const router = Router();

router.post('/:id/submit', requireAuth, requireAgentOrOwner(), skipKycForAgents(), requireProfileComplete, async (req, res) => {
  const applicationId = Number(req.params.id);
  const force = String(req.query.force || 'false') === 'true';
  try {
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(applicationId, 'id, product_id, status');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const app = result.app;
    const tableName = result.isAgentApplication ? 'agent_applications' : 'applications';
    if (app.status === 'SUBMITTED' && !force) return res.status(409).json({ error: 'already_submitted' });

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Get product key for signature generation
    const productRows = await AppDataSource.query('SELECT key_slug FROM products WHERE id=@0', [app.product_id]);
    const productKey = productRows.length > 0 ? productRows[0].key_slug : null;
    
    const form = await fetchFormByProductId(Number(app.product_id));
    if (!form) return res.status(400).json({ error: 'form_not_found' });

    const data = await collectCurrentAnswers(applicationId, result.isAgentApplication);
    
    // Run form-level validation
    const formFailures = evaluateRequirements(form, data, req.user?.roles);
    
    // Run business rules validation
    const businessFailures = validateBusinessRules(productKey || '', data);
    
    // Combine all validation failures
    const allFailures = [...formFailures, ...businessFailures];
    if (allFailures.length) {
      return res.status(422).json({ 
        error: 'validation_failed', 
        failures: allFailures 
      });
    }

    const snapshot = buildApplicationSummary(form, data);

    // Use transaction for atomic application submission
    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    
    try {
      await qr.query(
        `UPDATE ${tableName} SET status='SUBMITTED', computed_snapshot = @0, updated_at = GETUTCDATE() WHERE id=@1`,
        [JSON.stringify(snapshot), applicationId]
      );

      // Persist app.status as an answer for workflow-aware visibility
      const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';
      const statusExists = await qr.query(`SELECT TOP 1 1 FROM ${answersTable} WHERE application_id=@0 AND field_key=@1`, [applicationId, 'app.status']);
      const statusVal = JSON.stringify('SUBMITTED');
      if (statusExists && statusExists.length) {
        await qr.query(`UPDATE ${answersTable} SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1`, [applicationId, 'app.status', statusVal]);
      } else {
        await qr.query(`INSERT INTO ${answersTable} (application_id, field_key, field_value) VALUES (@0, @1, @2)`, [applicationId, 'app.status', statusVal]);
      }

      await qr.commitTransaction();
      
      // Audit log after successful transaction commit
      await audit({
        actorId: req.user!.id,
        action: 'application.submit',
        resourceType: 'application',
        resourceId: String(applicationId),
        applicationId: String(applicationId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { submitted: true },
      });

      // Initialize or transition workflow for this application (after commit)
      try {
        const prod = await AppDataSource.query('SELECT TOP 1 key_slug FROM products WHERE id=@0', [app.product_id]);
        if (prod.length) {
          const { transitionWorkflow } = await import('../services/workflow');
          await transitionWorkflow({
            productKey: String(prod[0].key_slug),
            applicationId,
            actorId: req.user!.id,
            actorRoles: req.user!.roles || [],
            action: 'submit',
          });
        }
      } catch (wfErr) {
        console.warn('[WORKFLOW] Transition on submit failed:', wfErr);
      }

      // Generate signature documents (after workflow, before SFTP)
      if (productKey) {
        try {
          const { generateSignatureDocuments } = await import('../services/signatureDocuments');
          await generateSignatureDocuments(applicationId, productKey, data);
        } catch (docErr) {
          console.warn('[SIGNATURE_DOCS] Generation failed:', docErr);
          // Don't fail submission if document generation fails
        }
      }

      // Trigger SFTP export asynchronously (after commit and workflow)
      try {
        const { queueSftpExport } = await import('../services/sftpExportProcessor');
        await queueSftpExport(String(applicationId));
      } catch (sftpErr) {
        console.warn('[SFTP] Export queuing failed:', sftpErr);
        // Don't fail the submission if SFTP export fails to queue
      }

      return res.json({ status: 'SUBMITTED', snapshot });
    } catch (err) {
      await qr.rollbackTransaction();
      throw err;
    } finally {
      await qr.release();
    }
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'submit_failed' });
  }
});

export default router;

// Convenience: drafts for current user (must be defined BEFORE :id route)
router.get('/drafts', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = req.user!.id;
    const rows = await AppDataSource.query(
      `SELECT TOP 1 a.id, a.product_id, a.status, a.created_at, a.updated_at,
              p.key_slug AS product_key, p.name AS product_name, p.short_description AS product_short_description
       FROM applications a
       JOIN products p ON p.id = a.product_id
       WHERE a.user_id=@0 AND a.status='DRAFT'
       ORDER BY a.created_at DESC`,
      [userId]
    );
    return res.json({ items: rows });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'drafts_failed' });
  }
});

// Lightweight reads for application shell and search (FRD 1.3)
router.get('/:id', requireAuth, requireOwnerOrRole(), async (req, res) => {
  try {
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(req.params.id, 'id, user_id, product_id, status, created_at, updated_at');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const r = result.app;
    return res.json({ id: r.id, status: r.status, productId: r.product_id, createdAt: r.created_at, updatedAt: r.updated_at });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'read_failed' });
  }
});

router.get('/', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 25)));
    const offset = (page - 1) * size;
    const userId = req.user!.id;
    const status = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    const where = status ? 'a.user_id=@0 AND a.status=@1' : 'a.user_id=@0';
    const paramsList = status ? [userId, status, offset, size] : [userId, offset, size];
    const countParams = status ? [userId, status] : [userId];
    const offsetParamIndex = status ? 2 : 1;
    const sizeParamIndex = status ? 3 : 2;
    const [items, totalRows] = await Promise.all([
      AppDataSource.query(
        `SELECT a.id, a.product_id, a.status, a.created_at, a.updated_at,
                p.key_slug AS product_key, p.name AS product_name, p.short_description AS product_short_description
         FROM applications a
         JOIN products p ON p.id = a.product_id
         WHERE ${where}
         ORDER BY a.created_at DESC
         OFFSET @${offsetParamIndex} ROWS FETCH NEXT @${sizeParamIndex} ROWS ONLY`,
        paramsList
      ),
      AppDataSource.query(`SELECT COUNT(*) as cnt FROM applications a WHERE ${where}`, countParams),
    ]);
    const total = Number(totalRows[0]?.cnt || 0);
    const hasNext = offset + items.length < total;
    return res.json({ items, page, size, total, hasNext });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'search_failed' });
  }
});

