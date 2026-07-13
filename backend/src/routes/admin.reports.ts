import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireProductAccess } from '../middleware/productAccess';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import { z } from 'zod';
import { reports as QReports } from '../queries';
import { audit } from '../services/audit';

const router = Router();

router.use(requireCapability(ADMIN_CAPABILITIES.REPORTS));

type Compacted<T> = { [K in keyof T as undefined extends T[K] ? never : K]: Exclude<T[K], undefined> };
function compact<T extends object>(obj: T): Compacted<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Compacted<T>;
}

// GET /admin/reports/perf?from=&to=&route=
router.get('/reports/perf', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const qs = z.object({ from: z.string().optional(), to: z.string().optional(), route: z.string().optional() }).safeParse(req.query);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : new Date();
    const route = qs.success ? (qs.data.route || null) : null;
    const perfParams: { from: Date; to: Date; route?: string } = { from, to };
    if (route) perfParams.route = route;
    const rows = await QReports.getPerformanceReport(perfParams);
    res.json({ items: rows, from: from.toISOString(), to: to.toISOString() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'perf_report_failed' });
  }
});

// GET /admin/reports/time-on-task?from=&to=
router.get('/reports/time-on-task', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const qs = z.object({ from: z.string().optional(), to: z.string().optional() }).safeParse(req.query);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : new Date();
    const { forms, kyc } = await QReports.getTimeOnTaskReport({ from, to });
    res.json({ forms, kyc, from: from.toISOString(), to: to.toISOString() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'time_on_task_report_failed' });
  }
});

// GET /admin/reports/summary — ops snapshot
router.get('/reports/summary', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const [appStatusRows, usersTotalRows, activeRows, expiredRows, failedRows] = await Promise.all([
      QReports.getApplicationStatusCounts(),
      QReports.countAllUsers(),
      QReports.countActiveKycUsers(),
      QReports.countExpiredKycUsers(),
      QReports.countFailedKycUsers()
    ]);

    const applicationsByStatus: Record<string, number> = {};
    for (const r of appStatusRows) applicationsByStatus[String(r.status)] = Number(r.cnt);

    const usersTotal = Number(usersTotalRows[0]?.total || 0);
    const kycActive = Number(activeRows[0]?.cnt || 0);
    const kycExpired = Number(expiredRows[0]?.cnt || 0);
    const kycFailed = Number(failedRows[0]?.cnt || 0);
    const kycNone = Math.max(usersTotal - (kycActive + kycExpired + kycFailed), 0);

    return res.json({
      applicationsByStatus,
      users: { total: usersTotal, withKycActive: kycActive, withoutKyc: kycNone },
      kycByStatus: {
        ACTIVE: kycActive,
        EXPIRED: kycExpired,
        FAILED: kycFailed,
        NONE: kycNone,
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'summary_report_failed' });
  }
});

// GET /admin/reports/applications/by-day?from=&to=
router.get('/reports/applications/by-day', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const qs = z.object({ from: z.string().optional(), to: z.string().optional() }).safeParse(req.query);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : new Date();

    const rows = await QReports.getApplicationsByDay({ from, to });

    return res.json({ items: rows, from: from.toISOString(), to: to.toISOString() });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'applications_by_day_failed' });
  }
});

// GET /admin/reports/applications?status=&q=&from=&to=&offset=&limit=
router.get('/reports/applications', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const qs = z.object({
      status: z.string().optional(),
      q: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      offset: z.coerce.number().int().nonnegative().optional(),
      limit: z.coerce.number().int().positive().max(100).optional(),
    }).safeParse(req.query);
    const { status, q } = qs.success ? qs.data : { status: undefined, q: undefined } as any;
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : undefined;
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : undefined;
    const offset = qs.success && qs.data.offset !== undefined ? qs.data.offset : 0;
    const limit = qs.success && qs.data.limit !== undefined ? qs.data.limit : 25;

    const listParams: { status?: string; from?: Date; to?: Date; searchQuery?: string; offset: number; limit: number } = { offset, limit };
    if (status) listParams.status = status;
    if (from) listParams.from = from;
    if (to) listParams.to = to;
    if (q) listParams.searchQuery = `%${q}%`;
    const items = await QReports.listApplicationsForReport(listParams);
    
    const countParams: { status?: string; from?: Date; to?: Date; searchQuery?: string } = {};
    if (status) countParams.status = status;
    if (from) countParams.from = from;
    if (to) countParams.to = to;
    if (q) countParams.searchQuery = `%${q}%`;
    const totalRows = await QReports.countApplicationsForReport(countParams);

    await audit({
      actorId: String(req.user!.id),
      action: 'report.applications.view',
      resourceType: 'report',
      resourceId: 'applications',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, count: items.length },
    });
    return res.json({ items, total: Number(totalRows[0]?.total || 0), offset, limit });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'applications_list_failed' });
  }
});

