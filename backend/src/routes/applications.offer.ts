import { Router, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { applications as QApplications } from '../queries';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

const router = Router();

/**
 * GET /applications/:id/offer
 * Get loan offer details for the authenticated user's application
 */
router.get('/:id/offer', requireAuth, async (req, res) => {
	try {
		const applicationId = Number(req.params.id);
		if (isNaN(applicationId) || applicationId <= 0) {
			return res.status(400).json({ error: 'invalid_id' });
		}
		
		// Get application
		const app = await QApplications.getApplicationById(applicationId);
		if (!app || app.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		
		const appData = app[0];
		
		// Get offer details
		const offer = await QApplications.getOfferFromApplication(applicationId);
		if (!offer || !offer.approved_amount) {
			return res.status(404).json({ error: 'offer_not_found' });
		}
		
		// Check if offer is expired
		const now = new Date();
		const expiresAt = offer.expires_at ? new Date(offer.expires_at) : null;
		const isExpired = expiresAt && expiresAt < now;
		
		return res.json({ 
			offer: {
				...offer,
				is_expired: isExpired,
			},
		});
	} catch (err) {
		logger.error('Get offer failed', { err, applicationId: req.params.id, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'get_offer_failed' });
	}
});

/**
 * POST /applications/:id/offer/respond
 * Client accepts or declines a loan offer
 */
router.post('/:id/offer/respond', requireAuth, async (req, res) => {
	try {
		const applicationId = Number(req.params.id);
		if (isNaN(applicationId) || applicationId <= 0) {
			return res.status(400).json({ error: 'invalid_id' });
		}
		
		// Validate decision
		const decisionSchema = z.object({
			decision: z.enum(['ACCEPT', 'REJECT']),
		});
		
		const parsed = decisionSchema.safeParse(req.body);
		if (!parsed.success) {
			return res.status(400).json({ error: 'invalid_body', issues: parsed.error.issues });
		}
		
		const { decision } = parsed.data;
		
		// Check application exists and belongs to user
		const app = await QApplications.getApplicationById(applicationId);
		if (!app || app.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		
		const userId = (req as any).user?.userId;
		const appData = app[0];
		const isOwner = appData.user_id === userId || appData.client_id === userId;
		
		if (!isOwner) {
			await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
				userId: String(req.user?.id),
				ip: (req.headers['x-forwarded-for'] as string) || req.ip,
				path: req.path,
				reason: 'unauthorized_offer_access',
				metadata: { applicationId },
			});
			return res.status(403).json({ error: 'forbidden' });
		}
		
		// Get offer details
		const offer = await QApplications.getOfferFromApplication(applicationId);
		if (!offer || !offer.approved_amount) {
			return res.status(404).json({ error: 'offer_not_found' });
		}
		
		// Check if already decided
		if (offer.user_decision) {
			return res.status(400).json({ 
				error: 'already_decided',
				message: `Offer was already ${offer.user_decision.toLowerCase()}ed`,
			});
		}
		
		// Check if offer is expired
		const now = new Date();
		const expiresAt = offer.expires_at ? new Date(offer.expires_at) : null;
		if (expiresAt && expiresAt < now) {
			return res.status(400).json({ 
				error: 'offer_expired',
				message: 'This offer has expired',
			});
		}
		
	// Save decision
	await QApplications.saveOfferDecision(applicationId, decision);
	
	// Get product key and current status
	const appWithProduct = await QApplications.getApplicationByIdWithProduct(applicationId);
	
	if (!appWithProduct || appWithProduct.length === 0) {
		return res.status(404).json({ error: 'application_not_found' });
	}
	
	const productKey = appWithProduct[0].productKey;
	const currentStatus = appData.status; // From line 88
	
	const { transitionWorkflow, attemptAutoTransition } = await import('../services/workflow');
	
	let newStatus = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
	
	try {
		// Step 1: If application is in APPROVED status, transition to OFFERED first
		if (currentStatus === 'APPROVED') {
			const hasOffer = await QApplications.hasCompleteOffer(applicationId);
			if (hasOffer) {
				try {
					logger.info('Transitioning APPROVED application to OFFERED before accepting offer', { applicationId });
					await transitionWorkflow({
						productKey,
						applicationId,
						actorId: String(userId),
						actorRoles: ['user'],
						action: 'make_offer'
					});
					logger.info('Successfully transitioned APPROVED to OFFERED', { applicationId });
				} catch (transitionErr) {
					logger.warn('Failed to transition APPROVED to OFFERED', { err: transitionErr, applicationId });
					// Continue - might already be in OFFERED or transition failed
				}
			} else {
				logger.warn('Application is APPROVED but missing complete offer data', { applicationId });
			}
		}
		
	// Step 2: Attempt auto-transition from current state (should now be OFFERED)
	const transitionResult = await attemptAutoTransition(
		productKey,
		applicationId,
		String(userId),
		['user']
	);
	
	// Fetch actual status from DB after transition
	let actualStatus = currentStatus; // Default to current if fetch fails
	try {
		const updatedApp = await QApplications.getApplicationById(applicationId);
		if (updatedApp && updatedApp.length > 0) {
			actualStatus = updatedApp[0].status;
		}
	} catch (statusErr) {
		logger.warn('Failed to fetch updated status after offer decision', { err: statusErr, applicationId });
	}
	
	// Determine actual new status from transition result
	if (transitionResult.transitioned && transitionResult.to) {
		newStatus = transitionResult.to;
	} else {
		newStatus = actualStatus; // Use DB status if transition didn't happen
	}
	
	logger.info('Offer decision processed', {
		decision,
		applicationId,
		transitioned: transitionResult.transitioned,
		finalStatus: newStatus,
		dbStatus: actualStatus,
		userId,
	});
	} catch (wfErr) {
		logger.warn('Workflow transition failed after offer decision', { err: wfErr, applicationId });
		// Continue - decision is saved even if workflow transition fails
	}
	
	// Audit log
	await audit({
		actorId: String(userId),
		action: `application.offer.${decision.toLowerCase()}`,
		resourceType: 'application',
		resourceId: String(applicationId),
		applicationId: String(applicationId),
		meta: { decision },
	});
		
		return res.json({
			success: true,
			decision,
			new_status: newStatus,
		});
	} catch (err) {
		logger.error('Respond to offer failed', { err, applicationId: req.params.id, userId: req.user?.id, path: req.path });
		return res.status(500).json({ error: 'respond_failed' });
	}
});

export default router;
