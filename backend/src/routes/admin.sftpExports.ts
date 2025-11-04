import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { ApplicationExportService } from '../services/applicationExportService';
import { SftpService } from '../services/sftpService';
import { z } from 'zod';

const router = Router();

/**
 * List all SFTP exports with optional filters
 * GET /admin/sftp-exports
 */
router.get('/sftp-exports', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 25)));
    const offset = (page - 1) * size;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const productKey = typeof req.query.productKey === 'string' ? req.query.productKey : undefined;

    let where = '1=1';
    const params: any[] = [];
    let paramIndex = 0;

    if (status) {
      where += ` AND e.status = @${paramIndex}`;
      params.push(status);
      paramIndex++;
    }

    if (productKey) {
      where += ` AND e.product_key = @${paramIndex}`;
      params.push(productKey);
      paramIndex++;
    }

    // Add offset and size
    params.push(offset, size);
    const offsetIdx = paramIndex;
    const sizeIdx = paramIndex + 1;

    const [items, totalRows] = await Promise.all([
      AppDataSource.query(
        `SELECT e.*, a.user_id, u.email as user_email
         FROM sftp_exports e
         LEFT JOIN applications a ON e.application_id = a.id
         LEFT JOIN users u ON a.user_id = u.id
         WHERE ${where}
         ORDER BY e.created_at DESC
         OFFSET @${offsetIdx} ROWS FETCH NEXT @${sizeIdx} ROWS ONLY`,
        params
      ),
      AppDataSource.query(`SELECT COUNT(*) as cnt FROM sftp_exports e WHERE ${where}`, params.slice(0, paramIndex)),
    ]);

    const total = Number(totalRows[0]?.cnt || 0);
    const hasNext = offset + items.length < total;

    return res.json({ items, page, size, total, hasNext });
  } catch (error: any) {
    console.error('[SFTP Exports] List failed:', error);
    return res.status(500).json({ error: 'list_failed', message: error.message });
  }
});

/**
 * Get single export details
 * GET /admin/sftp-exports/:id
 */
router.get('/sftp-exports/:id', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const exportId = req.params.id;
    
    const exports = await AppDataSource.query(
      `SELECT e.*, a.user_id, u.email as user_email, c.name as config_name
       FROM sftp_exports e
       LEFT JOIN applications a ON e.application_id = a.id
       LEFT JOIN users u ON a.user_id = u.id
       LEFT JOIN sftp_configurations c ON e.sftp_config_id = c.id
       WHERE e.id = @0`,
      [exportId]
    );

    if (exports.length === 0) {
      return res.status(404).json({ error: 'export_not_found' });
    }

    return res.json(exports[0]);
  } catch (error: any) {
    console.error('[SFTP Exports] Get export failed:', error);
    return res.status(500).json({ error: 'get_failed', message: error.message });
  }
});

/**
 * Manually retry a failed export
 * POST /admin/sftp-exports/:id/retry
 */
router.post('/sftp-exports/:id/retry', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const exportId = String(req.params.id);
    const exportService = new ApplicationExportService();

    await exportService.retryExport(exportId);

    return res.json({ success: true, message: 'Export retry initiated' });
  } catch (error: any) {
    console.error('[SFTP Exports] Retry failed:', error);
    return res.status(500).json({ error: 'retry_failed', message: error.message });
  }
});

/**
 * Manually trigger SFTP export for an application
 * POST /admin/applications/:id/export-sftp
 */
router.post('/applications/:id/export-sftp', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const applicationId = String(req.params.id);
    
    // Check if application exists and is submitted
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(applicationId, 'id, status');

    if (!result) {
      return res.status(404).json({ error: 'application_not_found' });
    }

    // Queue the export
    const { queueSftpExport } = await import('../services/sftpExportProcessor');
    await queueSftpExport(applicationId);

    return res.json({ success: true, message: 'Export queued successfully' });
  } catch (error: any) {
    console.error('[SFTP Exports] Manual export failed:', error);
    return res.status(500).json({ error: 'export_failed', message: error.message });
  }
});

/**
 * List SFTP configurations
 * GET /admin/sftp-configurations
 */
router.get('/sftp-configurations', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const configs = await AppDataSource.query(
      `SELECT id, name, product_key, host, port, username, root_path, enabled, 
              use_password_auth, retry_interval_minutes, max_retry_attempts,
              failure_notification_email, created_at, updated_at
       FROM sftp_configurations
       ORDER BY created_at DESC`
    );

    // Don't return sensitive data (password, private_key)
    return res.json({ items: configs });
  } catch (error: any) {
    console.error('[SFTP Configs] List failed:', error);
    return res.status(500).json({ error: 'list_failed', message: error.message });
  }
});

/**
 * Create or update SFTP configuration
 * POST /admin/sftp-configurations
 */
