import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, blockAgents } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { audit } from '../services/audit';

const router = Router();

// POST /applications/:id/cancel - User self-cancel (DRAFT/SUBMITTED only)
router.post('/:id/cancel', requireAuth, blockAgents, async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  
  if (!params.success) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  
  const applicationId = params.data.id;
  
  try {
    const { lookupApplication, getApplicationTableName } = await import('../utils/applicationLookup');
    const result = await lookupApplication(applicationId, 'id, status, user_id');
    
    if (!result) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const app = result.app;
    const tableName = result.isAgentApplication ? 'agent_applications' : 'applications';
    const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';
    
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Verify ownership
    if (String(app.user_id) !== String(req.user!.id)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    
    // Only allow cancelling DRAFT or SUBMITTED applications
    if (!['DRAFT', 'SUBMITTED'].includes(app.status)) {
      return res.status(409).json({ 
        error: 'cannot_cancel',
        message: 'You can only cancel applications in DRAFT or SUBMITTED status',
        currentStatus: app.status
      });
    }
    
    // Update status to CANCELLED
    await AppDataSource.query(
      `UPDATE ${tableName} SET status=@1, updated_at=GETUTCDATE() WHERE id=@0`,
      [applicationId, 'CANCELLED']
    );
    
    // Update status in answers for visibility
    const statusValue = JSON.stringify('CANCELLED');
    const exists = await AppDataSource.query(
      `SELECT TOP 1 1 FROM ${answersTable} WHERE application_id=@0 AND field_key=@1`,
      [applicationId, 'app.status']
    );
    
    if (exists && exists.length) {
      await AppDataSource.query(
        `UPDATE ${answersTable} SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1`,
        [applicationId, 'app.status', statusValue]
      );
    } else {
      await AppDataSource.query(
        `INSERT INTO ${answersTable} (application_id, field_key, field_value) VALUES (@0, @1, @2)`,
        [applicationId, 'app.status', statusValue]
      );
    }
    
    // Store cancellation metadata
    const cancellationData = JSON.stringify({ 
      cancelled_at: new Date().toISOString(), 
      cancelled_by: req.user!.id,
      cancelled_by_role: 'user',
      old_status: app.status
    });
    
    const cancellationExists = await AppDataSource.query(
      `SELECT TOP 1 1 FROM ${answersTable} WHERE application_id=@0 AND field_key=@1`,
      [applicationId, 'app.cancellation']
    );
    
    if (cancellationExists && cancellationExists.length) {
      await AppDataSource.query(
        `UPDATE ${answersTable} SET field_value=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND field_key=@1`,
        [applicationId, 'app.cancellation', cancellationData]
      );
    } else {
      await AppDataSource.query(
        `INSERT INTO ${answersTable} (application_id, field_key, field_value) VALUES (@0, @1, @2)`,
        [applicationId, 'app.cancellation', cancellationData]
      );
    }
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'application.self_cancel',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { oldStatus: app.status }
    });
    
    return res.json({ 
      success: true, 
      applicationId, 
      status: 'CANCELLED',
      oldStatus: app.status,
      message: 'Application cancelled successfully'
    });
  } catch (err) {
    console.error('[USER] Cancel application failed:', err);
    return res.status(500).json({ error: 'cancel_failed' });
  }
});

export default router;

