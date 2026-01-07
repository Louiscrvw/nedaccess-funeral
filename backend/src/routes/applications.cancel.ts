import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, blockAgents } from '../middleware/auth';
import { verifyApplicationOwnership, verifyApplicationStatus } from '../middleware/applicationOwnership';
import { audit } from '../services/audit';
import { applications as QApplications } from '../queries';

const router = Router();

// POST /applications/:id/cancel - User self-cancel (DRAFT/SUBMITTED only)
router.post('/:id/cancel', requireAuth, verifyApplicationOwnership, verifyApplicationStatus(['DRAFT', 'SUBMITTED']), blockAgents, async (req, res) => {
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
    await QApplications.updateApplicationStatus(applicationId, 'CANCELLED', result.isAgentApplication);
    
    // Update status in answers for visibility
    const statusValue = JSON.stringify('CANCELLED');
    const exists = await QApplications.checkApplicationAnswerExists(
      applicationId,
      'app.status',
      result.isAgentApplication
    );
    
    if (exists && exists.length) {
      await QApplications.updateApplicationAnswer(
        applicationId,
        'app.status',
        statusValue,
        result.isAgentApplication
      );
    } else {
      await QApplications.insertApplicationAnswer(
        applicationId,
        'app.status',
        statusValue,
        result.isAgentApplication
      );
    }
    
    // Store cancellation metadata
    const cancellationData = JSON.stringify({ 
      cancelled_at: new Date().toISOString(), 
      cancelled_by: req.user!.id,
      cancelled_by_role: 'user',
      old_status: app.status
    });
    
    const cancellationExists = await QApplications.checkApplicationAnswerExists(
      applicationId,
      'app.cancellation',
      result.isAgentApplication
    );
    
    if (cancellationExists && cancellationExists.length) {
      await QApplications.updateApplicationAnswer(
        applicationId,
        'app.cancellation',
        cancellationData,
        result.isAgentApplication
      );
    } else {
      await QApplications.insertApplicationAnswer(
        applicationId,
        'app.cancellation',
        cancellationData,
        result.isAgentApplication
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

