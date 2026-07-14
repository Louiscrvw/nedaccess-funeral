import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { requireAuth } from '../middleware/auth';
import { requireCapability } from '../middleware/adminCapability';
import { ADMIN_CAPABILITIES } from '../constants/adminCapabilities';
import { getApiKeyLogs, getApiKeyStats } from '../services/apiKeyLogger';
import { apiKeys as QApiKeys } from '../queries';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

const router = Router();

router.use(requireCapability(ADMIN_CAPABILITIES.SYSTEM_SETTINGS));

// Allowed API key scopes (security: prevent XSS/injection via scopes)
const ALLOWED_SCOPES = [
  'applications:read',
  'applications:write',
  'applications:approve',
  'applications:edit',
  'documents:read',
  'documents:write',
  'users:read',
  'users:write',
];

// Generate a secure random API key
function generateApiKey(): { key: string; hash: string; prefix: string } {
  const key = `sk_${crypto.randomBytes(32).toString('hex')}`;
  const hash = crypto.createHash('sha256').update(key).digest('hex');
  const prefix = key.substring(0, 12); // sk_abcdefgh
  return { key, hash, prefix };
}

// POST /admin/api-keys - Create a new API key
router.post('/api-keys', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.create' },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const bodySchema = z.object({
      name: z.string().min(3).max(100).regex(/^[a-zA-Z0-9\s_-]+$/, 'Name can only contain letters, numbers, spaces, dashes, and underscores'),
      scopes: z.array(z.enum(ALLOWED_SCOPES as [string, ...string[]])).min(1),
      expiresInDays: z.number().int().min(1).max(365).optional()
    });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ 
        error: 'validation_failed',
        details: parsed.error.format(),
        allowed_scopes: ALLOWED_SCOPES
      });
    }

    const { name, scopes, expiresInDays } = parsed.data;

    // Generate API key
    const { key, hash, prefix } = generateApiKey();

    // Calculate expiration date if provided
    let expiresAt = null;
    if (expiresInDays) {
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + expiresInDays);
    }

    // Insert into database
    const result = await QApiKeys.createApiKey({
      name,
      keyHash: hash,
      keyPrefix: prefix,
      scopes: JSON.stringify(scopes),
      expiresAt,
      createdBy: user.id
    });

    if (!result || result.length === 0 || !result[0]) {
      return res.status(500).json({ error: 'api_key_creation_failed' });
    }

    await audit({
      actorId: String(user.id),
      action: 'api_key.create',
      resourceType: 'api_key',
      resourceId: String(result[0].id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, name, scopes, keyPrefix: prefix },
    });
    return res.status(201).json({
      id: result[0].id,
      name,
      key, // ⚠️ ONLY returned once during creation
      keyPrefix: prefix,
      scopes,
      expiresAt,
      createdAt: new Date().toISOString(),
      warning: 'Save this key now. You will not be able to see it again!'
    });
  } catch (err) {
    logger.error('Create API key failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'create_api_key_failed' });
  }
});

// GET /admin/api-keys - List all API keys
router.get('/api-keys', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.list' },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const keys = await QApiKeys.listApiKeys();

    // Parse scopes and add status
    const keysWithStatus = keys.map((k: any) => {
      const now = new Date();
      const isExpired = k.expires_at && new Date(k.expires_at) < now;
      const isRevoked = !!k.revoked_at;
      const isActive = k.is_active && !isExpired && !isRevoked;

      return {
        id: k.id,
        name: k.name,
        keyPrefix: k.key_prefix,
        scopes: JSON.parse(k.scopes),
        isActive: isActive,
        isExpired,
        isRevoked,
        lastUsedAt: k.last_used_at,
        expiresAt: k.expires_at,
        createdBy: k.created_by,
        createdAt: k.created_at,
        revokedAt: k.revoked_at,
        revokedBy: k.revoked_by,
        revokedReason: k.revoked_reason
      };
    });

    return res.json({ keys: keysWithStatus });
  } catch (err) {
    logger.error('List API keys failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'list_api_keys_failed' });
  }
});

