import crypto from 'node:crypto';
import { env } from '../config/env';
import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

type Key = { token: string; scopes: string[]; name?: string };

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function loadEnvKeys(): Key[] {
  try {
    return JSON.parse(env.INTEGRATION_TOKENS || '[]');
  } catch {
    return [];
  }
}

async function loadDatabaseKeys(): Promise<Key[]> {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const keys = await AppDataSource.query(`
      SELECT key_hash, scopes, name 
      FROM api_keys 
      WHERE is_active = 1 
        AND revoked_at IS NULL 
        AND (expires_at IS NULL OR expires_at > GETUTCDATE())
    `);
    
    return keys.map((k: any) => ({
      token: k.key_hash, // We'll compare against the hash
      scopes: JSON.parse(k.scopes),
      name: k.name
    }));
  } catch (err) {
    logger.error('Failed to load database API keys', {
      error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
      operation: 'loadDatabaseKeys',
    });
    return [];
  }
}

export function requireApiKey(requiredScopes: string[] = []) {
  return async (req: any, res: any, next: any) => {
    const auth = String(req.get('authorization') || '');
    const fromAuth = auth.startsWith('ApiKey ') ? auth.slice('ApiKey '.length).trim() : '';
    const presented = String(req.get('x-api-key') || fromAuth || '');
    if (!presented) {
      await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'api_key_missing',
      });
      return res.status(401).json({ error: 'api_key_required' });
    }

    // Hash the presented key for database comparison
    const presentedHash = crypto.createHash('sha256').update(presented).digest('hex');

    // Check both ENV keys (for backward compatibility) and database keys
    const envKeys = loadEnvKeys();
    const dbKeys = await loadDatabaseKeys();
    const allKeys = [...envKeys, ...dbKeys];

    // Try to match against plain token (ENV keys) or hash (DB keys)
    let match = allKeys.find((k) => {
      // Try direct comparison (ENV keys)
      if (safeEqual(k.token, presented)) return true;
      // Try hash comparison (DB keys)
      if (safeEqual(k.token, presentedHash)) return true;
      return false;
    });

    if (!match) {
      await logSecurityEvent(SecurityEventType.UNAUTHORIZED_ACCESS, {
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'invalid_api_key',
      });
      return res.status(401).json({ error: 'invalid_api_key' });
    }

    if (requiredScopes.length && !requiredScopes.every((s) => match.scopes.includes(s))) {
      await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
        ip: req.ip,
        path: req.path,
        method: req.method,
        requestId: req.id,
        reason: 'insufficient_scope',
        metadata: {
          requiredScopes,
          availableScopes: match.scopes,
          apiKeyName: match.name,
        },
      });
      return res.status(403).json({ error: 'insufficient_scope', requiredScopes });
    }

    // Get API key details from database for logging
    let apiKeyId: number | null = null;
    let apiKeyPrefix: string | null = null;
    
    if (match.token === presentedHash) {
      try {
        const [keyDetails] = await AppDataSource.query(
          'SELECT id, key_prefix FROM api_keys WHERE key_hash = @0',
          [presentedHash]
        );
        
        if (keyDetails) {
          apiKeyId = keyDetails.id;
          apiKeyPrefix = keyDetails.key_prefix;
          
          // Update last_used_at (async, don't wait)
          AppDataSource.query(
            'UPDATE api_keys SET last_used_at = GETUTCDATE() WHERE id = @0',
            [apiKeyId]
          ).catch((err) => logger.error('Failed to update API key last_used_at', {
            error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
            apiKeyId,
            operation: 'updateApiKeyLastUsed',
          }));
        }
      } catch (err) {
        logger.error('Failed to fetch API key details', {
          error: err instanceof Error ? { name: err.name, message: err.message } : String(err),
          operation: 'fetchApiKeyDetails',
        });
      }
    }

    req.apiKey = { 
      apiKeyId,
      apiKeyPrefix,
      apiKeyName: match.name || 'env', 
      scopes: match.scopes,
      keyHash: match.token === presentedHash ? presentedHash : null
    };
    return next();
  };
}
