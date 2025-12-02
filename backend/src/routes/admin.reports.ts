import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { LogsDataSource } from '../config/typeorm.logs';
import { AppDataSource } from '../config/typeorm.ops';
import { z } from 'zod';

const router = Router();

// GET /admin/reports/perf?from=&to=&route=
router.get('/reports/perf', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
    const qs = z.object({ from: z.string().optional(), to: z.string().optional(), route: z.string().optional() }).safeParse(req.query);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : new Date();
    const route = qs.success ? (qs.data.route || null) : null;
    const params: any[] = [from, to];
    let where = 'WHERE created_at BETWEEN @0 AND @1';
    if (route) { where += " AND JSON_VALUE(meta, '$.route') = @2"; params.push(route); }
    // Compute p95/p99 via window functions over per-route durations
    const rows = await LogsDataSource.query(
      `SELECT route,
              COUNT(*) AS count,
              ROUND(AVG(duration), 2) AS avg_ms,
              ROUND(MAX(duration), 2) AS max_ms,
              ROUND(MAX(CASE WHEN rn = CEILING(0.95 * cnt) THEN duration END), 2) AS p95_ms,
              ROUND(MAX(CASE WHEN rn = CEILING(0.99 * cnt) THEN duration END), 2) AS p99_ms
       FROM (
         SELECT 
           JSON_VALUE(meta, '$.route') AS route,
           CAST(JSON_VALUE(meta, '$.duration_ms') AS DECIMAL(16,6)) AS duration,
           ROW_NUMBER() OVER (
             PARTITION BY JSON_VALUE(meta, '$.route')
             ORDER BY CAST(JSON_VALUE(meta, '$.duration_ms') AS DECIMAL(16,6))
           ) AS rn,
           COUNT(*) OVER (PARTITION BY JSON_VALUE(meta, '$.route')) AS cnt
         FROM audit_log
         ${where}
       ) AS t
       GROUP BY route
       ORDER BY count DESC
       OFFSET 0 ROWS FETCH NEXT 100 ROWS ONLY`,
      params
    );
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
    if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
    const qs = z.object({ from: z.string().optional(), to: z.string().optional() }).safeParse(req.query);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : new Date(Date.now() - 24 * 60 * 60 * 1000);
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : new Date();
    const params: any[] = [from, to];
    // Forms: application.edit start → application.submit
    const forms = await LogsDataSource.query(
      `SELECT application_id, seconds
       FROM (
         SELECT a.resource_id AS application_id,
                DATEDIFF(SECOND,
                  MIN(CASE WHEN a.action IN ('answers.upsert','section.save','applications.create') THEN a.created_at END),
                  MAX(CASE WHEN a.action = 'application.submit' THEN a.created_at END)
                ) AS seconds
         FROM audit_log a
         WHERE a.created_at BETWEEN @0 AND @1
         GROUP BY a.resource_id
       ) x
       WHERE seconds IS NOT NULL AND seconds >= 0
       ORDER BY seconds DESC
       OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY`,
      params
    );
    // KYC: kyc.create → kyc.liveness.result or kyc.certificate.generate / session status
    const kyc = await LogsDataSource.query(
      `SELECT user_or_session, seconds
       FROM (
         SELECT a.resource_id AS user_or_session,
                DATEDIFF(SECOND,
                  MIN(CASE WHEN a.action = 'kyc.create' THEN a.created_at END),
                  MAX(CASE WHEN a.action IN ('kyc.liveness.result','kyc.certificate.generate') THEN a.created_at END)
                ) AS seconds
         FROM audit_log a
         WHERE a.created_at BETWEEN @0 AND @1
         GROUP BY a.resource_id
       ) x
       WHERE seconds IS NOT NULL AND seconds >= 0
       ORDER BY seconds DESC
       OFFSET 0 ROWS FETCH NEXT 500 ROWS ONLY`,
      params
    );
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const [appStatusRows, usersTotalRows, activeRows, expiredRows, failedRows] = await Promise.all([
      AppDataSource.query(`SELECT status, COUNT(*) AS cnt FROM applications GROUP BY status`),
      AppDataSource.query(`SELECT COUNT(*) AS total FROM users`),
      // Active KYC via users table
      AppDataSource.query(`SELECT COUNT(*) AS cnt FROM users WHERE kyc_passed_at IS NOT NULL AND (kyc_valid_until IS NULL OR kyc_valid_until >= GETUTCDATE())`),
      // Expired KYC via users table
      AppDataSource.query(`SELECT COUNT(*) AS cnt FROM users WHERE kyc_passed_at IS NOT NULL AND kyc_valid_until IS NOT NULL AND kyc_valid_until < GETUTCDATE()`),
      // Latest FAILED via kyc_sessions
      AppDataSource.query(`
        WITH latest AS (
          SELECT user_id, status, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY updated_at DESC) AS rn
          FROM kyc_sessions
        )
        SELECT COUNT(*) AS cnt FROM latest WHERE rn = 1 AND status = 'FAILED'
      `),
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const qs = z.object({ from: z.string().optional(), to: z.string().optional() }).safeParse(req.query);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : new Date();

    const rows = await AppDataSource.query(
      `SELECT 
         CAST(created_at AS DATE) AS day,
         SUM(CASE WHEN status = 'DRAFT' THEN 1 ELSE 0 END) AS DRAFT,
         SUM(CASE WHEN status = 'SUBMITTED' THEN 1 ELSE 0 END) AS SUBMITTED,
         SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) AS APPROVED,
         SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) AS REJECTED,
         SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS COMPLETED
       FROM applications
       WHERE created_at BETWEEN @0 AND @1
       GROUP BY CAST(created_at AS DATE)
       ORDER BY day ASC`,
      [from, to]
    );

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const qs = z.object({
      status: z.string().optional(),
      q: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      offset: z.coerce.number().int().nonnegative().optional(),
      limit: z.coerce.number().int().positive().max(100).optional(),
    }).safeParse(req.query);
    const { status, q } = qs.success ? qs.data : { status: undefined, q: undefined } as any;
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : null;
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : null;
    const offset = qs.success && qs.data.offset !== undefined ? qs.data.offset : 0;
    const limit = qs.success && qs.data.limit !== undefined ? qs.data.limit : 25;

    const params: any[] = [];
    const where: string[] = [];
    if (status) { where.push('a.status = @' + params.length); params.push(status); }
    if (from) { where.push('a.created_at >= @' + params.length); params.push(from); }
    if (to) { where.push('a.created_at <= @' + params.length); params.push(to); }
    if (q) {
      where.push('(u.email LIKE @' + params.length + " OR p.name LIKE @" + (params.length + 1) + " OR p.key_slug LIKE @" + (params.length + 2) + ')');
      const like = `%${q}%`;
      params.push(like, like, like);
    }
    const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';

    const items = await AppDataSource.query(
      `SELECT a.id, a.status, a.created_at, a.updated_at, a.submitted_at,
              u.email AS user_email, p.name AS product_name, p.key_slug AS product_key
       FROM applications a
       JOIN users u ON u.id = a.user_id
       JOIN products p ON p.id = a.product_id
       ${whereSql}
       ORDER BY a.created_at DESC
       OFFSET @${params.length} ROWS FETCH NEXT @${params.length + 1} ROWS ONLY`,
      [...params, offset, limit]
    );
    const totalRows = await AppDataSource.query(
      `SELECT COUNT(*) AS total
       FROM applications a
       JOIN users u ON u.id = a.user_id
       JOIN products p ON p.id = a.product_id
       ${whereSql}`,
      params
    );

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    // Pre-process query params - convert empty strings to undefined for proper Zod validation
    const rawQuery = req.query as Record<string, string | undefined>;
    const cleanQuery = {
      kycStatus: rawQuery.kycStatus || undefined,
      role: rawQuery.role || undefined,
      q: rawQuery.q || undefined,
      offset: rawQuery.offset || undefined,
      limit: rawQuery.limit || undefined,
    };
    
    const qs = z.object({
      kycStatus: z.enum(['ACTIVE','EXPIRED','FAILED','NONE']).optional(),
      role: z.string().optional(),
      q: z.string().optional(),
      offset: z.coerce.number().int().nonnegative().optional(),
      limit: z.coerce.number().int().positive().max(100).optional(),
    }).safeParse(cleanQuery);
    
    const { kycStatus, role, q } = qs.success ? qs.data : ({} as any);
    const offset = qs.success && qs.data.offset !== undefined ? qs.data.offset : 0;
    const limit = qs.success && qs.data.limit !== undefined ? qs.data.limit : 25;

    const params: any[] = [];
    const where: string[] = [];
    if (role) { where.push("u.roles LIKE @" + params.length); params.push(`%"${role}"%`); }
    if (q) { where.push('(u.email LIKE @' + params.length + ' OR u.cell_phone LIKE @' + (params.length + 1) + ')'); params.push(`%${q}%`, `%${q}%`); }

    // Computed KYC status expression based on users table and latest kyc_sessions
    const kycStatusExpr = `CASE 
      WHEN u.kyc_passed_at IS NOT NULL AND (u.kyc_valid_until IS NULL OR u.kyc_valid_until >= GETUTCDATE()) THEN 'ACTIVE'
      WHEN u.kyc_passed_at IS NOT NULL AND u.kyc_valid_until IS NOT NULL AND u.kyc_valid_until < GETUTCDATE() THEN 'EXPIRED'
      WHEN COALESCE(ks.status, '') = 'FAILED' THEN 'FAILED'
      ELSE 'NONE'
    END`;

    if (kycStatus === 'ACTIVE') where.push(`${kycStatusExpr} = 'ACTIVE'`);
    else if (kycStatus === 'EXPIRED') where.push(`${kycStatusExpr} = 'EXPIRED'`);
    else if (kycStatus === 'FAILED') where.push(`${kycStatusExpr} = 'FAILED'`);
    else if (kycStatus === 'NONE') where.push(`${kycStatusExpr} = 'NONE'`);

    const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';

    const baseFrom = `FROM users u
      LEFT JOIN (
        SELECT user_id, status
        FROM (
          SELECT user_id, status, ROW_NUMBER() OVER (PARTITION BY user_id ORDER BY updated_at DESC) AS rn
          FROM kyc_sessions
        ) s WHERE rn = 1
      ) ks ON ks.user_id = u.id`;

    const items = await AppDataSource.query(
      `SELECT u.id, u.email, u.cell_phone, u.roles, u.created_at,
              ${kycStatusExpr} AS kyc_status,
              u.kyc_valid_until
       ${baseFrom}
       ${whereSql}
       ORDER BY u.created_at DESC
       OFFSET @${params.length} ROWS FETCH NEXT @${params.length + 1} ROWS ONLY`,
      [...params, offset, limit]
    );
    const totalRows = await AppDataSource.query(
      `SELECT COUNT(*) AS total
       ${baseFrom}
       ${whereSql}`,
      params
    );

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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const qs = z.object({
      status: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      offset: z.coerce.number().int().nonnegative().optional(),
      limit: z.coerce.number().int().positive().max(100).optional(),
    }).safeParse(req.query);
    const { status } = qs.success ? qs.data : ({} as any);
    const from = qs.success && qs.data.from ? new Date(qs.data.from) : null;
    const to = qs.success && qs.data.to ? new Date(qs.data.to) : null;
    const offset = qs.success && qs.data.offset !== undefined ? qs.data.offset : 0;
    const limit = qs.success && qs.data.limit !== undefined ? qs.data.limit : 25;

    const where: string[] = [];
    const params: any[] = [];
    if (status) { where.push('ks.status = @' + params.length); params.push(status); }
    if (from) { where.push('ks.created_at >= @' + params.length); params.push(from); }
    if (to) { where.push('ks.created_at <= @' + params.length); params.push(to); }
    const whereSql = where.length ? ('WHERE ' + where.join(' AND ')) : '';

    const items = await AppDataSource.query(
      `SELECT ks.id, ks.user_id, ks.kind, ks.document_type, ks.status, ks.created_at, ks.updated_at
       FROM kyc_sessions ks
       ${whereSql}
       ORDER BY ks.created_at DESC
       OFFSET @${params.length} ROWS FETCH NEXT @${params.length + 1} ROWS ONLY`,
      [...params, offset, limit]
    );
    const totalRows = await AppDataSource.query(
      `SELECT COUNT(*) AS total
       FROM kyc_sessions ks
       ${whereSql}`,
      params
    );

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
    if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();
    const qs = z.object({ action: z.string().optional(), userId: z.string().optional(), limit: z.coerce.number().int().positive().max(500).optional() }).safeParse(req.query);
    const action = qs.success ? (qs.data.action || '') : '';
    const userId = qs.success ? (qs.data.userId || '') : '';
    const limit = qs.success && qs.data.limit ? qs.data.limit : 200;

    const params: any[] = [];
    let where = '';
    if (action) { where += (where ? ' AND ' : ' WHERE ') + `action LIKE @${params.length}`; params.push(`${action}%`); }
    if (userId) { where += (where ? ' AND ' : ' WHERE ') + `actor_id = @${params.length}`; params.push(userId); }

    const rows = await LogsDataSource.query(
      `SELECT id, created_at, actor_id, action, resource_type, resource_id, application_id, meta
       FROM audit_log
       ${where}
       ORDER BY created_at DESC
       OFFSET 0 ROWS FETCH NEXT @${params.length} ROWS ONLY`,
      [...params, limit]
    );
    return res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'audit_recent_failed' });
  }
});

export default router;


