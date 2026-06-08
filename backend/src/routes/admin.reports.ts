import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { z } from 'zod';
import { reports as QReports } from '../queries';
import { audit } from '../services/audit';

const router = Router();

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

export default router;