// GET /admin/api-keys/:id - Get API key details
router.get('/api-keys/:id', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.view', apiKeyId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    const keyRows = await QApiKeys.getApiKeyById(id);
    const key = keyRows[0];

    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    const now = new Date();
    const isExpired = key.expires_at && new Date(key.expires_at) < now;
    const isRevoked = !!key.revoked_at;
    const isActive = key.is_active && !isExpired && !isRevoked;

    return res.json({
      id: key.id,
      name: key.name,
      keyPrefix: key.key_prefix,
      scopes: JSON.parse(key.scopes),
      isActive,
      isExpired,
      isRevoked,
      lastUsedAt: key.last_used_at,
      expiresAt: key.expires_at,
      createdBy: key.created_by,
      createdAt: key.created_at,
      revokedAt: key.revoked_at,
      revokedBy: key.revoked_by,
      revokedReason: key.revoked_reason
    });
  } catch (err) {
    logger.error('Get API key failed', { err, userId: req.user?.id, apiKeyId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'get_api_key_failed' });
  }
});

// PATCH /admin/api-keys/:id/scopes - Update scopes on an existing API key
router.patch('/api-keys/:id/scopes', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.update_scopes', apiKeyId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    const bodySchema = z.object({
      scopes: z.array(z.enum(ALLOWED_SCOPES as [string, ...string[]])).min(1)
    });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        error: 'validation_failed',
        details: parsed.error.format(),
        allowed_scopes: ALLOWED_SCOPES
      });
    }

    const { scopes } = parsed.data;

    // Check if key exists and is not revoked
    const keyRows = await QApiKeys.getApiKeyForScopeUpdate(id);
    const key = keyRows[0];

    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    if (key.revoked_at) {
      return res.status(400).json({ error: 'cannot_update_revoked_key' });
    }

    const previousScopes = JSON.parse(key.scopes);

    await QApiKeys.updateApiKeyScopes({ id, scopes: JSON.stringify(scopes) });

    await audit({
      actorId: String(user.id),
      action: 'api_key.update_scopes',
      resourceType: 'api_key',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, apiKeyName: key.name, previousScopes, newScopes: scopes },
    });
    return res.json({
      ok: true,
      message: `Scopes updated for API key "${key.name}"`,
      scopes
    });
  } catch (err) {
    logger.error('Update API key scopes failed', { err, userId: req.user?.id, apiKeyId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'update_api_key_scopes_failed' });
  }
});

// PATCH /admin/api-keys/:id/revoke - Revoke an API key
router.patch('/api-keys/:id/revoke', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.revoke', apiKeyId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    const bodySchema = z.object({
      reason: z.string().optional()
    });

    const parsed = bodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
    }

    const { reason } = parsed.data;

    // Check if key exists
    const keyRows = await QApiKeys.getApiKeyForRevocation(id);
    const key = keyRows[0];

    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    if (key.revoked_at) {
      return res.status(400).json({ error: 'api_key_already_revoked' });
    }

    // Revoke the key
    await QApiKeys.revokeApiKey({
      id,
      revokedBy: user.id,
      reason: reason || null
    });

    await audit({
      actorId: String(user.id),
      action: 'api_key.revoke',
      resourceType: 'api_key',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, apiKeyName: key.name, reason },
    });
    return res.json({
      ok: true,
      message: `API key "${key.name}" has been revoked`,
      revokedBy: user.id,
      revokedAt: new Date().toISOString()
    });
  } catch (err) {
    logger.error('Revoke API key failed', { err, userId: req.user?.id, apiKeyId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'revoke_api_key_failed' });
  }
});

// PATCH /admin/api-keys/:id/activate - Reactivate an API key
router.patch('/api-keys/:id/activate', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.activate', apiKeyId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    // Check if key exists and is not revoked
    const keyRows = await QApiKeys.getApiKeyForActivation(id);
    const key = keyRows[0];

    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    if (key.revoked_at) {
      return res.status(400).json({ 
        error: 'cannot_activate_revoked_key',
        message: 'Revoked keys cannot be reactivated. Create a new key instead.'
      });
    }

    if (key.is_active) {
      return res.status(400).json({ error: 'api_key_already_active' });
    }

    // Activate the key
    await QApiKeys.activateApiKey(id);

    await audit({
      actorId: String(user.id),
      action: 'api_key.activate',
      resourceType: 'api_key',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, apiKeyName: key.name },
    });
    return res.json({
      ok: true,
      message: `API key "${key.name}" has been activated`
    });
  } catch (err) {
    logger.error('Activate API key failed', { err, userId: req.user?.id, apiKeyId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'activate_api_key_failed' });
  }
});

