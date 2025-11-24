import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { requireAgentOrOwner, skipKycForAgents } from '../middleware/agent';
import { AppDataSource } from '../config/typeorm.ops';
import { getOrchestrator } from '../orchestrators/registry';
import type { OrchestratorContext } from '../orchestrators/base';
import { collectCurrentAnswers } from '../services/validation';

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
      const { lookupApplication } = await import('../utils/applicationLookup');
      const result = await lookupApplication(applicationId, 'id, user_id, product_id, status, api_metadata');
      
      if (!result) {
        return res.status(404).json({ 
          error: 'application_not_found',
          message: `Application ${applicationId} not found` 
        });
      }

      const app = result.app;
      const isAgentApplication = result.isAgentApplication;

      // Verify ownership (user or agent)
      if (!isAgentApplication && req.user?.id !== app.user_id) {
        return res.status(403).json({ 
          error: 'forbidden',
          message: 'You do not have permission to access this application' 
        });
      }

      // For agent applications, verify agent owns this application
      if (isAgentApplication) {
        const agentRows = await AppDataSource.query(
          'SELECT agent_id FROM agent_applications WHERE id = @0',
          [applicationId]
        );
        if (agentRows.length === 0 || agentRows[0].agent_id !== req.user?.id) {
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
      const collectedData = await collectCurrentAnswers(applicationId, isAgentApplication);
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
      console.error(`Orchestration error [${orchestratorKey}/${action}]:`, error);
      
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