// GET /admin/reports/users?kycStatus=&role=&q=&offset=&limit=
router.get('/reports/users', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    // Pre-process query params - convert empty strings to undefined for proper Zod validation
    const rawQuery = req.query as Record<string, string | undefined>;
    const cleanQuery = {
      kycStatus: rawQuery.kycStatus || undefined,
      role: rawQuery.role || undefined,
      q: rawQuery.q || undefined,
      locked: rawQuery.locked || undefined,
      offset: rawQuery.offset || undefined,
      limit: rawQuery.limit || undefined,
    };
    
    const qs = z.object({
      kycStatus: z.enum(['ACTIVE','EXPIRED','FAILED','NONE']).optional(),
      role: z.string().optional(),
      q: z.string().optional(),
      locked: z.enum(['true','false']).optional(),
      offset: z.coerce.number().int().nonnegative().optional(),
      limit: z.coerce.number().int().positive().max(10000).optional(),
    }).safeParse(cleanQuery);
    
    const { kycStatus, role, q, locked } = qs.success ? qs.data : ({} as any);
    const lockedBool = locked === 'true';
    const offset = qs.success && qs.data.offset !== undefined ? qs.data.offset : 0;
    const limit = qs.success && qs.data.limit !== undefined ? qs.data.limit : 25;

    console.log('[DEBUG-ADMIN-REPORTS] Parsed params:', { 
      success: qs.success, 
      kycStatus, 
      role, 
      q, 
      offset, 
      limit,
      rawQuery: req.query,
      zodErrors: qs.success ? null : qs.error.format()
    });

    const items = await QReports.listUsersForReport({
      kycStatus,
      role,
      searchQuery: q,
      locked: lockedBool,
      offset,
      limit
    });
    const totalRows = await QReports.countUsersForReport({
      kycStatus,
      role,
      searchQuery: q,
      locked: lockedBool,
    });

    await audit({
      actorId: String(req.user!.id),
      action: 'report.users.view',
      resourceType: 'report',
      resourceId: 'users',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, count: items.length },
    });
    return res.json({ items, total: Number(totalRows[0]?.total || 0), offset, limit });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'users_list_failed' });
  }
});

// GET /admin/reports/kyc/sessions?status=&from=&to=&offset=&limit=
router.get('/reports/kyc/sessions', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const qs = z.object({
      status: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      offset: z.coerce.number().int().nonnegative().optional(),
      limit: z.coerce.number().int().positive().max(100).optional(),
    }).safeParse(req.query);
    const { status } = qs.success ? qs.data : ({} as any);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : undefined;
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : undefined;
    const offset = qs.success && qs.data.offset !== undefined ? qs.data.offset : 0;
    const limit = qs.success && qs.data.limit !== undefined ? qs.data.limit : 25;

    const listParams: { status?: string; from?: Date; to?: Date; offset: number; limit: number } = { offset, limit };
    if (status) listParams.status = status;
    if (from) listParams.from = from;
    if (to) listParams.to = to;
    const items = await QReports.listKycSessionsForReport(listParams);
    
    const countParams: { status?: string; from?: Date; to?: Date } = {};
    if (status) countParams.status = status;
    if (from) countParams.from = from;
    if (to) countParams.to = to;
    const totalRows = await QReports.countKycSessionsForReport(countParams);

    await audit({
      actorId: String(req.user!.id),
      action: 'report.kyc_sessions.view',
      resourceType: 'report',
      resourceId: 'kyc_sessions',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, count: items.length },
    });
    return res.json({ items, total: Number(totalRows[0]?.total || 0), offset, limit });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'kyc_sessions_list_failed' });
  }
});

