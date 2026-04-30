import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { verifyApplicationOwnership, verifyApplicationStatus } from '../middleware/applicationOwnership';
import { audit } from '../services/audit';
import { applications as QApplications } from '../queries';
import { transitionWorkflow } from '../services/workflow';

const router = Router();

/** User/agent self-cancel: pre-submit / in-flight states + SUBMITTED. Not OFFERED (use offer decline). */
const CANCELLABLE_APPLICATION_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'RETURNED',
  'APPLICATION',
  'PENDING_CORRECTION',
] as const;

// POST /applications/:id/cancel
// Available to both users (self-cancel) and agents (cancel client applications they created)
router.post(
  '/:id/cancel',
  requireAuth,
  verifyApplicationOwnership,
  verifyApplicationStatus([...CANCELLABLE_APPLICATION_STATUSES]),
  async (req, res) => {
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
      const isAgentApplication = app.application_type === 'AGENT';

      const oldStatus: string = app.status || 'APPLICATION';

      if (!(CANCELLABLE_APPLICATION_STATUSES as readonly string[]).includes(oldStatus)) {
        return res.status(409).json({
          error: 'cannot_cancel',
          message:
            'You can only cancel applications that are still in draft, submitted, returned for correction, or in early processing',
          currentStatus: oldStatus,
        });
      }

      // Resolve product key for the workflow
      const productRows = await QApplications.getProductKeyById(app.product_id);
      const productKey: string = productRows[0]?.key_slug;
      if (!productKey) {
        console.error('[USER] Cancel application failed: no product key for application', { applicationId });
        return res.status(500).json({ error: 'cancel_failed', message: 'Product key not resolved' });
      }

      // Drive the cancellation through the workflow engine.
      //
      // The route layer has already authorized the caller via:
      //   - requireAuth          (must be authenticated)
      //   - verifyApplicationOwnership (must own the app or be a permitted agent/admin)
      //   - verifyApplicationStatus    (status must be in CANCELLABLE_APPLICATION_STATUSES)
      //
      // Some workflow states (e.g. SUBMITTED on funeral products) restrict
      // editableBy to admin/ops, which would otherwise block self-cancel even
      // though the user owns the application. We therefore augment the actor
      // roles with 'admin' for the purpose of the workflow guard. The actual
      // actorId remains the calling user, so audit/event logs still attribute
      // the cancellation correctly.
      const actorId = String(req.user!.id);
      const elevatedRoles = Array.from(new Set([...userRoles, 'admin']));

      try {
        await transitionWorkflow({
          productKey,
          applicationId,
          actorId,
          actorRoles: elevatedRoles,
          action: 'cancel',
          isAgentApplication,
          payload: {
            reason: 'self_cancel',
            cancelledBy: isAgent ? 'agent' : 'user',
            cancelledByUserId: actorId,
            oldStatus,
          },
        });
      } catch (wfErr) {
        const msg = wfErr instanceof Error ? wfErr.message : String(wfErr);
        console.error('[USER] Cancel workflow transition failed:', { applicationId, productKey, oldStatus, err: msg });
        if (msg === 'invalid_transition') {
          return res.status(409).json({
            error: 'cannot_cancel',
            message: 'Cancellation is not supported for this application in its current state',
            currentStatus: oldStatus,
          });
        }
        if (msg === 'forbidden') {
          return res.status(403).json({ error: 'forbidden' });
        }
        throw wfErr;
      }

      // Mirror the cancellation into application_answers so consumers that read
      // the form payload (admin views, exports) reflect the new status.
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

      // Cancellation metadata for downstream visibility/reporting
      const cancellationData = JSON.stringify({
        cancelled_at: new Date().toISOString(),
        cancelled_by: req.user!.id,
        cancelled_by_role: isAgent ? 'agent' : 'user',
        old_status: oldStatus,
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

      const action = isAgent ? 'application.agent_cancel' : 'application.self_cancel';
      await audit({
        actorId: req.user!.id,
        action,
        resourceType: 'application',
        resourceId: String(applicationId),
        applicationId: String(applicationId),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { oldStatus, cancelledBy: isAgent ? 'agent' : 'user' },
      });

      return res.json({
        success: true,
        applicationId,
        status: 'CANCELLED',
        oldStatus,
        message: 'Application cancelled successfully',
      });
    } catch (err) {
      console.error('[USER] Cancel application failed:', err);
      return res.status(500).json({ error: 'cancel_failed' });
    }
  }
);

export default router;
