import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { audit } from '../services/audit';
import { filterFormSchema, type FilterContext } from '../services/formFilter';
import { forms as QForms, products as QProducts, applications as QApplications, applicationAnswers as QApplicationAnswers } from '../queries';

const router = Router();

// GET /agent-forms - List available form definitions for agents
router.get('/agent-forms', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  try {
    const forms = await QForms.listAgentFormDefinitions();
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
router.get('/agent-forms/:id', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const formId = req.params.id;
  const applicationIdParam = req.query.applicationId as string | undefined;
  const statusParam = req.query.status as string | undefined;
  
  try {
    const form = await QForms.getAgentFormDefinitionById(String(formId));
    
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
      
      // Fetch application (unified table - check if it's an agent application)
      const app = await QApplications.getApplicationByIdWithFields(
        applicationId,
        'id, status, application_type'
      );
      
      if (app && app.application_type === 'AGENT') {
        // Get answers for the application
        const answers = await QApplicationAnswers.getApplicationScalarAnswers(applicationId, 'application_answers');
        const answersObj: Record<string, any> = {};
        for (const a of answers) {
          try {
            answersObj[a.field_key] = JSON.parse(a.field_value);
          } catch {
            answersObj[a.field_key] = a.field_value;
          }
        }
        
        context.appId = applicationId;
        context.appStatus = statusParam || app.status;
        context.formData = answersObj;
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

router.post('/agent-forms', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const parse = createFormSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { productId, version = 1, title, description, schema } = parse.data;
  
  try {
    const userId = req.user?.id;
    
    // Verify product exists - checkProductExists expects key_slug, so use getProductKeyById
    const product = await QProducts.getProductKeyById(productId);
    if (!product.length) {
      return res.status(404).json({ error: 'product_not_found' });
    }
    
    // Check if version already exists
    const existingVersion = await QForms.checkAgentFormDefinitionVersionExists(productId, version);
    
    if (existingVersion.length) {
      return res.status(409).json({ error: 'version_already_exists' });
    }
    
    // Validate schema has targetAudience
    if (!schema.targetAudience || !['user', 'agent', 'both'].includes(schema.targetAudience as string)) {
      return res.status(400).json({ error: 'invalid_schema', message: 'Schema must include targetAudience field with value "user", "agent", or "both"' });
    }
    
    const result = await QForms.insertAgentFormDefinition({
      productId,
      version,
      jsonSchema: JSON.stringify(schema),
      title,
      description: description || null
    });
    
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

router.put('/agent-forms/:id', requireAuth, requirePermission('agents.manage'), async (req, res) => {
  const parse = updateFormSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { title, description, schema, isActive } = parse.data;
  const formId = req.params.id;
  
  try {
    const userId = req.user?.id;
    
    // Verify form exists
    const existing = await QForms.checkAgentFormDefinitionExists(String(formId));
    
    if (!existing.length) {
      return res.status(404).json({ error: 'form_not_found' });
    }
    
    // Validate schema if provided
    if (schema) {
      if (!schema.targetAudience || !['user', 'agent', 'both'].includes(schema.targetAudience as string)) {
        return res.status(400).json({ error: 'invalid_schema', message: 'Schema must include targetAudience field with value "user", "agent", or "both"' });
      }
    }
    
    const updateFields: {
      title?: string;
      description?: string | null;
      jsonSchema?: string;
      isActive?: number;
    } = {};
    
    if (title !== undefined) {
      updateFields.title = title;
    }
    if (description !== undefined) {
      updateFields.description = description || null;
    }
    if (schema !== undefined) {
      updateFields.jsonSchema = JSON.stringify(schema);
    }
    if (isActive !== undefined) {
      updateFields.isActive = isActive ? 1 : 0;
    }
    
    if (Object.keys(updateFields).length === 0) {
      return res.status(400).json({ error: 'no_fields_to_update' });
    }
    
    await QForms.updateAgentFormDefinition(String(formId), updateFields);
    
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