// GET /admin/audit/recent?action=&userId=&limit=
router.get('/audit/recent', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const qs = z.object({ action: z.string().optional(), userId: z.string().optional(), limit: z.coerce.number().int().positive().max(500).optional() }).safeParse(req.query);
    const action = qs.success ? (qs.data.action || '') : '';
    const userId = qs.success ? (qs.data.userId || '') : '';
    const limit = qs.success && qs.data.limit ? qs.data.limit : 200;

    const auditParams: { action?: string; userId?: string; limit: number } = { limit };
    if (action) auditParams.action = action;
    if (userId) auditParams.userId = userId;
    const rows = await QReports.getRecentAuditLogs(auditParams);
    return res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'audit_recent_failed' });
  }
});

// ─── Agent Dormant Clients report ─────────────────────────────────────────────

const dormantQs = z.object({
  mode: z.enum(['summary', 'detail']).optional().default('detail'),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  agentId: z.string().optional(),
  kycStatus: z.enum(['NONE', 'PASSED', 'FAILED']).optional(),
  productId: z.string().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

// GET /admin/reports/agent-dormant-clients
router.get('/reports/agent-dormant-clients', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = dormantQs.safeParse(req.query);
    if (!qs.success) return res.status(400).json({ error: 'invalid_params' });
    const { mode, fromDate, toDate, agentId, kycStatus, productId } = qs.data;
    const offset = qs.data.offset ?? 0;
    const limit = qs.data.limit ?? 25;

    const baseParams = {
      fromDate: fromDate ? new Date(fromDate) : undefined,
      toDate: toDate ? new Date(toDate) : undefined,
      agentId: agentId || undefined,
      kycStatus: kycStatus || undefined,
      productId: productId || undefined,
      authorizedProductIds: req.authorizedProductIds,
    };

    if (mode === 'summary') {
      const items = await QReports.summarizeAgentDormantClients(baseParams);
      await audit({
        actorId: String(req.user!.id), action: 'report.agent_dormant_clients.view',
        resourceType: 'report', resourceId: 'agent-dormant-clients', applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, mode, count: items.length },
      });
      return res.json({ items });
    }

    const [items, totalRows] = await Promise.all([
      QReports.listAgentDormantClients({ ...baseParams, offset, limit }),
      QReports.countAgentDormantClients(baseParams),
    ]);
    await audit({
      actorId: String(req.user!.id), action: 'report.agent_dormant_clients.view',
      resourceType: 'report', resourceId: 'agent-dormant-clients', applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, mode, count: items.length },
    });
    return res.json({ items, total: Number(totalRows[0]?.total || 0), offset, limit });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'agent_dormant_clients_failed' });
  }
});

