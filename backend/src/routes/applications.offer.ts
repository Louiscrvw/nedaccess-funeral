import { Router, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { applications as QApplications } from '../queries';
import { audit } from '../services/audit';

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
		
		// Check application exists and belongs to user
		const app = await QApplications.getApplicationById(applicationId);
		if (!app || app.length === 0) {
			return res.status(404).json({ error: 'application_not_found' });
		}
		
		const userId = (req as any).user?.userId;
		// Check ownership (user_id for regular app or client_id for agent app)
		const appData = app[0];
		const isOwner = appData.user_id === userId || appData.client_id === userId;
		
		if (!isOwner) {
			return res.status(403).json({ error: 'forbidden' });
		}
		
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
		console.error('[OFFER] Get offer failed:', err);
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
		
		// Update application status based on decision (assuming regular application)
		const newStatus = decision === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED';
		await QApplications.updateApplicationStatus(applicationId, newStatus, false);
		
		// Audit log
		await audit({
			actorId: String(userId),
			action: `application.offer.${decision.toLowerCase()}`,
			resourceType: 'application',
			resourceId: String(applicationId),
			applicationId: String(applicationId),
			meta: { decision },
		});
		
		// Send confirmation email
		const userEmail = appData.email || appData.client_email;
		const productName = appData.product_name || 'Your Application';
		
		if (userEmail) {
			try {
				const { config } = await import('../config/config');
				const { sendMail } = await import('../services/mailer');
				
				if (decision === 'ACCEPT') {
					const { renderOfferAccepted } = await import('../services/emailTemplates');
					const emailData: any = {
						email: userEmail,
						applicationId,
						productName,
						frontendUrl: config.urls.frontend || 'https://nedaccess.today-ww.net',
					};
					if (offer.approved_amount) emailData.approvedAmount = `N$ ${offer.approved_amount.toLocaleString()}`;
					if (offer.interest_rate) emailData.interestRate = offer.interest_rate.toString();
					if (offer.loan_term_months) emailData.loanTerm = offer.loan_term_months.toString();
					if (offer.monthly_payment) emailData.monthlyPayment = `N$ ${offer.monthly_payment.toLocaleString()}`;
					const emailContent = await renderOfferAccepted(emailData);
					
					await sendMail({
						to: userEmail,
						subject: emailContent.subject,
						html: emailContent.html,
						text: emailContent.text,
					});
				} else {
					const { renderOfferDeclined } = await import('../services/emailTemplates');
					const emailContent = await renderOfferDeclined({
						email: userEmail,
						applicationId,
						productName,
						frontendUrl: config.urls.frontend || 'https://nedaccess.today-ww.net',
					});
					
					await sendMail({
						to: userEmail,
						subject: emailContent.subject,
						html: emailContent.html,
						text: emailContent.text,
					});
				}
				
				console.log(`[OFFER] Confirmation email sent to ${userEmail} for ${decision} on application ${applicationId}`);
			} catch (emailErr) {
				console.error('[OFFER] Failed to send confirmation email:', emailErr);
				// Don't fail the request if email fails
			}
		}
		
		return res.json({
			success: true,
			decision,
			new_status: newStatus,
		});
	} catch (err) {
		console.error('[OFFER] Respond to offer failed:', err);
		return res.status(500).json({ error: 'respond_failed' });
	}
});

export default router;

