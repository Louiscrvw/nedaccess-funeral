import { Router } from 'express';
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
	const userId = req.user?.id;

	// Check application exists and belongs to user
	const app = await QApplications.getApplicationById(applicationId);
	if (!app || app.length === 0) {
		return res.status(404).json({ error: 'application_not_found' });
	}

	const appData = app[0];
	const isOwner = String(appData.user_id) === String(userId);

	if (!isOwner) {
		await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
			userId: String(userId),
			ip: (req.headers['x-forwarded-for'] as string) || req.ip,
			path: req.path,
			reason: 'unauthorized_offer_access',
			metadata: { applicationId },
		});
		return res.status(403).json({ error: 'forbidden' });
	}

	// Check workflow state — already decided if not in OFFERED
	const currentStatus = appData.status;
	if (currentStatus === 'ACCEPTED') {
		return res.status(400).json({ error: 'already_decided', message: 'Offer was already accepted' });
	}
	if (currentStatus === 'OFFER_REJECTED') {
		return res.status(400).json({ error: 'already_decided', message: 'Offer was already rejected' });
	}
	if (currentStatus === 'OFFER_EXPIRED') {
		return res.status(400).json({ error: 'offer_expired', message: 'This offer has expired' });
	}
	if (currentStatus !== 'OFFERED') {
		return res.status(400).json({ error: 'offer_not_available', message: 'Application is not in OFFERED state' });
	}

	// Get offer details and check expiry
	const offer = await QApplications.getOfferFromApplication(applicationId);
	if (!offer || !offer.approved_amount) {
		return res.status(404).json({ error: 'offer_not_found' });
	}

	const now = new Date();
	const expiresAt = offer.expires_at ? new Date(offer.expires_at) : null;
	if (expiresAt && expiresAt < now) {
		return res.status(400).json({
			error: 'offer_expired',
			message: 'This offer has expired',
		});
	}

	// Get product key for workflow transition
	const appWithProduct = await QApplications.getApplicationByIdWithProduct(applicationId);
	if (!appWithProduct || appWithProduct.length === 0) {
		return res.status(404).json({ error: 'application_not_found' });
	}
	const productKey = appWithProduct[0].productKey;

	// Transition workflow — this IS the decision
	const { transitionWorkflow } = await import('../services/workflow');
	await transitionWorkflow({
		productKey,
		applicationId,
		actorId: String(userId),
		actorRoles: req.user!.roles || ['user'],
		action: decision === 'ACCEPT' ? 'accept_offer' : 'reject_offer',
		payload: { decidedBy: 'user', decidedAt: new Date().toISOString() },
	});

	const newStatus = decision === 'ACCEPT' ? 'ACCEPTED' : 'OFFER_REJECTED';

	// Audit log
	await audit({
		actorId: String(userId),
		action: `application.offer.${decision.toLowerCase()}`,
		resourceType: 'application',
		resourceId: String(applicationId),
		applicationId: String(applicationId),
		meta: { decision },
	});

	logger.info('Offer decision processed', { decision, applicationId, newStatus, userId });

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