// PATCH /admin/api-keys/:id/deactivate - Deactivate an API key
router.patch('/api-keys/:id/deactivate', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.deactivate', apiKeyId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    // Check if key exists
    const keyRows = await QApiKeys.getApiKeyForDeactivation(id);
    const key = keyRows[0];

    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    if (!key.is_active) {
      return res.status(400).json({ error: 'api_key_already_inactive' });
    }

    // Deactivate the key
    await QApiKeys.deactivateApiKey(id);

    await audit({
      actorId: String(user.id),
      action: 'api_key.deactivate',
      resourceType: 'api_key',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id, apiKeyName: key.name },
    });
    return res.json({
      ok: true,
      message: `API key "${key.name}" has been deactivated`
    });
  } catch (err) {
    logger.error('Deactivate API key failed', { err, userId: req.user?.id, apiKeyId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'deactivate_api_key_failed' });
  }
});

// GET /admin/api-keys/:id/logs - Get API key request logs
router.get('/api-keys/:id/logs', requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.logs', apiKeyId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const idStr = req.params.id;
    if (!idStr) return res.status(400).json({ error: 'missing_api_key_id' });
    
    const id = parseInt(idStr);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'invalid_api_key_id' });
    }

    // Validate API key exists
    const keyRows = await QApiKeys.getApiKeyBasicById(id);
    const key = keyRows[0];
    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    // Parse query parameters
    const startDate = req.query.start_date ? new Date(req.query.start_date as string) : undefined;
    const endDate = req.query.end_date ? new Date(req.query.end_date as string) : undefined;
    const statusCode = req.query.status_code ? parseInt(req.query.status_code as string) : undefined;
    const isError = req.query.is_error ? req.query.is_error === 'true' : undefined;
    const endpoint = req.query.endpoint as string | undefined;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const offset = (page - 1) * limit;

    // Build filter object, only including defined values
    const filters: Parameters<typeof getApiKeyLogs>[0] = {
      apiKeyId: id,
      limit,
      offset
    };
    
    if (startDate) filters.startDate = startDate;
    if (endDate) filters.endDate = endDate;
    if (statusCode) filters.statusCode = statusCode;
    if (isError !== undefined) filters.isError = isError;
    if (endpoint) filters.endpoint = endpoint;

    // Get logs
    const { logs, total } = await getApiKeyLogs(filters);

    return res.json({
      apiKey: {
        id: key.id,
        name: key.name
      },
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasMore: offset + limit < total
      }
    });
  } catch (err) {
    logger.error('Get API key logs failed', { err, userId: req.user?.id, apiKeyId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'get_api_key_logs_failed' });
  }
});

// GET /admin/api-keys/:id/stats - Get API key usage statistics
router.get('/api-keys/:id/stats', requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    if (!user.permissions?.includes('users.manage')) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        userId: String(user.id),
        ip: (req.headers['x-forwarded-for'] as string) || req.ip,
        path: req.path,
        reason: 'insufficient_permissions',
        metadata: { required: 'users.manage', action: 'api_key.stats', apiKeyId: req.params.id },
      });
      return res.status(403).json({ error: 'insufficient_permissions' });
    }

    const idStr = req.params.id;
    if (!idStr) return res.status(400).json({ error: 'missing_api_key_id' });
    
    const id = parseInt(idStr);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'invalid_api_key_id' });
    }

    // Validate API key exists
    const keyRows = await QApiKeys.getApiKeyBasicById(id);
    const key = keyRows[0];
    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    const days = Math.min(365, Math.max(1, parseInt(req.query.days as string) || 30));

    // Get stats
    const stats = await getApiKeyStats(id, days);

    return res.json({
      apiKey: {
        id: key.id,
        name: key.name
      },
      stats
    });
  } catch (err) {
    logger.error('Get API key stats failed', { err, userId: req.user?.id, apiKeyId: req.params.id, path: req.path });
    return res.status(500).json({ error: 'get_api_key_stats_failed' });
  }
});

export default router;
