import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { requireAgentOrOwner, skipKycForAgents } from '../middleware/agent';
import { AppDataSource } from '../config/typeorm.ops';
import { getOrchestrator } from '../orchestrators/registry';
import type { OrchestratorContext } from '../orchestrators/base';
import { collectCurrentAnswers } from '../services/validation';
import { logger } from '../utils/logger';
import { logSecurityEvent, SecurityEventType } from '../services/securityLogger';

const router = Router();

// Rate limiting for orchestration calls
const limiter = rateLimit({ 
  windowMs: 60_000, 
  max: 30, 
  standardHeaders: true, 
  legacyHeaders: false,
  message: 'Too many orchestration requests, please try again later'
});

// Request body schema
const orchestrationBodySchema = z.object({
  applicationId: z.number().int().positive(),
  params: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Generic orchestration endpoint
 * POST /orchestrate/:orchestratorKey/:action
 * 
 * Routes orchestration actions to the appropriate orchestrator based on key
 */
router.post(
  '/:orchestratorKey/:action',
  requireAuth,
  requireAgentOrOwner(),
  skipKycForAgents(),
  limiter,
  async (req, res) => {
    const orchestratorKey = String(req.params.orchestratorKey || '');
    const action = String(req.params.action || '');
    
    if (!orchestratorKey || !action) {
      return res.status(400).json({
        error: 'invalid_request',
        message: 'Orchestrator key and action are required'
      });
    }
    
    try {
      // Validate request body
      const parseResult = orchestrationBodySchema.safeParse(req.body);
      if (!parseResult.success) {
        return res.status(400).json({
          error: 'invalid_request',
          message: 'Invalid request body',
          details: parseResult.error.issues,
        });
      }

      const { applicationId, params = {} } = parseResult.data;

      // Initialize database connection
      if (!AppDataSource.isInitialized) {
        await AppDataSource.initialize();
      }

      // Determine if this is an agent application
      const { getApplicationForOrchestration } = await import('../queries/applications');
      const result = await getApplicationForOrchestration(applicationId);
      
      if (!result || result.length === 0) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      const app = result[0];
      const isAgentApplication = app.application_type === 'AGENT';

      // Verify ownership (user or agent)
      if (!isAgentApplication && req.user?.id !== app.user_id) {
        await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
          userId: String(req.user?.id),
          ip: (req.headers['x-forwarded-for'] as string) || req.ip,
          path: req.path,
          reason: 'unauthorized_application_access',
          metadata: { applicationId, orchestratorKey, action },
        });
        return res.status(403).json({ 
          error: 'forbidden',
          message: 'You do not have permission to access this application' 
        });
      }

      // For agent applications, verify agent owns this application
      if (isAgentApplication) {
        const QApplications = (await import('../queries')).applications;
        const agentRows = await QApplications.verifyAgentOwnsApplication(applicationId, req.user!.id);
        if (agentRows.length === 0) {
          await logSecurityEvent(SecurityEventType.FORBIDDEN_ACCESS, {
            userId: String(req.user?.id),
            ip: (req.headers['x-forwarded-for'] as string) || req.ip,
            path: req.path,
            reason: 'agent_unauthorized_application_access',
            metadata: { applicationId, orchestratorKey, action },
          });
          return res.status(403).json({ 
            error: 'forbidden',
            message: 'You do not have permission to access this application' 
          });
        }
      }

      // Get the orchestrator
      const orchestrator = getOrchestrator(orchestratorKey);
      if (!orchestrator) {
        return res.status(404).json({
          error: 'orchestrator_not_found',
          message: `Orchestrator '${orchestratorKey}' not found`,
        });
      }

      // Collect current form data
      const collectedData = await collectCurrentAnswers(applicationId);
      const formData = collectedData.scalars;

      // Load existing api_metadata
      const apiMetadata = app.api_metadata ? JSON.parse(app.api_metadata) : {};

      // Build orchestrator context
      const context: OrchestratorContext = {
        applicationId,
        userId: req.user!.id,
        isAgentApplication,
        formData,
        apiMetadata,
      };

      // Execute the action
      const response = await orchestrator.executeAction(action, context, params);

      // If metadata updates were provided, save them
      if (response.metadata) {
        await orchestrator['saveMetadata'](applicationId, isAgentApplication, response.metadata);
      }

      // Return the response
      if (response.success) {
        return res.json({
          success: true,
          data: response.data,
          metadata: response.metadata,
          warnings: response.warnings,
        });
      } else {
        return res.status(422).json({
          success: false,
          error: 'orchestration_action_failed',
          message: `Action '${action}' failed`,
          errors: response.errors,
          data: response.data,
        });
      }

    } catch (error: any) {
      logger.error('Orchestration error', { err: error, orchestratorKey, action, userId: req.user?.id, path: req.path });
      
      // Handle specific error types
      if (error.message?.includes('not found')) {
        return res.status(404).json({
          error: 'not_found',
          message: error.message,
        });
      }

      if (error.message?.includes('Unknown action')) {
        return res.status(400).json({
          error: 'unknown_action',
          message: error.message,
        });
      }

      // Generic error response
      return res.status(500).json({
        error: 'orchestration_error',
        message: 'An error occurred during orchestration',
        details: process.env.NODE_ENV === 'development' ? error.message : undefined,
      });
    }
  }
);

/**
 * Get available actions for an orchestrator (utility endpoint)
 * GET /orchestrate/:orchestratorKey
 */
router.get('/:orchestratorKey', requireAuth, async (req, res) => {
  const orchestratorKey = String(req.params.orchestratorKey || '');
  if (!orchestratorKey) {
    return res.status(400).json({ error: 'invalid_request', message: 'Orchestrator key is required' });
  }
  
  const orchestrator = getOrchestrator(orchestratorKey);
  if (!orchestrator) {
    return res.status(404).json({
      error: 'orchestrator_not_found',
      message: `Orchestrator '${orchestratorKey}' not found`,
    });
  }

  // Return basic info about the orchestrator
  return res.json({
    key: orchestratorKey,
    productKey: orchestrator.productKey,
    available: true,
  });
});

export default router;

