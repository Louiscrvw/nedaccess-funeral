import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import { ApplicationExportService } from '../services/applicationExportService';
import { SftpService } from '../services/sftpService';
import { z } from 'zod';
import { sftpExports as QSftpExports, sftpExportSchedules as QSchedules } from '../queries';
import { audit } from '../services/audit';
import { computeNextRun, previewNextRuns, validateCron } from '../utils/cron';

const router = Router();

router.use(requireCapability(ADMIN_CAPABILITIES.SYSTEM_SETTINGS));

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
 * Paginated batch run history across all schedules (or filtered to one).
 * Must be declared BEFORE /sftp-exports/:id to avoid param collision.
 * GET /admin/sftp-exports/batch-runs
 */
router.get('/sftp-exports/batch-runs', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const page = Math.max(1, Number(req.query.page || 1));
    const size = Math.min(100, Math.max(1, Number(req.query.size || 20)));
    const scheduleId = req.query.scheduleId ? String(req.query.scheduleId) : undefined;
    const status = req.query.status ? String(req.query.status) : undefined;

    const batchRunsParams: { scheduleId?: string; status?: string; page: number; size: number } = { page, size };
    if (scheduleId) batchRunsParams.scheduleId = scheduleId;
    if (status) batchRunsParams.status = status;

    const { items, total } = await QSchedules.listBatchExportRuns(batchRunsParams);

    const serialized = items.map((r: any) => ({
      id: String(r.id),
      scheduleId: String(r.schedule_id),
      scheduleName: r.schedule_name,
      status: r.status,
      rowCount: r.row_count != null ? Number(r.row_count) : null,
      csvFilename: r.csv_filename ?? null,
      remoteCsvPath: r.remote_csv_path ?? null,
      errorMessage: r.error_message ?? null,
      createdAt: r.created_at,
      exportedAt: r.exported_at ?? null,
      lastAttemptAt: r.last_attempt_at ?? null,
      attemptCount: Number(r.attempt_count ?? 0),
    }));

    return res.json({
      items: serialized,
      total,
      page,
      size,
      hasNext: page * size < total,
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch batch run logs', message: err?.message });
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
  successNotificationEmail: z.string().email().optional().nullable(),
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

    // Encrypt sensitive data if provided. sealSecret throws when SECRETS_ENC_KEY
    // is missing — surface that to admins as 503 rather than 500 so they know
    // it is an infra/env problem, not bad input.
    let encryptedPassword: string | null;
    let encryptedPrivateKey: string | null;
    try {
      encryptedPassword = config.password ? sftpService.encryptPassword(config.password) : null;
      encryptedPrivateKey = config.privateKey ? sftpService.encryptPrivateKey(config.privateKey) : null;
    } catch (err: any) {
      if (String(err?.message || '').includes('SECRETS_ENC_KEY')) {
        return res.status(503).json({
          error: 'sftp_encryption_not_configured',
          message: 'Server is missing SECRETS_ENC_KEY; cannot store SFTP credentials securely.',
        });
      }
      throw err;
    }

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
        successNotificationEmail: config.successNotificationEmail || null,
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
        successNotificationEmail: config.successNotificationEmail || null,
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
 * Test SFTP upload (write/verify/delete a probe file)
 * POST /admin/sftp-configurations/:id/test-upload
 */
router.post('/sftp-configurations/:id/test-upload', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const configId = String(req.params.id);

    const configs = await QSftpExports.getSftpConfigurationById(configId);

    if (!configs || configs.length === 0 || !configs[0]) {
      return res.status(404).json({ error: 'config_not_found' });
    }
    const cfg = configs[0];

    const sftpService = new SftpService();
    const productKeyForConfig = cfg.product_key || 'default';
    const config = await sftpService.getConfig(productKeyForConfig);
    const result = await sftpService.testUpload(config);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.config.test_upload',
      resourceType: 'sftp_configuration',
      resourceId: configId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {
        requestId: req.id,
        configId,
        success: result.success,
        steps: result.steps.map((s) => ({ step: s.step, ok: s.ok, ms: s.ms })),
      },
    });
    return res.json(result);
  } catch (error: any) {
    console.error('[SFTP Configs] Upload test failed:', error);
    return res.status(500).json({ error: 'test_upload_failed', message: error.message });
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

// ============================================================================
// Scheduled SFTP exports
// ============================================================================

const scheduleBodySchema = z.object({
  sftpConfigId: z.union([z.string(), z.number()]),
  productKey: z.string().min(1).max(100),
  name: z.string().min(1).max(100),
  scheduleCron: z.string().min(1).max(100),
  timezone: z.string().min(1).max(64).default('Africa/Windhoek'),
  statusFilter: z.array(z.string().min(1)).optional().nullable(),
  lookbackMode: z.enum(['INCREMENTAL', 'SNAPSHOT', 'WINDOW']).default('INCREMENTAL'),
  lookbackHours: z.number().int().min(1).max(24 * 30).optional().nullable(),
  enabled: z.boolean().default(true),
  exportFormat: z.enum(['STANDARD', 'NEDBANK_TCS']).default('STANDARD'),
  fileExtension: z.enum(['csv', 'txt']).default('csv'),
  fileNamePrefix: z.string().max(100).nullable().optional().default(null),
  staticFilename: z.boolean().default(false),
});

function serializeSchedule(row: any) {
  return {
    id: String(row.id),
    sftpConfigId: String(row.sftp_config_id),
    sftpConfigName: row.sftp_config_name ?? null,
    productKey: row.product_key,
    name: row.name,
    scheduleCron: row.schedule_cron,
    timezone: row.timezone,
    statusFilter: row.status_filter
      ? String(row.status_filter).split(',').map((s: string) => s.trim()).filter(Boolean)
      : [],
    lookbackMode: row.lookback_mode,
    lookbackHours: row.lookback_hours,
    enabled: !!row.enabled,
    exportFormat: (row.export_format as string) || 'STANDARD',
    fileExtension: (row.file_extension as string) || 'csv',
    fileNamePrefix: (row.file_name_prefix as string | null) ?? null,
    staticFilename: !!row.static_filename,
    lastRunAt: row.last_run_at,
    nextRunAt: row.next_run_at,
    lastExportedSubmittedAt: row.last_exported_submitted_at,
    lastRunStatus: row.last_run_status,
    lastRunExportId: row.last_run_export_id ? String(row.last_run_export_id) : null,
    lastRunRowCount: row.last_run_row_count,
    lastRunError: row.last_run_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * List schedules
 * GET /admin/sftp-schedules?enabled=true&productKey=funeral_cover
 */
router.get('/sftp-schedules', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const filters: { enabled?: boolean; productKey?: string } = {};
    if (typeof req.query.enabled === 'string') {
      filters.enabled = req.query.enabled === 'true';
    }
    if (typeof req.query.productKey === 'string' && req.query.productKey) {
      filters.productKey = req.query.productKey;
    }
    const rows = await QSchedules.listSchedules(filters);
    return res.json({ items: rows.map(serializeSchedule) });
  } catch (error: any) {
    console.error('[SFTP Schedules] List failed:', error);
    return res.status(500).json({ error: 'list_failed', message: error.message });
  }
});

/**
 * Get one schedule (with run history)
 * GET /admin/sftp-schedules/:id
 */
router.get('/sftp-schedules/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = String(req.params.id);
    const rows = await QSchedules.getScheduleById(id);
    if (!rows || rows.length === 0 || !rows[0]) {
      return res.status(404).json({ error: 'schedule_not_found' });
    }
    const recentRuns = await QSchedules.getRecentRunsForSchedule(id, 5);
    return res.json({ schedule: serializeSchedule(rows[0]), recentRuns });
  } catch (error: any) {
    console.error('[SFTP Schedules] Get failed:', error);
    return res.status(500).json({ error: 'get_failed', message: error.message });
  }
});

