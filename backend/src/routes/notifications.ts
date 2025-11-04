import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { z } from 'zod';

const router = Router();

// GET /notifications — list for current user
router.get('/notifications', requireAuth, async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String((req as any).user.id);
    const rows = await AppDataSource.query(
      `SELECT d.id, n.title, n.body, d.status, d.sent_at, d.read_at, n.created_at
       FROM notification_deliveries d
       JOIN notifications n ON n.id = d.notification_id
       WHERE d.user_id=@0
       ORDER BY COALESCE(d.read_at, d.sent_at, n.created_at) DESC
       OFFSET 0 ROWS FETCH NEXT 200 ROWS ONLY`,
      [userId]
    );
    res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notifications_list_failed' });
  }
});

// POST /notifications/:deliveryId/read — mark as read
router.post('/notifications/:deliveryId/read', requireAuth, async (req, res) => {
  const params = z.object({ deliveryId: z.coerce.number().int().positive() }).safeParse(req.params);
  if (!params.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const userId = String((req as any).user.id);
    const r = await AppDataSource.query('UPDATE notification_deliveries SET status=\'READ\', read_at=GETUTCDATE() WHERE id=@0 AND user_id=@1', [params.data.deliveryId, userId]);
    if ((r as any).affectedRows === 0) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'notifications_mark_read_failed' });
  }
});

export default router;


