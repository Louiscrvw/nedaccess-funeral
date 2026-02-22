import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth, requireRole } from '../middleware/auth';
import { skipKycForAgents } from '../middleware/agent';
import { applications as QApplications } from '../queries';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

const router = Router();

// Rate limiting for metadata operations
const limiter = rateLimit({ 
  windowMs: 60_000, 
  max: 30, 
  standardHeaders: true, 
  legacyHeaders: false 
});

/**
 * Get api_metadata for an application
 * GET /applications/:id/metadata
 */
router.get(
  '/:id/metadata',
  requireAuth,
  requireAuth,
  skipKycForAgents(),
  limiter,
  async (req, res) => {
    const applicationId = Number(req.params.id);

    try {
      // Determine if this is an agent application
      const result = await QApplications.getApplicationMetadata(applicationId);
      
      if (!result || result.length === 0) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      const app = result[0];
      const isAgentApplication = result[0].application_type === 'AGENT';

      // Verify ownership
      if (!isAgentApplication && req.user?.id !== app.user_id) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: String(req.user?.id),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip,
          path: req.path,
          reason: 'unauthorized_application_access',
          metadata: { applicationId, action: 'metadata.read' },
        });
        return res.status(403).json({ 
          error: 'forbidden',
          message: 'You do not have permission to access this application' 
        });
      }

      // For agent applications, verify agent owns this application
      if (isAgentApplication) {
        const agentRows = await QApplications.getAgentIdFromAgentApplication(applicationId);
        if (agentRows.length === 0 || agentRows[0].agent_id !== req.user?.id) {
          await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
            userId: String(req.user?.id),
            ip: (req.headers['x-forwarded-for'] as string) || req.ip,
            path: req.path,
            reason: 'agent_unauthorized_application_access',
            metadata: { applicationId, action: 'metadata.read' },
          });
          return res.status(403).json({ 
            error: 'forbidden',
            message: 'You do not have permission to access this application' 
          });
        }
      }

      // Parse and return metadata
      const metadata = app.api_metadata ? JSON.parse(app.api_metadata) : {};

      return res.json({
        applicationId,
        metadata,
      });

    } catch (error: any) {
      logger.error('Error fetching application metadata', { err: error, applicationId, userId: req.user?.id, path: req.path });
      return res.status(500).json({
        error: 'metadata_fetch_failed',
        message: 'Failed to fetch api_metadata',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      });
    }
  }
);

/**
 * Update (merge) api_metadata for an application
 * PATCH /applications/:id/metadata
 * 
 * Body: { updates: Record<string, any> }
 */
router.patch(
  '/:id/metadata',
  requireAuth,
  requireAuth,
  skipKycForAgents(),
  limiter,
  async (req, res) => {
    const applicationId = Number(req.params.id);
    const { updates } = req.body;

    if (!updates || typeof updates !== 'object') {
      return res.status(400).json({
        error: 'invalid_request',
        message: 'Request body must include "updates" object',
      });
    }

    try {
      // Determine if this is an agent application
      const result = await QApplications.getApplicationMetadata(applicationId);
      
      if (!result || result.length === 0) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      const app = result[0];
      const isAgentApplication = result[0].application_type === 'AGENT';

      // Verify ownership
      if (!isAgentApplication && req.user?.id !== app.user_id) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: String(req.user?.id),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip,
          path: req.path,
          reason: 'unauthorized_application_access',
          metadata: { applicationId, action: 'metadata.update' },
        });
        return res.status(403).json({ 
          error: 'forbidden',
          message: 'You do not have permission to access this application' 
        });
      }

      // For agent applications, verify agent owns this application
      if (isAgentApplication) {
        const agentRows = await QApplications.getAgentIdFromAgentApplication(applicationId);
        if (agentRows.length === 0 || agentRows[0].agent_id !== req.user?.id) {
          await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
            userId: String(req.user?.id),
            ip: (req.headers['x-forwarded-for'] as string) || req.ip,
            path: req.path,
            reason: 'agent_unauthorized_application_access',
            metadata: { applicationId, action: 'metadata.update' },
          });
          return res.status(403).json({ 
            error: 'forbidden',
            message: 'You do not have permission to access this application' 
          });
        }
      }

      // Load existing metadata
      const existing = app.api_metadata ? JSON.parse(app.api_metadata) : {};

      // Merge updates
      const merged = { ...existing, ...updates };

      // Save back to database
      await QApplications.updateApplicationMetadata(applicationId, merged, isAgentApplication);

    await audit({
      actorId: String(req.user!.id),
      action: 'application.metadata.update',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({
      success: true,
      applicationId,
      metadata: merged,
    });

    } catch (error: any) {
      logger.error('Error updating application metadata', { err: error, applicationId, userId: req.user?.id, path: req.path });
      return res.status(500).json({
        error: 'metadata_update_failed',
        message: 'Failed to update api_metadata',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      });
    }
  }
);

/**
 * Clear api_metadata for an application (admin/debugging only)
 * DELETE /applications/:id/metadata
 */
router.delete(
  '/:id/metadata',
  requireAuth,
  requireRole('admin', 'ops'), // admin/ops are checked automatically
  limiter,
  async (req, res) => {
    const applicationId = Number(req.params.id);

    try {
      // Determine if this is an agent application
      const result = await QApplications.getApplicationTypeInfo(applicationId);
      
      if (!result || result.length === 0) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      const isAgentApplication = result[0].application_type === 'AGENT';
      // Clear metadata
      await QApplications.clearApplicationMetadata(applicationId, isAgentApplication);

    await audit({
      actorId: String(req.user!.id),
      action: 'application.metadata.delete',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { requestId: req.id },
    });
    return res.json({
      success: true,
      applicationId,
      message: 'api_metadata cleared',
    });

    } catch (error: any) {
      logger.error('Error clearing application metadata', { err: error, applicationId, userId: req.user?.id, path: req.path });
      return res.status(500).json({
        error: 'metadata_clear_failed',
        message: 'Failed to clear api_metadata',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      });
    }
  }
);

export default router;

