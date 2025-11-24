import { Router } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/typeorm.ops';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { audit } from '../services/audit';
import { filterFormSchema, type FilterContext } from '../services/formFilter';

const router = Router();

// GET /agent-forms - List available form definitions for agents
router.get('/agent-forms', requireAuth, requireAgentOrOwner(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const forms = await AppDataSource.query(`
      SELECT 
        afd.id,
        afd.product_id,
        afd.version,
        afd.title,
        afd.description,
        afd.is_active,
        afd.created_at,
        p.name as product_name,
        p.key_slug as product_key
      FROM agent_form_definitions afd
      JOIN products p ON p.id = afd.product_id
      WHERE afd.is_active = 1
      ORDER BY p.name, afd.version DESC
    `);

    return res.json({ forms });
  } catch (error) {
    console.error('Error fetching agent forms:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agent-forms/:id - Get specific form definition with optional filtering
// Query params:
//   - applicationId: filter form based on application context (optional)
//   - status: override status for filtering (optional, defaults to application.status or 'DRAFT')
router.get('/agent-forms/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const formId = req.params.id;
  const applicationIdParam = req.query.applicationId as string | undefined;
  const statusParam = req.query.status as string | undefined;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const form = await AppDataSource.query(`
      SELECT 
        afd.id,
        afd.product_id,
        afd.version,
        afd.json_schema,
        afd.title,
        afd.description,
        afd.is_active,
        afd.created_at,
        p.name as product_name,
        p.key_slug as product_key
      FROM agent_form_definitions afd
      JOIN products p ON p.id = afd.product_id
      WHERE afd.id = @0 AND afd.is_active = 1
    `, [formId]);
    
    if (!form.length) {
      return res.status(404).json({ error: 'form_not_found' });
    }
    
    const formData = form[0];
    let jsonSchema = JSON.parse(formData.json_schema);
    
    // Build filter context
    const context: FilterContext = {
      userRoles: req.user?.roles || [],
      formData: {},
    };
    
    // If applicationId is provided, fetch application data for context
    if (applicationIdParam) {
      const applicationId = Number(applicationIdParam);
      
      // Fetch agent application
      const agentApps = await AppDataSource.query(`
        SELECT id, status, answers
        FROM agent_applications
        WHERE id = @0
      `, [applicationId]);
      
      if (agentApps.length > 0) {
        const application = agentApps[0];
        context.appId = applicationId;
        context.appStatus = statusParam || application.status;
        context.formData = application.answers || {};
      }
    }
    
    // Apply status override if provided without applicationId
    if (statusParam && !applicationIdParam) {
      context.appStatus = statusParam;
    }
    
    // If no context provided, default to DRAFT status (backward compatible)
    if (!context.appStatus) {
      context.appStatus = 'DRAFT';
    }
    
    // Filter the form schema based on context
    jsonSchema = filterFormSchema(jsonSchema, context);
    
    return res.json({ 
      id: formData.id,
      productId: formData.product_id,
      version: formData.version,
      title: formData.title,
      description: formData.description,
      productName: formData.product_name,
      productKey: formData.product_key,
      schema: jsonSchema
    });
  } catch (error) {
    console.error('Error fetching agent form:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agent-forms - Create new form definition (admin only)
const createFormSchema = z.object({
  productId: z.number().int().positive(),
  version: z.number().int().positive().optional(),
  title: z.string().min(1).max(200),
  description: z.string().optional(),
  schema: z.record(z.string(), z.any())
});

router.post('/agent-forms', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = createFormSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { productId, version = 1, title, description, schema } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    
    // Verify product exists
    const product = await AppDataSource.query(`
      SELECT TOP 1 id FROM products WHERE id = @0
    `, [productId]);
    
    if (!product.length) {
      return res.status(404).json({ error: 'product_not_found' });
    }
    
    // Check if version already exists
    const existingVersion = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_form_definitions 
      WHERE product_id = @0 AND version = @1
    `, [productId, version]);
    
    if (existingVersion.length) {
      return res.status(409).json({ error: 'version_already_exists' });
    }
    
    // Validate schema has targetAudience
    if (!schema.targetAudience || !['user', 'agent', 'both'].includes(schema.targetAudience as string)) {
      return res.status(400).json({ error: 'invalid_schema', message: 'Schema must include targetAudience field with value "user", "agent", or "both"' });
    }
    
    const result = await AppDataSource.query(`
      INSERT INTO agent_form_definitions (product_id, version, json_schema, title, description)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, @4)
    `, [productId, version, JSON.stringify(schema), title, description || null]);
    
    const formId = result[0]?.id;
    
    await audit({ 
      actorId: String(userId), 
      action: 'agent.form.create', 
      resourceType: 'agent_form_definition', 
      resourceId: String(formId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: { productId, version, title } 
    });
    
    return res.status(201).json({ 
      id: formId, 
      productId, 
      version, 
      title, 
      description 
    });
  } catch (error) {
    console.error('Error creating agent form:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// PUT /agent-forms/:id - Update form definition (admin only)
const updateFormSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().optional(),
  schema: z.record(z.string(), z.any()).optional(),
  isActive: z.boolean().optional()
});

router.put('/agent-forms/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = updateFormSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { title, description, schema, isActive } = parse.data;
  const formId = req.params.id;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    
    // Verify form exists
    const existing = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_form_definitions WHERE id = @0
    `, [formId]);
    
    if (!existing.length) {
      return res.status(404).json({ error: 'form_not_found' });
    }
    
    // Validate schema if provided
    if (schema) {
      if (!schema.targetAudience || !['user', 'agent', 'both'].includes(schema.targetAudience as string)) {
        return res.status(400).json({ error: 'invalid_schema', message: 'Schema must include targetAudience field with value "user", "agent", or "both"' });
      }
    }
    
    const updateFields = [];
    const updateValues = [];
    let paramIndex = 0;
    
    if (title) {
      updateFields.push(`title = @${paramIndex}`);
      updateValues.push(title);
      paramIndex++;
    }
    
    if (description !== undefined) {
      updateFields.push(`description = @${paramIndex}`);
      updateValues.push(description);
      paramIndex++;
    }
    
    if (schema) {
      updateFields.push(`json_schema = @${paramIndex}`);
      updateValues.push(JSON.stringify(schema));
      paramIndex++;
    }
    
    if (isActive !== undefined) {
      updateFields.push(`is_active = @${paramIndex}`);
      updateValues.push(isActive ? 1 : 0);
      paramIndex++;
    }
    
    if (updateFields.length === 0) {
      return res.status(400).json({ error: 'no_fields_to_update' });
    }
    
    updateFields.push(`updated_at = GETUTCDATE()`);
    updateValues.push(formId);
    
    await AppDataSource.query(`
      UPDATE agent_form_definitions 
      SET ${updateFields.join(', ')}
      WHERE id = @${paramIndex}
    `, updateValues);
    
    await audit({ 
      actorId: String(userId), 
      action: 'agent.form.update', 
      resourceType: 'agent_form_definition', 
      resourceId: String(formId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: { updatedFields: Object.keys(parse.data) } 
    });
    
    return res.json({ success: true });
  } catch (error) {
    console.error('Error updating agent form:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

export default router;
