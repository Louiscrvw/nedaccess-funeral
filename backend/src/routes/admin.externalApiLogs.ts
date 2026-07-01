import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { users as QUsers, logs as QLogs } from '../queries';

const router = Router();
router.use(requireAuth, requireRole('admin'));

// GET /admin/external-api-logs
router.get('/external-api-logs', async (req, res) => {
  try {
    const serviceKey = String(req.query.serviceKey || '').trim();
    const environment = String(req.query.environment || '').trim();
    const operation = String(req.query.operation || '').trim();
    const applicationIdRaw = String(req.query.applicationId || '').trim();
    const trackingId = String(req.query.trackingId || '').trim();
    const from = String(req.query.from || '').trim();
    const to = String(req.query.to || '').trim();
    const limit = Math.min(Number(req.query.limit || 200) || 200, 500);
    const offset = Math.max(Number(req.query.offset || 0) || 0, 0);

    const filters: QLogs.ExternalApiLogFilters = {};
    if (serviceKey) filters.serviceKey = serviceKey;
    if (environment) filters.environment = environment;
    if (operation) filters.operation = operation;
    if (applicationIdRaw) filters.applicationId = Number(applicationIdRaw);
    if (trackingId) filters.trackingId = trackingId;
    if (from) filters.from = from;
    if (to) filters.to = to;

    const [rows, total] = await Promise.all([
      QLogs.listExternalApiLogs(filters, limit, offset),
      QLogs.countExternalApiLogs(filters),
    ]);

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
