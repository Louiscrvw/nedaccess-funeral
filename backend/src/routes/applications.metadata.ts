import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { requireOwnershipOrPermission } from '../middleware/ownershipPermissions';
import { skipKycForAgents } from '../middleware/agent';
import { applications as QApplications } from '../queries';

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
  requireOwnershipOrPermission('application', (req) => req.params.id!, 'applications.view_all'),
  skipKycForAgents(),
  limiter,
  async (req, res) => {
    const applicationId = Number(req.params.id);

    try {
      // Determine if this is an agent application
      const { lookupApplication } = await import('../queries/applications');
      const result = await lookupApplication(applicationId, 'id, user_id, api_metadata');
      
      if (!result) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      const app = result.app;
      const isAgentApplication = result.isAgentApplication;

      // Verify ownership
      if (!isAgentApplication && req.user?.id !== app.user_id) {
        return res.status(403).json({ 
          error: 'forbidden',
          message: 'You do not have permission to access this application' 
        });
      }

      // For agent applications, verify agent owns this application
      if (isAgentApplication) {
        const agentRows = await QApplications.getAgentIdFromAgentApplication(applicationId);
        if (agentRows.length === 0 || agentRows[0].agent_id !== req.user?.id) {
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
      console.error(`Error fetching metadata for application ${applicationId}:`, error);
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
  requireOwnershipOrPermission('application', (req) => req.params.id!, 'applications.update'),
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
      const { lookupApplication } = await import('../queries/applications');
      const result = await lookupApplication(applicationId, 'id, user_id, api_metadata');
      
      if (!result) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      const app = result.app;
      const isAgentApplication = result.isAgentApplication;

      // Verify ownership
      if (!isAgentApplication && req.user?.id !== app.user_id) {
        return res.status(403).json({ 
          error: 'forbidden',
          message: 'You do not have permission to access this application' 
        });
      }

      // For agent applications, verify agent owns this application
      if (isAgentApplication) {
        const agentRows = await QApplications.getAgentIdFromAgentApplication(applicationId);
        if (agentRows.length === 0 || agentRows[0].agent_id !== req.user?.id) {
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

      return res.json({
        success: true,
        applicationId,
        metadata: merged,
      });

    } catch (error: any) {
      console.error(`Error updating metadata for application ${applicationId}:`, error);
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
  requirePermission('applications.delete'), // admin/ops are checked automatically
  limiter,
  async (req, res) => {
    const applicationId = Number(req.params.id);

    try {
      // Determine if this is an agent application
      const { lookupApplication } = await import('../queries/applications');
      const result = await lookupApplication(applicationId, 'id');
      
      if (!result) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      // Clear metadata
      await QApplications.clearApplicationMetadata(applicationId, result.isAgentApplication);

      return res.json({
        success: true,
        applicationId,
        message: 'api_metadata cleared',
      });

    } catch (error: any) {
      console.error(`Error clearing metadata for application ${applicationId}:`, error);
      return res.status(500).json({
        error: 'metadata_clear_failed',
        message: 'Failed to clear api_metadata',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      });
    }
  }
);

export default router;

