import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { agentProfiles as QAgentProfiles, users as QUsers } from '../queries';
import { z } from 'zod';
import { audit } from '../services/audit';
import { logger } from '../utils/logger';
import { clearAccreditationCache } from '../services/accreditationService';

const router = Router();

// ============================================================================
// FIELD DEFINITIONS MANAGEMENT
// ============================================================================

/**
 * GET /admin/agent-profile-fields
 * List all agent profile field definitions
 */
router.get('/agent-profile-fields', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const activeOnly = req.query.activeOnly !== 'false';
    const definitions = await QAgentProfiles.getFieldDefinitions(activeOnly);
    return res.json({ definitions });
  } catch (err) {
    logger.error('Failed to list field definitions', { err });
    return res.status(500).json({ error: 'list_fields_failed' });
  }
});

/**
 * POST /admin/agent-profile-fields
 * Create a new field definition
 */
router.post('/agent-profile-fields', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const schema = z.object({
      field_key: z.string().min(1).max(100).regex(/^[a-z][a-z0-9_]*$/, 'Field key must be lowercase with underscores'),
      field_label: z.string().min(1).max(255),
      field_type: z.enum(['text', 'dropdown', 'boolean', 'date', 'numeric']).default('text'),
      options_category: z.string().max(100).nullable().optional(),
      required: z.boolean().default(false),
      helper_text: z.string().max(500).nullable().optional(),
      display_order: z.number().int().min(0).default(0),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_error', details: parsed.error.issues });
    }

    // Check if field_key already exists
    const existing = await QAgentProfiles.getFieldDefinitionByKey(parsed.data.field_key);
    if (existing) {
      return res.status(409).json({ error: 'field_key_exists', message: `Field key '${parsed.data.field_key}' already exists` });
    }

    const result = await QAgentProfiles.createFieldDefinition({
      field_key: parsed.data.field_key,
      field_label: parsed.data.field_label,
      field_type: parsed.data.field_type,
      options_category: parsed.data.options_category ?? null,
      required: parsed.data.required,
      helper_text: parsed.data.helper_text ?? null,
      display_order: parsed.data.display_order,
    });

    await audit({
      actorId: String((req as any).user?.id),
      action: 'agent_profile_field.create',
      resourceType: 'agent_profile_field',
      resourceId: String(result.id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { field_key: parsed.data.field_key, field_type: parsed.data.field_type },
    });

    return res.status(201).json({ ok: true, id: result.id });
  } catch (err) {
    logger.error('Failed to create field definition', { err });
    return res.status(500).json({ error: 'create_field_failed' });
  }
});

/**
 * PATCH /admin/agent-profile-fields/:id
 * Update a field definition
 */
router.patch('/agent-profile-fields/:id', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    const schema = z.object({
      field_label: z.string().min(1).max(255).optional(),
      field_type: z.enum(['text', 'dropdown', 'boolean', 'date', 'numeric']).optional(),
      options_category: z.string().max(100).nullable().optional(),
      required: z.boolean().optional(),
      helper_text: z.string().max(500).nullable().optional(),
      display_order: z.number().int().min(0).optional(),
      active: z.boolean().optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'validation_error', details: parsed.error.issues });
    }

    // Check if field exists
    const existing = await QAgentProfiles.getFieldDefinitionById(id);
    if (!existing) {
      return res.status(404).json({ error: 'field_not_found' });
    }

    // Filter out undefined values for exactOptionalPropertyTypes compliance
    const updateData: any = {};
    if (parsed.data.field_label !== undefined) updateData.field_label = parsed.data.field_label;
    if (parsed.data.field_type !== undefined) updateData.field_type = parsed.data.field_type;
    if (parsed.data.options_category !== undefined) updateData.options_category = parsed.data.options_category;
    if (parsed.data.required !== undefined) updateData.required = parsed.data.required;
    if (parsed.data.helper_text !== undefined) updateData.helper_text = parsed.data.helper_text;
    if (parsed.data.display_order !== undefined) updateData.display_order = parsed.data.display_order;
    if (parsed.data.active !== undefined) updateData.active = parsed.data.active;

    await QAgentProfiles.updateFieldDefinition(id, updateData);

    await audit({
      actorId: String((req as any).user?.id),
      action: 'agent_profile_field.update',
      resourceType: 'agent_profile_field',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { field_key: existing.field_key, updatedFields: Object.keys(updateData) },
    });

    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to update field definition', { err });
    return res.status(500).json({ error: 'update_field_failed' });
  }
});

/**
 * DELETE /admin/agent-profile-fields/:id
 * Soft delete a field definition (sets active = false)
 */
