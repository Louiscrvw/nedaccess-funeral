import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { systemSettings as QSystemSettings } from '../queries';
import { audit } from '../services/audit';
import { funeralInsuranceService } from '../services/funeralInsuranceService';

const router = Router();

/**
 * GET /admin/system-settings - List all system settings
 * Query params: ?category=feature_flags (optional)
 */
router.get('/system-settings', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const category = req.query.category as string | undefined;
    const settings = await QSystemSettings.listSystemSettings(category);
    
    const formatted = settings.map((s) => ({
      key: s.setting_key,
      value: parseSettingValue(s.setting_value, s.value_type),
      valueType: s.value_type,
      description: s.description,
      isSensitive: Boolean(s.is_sensitive),
      category: s.category,
      updatedBy: s.updated_by,
      updatedAt: s.updated_at,
    }));
    
    res.json({ settings: formatted });
  } catch (error) {
    console.error('Error fetching system settings:', error);
    res.status(500).json({ error: 'Failed to fetch system settings' });
  }
});

/**
 * GET /admin/system-settings/:key - Get specific system setting
 */
router.get('/system-settings/:key', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const settingKey = req.params.key;
    if (!settingKey) {
      return res.status(400).json({ error: 'Setting key required' });
    }

    const setting = await QSystemSettings.getSystemSetting(settingKey);
    if (!setting) {
      return res.status(404).json({ error: 'Setting not found' });
    }
    
    res.json({
      key: setting.setting_key,
      value: parseSettingValue(setting.setting_value, setting.value_type),
      valueType: setting.value_type,
      description: setting.description,
      isSensitive: Boolean(setting.is_sensitive),
      category: setting.category,
      updatedBy: setting.updated_by,
      updatedAt: setting.updated_at,
    });
  } catch (error) {
    console.error('Error fetching system setting:', error);
    res.status(500).json({ error: 'Failed to fetch system setting' });
  }
});

/**
 * PUT /admin/system-settings/:key - Update system setting value
 */
router.put('/system-settings/:key', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const settingKey = req.params.key;
    const { value } = req.body;
    
    if (!settingKey) {
      return res.status(400).json({ error: 'Setting key required' });
    }
    
    if (value === undefined || value === null) {
      return res.status(400).json({ error: 'Value required' });
    }

    // Check if setting exists
    const existing = await QSystemSettings.getSystemSetting(settingKey);
    if (!existing) {
      return res.status(404).json({ error: 'Setting not found' });
    }

    // Convert value to string based on type
    let settingValue: string;
    if (existing.value_type === 'boolean') {
      settingValue = value === true || value === 'true' ? 'true' : 'false';
    } else if (existing.value_type === 'number') {
      settingValue = String(value);
    } else if (existing.value_type === 'json') {
      settingValue = typeof value === 'string' ? value : JSON.stringify(value);
    } else {
      settingValue = String(value);
    }

    const updatedBy = req.user?.email || String(req.user?.id);
    await QSystemSettings.updateSystemSetting(settingKey, settingValue, updatedBy);

    if (settingKey === 'nedbank_api_environment') {
      const newEnv = settingValue === 'PRODUCTION' ? 'PRODUCTION' : 'QA';
      funeralInsuranceService.loadConfig(newEnv).catch((err) => {
        console.warn(`⚠️  FuneralInsuranceService hot-reload failed for ${newEnv}:`, err.message);
      });
    }

    await audit({
      actorId: String(req.user!.id),
      action: 'system_settings.update',
      resourceType: 'system_setting',
      resourceId: settingKey,
      meta: { key: settingKey, value: settingValue, category: existing.category },
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
    });

    res.json({ 
      message: 'Setting updated successfully',
      key: settingKey,
      value: parseSettingValue(settingValue, existing.value_type)
    });
  } catch (error) {
    console.error('Error updating system setting:', error);
    res.status(500).json({ error: 'Failed to update system setting' });
  }
});

/**
 * DELETE /admin/system-settings/:key - Delete system setting
 */
router.delete('/system-settings/:key', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const settingKey = req.params.key;
    if (!settingKey) {
      return res.status(400).json({ error: 'Setting key required' });
    }

    await QSystemSettings.deleteSystemSetting(settingKey);

    await audit({
      actorId: String(req.user!.id),
      action: 'system_settings.delete',
      resourceType: 'system_setting',
      resourceId: settingKey,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
    });

    res.json({ message: 'Setting deleted successfully' });
  } catch (error) {
    console.error('Error deleting system setting:', error);
    res.status(500).json({ error: 'Failed to delete system setting' });
  }
});

/**
 * Helper to parse setting value based on type
 */
function parseSettingValue(value: string | null, valueType: string): any {
  if (!value) return null;
  
  if (valueType === 'boolean') {
    return value.toLowerCase() === 'true';
  } else if (valueType === 'number') {
    return parseFloat(value);
  } else if (valueType === 'json') {
    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
  return value;
}

export default router;
