import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { audit } from '../services/audit';
import { notifications as QNotifications } from '../queries';

const router = Router();

// POST /admin/notifications — create and optionally schedule
const writeLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false });

router.post('/notifications', requireAuth, requirePermission('settings.update'), writeLimiter, async (req, res) => {
  const body = z.object({
    title: z.string().min(1),
    body: z.string().min(1),
    audience: z.any().optional(), // JSON filters or explicit user_ids
    scheduledAt: z.string().datetime().optional(),
    userIds: z.array(z.union([z.string(), z.number()])).optional(),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request', details: body.error.format() });
  try {
    const scheduled_at = body.data.scheduledAt ? new Date(body.data.scheduledAt) : null;
    const ins = await QNotifications.createNotification({
      title: body.data.title,
      body: body.data.body,
      audience: JSON.stringify(body.data.audience ?? null),
      scheduledAt: scheduled_at,
      status: scheduled_at ? 'SCHEDULED' : 'DRAFT',
      createdBy: (req as any).user.id
    });
    const notifId = Number(ins[0]?.id);
    // Seed deliveries if explicit userIds provided
    if (Array.isArray(body.data.userIds) && body.data.userIds.length) {
      await QNotifications.bulkInsertNotificationDeliveries({
        notificationId: notifId,
        userIds: body.data.userIds
      });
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
router.post('/notifications/bulk', requireAuth, requirePermission('settings.update'), writeLimiter, async (req, res) => {
  const body = z.object({
    title: z.string().min(1),
    body: z.string().min(1),
    userIds: z.array(z.union([z.string(), z.number()])).min(1),
  }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request', details: body.error.format() });
  try {
    const ins = await QNotifications.createNotification({
      title: body.data.title,
      body: body.data.body,
      audience: null,
      scheduledAt: null,
      status: 'DRAFT',
      createdBy: (req as any).user.id
    });
    const notifId = Number(ins[0]?.id);
    await QNotifications.bulkInsertNotificationDeliveries({
      notificationId: notifId,
      userIds: body.data.userIds
    });
    await audit({ actorId: (req as any).user.id, action: 'admin.notifications.bulk', resourceType: 'notification', resourceId: String(notifId), applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { deliveries: body.data.userIds.length } });
    res.status(201).json({ id: notifId, deliveries: body.data.userIds.length });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notification_bulk_failed' });
  }
});

// GET /admin/notifications — list
router.get('/notifications', requireAuth, requirePermission('settings.update'), async (req, res) => {
  try {
    const rows = await QNotifications.listNotifications(500);
    res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notification_list_failed' });
  }
});

// GET /admin/notifications/:id/deliveries — list deliveries
router.get('/notifications/:id/deliveries', requireAuth, requirePermission('settings.update'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await QNotifications.listNotificationDeliveries(id);
    res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notification_deliveries_failed' });
  }
});

export default router;
