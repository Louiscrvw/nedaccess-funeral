/**
 * Security Events Admin API
 *
 * Provides endpoints for viewing and analyzing security events
 * from the audit log. Used for security monitoring and incident response.
 */

import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requireRole } from '../middleware/auth';
import { logs as QLogs } from '../queries';

const router = Router();

/**
 * GET /admin/security-events
 * List security events with filtering
 */
router.get('/admin/security-events', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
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
    const offset = (page - 1) * limit;

    const filters: QLogs.SecurityEventFilters = {};
    if (eventType) filters.eventType = eventType;
    if (userId) filters.userId = userId;
    if (dateFrom) filters.dateFrom = new Date(dateFrom);
    if (dateTo) filters.dateTo = new Date(dateTo);

    const [events, total] = await Promise.all([
      QLogs.listSecurityEvents(filters, offset, limit),
      QLogs.countSecurityEvents(filters),
    ]);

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
router.get('/admin/security-events/summary', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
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

    const summaryFilters: Pick<QLogs.SecurityEventFilters, 'dateFrom' | 'dateTo'> = {};
    if (dateFrom) summaryFilters.dateFrom = new Date(dateFrom);
    if (dateTo) summaryFilters.dateTo = new Date(dateTo);
    const summary = await QLogs.getSecurityEventSummary(summaryFilters);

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