// GET /admin/reports/agent-dormant-clients/export
router.get('/reports/agent-dormant-clients/export', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = z.object({
      fromDate: z.string().optional(),
      toDate: z.string().optional(),
      agentId: z.string().optional(),
      kycStatus: z.enum(['NONE', 'PASSED', 'FAILED']).optional(),
      productId: z.string().optional(),
    }).safeParse(req.query);
    const { fromDate, toDate, agentId, kycStatus, productId } = qs.success ? qs.data : ({} as any);

    const baseParams = {
      fromDate: fromDate ? new Date(fromDate) : undefined,
      toDate: toDate ? new Date(toDate) : undefined,
      agentId: agentId || undefined,
      kycStatus: kycStatus || undefined,
      productId: productId || undefined,
      authorizedProductIds: req.authorizedProductIds,
    };

    const items = await QReports.listAgentDormantClients({ ...baseParams, offset: 0, limit: 10000 });

    const header = 'client_id,client_name,client_email,id_number,kyc_status,kyc_passed_at,onboarded_at,agent_id,agent_name,agent_email';
    const rows = items.map((r: any) =>
      [r.client_id, `"${(r.client_name || '').replace(/"/g, '""')}"`, r.client_email, r.id_number, r.kyc_status,
        r.kyc_passed_at ?? '', r.onboarded_at, r.agent_id,
        `"${(r.agent_name || '').replace(/"/g, '""')}"`, r.agent_email].join(',')
    );
    const csv = [header, ...rows].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="agent-dormant-clients-${Date.now()}.csv"`);
    return res.send(csv);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'agent_dormant_clients_export_failed' });
  }
});

// ─── Draft Applications Per Agent report ──────────────────────────────────────

const draftAppsQs = z.object({
  mode: z.enum(['summary', 'detail']).optional().default('detail'),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  productId: z.string().optional(),
  agentId: z.string().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

// GET /admin/reports/draft-applications
router.get('/reports/draft-applications', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = draftAppsQs.safeParse(req.query);
    if (!qs.success) return res.status(400).json({ error: 'invalid_params' });
    const { mode, fromDate, toDate, productId, agentId } = qs.data;
    const offset = qs.data.offset ?? 0;
    const limit = qs.data.limit ?? 25;

    const baseParams = {
      fromDate: fromDate ? new Date(fromDate) : undefined,
      toDate: toDate ? new Date(toDate) : undefined,
      productId: productId || undefined,
      agentId: agentId || undefined,
      authorizedProductIds: req.authorizedProductIds,
    };

    if (mode === 'summary') {
      const items = await QReports.summarizeDraftApplicationsPerAgent(baseParams);
      await audit({
        actorId: String(req.user!.id), action: 'report.draft_applications.view',
        resourceType: 'report', resourceId: 'draft-applications', applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, mode, count: items.length },
      });
      return res.json({ items });
    }

    const [items, totalRows] = await Promise.all([
      QReports.listDraftApplicationsPerAgent({ ...baseParams, offset, limit }),
      QReports.countDraftApplicationsPerAgent(baseParams),
    ]);
    await audit({
      actorId: String(req.user!.id), action: 'report.draft_applications.view',
      resourceType: 'report', resourceId: 'draft-applications', applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, mode, count: items.length },
    });
    return res.json({ items, total: Number(totalRows[0]?.total || 0), offset, limit });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'draft_applications_failed' });
  }
});

// GET /admin/reports/draft-applications/export
router.get('/reports/draft-applications/export', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = z.object({
      fromDate: z.string().optional(),
      toDate: z.string().optional(),
      productId: z.string().optional(),
      agentId: z.string().optional(),
    }).safeParse(req.query);
    const { fromDate, toDate, productId, agentId } = qs.success ? qs.data : ({} as any);

    const baseParams = {
      fromDate: fromDate ? new Date(fromDate) : undefined,
      toDate: toDate ? new Date(toDate) : undefined,
      productId: productId || undefined,
      agentId: agentId || undefined,
      authorizedProductIds: req.authorizedProductIds,
    };

    const items = await QReports.listDraftApplicationsPerAgent({ ...baseParams, offset: 0, limit: 10000 });

    const header = 'application_id,created_at,product_key,product_name,status,agent_id,agent_name,agent_email,client_name,client_email';
    const rows = items.map((r: any) =>
      [r.application_id, r.created_at, r.product_key,
        `"${(r.product_name || '').replace(/"/g, '""')}"`, r.status, r.agent_id,
        `"${(r.agent_name || '').replace(/"/g, '""')}"`, r.agent_email,
        `"${(r.client_name || '').replace(/"/g, '""')}"`, r.client_email].join(',')
    );
    const csv = [header, ...rows].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="draft-applications-${Date.now()}.csv"`);
    return res.send(csv);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'draft_applications_export_failed' });
  }
});

// ─── Agent Search (autocomplete) ──────────────────────────────────────────────

// GET /admin/agents/search?q=
router.get('/agents/search', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const qs = z.object({ q: z.string().min(1).max(100) }).safeParse(req.query);
    if (!qs.success) return res.status(400).json({ error: 'invalid_params', items: [] });
    const items = await QReports.searchAgents(qs.data.q);
    return res.json({ items });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'agent_search_failed' });
  }
});

// ─── Stuck Applications report ────────────────────────────────────────────────

const stuckAppsQs = z.object({
  states: z.string().optional(),
  productId: z.string().optional(),
  agentId: z.string().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

// GET /admin/reports/stuck-applications
router.get('/reports/stuck-applications', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = stuckAppsQs.safeParse(req.query);
    if (!qs.success) return res.status(400).json({ error: 'invalid_params' });
    const { states, productId, agentId } = qs.data;
    const offset = qs.data.offset ?? 0;
    const limit = qs.data.limit ?? 25;

    const baseParams = compact({
      states: states ? states.split(',').map(s => s.trim()).filter(Boolean) : undefined,
      productId: productId || undefined,
      agentId: agentId || undefined,
      authorizedProductIds: req.authorizedProductIds,
    });

    const [items, totalRows] = await Promise.all([
      QReports.listStuckApplications({ ...baseParams, offset, limit }),
      QReports.countStuckApplications(baseParams),
    ]);
    await audit({
      actorId: String(req.user!.id), action: 'report.stuck_applications.view',
      resourceType: 'report', resourceId: 'stuck-applications', applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, count: items.length },
    });
    return res.json({ items, total: Number(totalRows[0]?.total || 0), offset, limit });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'stuck_applications_failed' });
  }
});

// GET /admin/reports/stuck-applications/export
router.get('/reports/stuck-applications/export', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = z.object({
      states: z.string().optional(),
      productId: z.string().optional(),
      agentId: z.string().optional(),
    }).safeParse(req.query);
    const { states, productId, agentId } = qs.success ? qs.data : ({} as any);

    const items = await QReports.listStuckApplications({
      ...compact({
        states: states ? states.split(',').map((s: string) => s.trim()).filter(Boolean) : undefined,
        productId: productId || undefined,
        agentId: agentId || undefined,
        authorizedProductIds: req.authorizedProductIds,
      }),
      offset: 0,
      limit: 10000,
    });

    const header = 'application_id,created_at,status,state_entered_at,days_in_state,product_key,product_name,client_name,client_email,agent_id,agent_name,agent_email';
    const rows = items.map((r: any) =>
      [r.application_id, r.created_at, r.status, r.state_entered_at, r.days_in_state,
        r.product_key, `"${(r.product_name || '').replace(/"/g, '""')}"`,
        `"${(r.client_name || '').replace(/"/g, '""')}"`, r.client_email,
        r.agent_id ?? '', `"${(r.agent_name || '').replace(/"/g, '""')}"`, r.agent_email ?? ''].join(',')
    );
    const csv = [header, ...rows].join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="stuck-applications-${Date.now()}.csv"`);
    return res.send(csv);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'stuck_applications_export_failed' });
  }
});

// ─── Agent Activity Summary report ────────────────────────────────────────────

const agentActivityQs = z.object({
  mode: z.enum(['summary', 'detail']).optional().default('summary'),
  fromDate: z.string().optional(),
  toDate: z.string().optional(),
  productId: z.string().optional(),
  agentId: z.string().optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

// GET /admin/reports/agent-activity
router.get('/reports/agent-activity', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = agentActivityQs.safeParse(req.query);
    if (!qs.success) return res.status(400).json({ error: 'invalid_params' });
    const { mode, fromDate, toDate, productId, agentId } = qs.data;
    const offset = qs.data.offset ?? 0;
    const limit = qs.data.limit ?? 25;

    const baseParams = compact({
      fromDate: fromDate ? new Date(fromDate) : undefined,
      toDate: toDate ? new Date(toDate) : undefined,
      productId: productId || undefined,
      agentId: agentId || undefined,
      authorizedProductIds: req.authorizedProductIds,
    });

    if (mode === 'summary') {
      const items = await QReports.summarizeAgentActivity(baseParams);
      await audit({
        actorId: String(req.user!.id), action: 'report.agent_activity.view',
        resourceType: 'report', resourceId: 'agent-activity', applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, mode, count: items.length },
      });
      return res.json({ items });
    }

    const [items, totalRows] = await Promise.all([
      QReports.listAgentActivityDetail({ ...baseParams, offset, limit }),
      QReports.countAgentActivityDetail(baseParams),
    ]);
    await audit({
      actorId: String(req.user!.id), action: 'report.agent_activity.view',
      resourceType: 'report', resourceId: 'agent-activity', applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, mode, count: items.length },
    });
    return res.json({ items, total: Number(totalRows[0]?.total || 0), offset, limit });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'agent_activity_failed' });
  }
});

// GET /admin/reports/agent-activity/export
router.get('/reports/agent-activity/export', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  try {
    const qs = z.object({
      mode: z.enum(['summary', 'detail']).optional().default('summary'),
      fromDate: z.string().optional(),
      toDate: z.string().optional(),
      productId: z.string().optional(),
      agentId: z.string().optional(),
    }).safeParse(req.query);
    const { mode, fromDate, toDate, productId, agentId } = qs.success ? qs.data : { mode: 'summary' } as any;

    const baseParams = compact({
      fromDate: fromDate ? new Date(fromDate) : undefined,
      toDate: toDate ? new Date(toDate) : undefined,
      productId: productId || undefined,
      agentId: agentId || undefined,
      authorizedProductIds: req.authorizedProductIds,
    });

    let csv: string;
    if (mode === 'detail') {
      const items = await QReports.listAgentActivityDetail({ ...baseParams, offset: 0, limit: 10000 });
      const header = 'client_id,client_name,client_email,kyc_status,onboarded_at,agent_id,agent_name,agent_email,app_count,latest_app_status';
      const rows = items.map((r: any) =>
        [r.client_id, `"${(r.client_name || '').replace(/"/g, '""')}"`, r.client_email,
          r.kyc_status, r.onboarded_at, r.agent_id,
          `"${(r.agent_name || '').replace(/"/g, '""')}"`, r.agent_email,
          r.app_count, r.latest_app_status ?? ''].join(',')
      );
      csv = [header, ...rows].join('\n');
    } else {
      const items = await QReports.summarizeAgentActivity(baseParams);
      const header = 'agent_id,agent_name,agent_email,clients_onboarded,apps_total,apps_submitted,apps_approved,apps_rejected,avg_hours_to_decision';
      const rows = items.map((r: any) =>
        [r.agent_id, `"${(r.agent_name || '').replace(/"/g, '""')}"`, r.agent_email,
          r.clients_onboarded, r.apps_total, r.apps_submitted,
          r.apps_approved, r.apps_rejected,
          r.avg_hours_to_decision != null ? Number(r.avg_hours_to_decision).toFixed(1) : ''].join(',')
      );
      csv = [header, ...rows].join('\n');
    }

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="agent-activity-${Date.now()}.csv"`);
    return res.send(csv);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'agent_activity_export_failed' });
  }
});

// GET /admin/reports/email-collisions — users matched via email by >1 distinct agent
router.get('/reports/email-collisions', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const items = await QReports.getEmailCollisionReport();
    await audit({
      actorId: String(req.user!.id), action: 'report.email_collisions.view',
      resourceType: 'report', resourceId: 'email-collisions', applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { count: items.length },
    });
    return res.json({ items });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'email_collisions_report_failed' });
  }
});

// ─── Approval Decisions Report ────────────────────────────────────────────────

const approvalDecisionsQuerySchema = z.object({
  from: z.string().optional(),
  to: z.string().optional(),
  product_id: z.coerce.number().int().positive().optional(),
  decision: z.enum(['APPROVED', 'CREDIT_DECLINED', 'REFERRED']).optional(),
  actor_id: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/**
 * GET /admin/reports/approval-decisions
 * Lists credit-decision events (approve / decline / refer) for all applications,
 * gated by the REPORTS capability. OPS users are product-scoped.
 */
router.get('/reports/approval-decisions', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  const qs = approvalDecisionsQuerySchema.safeParse(req.query);
  if (!qs.success) return res.status(400).json({ error: 'invalid_query', details: qs.error.format() });

  const { from, to, product_id, decision, actor_id, page, limit } = qs.data;
  const fromDate = from ? new Date(from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const toDate = to ? new Date(to) : new Date();
  const offset = (page - 1) * limit;

  const authorizedProductIds = (req as any).authorizedProductIds as number[] | undefined;

  try {
    const result = await QReports.getApprovalDecisions({
      from: fromDate,
      to: toDate,
      ...(product_id !== undefined ? { productId: product_id } : {}),
      ...(decision ? { decision } : {}),
      ...(actor_id ? { actorId: actor_id } : {}),
      ...(authorizedProductIds ? { authorizedProductIds } : {}),
      offset,
      limit,
    });

    await audit({
      actorId: String(req.user!.id),
      action: 'report.approval_decisions.view',
      resourceType: 'report',
      resourceId: 'approval-decisions',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { from: fromDate, to: toDate, total: result.total, product_id, decision },
    });

    return res.json({
      items: result.items,
      pagination: {
        page,
        limit,
        total: result.total,
        totalPages: Math.ceil(result.total / limit),
      },
      from: fromDate.toISOString(),
      to: toDate.toISOString(),
    });
  } catch (err) {
    console.error('[admin.reports] approval-decisions failed:', err);
    return res.status(500).json({ error: 'approval_decisions_report_failed' });
  }
});

/**
 * GET /admin/reports/approval-decisions/export
 * CSV export of approval decisions.
 */
router.get('/reports/approval-decisions/export', requireAuth, requireRole('admin', 'ops'), requireProductAccess, async (req, res) => {
  const qs = approvalDecisionsQuerySchema.omit({ page: true, limit: true }).safeParse(req.query);
  if (!qs.success) return res.status(400).json({ error: 'invalid_query', details: qs.error.format() });

  const { from, to, product_id, decision, actor_id } = qs.data;
  const fromDate = from ? new Date(from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const toDate = to ? new Date(to) : new Date();

  const authorizedProductIds = (req as any).authorizedProductIds as number[] | undefined;

  try {
    const result = await QReports.getApprovalDecisions({
      from: fromDate,
      to: toDate,
      ...(product_id !== undefined ? { productId: product_id } : {}),
      ...(decision ? { decision } : {}),
      ...(actor_id ? { actorId: actor_id } : {}),
      ...(authorizedProductIds ? { authorizedProductIds } : {}),
      offset: 0,
      limit: 10000,
    });

    const header = 'application_id,product,applicant_email,applicant_name,decision,decided_at,approver,approver_email,approver_role,approved_amount,interest_rate,loan_term_months,notes';

    const rows = result.items.map((r) => {
      let snapshot: Record<string, any> = {};
      try { snapshot = r.snapshot_json ? JSON.parse(r.snapshot_json) : {}; } catch { /* ignore */ }

      const approverDisplay = r.is_integration
        ? (r.integration_key_name ? `Integration API: ${r.integration_key_name}` : 'Integration API')
        : (r.actor_name?.trim() || r.actor_email || r.actor_id);

      const actorRoles: string[] = (() => {
        try { return JSON.parse(r.actor_roles_json || '[]'); } catch { return []; }
      })();
      const approverRole = r.is_integration ? 'integration_api' : actorRoles.filter(role => !['integration_api'].includes(role)).join(';');

      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
      return [
        r.application_id,
        esc(r.product_name),
        esc(r.applicant_email ?? ''),
        esc(r.applicant_name ?? ''),
        r.decision,
        new Date(r.decided_at).toISOString(),
        esc(approverDisplay),
        esc(r.is_integration ? '' : (r.actor_email ?? '')),
        esc(approverRole),
        snapshot.approved_amount ?? '',
        snapshot.interest_rate ?? '',
        snapshot.loan_term_months ?? '',
        esc(snapshot.notes ?? ''),
      ].join(',');
    });

    const csv = [header, ...rows].join('\n');
    const timestamp = new Date().toISOString().split('T')[0];
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="approval-decisions-${timestamp}.csv"`);
    return res.send(csv);
  } catch (err) {
    console.error('[admin.reports] approval-decisions/export failed:', err);
    return res.status(500).json({ error: 'approval_decisions_export_failed' });
  }
});

export default router;


