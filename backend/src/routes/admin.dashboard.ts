import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { z } from 'zod';
import { dashboard as QDashboard } from '../queries';
import type { DashboardFilters } from '../queries/dashboard';
import { audit } from '../services/audit';
import { cacheGet, cacheSet } from '../services/dashboardCache';

const router = Router();

const dateRangeSchema = z.object({
	from: z.string().optional(),
	to: z.string().optional(),
	productKey: z.string().optional(),
	source: z.enum(['AGENT', 'USER']).optional(),
	status: z.string().optional(),
	agentId: z.coerce.number().int().positive().optional(),
});

function parseFilters(query: unknown): DashboardFilters {
	const qs = dateRangeSchema.safeParse(query);
	if (!qs.success) return {};
	const { from, to, productKey, source, status, agentId } = qs.data;
	const f: DashboardFilters = {};
	if (from) f.from = new Date(from);
	if (to) f.to = new Date(to);
	if (productKey) f.productKey = productKey;
	if (source) f.source = source;
	if (status) f.status = status;
	if (agentId) f.agentId = agentId;
	return f;
}

// ─────────────────────────────────────────────
// GET /admin/dashboard/overview
// Accessible by admin and ops
// ─────────────────────────────────────────────
router.get('/dashboard/overview', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
	try {
		const cacheKey = 'dashboard:overview:' + JSON.stringify(req.query);
		const cached = cacheGet(cacheKey);
		if (cached) return res.json(cached);

		const filters = parseFilters(req.query);
		const data = await QDashboard.getOverviewKpis(filters);
		cacheSet(cacheKey, data);

		await audit({
			actorId: String(req.user!.id),
			action: 'dashboard.overview.view',
			resourceType: 'dashboard',
			resourceId: 'overview',
			applicationId: null,
			ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
			meta: { requestId: req.id },
		});

		return res.json(data);
	} catch (err) {
		console.error('[dashboard/overview]', err);
		return res.status(500).json({ error: 'dashboard_overview_failed' });
	}
});

// ─────────────────────────────────────────────
// GET /admin/dashboard/trend
// Daily submission trend for line chart
// ─────────────────────────────────────────────
router.get('/dashboard/trend', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
	try {
		const cacheKey = 'dashboard:trend:' + JSON.stringify(req.query);
		const cached = cacheGet(cacheKey);
		if (cached) return res.json(cached);

		const filters = parseFilters(req.query);
		const items = await QDashboard.getSubmissionTrend(filters);
		const result = { items };
		cacheSet(cacheKey, result);
		return res.json(result);
	} catch (err) {
		console.error('[dashboard/trend]', err);
		return res.status(500).json({ error: 'dashboard_trend_failed' });
	}
});

// ─────────────────────────────────────────────
// GET /admin/dashboard/processing-times
// Workflow event time-between-states analysis
// ─────────────────────────────────────────────
router.get('/dashboard/processing-times', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
	try {
		const cacheKey = 'dashboard:processing-times:' + JSON.stringify(req.query);
		const cached = cacheGet(cacheKey);
		if (cached) return res.json(cached);

		const filters = parseFilters(req.query);
		const [times, funnel] = await Promise.all([
			QDashboard.getProcessingTimes(filters),
			QDashboard.getStateFunnel(filters),
		]);
		const result = { times, funnel };
		cacheSet(cacheKey, result);

		await audit({
			actorId: String(req.user!.id),
			action: 'dashboard.processing_times.view',
			resourceType: 'dashboard',
			resourceId: 'processing-times',
			applicationId: null,
			ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
			meta: { requestId: req.id },
		});

		return res.json(result);
	} catch (err) {
		console.error('[dashboard/processing-times]', err);
		return res.status(500).json({ error: 'dashboard_processing_times_failed' });
	}
});

// ─────────────────────────────────────────────
// GET /admin/dashboard/portfolio
// Loan portfolio and product stats
// ─────────────────────────────────────────────
router.get('/dashboard/portfolio', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
	try {
		const cacheKey = 'dashboard:portfolio:' + JSON.stringify(req.query);
		const cached = cacheGet(cacheKey);
		if (cached) return res.json(cached);

		const filters = parseFilters(req.query);
		const [personalLoan, vehicleFinance, funeralCover] = await Promise.all([
			QDashboard.getLoanPortfolioStats(filters),
			QDashboard.getVehicleFinanceStats(filters),
			QDashboard.getFuneralCoverStats(filters),
		]);
		const result = { personalLoan, vehicleFinance, funeralCover };
		cacheSet(cacheKey, result);

		await audit({
			actorId: String(req.user!.id),
			action: 'dashboard.portfolio.view',
			resourceType: 'dashboard',
			resourceId: 'portfolio',
			applicationId: null,
			ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
			meta: { requestId: req.id },
		});

		return res.json(result);
	} catch (err) {
		console.error('[dashboard/portfolio]', err);
		return res.status(500).json({ error: 'dashboard_portfolio_failed' });
	}
});

// ─────────────────────────────────────────────
// GET /admin/dashboard/agents
// Per-agent performance stats (no PII)
// ─────────────────────────────────────────────
router.get('/dashboard/agents', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
	try {
		const cacheKey = 'dashboard:agents:' + JSON.stringify(req.query);
		const cached = cacheGet(cacheKey);
		if (cached) return res.json(cached);

		const filters = parseFilters(req.query);
		const items = await QDashboard.getAgentPerformanceStats(filters);
		const result = { items };
		cacheSet(cacheKey, result);

		await audit({
			actorId: String(req.user!.id),
			action: 'dashboard.agents.view',
			resourceType: 'dashboard',
			resourceId: 'agents',
			applicationId: null,
			ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
			meta: { requestId: req.id },
		});

		return res.json(result);
	} catch (err) {
		console.error('[dashboard/agents]', err);
		return res.status(500).json({ error: 'dashboard_agents_failed' });
	}
});

export default router;
