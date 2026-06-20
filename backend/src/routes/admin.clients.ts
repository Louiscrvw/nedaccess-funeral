import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';
import { generateSignedUrl } from '../services/documentDownloadService';
import {
	adminClients as QAdminClients,
	identities as QIdentities,
} from '../queries';

const router = Router();

// All routes require admin/super_admin + client_maintenance capability
router.use(requireAuth, requireRole('admin', 'super_admin'), requireCapability(ADMIN_CAPABILITIES.CLIENT_MAINTENANCE));

/**
 * GET /admin/clients
 * Search clients by email, first name, last name, or ID number.
 */
router.get('/clients', async (req, res) => {
	try {
		const q = String(req.query.q ?? '').trim();
		const page = Math.max(1, Number(req.query.page) || 1);
		const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));
		const offset = (page - 1) * limit;

		if (!q) {
			return res.json({ items: [], total: 0 });
		}

		const rows = await QAdminClients.searchClients(q, offset, limit);
		const total = rows.length > 0 ? Number(rows[0]?.total ?? 0) : 0;

		return res.json({
			items: rows.map(({ total: _total, ...row }) => row),
			total,
		});
	} catch (err) {
		console.error('[admin.clients] searchClients failed:', err);
		return res.status(500).json({ error: 'clients_search_failed' });
	}
});

/**
 * GET /admin/clients/:userId
 * Full client detail: user account info, identity, and KYC sessions.
 * Every successful access is audit-logged as an admin client view event.
 */
router.get('/clients/:userId', async (req, res) => {
	try {
		const userId = req.params.userId;

		if (!userId || isNaN(Number(userId))) {
			return res.status(400).json({ error: 'invalid_user_id' });
		}

		const [userRows, identityRows, kycSessions] = await Promise.all([
			QAdminClients.getClientUser(userId),
			QIdentities.getIdentityDetailsByUserId(userId),
			QAdminClients.getClientKycSessions(userId),
		]);

		if (!userRows.length) {
			return res.status(404).json({ error: 'client_not_found' });
		}

		// Audit log every admin access to client PII
		await logSecurityEvent(SecurityEventType.ADMIN_CLIENT_VIEW, {
			userId: String(req.user!.id),
			ip: req.ip,
			requestId: req.id,
			metadata: {
				targetUserId: userId,
				adminEmail: req.user!.email,
			},
		});

		return res.json({
			user: userRows[0],
			identity: identityRows[0] ?? null,
			kyc_sessions: kycSessions,
		});
	} catch (err) {
		console.error('[admin.clients] getClientDetail failed:', err);
		return res.status(500).json({ error: 'client_detail_failed' });
	}
});

/**
 * GET /admin/clients/:userId/kyc-sessions/:sessionId/documents
 * Returns signed download URLs for all available KYC documents in a session.
 */
router.get('/clients/:userId/kyc-sessions/:sessionId/documents', async (req, res) => {
	try {
		const { userId, sessionId } = req.params;

		if (!userId || isNaN(Number(userId)) || !sessionId || isNaN(Number(sessionId))) {
			return res.status(400).json({ error: 'invalid_params' });
		}

		const sessionRows = await QAdminClients.getKycSessionById(sessionId);
		if (!sessionRows.length) {
			return res.status(404).json({ error: 'session_not_found' });
		}

		const session = sessionRows[0];

		// Verify the session belongs to the given user
		if (String(session.user_id) !== String(userId)) {
			return res.status(403).json({ error: 'forbidden' });
		}

		const requesterId = Number(req.user!.id);

		const docSlots: Record<string, string | null> = {
			selfie: session.selfie_doc_id ? null : null,
			id_front: session.id_front_doc_id ? null : null,
			id_back: session.id_back_doc_id ? null : null,
			id_hold: session.id_hold_doc_id ? null : null,
		};

		if (session.selfie_doc_id) {
			const { url } = generateSignedUrl('kyc_document', Number(session.selfie_doc_id), { requesterId, disposition: 'inline' });
			docSlots.selfie = url;
		}
		if (session.id_front_doc_id) {
			const { url } = generateSignedUrl('kyc_document', Number(session.id_front_doc_id), { requesterId, disposition: 'inline' });
			docSlots.id_front = url;
		}
		if (session.id_back_doc_id) {
			const { url } = generateSignedUrl('kyc_document', Number(session.id_back_doc_id), { requesterId, disposition: 'inline' });
			docSlots.id_back = url;
		}
		if (session.id_hold_doc_id) {
			const { url } = generateSignedUrl('kyc_document', Number(session.id_hold_doc_id), { requesterId, disposition: 'inline' });
			docSlots.id_hold = url;
		}

		return res.json(docSlots);
	} catch (err) {
		console.error('[admin.clients] getKycDocuments failed:', err);
		return res.status(500).json({ error: 'kyc_documents_failed' });
	}
});

export default router;
