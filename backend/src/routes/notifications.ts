import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { z } from 'zod';
import { logger } from '../utils/logger';

const router = Router();

// GET /notifications — list for current user
router.get('/notifications', requireAuth, async (req, res) => {
  try {
    const QNotifications = (await import('../queries')).notifications;
    const userId = String((req as any).user.id);
    const rows = await QNotifications.getUserNotifications(userId, 200);
    res.json({ items: rows });
  } catch (err: any) {
    // If the notifications table doesn't exist yet, return empty list gracefully
    const msg: string = err?.message || '';
    if (msg.includes('Invalid object name') || msg.includes('does not exist')) {
      return res.json({ items: [] });
    }
    logger.error('Notifications list failed', { err });
    res.status(500).json({ error: 'notifications_list_failed' });
  }
});

// POST /notifications/:deliveryId/read — mark as read
router.post('/notifications/:deliveryId/read', requireAuth, async (req, res) => {
  const params = z.object({ deliveryId: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    const QNotifications = (await import('../queries')).notifications;
    const userId = String((req as any).user.id);
    const r = await QNotifications.markNotificationAsRead(params.data.deliveryId, userId);
    if ((r as any).affectedRows === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notifications_mark_read_failed' });
  }
});

export default router;


