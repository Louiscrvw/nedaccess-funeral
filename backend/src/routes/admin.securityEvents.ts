/**
 * Security Events Admin API
 * 
 * Provides endpoints for viewing and analyzing security events
 * from the audit log. Used for security monitoring and incident response.
 */

import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { LogsDataSource } from '../config/typeorm.logs';

const router = Router();

/**
 * GET /admin/security-events
 * List security events with filtering
 */
router.get('/admin/security-events', requireAuth, requirePermission('audit.view'), async (req, res) => {
  try {
    const querySchema = z.object({
      eventType: z.string().optional(),
      userId: z.string().optional(),
      dateFrom: z.string().datetime().optional(),
      dateTo: z.string().datetime().optional(),
      page: z.coerce.number().int().positive().default(1),
      limit: z.coerce.number().int().positive().max(100).default(50),
    });
    
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_query', details: parsed.error.format() });
    }
    
    const { eventType, userId, dateFrom, dateTo, page, limit } = parsed.data;
    
    // Ensure logs database is initialized
    if (!LogsDataSource.isInitialized) {
      await LogsDataSource.initialize();
    }
    
    // Build dynamic query
    let whereClause = "WHERE (action LIKE 'auth.%' OR action LIKE 'authz.%' OR action LIKE 'account.%' OR action LIKE 'token.%' OR action LIKE 'rate_limit.%' OR action LIKE 'suspicious.%')";
    const params: any[] = [];
    let paramIndex = 0;
    
    if (eventType) {
      whereClause += ` AND action = @${paramIndex}`;
      params.push(eventType);
      paramIndex++;
    }
    
    if (userId) {
      whereClause += ` AND actor_id = @${paramIndex}`;
      params.push(userId);
      paramIndex++;
    }
    
    if (dateFrom) {
      whereClause += ` AND created_at >= @${paramIndex}`;
      params.push(new Date(dateFrom));
      paramIndex++;
    }
    
    if (dateTo) {
      whereClause += ` AND created_at <= @${paramIndex}`;
      params.push(new Date(dateTo));
      paramIndex++;
    }
    
    const offset = (page - 1) * limit;
    
    // Get events
    const events = await LogsDataSource.query(`
      SELECT 
        id,
        actor_id as actorId,
        action,
        resource_type as resourceType,
        resource_id as resourceId,
        ip,
        meta,
        created_at as createdAt
      FROM audit_log
      ${whereClause}
      ORDER BY created_at DESC
      OFFSET @${paramIndex} ROWS FETCH NEXT @${paramIndex + 1} ROWS ONLY
    `, [...params, offset, limit]);
    
    // Get total count
    const countResult = await LogsDataSource.query(`
      SELECT COUNT(*) as total
      FROM audit_log
      ${whereClause}
    `, params);
    
    const total = countResult[0]?.total || 0;
    
    return res.json({ 
      events, 
      page, 
      limit, 
      total,
      pages: Math.ceil(total / limit),
    });
  } catch (err) {
    const { logger } = await import('../utils/logger');
    logger.error('Failed to fetch security events', {
      error: err,
      userId: req.user?.id,
      requestId: req.id,
    });
    return res.status(500).json({ error: 'fetch_failed' });
  }
});

/**
 * GET /admin/security-events/summary
 * Get security event statistics
 */
router.get('/admin/security-events/summary', requireAuth, requirePermission('audit.view'), async (req, res) => {
  try {
    const querySchema = z.object({
      dateFrom: z.string().datetime().optional(),
      dateTo: z.string().datetime().optional(),
    });
    
    const parsed = querySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ error: 'invalid_query', details: parsed.error.format() });
    }
    
    const { dateFrom, dateTo } = parsed.data;
    
    if (!LogsDataSource.isInitialized) {
      await LogsDataSource.initialize();
    }
    
    let whereClause = "WHERE (action LIKE 'auth.%' OR action LIKE 'authz.%' OR action LIKE 'account.%')";
    const params: any[] = [];
    let paramIndex = 0;
    
    if (dateFrom) {
      whereClause += ` AND created_at >= @${paramIndex}`;
      params.push(new Date(dateFrom));
      paramIndex++;
    }
    
    if (dateTo) {
      whereClause += ` AND created_at <= @${paramIndex}`;
      params.push(new Date(dateTo));
      paramIndex++;
    }
    
    // Get event type breakdown
    const summary = await LogsDataSource.query(`
      SELECT 
        action as eventType,
        COUNT(*) as count,
        COUNT(DISTINCT actor_id) as uniqueUsers,
        MAX(created_at) as lastOccurrence
      FROM audit_log
      ${whereClause}
      GROUP BY action
      ORDER BY COUNT(*) DESC
    `, params);
    
    return res.json({ summary });
  } catch (err) {
    const { logger } = await import('../utils/logger');
    logger.error('Failed to fetch security event summary', {
      error: err,
      userId: req.user?.id,
      requestId: req.id,
    });
    return res.status(500).json({ error: 'fetch_failed' });
  }
});

export default router;