/**
 * Create schedule
 * POST /admin/sftp-schedules
 */
router.post('/sftp-schedules', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const parsed = scheduleBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_failed', details: parsed.error.format() });
    }
    const body = parsed.data;
    const cronError = validateCron(body.scheduleCron, body.timezone);
    if (cronError) {
      return res.status(400).json({ error: 'invalid_cron', message: cronError });
    }
    if (body.lookbackMode === 'WINDOW' && (!body.lookbackHours || body.lookbackHours <= 0)) {
      return res.status(400).json({ error: 'invalid_lookback', message: 'lookbackHours is required when lookbackMode=WINDOW' });
    }

    const nextRunAt = body.enabled ? computeNextRun(body.scheduleCron, body.timezone) : null;

    const result = await QSchedules.createSchedule({
      sftpConfigId: String(body.sftpConfigId),
      productKey: body.productKey,
      name: body.name,
      scheduleCron: body.scheduleCron,
      timezone: body.timezone,
      statusFilter: body.statusFilter && body.statusFilter.length > 0
        ? body.statusFilter.join(',')
        : null,
      lookbackMode: body.lookbackMode,
      lookbackHours: body.lookbackHours ?? null,
      enabled: body.enabled,
      exportFormat: body.exportFormat,
      fileExtension: body.fileExtension,
      fileNamePrefix: body.fileNamePrefix ?? null,
      staticFilename: body.staticFilename,
      nextRunAt,
    });
    if (!result || !result[0]) {
      return res.status(500).json({ error: 'create_failed' });
    }
    const newId = String(result[0].id);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.schedule.create',
      resourceType: 'sftp_export_schedule',
      resourceId: newId,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, name: body.name, productKey: body.productKey, cron: body.scheduleCron },
    });
    return res.json({ success: true, id: newId });
  } catch (error: any) {
    console.error('[SFTP Schedules] Create failed:', error);
    return res.status(500).json({ error: 'create_failed', message: error.message });
  }
});

/**
 * Update schedule
 * PUT /admin/sftp-schedules/:id
 */
