import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { audit } from '../services/audit';

const router = Router();

// POST /admin/notifications — create and optionally schedule
const writeLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false });

router.post('/notifications', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({
    title: z.string().min(1),
    body: z.string().min(1),
    audience: z.any().optional(), // JSON filters or explicit user_ids
    scheduledAt: z.string().datetime().optional(),
    userIds: z.array(z.union([z.string(), z.number()])).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request', details: body.error.format() });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const scheduled_at = body.data.scheduledAt ? new Date(body.data.scheduledAt) : null;
    const ins = await AppDataSource.query(
      `INSERT INTO notifications (title, body, audience, scheduled_at, status, created_by)
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, @4, @5)`,
      [body.data.title, body.data.body, JSON.stringify(body.data.audience ?? null), scheduled_at, scheduled_at ? 'SCHEDULED' : 'DRAFT', (req as any).user.id]
    );
    const notifId = Number(ins[0]?.id);
    // Seed deliveries if explicit userIds provided
    if (Array.isArray(body.data.userIds) && body.data.userIds.length) {
      const values: any[] = [];
      for (const uid of body.data.userIds) values.push([notifId, String(uid)]);
      const chunks = values.map(() => '(?, ?, \"PENDING\")').join(',');
      const flat = values.flatMap((v) => [v[0], v[1]]);
      await AppDataSource.query(
        `INSERT INTO notification_deliveries (notification_id, user_id, status) VALUES ${chunks}`.replace(/\\\"/g, '"'),
        flat
      );
    }
    await audit({ actorId: (req as any).user.id, action: 'admin.notifications.create', resourceType: 'notification', resourceId: String(notifId), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { deliveriesSeeded: Array.isArray(body.data.userIds) ? body.data.userIds.length : 0 } });
    res.status(201).json({ id: notifId });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notification_create_failed' });
  }
});

// POST /admin/notifications/bulk — upload bulk (ids + body/title)
router.post('/notifications/bulk', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({
    title: z.string().min(1),
    body: z.string().min(1),
    userIds: z.array(z.union([z.string(), z.number()])).min(1),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request', details: body.error.format() });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const ins = await AppDataSource.query(
      `INSERT INTO notifications (title, body, audience, status, created_by)
       OUTPUT INSERTED.id
       VALUES (@0, @1, NULL, 'DRAFT', @2)`,
      [body.data.title, body.data.body, (req as any).user.id]
    );
    const notifId = Number(ins[0]?.id);
    const values: any[] = [];
    for (const uid of body.data.userIds) values.push([notifId, String(uid)]);
    const chunks = values.map(() => '(?, ?, \"PENDING\")').join(',');
    const flat = values.flatMap((v) => [v[0], v[1]]);
    await AppDataSource.query(
      `INSERT INTO notification_deliveries (notification_id, user_id, status) VALUES ${chunks}`.replace(/\\\"/g, '"'),
      flat
    );
    await audit({ actorId: (req as any).user.id, action: 'admin.notifications.bulk', resourceType: 'notification', resourceId: String(notifId), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { deliveries: values.length } });
    res.status(201).json({ id: notifId, deliveries: values.length });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notification_bulk_failed' });
  }
});

// GET /admin/notifications — list
router.get('/notifications', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 500 * FROM notifications ORDER BY created_at DESC');
    res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notification_list_failed' });
  }
});

// GET /admin/notifications/:id/deliveries — list deliveries
router.get('/notifications/:id/deliveries', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const id = Number(req.params.id);
    const rows = await AppDataSource.query('SELECT * FROM notification_deliveries WHERE notification_id=@0 ORDER BY id ASC', [id]);
    res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notification_deliveries_failed' });
  }
});

export default router;


