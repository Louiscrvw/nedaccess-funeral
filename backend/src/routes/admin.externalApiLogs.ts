import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { LogsDataSource } from '../config/typeorm.logs';
import { users as QUsers } from '../queries';

const router = Router();
router.use(requireAuth, requireRole('admin'));

// GET /admin/external-api-logs
router.get('/external-api-logs', async (req, res) => {
  try {
    if (!LogsDataSource.isInitialized) await LogsDataSource.initialize();

    const serviceKey = String(req.query.serviceKey || '').trim();
    const environment = String(req.query.environment || '').trim();
    const operation = String(req.query.operation || '').trim();
    const applicationIdRaw = String(req.query.applicationId || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const limit = Math.min(Number(req.query.limit || 200) || 200, 500);
    const offset = Math.max(Number(req.query.offset || 0) || 0, 0);

    const where: string[] = [];
    const params: any[] = [];

    const add = (clause: string, value?: any) => {
      where.push(clause.replace('@p', `@${params.length}`));
      params.push(value);
    };

    if (serviceKey) add('service_key=@p', serviceKey);
    if (environment) add('environment=@p', environment);
    if (operation) add('operation=@p', operation);
    if (applicationIdRaw) add('application_id=@p', Number(applicationIdRaw));
    if (from) add('created_at>=@p', from);
    if (to) add('created_at<=@p', to);

    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const rows = await LogsDataSource.query(
      `
      SELECT
        id, created_at, service_key, environment, operation, method, url, correlation_id,
        application_id, actor_user_id,
        status_code, duration_ms,
        query_json, request_headers_json, request_body_json,
        response_headers_json, response_body_json,
        error_json
      FROM external_api_call_logs
      ${whereSql}
      ORDER BY created_at DESC
      OFFSET ${offset} ROWS FETCH NEXT ${limit} ROWS ONLY
      `,
      params
    );

    const countRows = await LogsDataSource.query(
      `SELECT COUNT(1) as total FROM external_api_call_logs ${whereSql}`,
      params
    );

    const total = Number(countRows?.[0]?.total || 0);

    const actorUserIds = rows
      .map((row: { actor_user_id?: string | null }) => row.actor_user_id)
      .filter((id: string | null | undefined): id is string => Boolean(id));
    const actorUsers = await QUsers.getUserEmailsByIds(actorUserIds);
    const actorEmailById = new Map(actorUsers.map((u) => [String(u.id), u.email]));

    const enrichedRows = rows.map((row: { actor_user_id?: string | null }) => ({
      ...row,
      actor_user_email: row.actor_user_id ? actorEmailById.get(String(row.actor_user_id)) ?? null : null,
    }));

    res.json({ rows: enrichedRows, total, limit, offset });
  } catch (err: any) {
    res.status(500).json({ error: 'external_api_logs_failed', message: err?.message || 'Failed to load logs' });
  }
});

export default router;