router.put('/sftp-schedules/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = String(req.params.id);
    const existingRows = await QSchedules.getScheduleById(id);
    if (!existingRows || existingRows.length === 0 || !existingRows[0]) {
      return res.status(404).json({ error: 'schedule_not_found' });
    }
    const existing = existingRows[0];

    const parsed = scheduleBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_failed', details: parsed.error.format() });
    }
    const body = parsed.data;
    const cronError = validateCron(body.scheduleCron, body.timezone);
    if (cronError) {
      return res.status(400).json({ error: 'invalid_cron', message: cronError });
    }
    if (body.lookbackMode === 'WINDOW' && (!body.lookbackHours || body.lookbackHours <= 0)) {
      return res.status(400).json({ error: 'invalid_lookback', message: 'lookbackHours is required when lookbackMode=WINDOW' });
    }

    // Recompute next_run_at when cron / timezone / enabled change. If
    // disabling, clear it so the worker stops picking it up.
    let nextRunAt: Date | null = existing.next_run_at;
    const cronChanged =
      body.scheduleCron !== existing.schedule_cron ||
      body.timezone !== existing.timezone ||
      body.enabled !== !!existing.enabled;
    if (cronChanged) {
      nextRunAt = body.enabled ? computeNextRun(body.scheduleCron, body.timezone) : null;
    }

    await QSchedules.updateSchedule({
      id,
      sftpConfigId: String(body.sftpConfigId),
      productKey: body.productKey,
      name: body.name,
      scheduleCron: body.scheduleCron,
      timezone: body.timezone,
      statusFilter: body.statusFilter && body.statusFilter.length > 0
        ? body.statusFilter.join(',')
        : null,
      lookbackMode: body.lookbackMode,
      lookbackHours: body.lookbackHours ?? null,
      enabled: body.enabled,
      exportFormat: body.exportFormat,
      fileExtension: body.fileExtension,
      fileNamePrefix: body.fileNamePrefix ?? null,
      staticFilename: body.staticFilename,
      nextRunAt,
    });

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.schedule.update',
      resourceType: 'sftp_export_schedule',
      resourceId: id,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, name: body.name, cronChanged },
    });
    return res.json({ success: true, id });
  } catch (error: any) {
    console.error('[SFTP Schedules] Update failed:', error);
    return res.status(500).json({ error: 'update_failed', message: error.message });
  }
});

/**
 * Delete schedule
 * DELETE /admin/sftp-schedules/:id
 */
router.delete('/sftp-schedules/:id', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = String(req.params.id);
    await QSchedules.deleteSchedule(id);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.schedule.delete',
      resourceType: 'sftp_export_schedule',
      resourceId: id,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({ success: true });
  } catch (error: any) {
    console.error('[SFTP Schedules] Delete failed:', error);
    return res.status(500).json({ error: 'delete_failed', message: error.message });
  }
});

/**
 * Run a schedule on the next worker tick (sets next_run_at = NOW). We
 * intentionally don't bypass the worker so the concurrency story stays
 * uniform across timed and on-demand runs.
 * POST /admin/sftp-schedules/:id/run-now
 */
router.post('/sftp-schedules/:id/run-now', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const id = String(req.params.id);
    const rows = await QSchedules.getScheduleById(id);
    if (!rows || rows.length === 0 || !rows[0]) {
      return res.status(404).json({ error: 'schedule_not_found' });
    }
    if (!rows[0].enabled) {
      return res.status(400).json({ error: 'schedule_disabled', message: 'Enable the schedule first.' });
    }
    await QSchedules.bumpNextRunToNow(id);

    await audit({
      actorId: String(req.user!.id),
      action: 'sftp.schedule.run_now',
      resourceType: 'sftp_export_schedule',
      resourceId: id,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({ success: true, message: 'Schedule queued for the next worker tick' });
  } catch (error: any) {
    console.error('[SFTP Schedules] Run-now failed:', error);
    return res.status(500).json({ error: 'run_now_failed', message: error.message });
  }
});

/**
 * Preview the next 5 fire times for a cron expression.
 * POST /admin/sftp-schedules/preview-cron
 * Body: { cron: string, timezone: string }
 */
const previewSchema = z.object({
  cron: z.string().min(1).max(100),
  timezone: z.string().min(1).max(64).default('Africa/Windhoek'),
});

router.post('/sftp-schedules/preview-cron', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const parsed = previewSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_failed', details: parsed.error.format() });
    }
    const cronError = validateCron(parsed.data.cron, parsed.data.timezone);
    if (cronError) {
      return res.status(400).json({ error: 'invalid_cron', message: cronError });
    }
    const next = previewNextRuns(parsed.data.cron, parsed.data.timezone, 5);
    return res.json({ next: next.map((d) => d.toISOString()) });
  } catch (error: any) {
    console.error('[SFTP Schedules] Preview cron failed:', error);
    return res.status(500).json({ error: 'preview_failed', message: error.message });
  }
});

export default router;