router.delete('/agent-profile-fields/:id', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id) || id <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }

    // Check if field exists
    const existing = await QAgentProfiles.getFieldDefinitionById(id);
    if (!existing) {
      return res.status(404).json({ error: 'field_not_found' });
    }

    await QAgentProfiles.deleteFieldDefinition(id);

    await audit({
      actorId: String((req as any).user?.id),
      action: 'agent_profile_field.delete',
      resourceType: 'agent_profile_field',
      resourceId: String(id),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { field_key: existing.field_key },
    });

    return res.json({ ok: true });
  } catch (err) {
    logger.error('Failed to delete field definition', { err });
    return res.status(500).json({ error: 'delete_field_failed' });
  }
});

// ============================================================================
// AGENT PROFILE VALUES MANAGEMENT
// ============================================================================

/**
 * GET /admin/agents/:userId/profile
 * View a specific agent's profile
 */
router.get('/agents/:userId/profile', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }

    // Verify user exists and is an agent
    const userRows = await QUsers.getUserById(userId);
    if (!userRows.length || !userRows[0]) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    const user = userRows[0];
    
    // Check if user has agent role
    const userRoles = JSON.parse(user.roles || '[]');
    const isAgent = userRoles.includes('agent');
    if (!isAgent) {
      return res.status(400).json({ error: 'user_not_agent', message: 'User is not an agent' });
    }

    const { definitions, values } = await QAgentProfiles.getAgentProfileWithDefinitions(userId);

    return res.json({
      user: {
        id: user.id,
        email: user.email,
        username: user.username,
        role: user.role,
      },
      definitions,
      values,
    });
  } catch (err) {
    logger.error('Failed to get agent profile', { err });
    return res.status(500).json({ error: 'get_profile_failed' });
  }
});

/**
 * PATCH /admin/agents/:userId/profile
 * Update a specific agent's profile values
 */
router.patch('/agents/:userId/profile', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const userId = Number(req.params.userId);
    if (!Number.isFinite(userId) || userId <= 0) {
      return res.status(400).json({ error: 'invalid_user_id' });
    }

    // Verify user exists and is an agent
    const userRows = await QUsers.getUserById(userId);
    if (!userRows.length || !userRows[0]) {
      return res.status(404).json({ error: 'user_not_found' });
    }
    const user = userRows[0];
    
    // Check if user has agent role
    const userRoles = JSON.parse(user.roles || '[]');
    const isAgent = userRoles.includes('agent');
    if (!isAgent) {
      return res.status(400).json({ error: 'user_not_agent', message: 'User is not an agent' });
    }

    const { values } = req.body;
    if (!values || typeof values !== 'object') {
      return res.status(400).json({ error: 'invalid_body', message: 'Expected { values: Record<string, string | null> }' });
    }

    // Validate that all field keys exist in definitions
    const definitions = await QAgentProfiles.getFieldDefinitions(false); // Include inactive for admin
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

    // Perform bulk upsert
    await QAgentProfiles.bulkUpsertAgentProfileValues(userId, values);

    // If tcs_agent_code was updated, evict the entire accreditation cache so the
    // new code takes effect on the agent's next products request without waiting
    // for the 30-minute TTL to expire.
    if ('tcs_agent_code' in values) {
      clearAccreditationCache();
    }

    await audit({
      actorId: String((req as any).user?.id),
      action: 'agent_profile.update',
      resourceType: 'user',
      resourceId: String(userId),
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { updatedFields: Object.keys(values) },
    });

    return res.json({ ok: true, updated: Object.keys(values) });
  } catch (err) {
    logger.error('Failed to update agent profile', { err });
    return res.status(500).json({ error: 'update_profile_failed' });
  }
});

/**
 * GET /admin/agents/with-profiles
 * List all agents with their profile completion status
 */
router.get('/agents/with-profiles', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    // Get all agents
    const agentRows = await QUsers.getUsersByRole('agent');
    
    // Get field definitions
    const definitions = await QAgentProfiles.getFieldDefinitions(true);
    const requiredFields = definitions.filter(d => d.required).map(d => d.field_key);

    // Get profiles for each agent
    const agents = await Promise.all(
      agentRows.map(async (agent: any) => {
        const values = await QAgentProfiles.getAgentProfileForPrefill(agent.id);
        
        // Calculate completion
        const totalFields = definitions.length;
        const filledFields = Object.keys(values).filter(k => values[k] !== null && values[k] !== '').length;
        const missingRequired = requiredFields.filter(k => !values[k] || values[k] === '');
        
        return {
          id: agent.id,
          email: agent.email,
          username: agent.username,
          profileCompletion: {
            total: totalFields,
            filled: filledFields,
            percentage: totalFields > 0 ? Math.round((filledFields / totalFields) * 100) : 0,
            missingRequired,
          },
        };
      })
    );

    return res.json({ agents });
  } catch (err) {
    logger.error('Failed to list agents with profiles', { err });
    return res.status(500).json({ error: 'list_agents_failed' });
  }
});

export default router;
