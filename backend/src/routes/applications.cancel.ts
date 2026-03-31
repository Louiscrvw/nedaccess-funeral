import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { verifyApplicationStatus } from '../middleware/applicationOwnership';
import { audit } from '../services/audit';
import { applications as QApplications } from '../queries';

const router = Router();

/** User/agent self-cancel: same pre-submit / in-flight states as editable answers, plus SUBMITTED. Not OFFERED (use offer decline). */
const CANCELLABLE_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'RETURNED',
  'APPLICATION',
  'PENDING_CORRECTION',
] as const;

// POST /applications/:id/cancel
// Available to both users (self-cancel) and agents (cancel client applications they created)
router.post('/:id/cancel', requireAuth, verifyApplicationStatus([...CANCELLABLE_APPLICATION_STATUSES]), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  
  if (!params.success) {
    return res.status(400).json({ error: 'invalid_request' });
  }
  
  const applicationId = params.data.id;
  
  // Determine if user is an agent
  const userRoles = req.user?.roles || [];
  const isAgent = userRoles.includes('agent');
  
  try {
    const result = await QApplications.getApplicationForWorkflow(applicationId);
    
    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const app = result[0];
    const isAgentApplication = result[0].application_type === 'AGENT';
    // Note: Ownership is already verified by verifyApplicationOwnership middleware
    // (which correctly handles both direct user ownership and agent ownership)
    
    if (!(CANCELLABLE_APPLICATION_STATUSES as readonly string[]).includes(app.status)) {
      return res.status(409).json({
        error: 'cannot_cancel',
        message:
          'You can only cancel applications that are still in draft, submitted, returned for correction, or in early processing',
        currentStatus: app.status,
      });
    }
    
    // Update status to CANCELLED
    await QApplications.updateApplicationStatus(applicationId, 'CANCELLED', isAgentApplication);
    
    // Update status in answers for visibility
    const statusValue = JSON.stringify('CANCELLED');
    const exists = await QApplications.checkApplicationAnswerExists(
      applicationId,
      'app.status',
      isAgentApplication
    );
    
    if (exists && exists.length) {
      await QApplications.updateApplicationAnswer(
        applicationId,
        'app.status',
        statusValue,
        isAgentApplication
      );
    } else {
      await QApplications.insertApplicationAnswer(
        applicationId,
        'app.status',
        statusValue,
        isAgentApplication
      );
    }
    
    // Store cancellation metadata
    const cancellationData = JSON.stringify({ 
      cancelled_at: new Date().toISOString(), 
      cancelled_by: req.user!.id,
      cancelled_by_role: isAgent ? 'agent' : 'user',
      old_status: app.status
    });
    
    const cancellationExists = await QApplications.checkApplicationAnswerExists(
      applicationId,
      'app.cancellation',
      isAgentApplication
    );
    
    if (cancellationExists && cancellationExists.length) {
      await QApplications.updateApplicationAnswer(
        applicationId,
        'app.cancellation',
        cancellationData,
        isAgentApplication
      );
    } else {
      await QApplications.insertApplicationAnswer(
        applicationId,
        'app.cancellation',
        cancellationData,
        isAgentApplication
      );
    }
    
    // Audit log
    const action = isAgent ? 'application.agent_cancel' : 'application.self_cancel';
    await audit({
      actorId: req.user!.id,
      action,
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { oldStatus: app.status, cancelledBy: isAgent ? 'agent' : 'user' }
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

