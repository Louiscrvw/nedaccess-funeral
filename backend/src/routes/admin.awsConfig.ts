import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import { getAllAwsConfig, setAwsConfig, refreshAwsConfigCache } from '../services/awsConfig';
import { refreshAwsClients } from '../config/aws';
import { audit } from '../services/audit';
import { z } from 'zod';

const router = Router();

router.use(requireCapability(ADMIN_CAPABILITIES.SYSTEM_SETTINGS));

// GET /admin/aws-config - List all AWS configuration
router.get('/aws-config', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { category } = req.query;
    const configs = await getAllAwsConfig(category as string | undefined);
    
    // Mask sensitive values in response
    const maskedConfigs = configs.map(config => ({
      ...config,
      value: config.isSensitive && config.value ? '********' : config.value
    }));
    
    res.json({ configs: maskedConfigs });
  } catch (err: any) {
    console.error('[Admin] Get AWS config failed:', err);
    res.status(500).json({ error: 'get_config_failed', message: err.message });
  }
});

// GET /admin/aws-config/:key - Get specific config value
router.get('/aws-config/:key', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const { key } = req.params;
    const configs = await getAllAwsConfig();
    const config = configs.find(c => c.key === key);
    
    if (!config) {
      return res.status(404).json({ error: 'config_not_found' });
    }
    
    // Mask sensitive value
    const response = {
      ...config,
      value: config.isSensitive && config.value ? '********' : config.value
    };
    
    res.json(response);
  } catch (err: any) {
    console.error('[Admin] Get AWS config key failed:', err);
    res.status(500).json({ error: 'get_config_failed', message: err.message });
  }
});

// PUT /admin/aws-config/:key - Update config value
router.put('/aws-config/:key', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const key = String(req.params.key || '');
    if (!key) {
      return res.status(400).json({ error: 'invalid_request', message: 'Config key is required' });
    }
    
    const schema = z.object({
      value: z.union([z.string(), z.number(), z.boolean(), z.null()])
    });
    
    const body = schema.safeParse(req.body);
    if (!body.success) {
      return res.status(400).json({ error: 'invalid_request', details: body.error });
    }
    
    const { value } = body.data;
    
    await setAwsConfig(key, value, req.user!.id);
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'aws_config.update',
      resourceType: 'aws_config',
      resourceId: key,
      meta: { key, valueUpdated: true }, // Don't log actual value for security
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null
    });
    
    res.json({ ok: true, message: `Config ${key} updated successfully` });
  } catch (err: any) {
    console.error('[Admin] Update AWS config failed:', err);
    res.status(500).json({ error: 'update_config_failed', message: err.message });
  }
});

// POST /admin/aws-config/refresh - Refresh cache and AWS clients
router.post('/aws-config/refresh', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    await refreshAwsConfigCache();
    await refreshAwsClients();
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'aws_config.refresh',
      resourceType: 'aws_config',
      resourceId: 'cache',
      meta: { action: 'refresh_cache_and_clients' },
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null
    });
    
    res.json({ 
      ok: true, 
      message: 'AWS configuration cache and clients refreshed successfully' 
    });
  } catch (err: any) {
    console.error('[Admin] Refresh AWS config failed:', err);
    res.status(500).json({ error: 'refresh_failed', message: err.message });
  }
});

// DELETE /admin/aws-config/:key - Delete config entry
router.delete('/aws-config/:key', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const key = String(req.params.key || '');
    if (!key) {
      return res.status(400).json({ error: 'invalid_request', message: 'Config key is required' });
    }
    
    const QAwsConfig = (await import('../queries')).awsConfig;
    await QAwsConfig.deleteAwsConfig(key);
    
    // Clear cache
    await refreshAwsConfigCache();
    
    // Audit log
    await audit({
      actorId: req.user!.id,
      action: 'aws_config.delete',
      resourceType: 'aws_config',
      resourceId: key,
      meta: { key },
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null
    });
    
    res.json({ ok: true, message: `Config ${key} deleted successfully` });
  } catch (err: any) {
    console.error('[Admin] Delete AWS config failed:', err);
    res.status(500).json({ error: 'delete_config_failed', message: err.message });
  }
});

export default router;

