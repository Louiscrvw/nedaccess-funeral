import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { z } from 'zod';
import rateLimit from 'express-rate-limit';
import { sealSecret } from '../services/secrets';
import { audit } from '../services/audit';
import { clearNotificationsCache, testNotificationsConnection } from '../services/notificationsService';
import { notificationProviders as QProviders } from '../queries';

const router = Router();

const writeLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false });

// GET /admin/notifications/config
router.get('/notifications/config', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    const rows = await QProviders.listProvidersByType('notifications-api');
    const items = rows.map((r: any) => ({
      name: r.name,
      baseUrl: r.base_url,
      isActive: Boolean(r.is_active),
      testedAt: r.validated_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));
    res.json({ items });
  } catch (err) {
    console.error('[NOTIF_CONFIG] List error:', err);
    res.status(500).json({ error: 'notifications_config_list_failed' });
  }
});

// POST /admin/notifications/config — upsert
router.post('/notifications/config', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({
    name: z.string().min(1).max(100),
    baseUrl: z.string().url(),
    apiKey: z.string().min(8),
    active: z.boolean().optional(),
  }).safeParse(req.body);

  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  try {
    const encKey = sealSecret(body.data.apiKey);

    const allRows = await QProviders.listProvidersByType('notifications-api');
    const isFirst = allRows.length === 0;
    const shouldActivate = body.data.active || isFirst;

    if (shouldActivate) {
      await QProviders.deactivateAllByProvider('notifications-api');
    }

    const exists = await QProviders.checkProviderExists(body.data.name);
    if (exists.length) {
      await QProviders.updateProvider({
        name: body.data.name,
        apiKey: encKey,
        fromEmail: null,
        fromName: null,
        baseUrl: body.data.baseUrl,
        isActive: shouldActivate ? 1 : 0,
      });
    } else {
      await QProviders.insertProvider({
        name: body.data.name,
        apiKey: encKey,
        fromEmail: null,
        fromName: null,
        baseUrl: body.data.baseUrl,
        provider: 'notifications-api',
        isActive: shouldActivate ? 1 : 0,
      });
    }

    clearNotificationsCache();

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.notifications.config.upsert',
      resourceType: 'notification_providers',
      resourceId: body.data.name,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { baseUrl: body.data.baseUrl, active: !!shouldActivate },
    });

    res.status(201).json({ ok: true });
  } catch (err) {
    console.error('[NOTIF_CONFIG] Upsert error:', err);
    res.status(500).json({ error: 'notifications_config_upsert_failed', message: (err as Error).message });
  }
});

// POST /admin/notifications/config/test-connection
router.post('/notifications/config/test-connection', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  try {
    clearNotificationsCache();
    const result = await testNotificationsConnection();

    if (result.ok) {
      const rows = await QProviders.listProvidersByType('notifications-api');
      const activeRow = rows.find((r: any) => r.is_active);
      if (activeRow) {
        await QProviders.updateProviderValidatedAt(activeRow.name);
      }
    }

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.notifications.config.test',
      resourceType: 'notification_providers',
      resourceId: 'notifications-api',
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { ok: result.ok },
    });

    res.json({ ok: result.ok, testedAt: new Date().toISOString(), error: result.error, templates: result.templates });
  } catch (err) {
    console.error('[NOTIF_CONFIG] Test error:', err);
    res.status(500).json({ error: 'notifications_config_test_failed', message: (err as Error).message });
  }
});

// POST /admin/notifications/config/activate { name }
router.post('/notifications/config/activate', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({ name: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });

  try {
    const exists = await QProviders.getProviderForActivation(body.data.name);
    if (!exists.length) return res.status(404).json({ error: 'not_found' });

    await QProviders.deactivateAllByProvider('notifications-api');
    await QProviders.activateProvider(body.data.name);
    clearNotificationsCache();

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.notifications.config.activate',
      resourceType: 'notification_providers',
      resourceId: body.data.name,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {},
    });

    res.json({ ok: true, active: body.data.name });
  } catch (err) {
    console.error('[NOTIF_CONFIG] Activate error:', err);
    res.status(500).json({ error: 'notifications_config_activate_failed' });
  }
});

// DELETE /admin/notifications/config/:name
router.delete('/notifications/config/:name', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const name = String(req.params.name || '').trim();
  if (!name) return res.status(400).json({ error: 'invalid_request' });

  try {
    const row = await QProviders.getProviderForDeletion(name);
    if (!row.length) return res.status(404).json({ error: 'not_found' });
    if (row[0]?.is_active) return res.status(400).json({ error: 'cannot_delete_active_config' });

    await QProviders.deleteProvider(name);
    clearNotificationsCache();

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.notifications.config.delete',
      resourceType: 'notification_providers',
      resourceId: name,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {},
    });

    res.status(204).send();
  } catch (err) {
    console.error('[NOTIF_CONFIG] Delete error:', err);
    res.status(500).json({ error: 'notifications_config_delete_failed' });
  }
});

export default router;