const sftpConfigSchema = z.object({
  id: z.string().optional(),
  name: z.string().min(1).max(100),
  productKey: z.string().max(100).optional().nullable(),
  host: z.string().min(1).max(255),
  port: z.number().int().min(1).max(65535).default(22),
  username: z.string().min(1).max(100),
  password: z.string().max(255).optional(),
  privateKey: z.string().optional(),
  rootPath: z.string().max(500).default('/'),
  enabled: z.boolean().default(true),
  usePasswordAuth: z.boolean().default(true),
  retryIntervalMinutes: z.number().int().min(1).max(1440).default(10),
  maxRetryAttempts: z.number().int().min(1).max(100).default(6),
  failureNotificationEmail: z.string().email().optional().nullable(),
  ipWhitelist: z.array(z.string()).optional().nullable(),
});

router.post('/sftp-configurations', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const parsed = sftpConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_failed', details: parsed.error.format() });
    }

    const config = parsed.data;
    const sftpService = new SftpService();

    // Encrypt sensitive data if provided
    let encryptedPassword = config.password ? sftpService.encryptPassword(config.password) : null;
    let encryptedPrivateKey = config.privateKey ? sftpService.encryptPrivateKey(config.privateKey) : null;

    const ipWhitelistJson = config.ipWhitelist ? JSON.stringify(config.ipWhitelist) : null;

    if (config.id) {
      // Update existing configuration
      await AppDataSource.query(
        `UPDATE sftp_configurations
         SET name = @0, product_key = @1, host = @2, port = @3, username = @4,
             password = CASE WHEN @5 IS NOT NULL THEN @5 ELSE password END,
             private_key = CASE WHEN @6 IS NOT NULL THEN @6 ELSE private_key END,
             root_path = @7, enabled = @8, use_password_auth = @9,
             retry_interval_minutes = @10, max_retry_attempts = @11,
             failure_notification_email = @12, ip_whitelist = @13,
             updated_at = GETUTCDATE()
         WHERE id = @14`,
        [
          config.name, config.productKey, config.host, config.port, config.username,
          encryptedPassword, encryptedPrivateKey, config.rootPath, config.enabled ? 1 : 0,
          config.usePasswordAuth ? 1 : 0, config.retryIntervalMinutes, config.maxRetryAttempts,
          config.failureNotificationEmail, ipWhitelistJson, config.id
        ]
      );

      return res.json({ success: true, message: 'Configuration updated', id: config.id });
    } else {
      // Create new configuration
      const result = await AppDataSource.query(
        `INSERT INTO sftp_configurations
         (name, product_key, host, port, username, password, private_key, root_path,
          enabled, use_password_auth, retry_interval_minutes, max_retry_attempts,
          failure_notification_email, ip_whitelist)
         OUTPUT INSERTED.id
         VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13)`,
        [
          config.name, config.productKey, config.host, config.port, config.username,
          encryptedPassword, encryptedPrivateKey, config.rootPath, config.enabled ? 1 : 0,
          config.usePasswordAuth ? 1 : 0, config.retryIntervalMinutes, config.maxRetryAttempts,
          config.failureNotificationEmail, ipWhitelistJson
        ]
      );

      const newId = result[0].id;
      return res.json({ success: true, message: 'Configuration created', id: newId });
    }
  } catch (error: any) {
    console.error('[SFTP Configs] Save failed:', error);
    return res.status(500).json({ error: 'save_failed', message: error.message });
  }
});

/**
 * Test SFTP connection
 * POST /admin/sftp-configurations/:id/test
 */
router.post('/sftp-configurations/:id/test', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const configId = req.params.id;
    
    const configs = await AppDataSource.query(
      'SELECT * FROM sftp_configurations WHERE id = @0',
      [configId]
    );

    if (configs.length === 0) {
      return res.status(404).json({ error: 'config_not_found' });
    }

    const cfg = configs[0];
    
    // Test connection using the product key (which will load the config from DB internally)
    const sftpService = new SftpService();
    const config = await sftpService.getConfig(cfg.product_key || 'default');
    const result = await sftpService.testConnection(config);

    return res.json(result);
  } catch (error: any) {
    console.error('[SFTP Configs] Test failed:', error);
    return res.status(500).json({ error: 'test_failed', message: error.message });
  }
});

/**
 * Delete SFTP configuration
 * DELETE /admin/sftp-configurations/:id
 */
router.delete('/sftp-configurations/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const configId = req.params.id;
    
    await AppDataSource.query('DELETE FROM sftp_configurations WHERE id = @0', [configId]);

    return res.json({ success: true, message: 'Configuration deleted' });
  } catch (error: any) {
    console.error('[SFTP Configs] Delete failed:', error);
    return res.status(500).json({ error: 'delete_failed', message: error.message });
  }
});

export default router;

