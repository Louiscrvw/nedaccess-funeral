import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { isAgent } from '../middleware/agent';
import { agentProfiles as QAgentProfiles } from '../queries';
import type { Request, Response, NextFunction } from 'express';

const router = Router();

// Middleware to require the user is an agent
function requireAgentRole(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'unauthorized' });
  const userRoles = req.user.roles || [];
  if (!isAgent(userRoles)) {
    return res.status(403).json({ error: 'forbidden', message: 'Agent role required' });
  }
  return next();
}

/**
 * GET /agent/profile
 * Get current agent's profile field definitions and values
 */
router.get('/agent/profile', requireAuth, requireAgentRole, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const { definitions, values } = await QAgentProfiles.getAgentProfileWithDefinitions(userId);

    return res.json({
      definitions,
      values,
    });
  } catch (err) {
    console.error('[AGENT_PROFILE] Failed to get agent profile:', err);
    return res.status(500).json({ error: 'get_profile_failed' });
  }
});

/**
 * PATCH /agent/profile
 * Update current agent's profile values (bulk upsert)
 * Body: { values: Record<string, string | null> }
 */
router.patch('/agent/profile', requireAuth, requireAgentRole, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const { values } = req.body;
    if (!values || typeof values !== 'object') {
      return res.status(400).json({ error: 'invalid_body', message: 'Expected { values: Record<string, string | null> }' });
    }

    // Validate that all field keys exist in definitions
    const definitions = await QAgentProfiles.getFieldDefinitions(true);
    const validKeys = new Set(definitions.map(d => d.field_key));
    const invalidKeys: string[] = [];
    
    for (const key of Object.keys(values)) {
      if (!validKeys.has(key)) {
        invalidKeys.push(key);
      }
    }

    if (invalidKeys.length > 0) {
      return res.status(400).json({ 
        error: 'invalid_field_keys', 
        message: `Unknown field keys: ${invalidKeys.join(', ')}` 
      });
    }

    // Validate required fields (if provided, they shouldn't be empty)
    const errors: string[] = [];
    for (const def of definitions) {
      if (def.required && values[def.field_key] !== undefined) {
        const val = values[def.field_key];
        if (val === null || val === '') {
          errors.push(`${def.field_label} is required`);
        }
      }
    }

    if (errors.length > 0) {
      return res.status(400).json({ error: 'validation_error', details: errors });
    }

    // Perform bulk upsert
    await QAgentProfiles.bulkUpsertAgentProfileValues(userId, values);

    console.log('[AGENT_PROFILE] Agent profile updated:', { 
      userId, 
      updatedFields: Object.keys(values) 
    });

    return res.json({ ok: true, updated: Object.keys(values) });
  } catch (err) {
    console.error('[AGENT_PROFILE] Failed to update agent profile:', err);
    return res.status(500).json({ error: 'update_profile_failed' });
  }
});

/**
 * GET /agent/profile/prefill
 * Get agent profile values as a simple key-value map (for form prefill)
 */
router.get('/agent/profile/prefill', requireAuth, requireAgentRole, async (req, res) => {
  try {
    const userId = (req as any).user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'unauthorized' });
    }

    const values = await QAgentProfiles.getAgentProfileForPrefill(userId);
    return res.json({ values });
  } catch (err) {
    console.error('[AGENT_PROFILE] Failed to get agent profile for prefill:', err);
    return res.status(500).json({ error: 'get_prefill_failed' });
  }
});

export default router;
