import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { ApplicationExportService } from '../services/applicationExportService';
import { SftpService } from '../services/sftpService';
import { z } from 'zod';
import { sftpExports as QSftpExports } from '../queries';
import { audit } from '../services/audit';

const router = Router();

/**
 * List all SFTP exports with optional filters
 * GET /admin/sftp-exports
 */
router.get('/sftp-exports', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 25)));
    const offset = (page - 1) * size;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const productKey = typeof req.query.productKey === 'string' ? req.query.productKey : undefined;

    const listParams: { status?: string; productKey?: string; offset: number; limit: number } = { 
      offset: offset, 
      limit: size 
    };
    if (status) listParams.status = status;
    if (productKey) listParams.productKey = productKey;
    
    const countParams: { status?: string; productKey?: string } = {};
    if (status) countParams.status = status;
    if (productKey) countParams.productKey = productKey;
    
    const [items, totalRows] = await Promise.all([
      QSftpExports.listSftpExports(listParams),
      QSftpExports.countSftpExports(countParams)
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
router.get('/sftp-exports/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const exportId = String(req.params.id);
    
    const exports = await QSftpExports.getSftpExportById(exportId);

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
router.post('/sftp-exports/:id/retry', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const exportId = String(req.params.id);
    const exportService = new ApplicationExportService();

    await exportService.retryExport(exportId);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.export.retry',
      resourceType: 'sftp_export',
      resourceId: exportId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, exportId },
    });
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
router.post('/applications/:id/export-sftp', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const applicationId = String(req.params.id);
    
    // Check if application exists and is submitted
    const { getApplicationWithStatus } = await import('../queries/applications');
    const result = await getApplicationWithStatus(Number(applicationId));

    if (!result || result.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }

    // Queue the export
    const { queueSftpExport } = await import('../services/sftpExportProcessor');
    await queueSftpExport(applicationId);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.export.trigger',
      resourceType: 'application',
      resourceId: applicationId,
      applicationId: applicationId,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, applicationId },
    });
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
    const configs = await QSftpExports.listSftpConfigurations();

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
      await QSftpExports.updateSftpConfiguration({
        id: config.id,
        name: config.name,
        productKey: config.productKey || null,
        host: config.host,
        port: config.port,
        username: config.username,
        password: encryptedPassword,
        privateKey: encryptedPrivateKey,
        rootPath: config.rootPath,
        enabled: config.enabled ? 1 : 0,
        usePasswordAuth: config.usePasswordAuth ? 1 : 0,
        retryIntervalMinutes: config.retryIntervalMinutes,
        maxRetryAttempts: config.maxRetryAttempts,
        failureNotificationEmail: config.failureNotificationEmail || null,
        ipWhitelist: ipWhitelistJson
      });

      await audit({
        actorId: String(req.user!.id),
        action: 'sftp.config.upsert',
        resourceType: 'sftp_configuration',
        resourceId: String(config.id),
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, configId: config.id, operation: 'update' },
      });
      return res.json({ success: true, message: 'Configuration updated', id: config.id });
    } else {
      // Create new configuration
      const result = await QSftpExports.createSftpConfiguration({
        name: config.name,
        productKey: config.productKey || null,
        host: config.host,
        port: config.port,
        username: config.username,
        password: encryptedPassword,
        privateKey: encryptedPrivateKey,
        rootPath: config.rootPath,
        enabled: config.enabled ? 1 : 0,
        usePasswordAuth: config.usePasswordAuth ? 1 : 0,
        retryIntervalMinutes: config.retryIntervalMinutes,
        maxRetryAttempts: config.maxRetryAttempts,
        failureNotificationEmail: config.failureNotificationEmail || null,
        ipWhitelist: ipWhitelistJson
      });

      if (!result || result.length === 0 || !result[0]) {
        return res.status(500).json({ error: 'save_failed', message: 'Failed to create configuration' });
      }
      const newId = result[0].id;
      await audit({
        actorId: String(req.user!.id),
        action: 'sftp.config.upsert',
        resourceType: 'sftp_configuration',
        resourceId: String(newId),
        applicationId: null,
        ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
        meta: { requestId: req.id, configId: newId, operation: 'create' },
      });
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
    const configId = String(req.params.id);
    
    const configs = await QSftpExports.getSftpConfigurationById(configId);

    if (configs.length === 0) {
      return res.status(404).json({ error: 'config_not_found' });
    }

    if (!configs || configs.length === 0 || !configs[0]) {
      return res.status(404).json({ error: 'config_not_found' });
    }
    const cfg = configs[0];
    
    // Test connection using the product key (which will load the config from DB internally)
    const sftpService = new SftpService();
    const productKeyForConfig = cfg.product_key || 'default';
    // productKeyForConfig will always have a value due to || 'default', so this is safe
    const config = await sftpService.getConfig(productKeyForConfig);
    const result = await sftpService.testConnection(config);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.config.test',
      resourceType: 'sftp_configuration',
      resourceId: configId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, configId },
    });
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
    const configId = String(req.params.id);
    
    await QSftpExports.deleteSftpConfiguration(configId);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.config.delete',
      resourceType: 'sftp_configuration',
      resourceId: configId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, configId },
    });
    return res.json({ success: true, message: 'Configuration deleted' });
  } catch (error: any) {
    console.error('[SFTP Configs] Delete failed:', error);
    return res.status(500).json({ error: 'delete_failed', message: error.message });
  }
});

export default router;

