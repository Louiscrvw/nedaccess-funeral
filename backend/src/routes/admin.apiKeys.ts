import { Router } from 'express';
import { z } from 'zod';
import crypto from 'node:crypto';
import { requireAuth } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { getApiKeyLogs, getApiKeyStats } from '../services/apiKeyLogger';

const router = Router();

// Allowed API key scopes (security: prevent XSS/injection via scopes)
const ALLOWED_SCOPES = [
  'applications:read',
  'applications:write',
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
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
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

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Insert into database
    const [result] = await AppDataSource.query(
      `INSERT INTO api_keys (name, key_hash, key_prefix, scopes, is_active, expires_at, created_by)
       OUTPUT INSERTED.id
       VALUES (@0, @1, @2, @3, 1, @4, @5)`,
      [name, hash, prefix, JSON.stringify(scopes), expiresAt, user.id]
    );

    return res.status(201).json({
      id: result.id,
      name,
      key, // ⚠️ ONLY returned once during creation
      keyPrefix: prefix,
      scopes,
      expiresAt,
      createdAt: new Date().toISOString(),
      warning: 'Save this key now. You will not be able to see it again!'
    });
  } catch (err) {
    console.error('[ADMIN] Create API key failed:', err);
    return res.status(500).json({ error: 'create_api_key_failed' });
  }
});

// GET /admin/api-keys - List all API keys
router.get('/api-keys', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const keys = await AppDataSource.query(`
      SELECT 
        id,
        name,
        key_prefix,
        scopes,
        is_active,
        last_used_at,
        expires_at,
        created_by,
        created_at,
        revoked_at,
        revoked_by,
        revoked_reason
      FROM api_keys
      ORDER BY created_at DESC
    `);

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
    console.error('[ADMIN] List API keys failed:', err);
    return res.status(500).json({ error: 'list_api_keys_failed' });
  }
});

// GET /admin/api-keys/:id - Get API key details
router.get('/api-keys/:id', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const [key] = await AppDataSource.query(
      `SELECT 
        id,
        name,
        key_prefix,
        scopes,
        is_active,
        last_used_at,
        expires_at,
        created_by,
        created_at,
        revoked_at,
        revoked_by,
        revoked_reason
      FROM api_keys
      WHERE id = @0`,
      [id]
    );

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
    console.error('[ADMIN] Get API key failed:', err);
    return res.status(500).json({ error: 'get_api_key_failed' });
  }
});

// PATCH /admin/api-keys/:id/revoke - Revoke an API key
router.patch('/api-keys/:id/revoke', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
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

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if key exists
    const [key] = await AppDataSource.query(
      'SELECT id, name, revoked_at FROM api_keys WHERE id = @0',
      [id]
    );

    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    if (key.revoked_at) {
      return res.status(400).json({ error: 'api_key_already_revoked' });
    }

    // Revoke the key
    await AppDataSource.query(
      `UPDATE api_keys 
       SET revoked_at = GETUTCDATE(), 
           revoked_by = @1, 
           revoked_reason = @2,
           is_active = 0
       WHERE id = @0`,
      [id, user.id, reason || null]
    );

    return res.json({
      ok: true,
      message: `API key "${key.name}" has been revoked`,
      revokedBy: user.id,
      revokedAt: new Date().toISOString()
    });
  } catch (err) {
    console.error('[ADMIN] Revoke API key failed:', err);
    return res.status(500).json({ error: 'revoke_api_key_failed' });
  }
});

// PATCH /admin/api-keys/:id/activate - Reactivate an API key
router.patch('/api-keys/:id/activate', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if key exists and is not revoked
    const [key] = await AppDataSource.query(
      'SELECT id, name, is_active, revoked_at FROM api_keys WHERE id = @0',
      [id]
    );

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
    await AppDataSource.query(
      'UPDATE api_keys SET is_active = 1, updated_at = GETUTCDATE() WHERE id = @0',
      [id]
    );

    return res.json({
      ok: true,
      message: `API key "${key.name}" has been activated`
    });
  } catch (err) {
    console.error('[ADMIN] Activate API key failed:', err);
    return res.status(500).json({ error: 'activate_api_key_failed' });
  }
});

// PATCH /admin/api-keys/:id/deactivate - Deactivate an API key
router.patch('/api-keys/:id/deactivate', requireAuth, async (req, res) => {
  try {
    // Check if user is admin
    const user = req.user!;
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if key exists
    const [key] = await AppDataSource.query(
      'SELECT id, name, is_active FROM api_keys WHERE id = @0',
      [id]
    );

    if (!key) {
      return res.status(404).json({ error: 'api_key_not_found' });
    }

    if (!key.is_active) {
      return res.status(400).json({ error: 'api_key_already_inactive' });
    }

    // Deactivate the key
    await AppDataSource.query(
      'UPDATE api_keys SET is_active = 0, updated_at = GETUTCDATE() WHERE id = @0',
      [id]
    );

    return res.json({
      ok: true,
      message: `API key "${key.name}" has been deactivated`
    });
  } catch (err) {
    console.error('[ADMIN] Deactivate API key failed:', err);
    return res.status(500).json({ error: 'deactivate_api_key_failed' });
  }
});

// GET /admin/api-keys/:id/logs - Get API key request logs
router.get('/api-keys/:id/logs', requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
    }

    const idStr = req.params.id;
    if (!idStr) return res.status(400).json({ error: 'missing_api_key_id' });
    
    const id = parseInt(idStr);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'invalid_api_key_id' });
    }

    // Validate API key exists
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const [key] = await AppDataSource.query('SELECT TOP 1 id, name FROM api_keys WHERE id = @0', [id]);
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
    console.error('[ADMIN] Get API key logs failed:', err);
    return res.status(500).json({ error: 'get_api_key_logs_failed' });
  }
});

// GET /admin/api-keys/:id/stats - Get API key usage statistics
router.get('/api-keys/:id/stats', requireAuth, async (req, res) => {
  try {
    const user = req.user!;
    if (!user.roles?.includes('admin')) {
      return res.status(403).json({ error: 'admin_required' });
    }

    const idStr = req.params.id;
    if (!idStr) return res.status(400).json({ error: 'missing_api_key_id' });
    
    const id = parseInt(idStr);
    if (isNaN(id)) {
      return res.status(400).json({ error: 'invalid_api_key_id' });
    }

    // Validate API key exists
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const [key] = await AppDataSource.query('SELECT TOP 1 id, name FROM api_keys WHERE id = @0', [id]);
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
    console.error('[ADMIN] Get API key stats failed:', err);
    return res.status(500).json({ error: 'get_api_key_stats_failed' });
  }
});

export default router;

