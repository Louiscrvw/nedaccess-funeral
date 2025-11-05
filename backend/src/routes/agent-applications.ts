import { Router } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/typeorm.ops.minimal';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { audit } from '../services/audit';
import { validateDropdownValue } from '../utils/validateDropdownValue';

const router = Router();

/**
 * Validate dropdown field values against lookup table
 * Returns array of errors for invalid dropdown values
 */
async function validateDropdownAnswers(
  answers: Record<string, any>,
  formDef: any
): Promise<Array<{ field: string; error: string }>> {
  const errors: Array<{ field: string; error: string }> = [];
  
  // Build a map of field keys to field definitions
  const fieldMap = new Map<string, any>();
  for (const section of formDef.sections || []) {
    if (!section.fields) continue;
    for (const field of section.fields) {
      fieldMap.set(`${section.key}.${field.key}`, field);
    }
  }
  
  // Validate each answer
  for (const [key, value] of Object.entries(answers)) {
    const field = fieldMap.get(key);
    if (!field) continue; // Unknown field, will be caught by key validation
    
    // Only validate dropdown fields with optionsCategory
    if (field.type === 'dropdown' && field.optionsCategory) {
      const isValid = await validateDropdownValue(field.optionsCategory, value);
      if (!isValid) {
        errors.push({
          field: key,
          error: `Invalid value "${value}" for dropdown category "${field.optionsCategory}"`
        });
      }
    }
  }
  
  return errors;
}

// GET /agent-applications - List agent's applications
router.get('/agent-applications', requireAuth, requireAgentOrOwner(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    const applications = await AppDataSource.query(`
      SELECT 
        aa.id,
        aa.status,
        aa.submitted_at,
        aa.created_at,
        aa.updated_at,
        u.email as client_email,
        u.cell_phone as client_phone,
        p.name as product_name,
        p.key_slug as product_key
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      WHERE aa.agent_id = @0 AND u.onboarded_by_agent_id = @0
      ORDER BY aa.created_at DESC
    `, [userId]);

    return res.json({ applications });
  } catch (error) {
    console.error('Error fetching agent applications:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agent-applications/:id - Get specific agent application
router.get('/agent-applications/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const applicationId = req.params.id;
    const userId = req.user?.id;
    const userRoles = req.user?.roles || [];
    const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
    
    // Admin/ops users can view any application, agents can only view their own
    const whereClause = isAdminOrOps 
      ? 'WHERE aa.id = @0'
      : 'WHERE aa.id = @0 AND aa.agent_id = @1 AND u.onboarded_by_agent_id = @1';
    
    const params = isAdminOrOps ? [applicationId] : [applicationId, userId];
    
    const application = await AppDataSource.query(`
      SELECT 
        aa.id,
        aa.status,
        aa.submitted_at,
        aa.created_at,
        aa.updated_at,
        aa.notes,
        u.id as client_id,
        u.email as client_email,
        u.cell_phone as client_phone,
        p.id as product_id,
        p.name as product_name,
        p.key_slug as product_key
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      ${whereClause}
    `, params);

    if (!application.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }

    // Get answers for this application
    const answers = await AppDataSource.query(`
      SELECT field_key, field_value
      FROM agent_application_answers
      WHERE application_id = @0
      ORDER BY field_key
    `, [applicationId]);

    // Convert answers to object
    const answersObj: Record<string, any> = {};
    answers.forEach((answer: any) => {
      try {
        answersObj[answer.field_key] = JSON.parse(answer.field_value);
      } catch {
        answersObj[answer.field_key] = answer.field_value;
      }
    });

    return res.json({
      application: {
        ...application[0],
        answers: answersObj
      }
    });
  } catch (error) {
    console.error('Error fetching agent application:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// POST /agent-applications - Create new application
const createApplicationSchema = z.object({
  clientId: z.coerce.number().int().positive(),
  productId: z.coerce.number().int().positive(),
  answers: z.record(z.string(), z.any())
});

router.post('/agent-applications', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = createApplicationSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientId, productId, answers } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    
    // Verify client belongs to agent
    const client = await AppDataSource.query(`
      SELECT TOP 1 id FROM users 
      WHERE id = @0 AND onboarded_by_agent_id = @1
    `, [clientId, userId]);
    
    if (!client.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Get active form definition for product
    // Try agent_form_definitions first, fallback to form_definitions
    let formDef = await AppDataSource.query(`
      SELECT TOP 1 id FROM agent_form_definitions 
      WHERE product_id = @0 AND is_active = 1
      ORDER BY version DESC
    `, [productId]);
    
    // Fallback to form_definitions if agent_form_definitions doesn't exist or has no results
    if (!formDef.length) {
      formDef = await AppDataSource.query(`
        SELECT TOP 1 id FROM form_definitions 
        WHERE product_id = @0 AND is_active = 1
        ORDER BY version DESC
      `, [productId]);
    }
    
    if (!formDef.length) {
      return res.status(404).json({ error: 'form_definition_not_found' });
    }
    
    const formDefinitionId = formDef[0].id;
    
    // Create application
    const appResult = await AppDataSource.query(`
      INSERT INTO agent_applications (agent_id, client_id, product_id, form_definition_id, status)
      OUTPUT INSERTED.id
      VALUES (@0, @1, @2, @3, 'DRAFT')
    `, [userId, clientId, productId, formDefinitionId]);
    
    const applicationId = appResult[0]?.id;
    
    // Validate and insert answers
    if (Object.keys(answers).length > 0) {
      // Get form definition for validation
      // Try agent_form_definitions first, fallback to form_definitions
      let formDefRow = await AppDataSource.query(`
        SELECT TOP 1 json_schema 
        FROM agent_form_definitions 
        WHERE id = @0
      `, [formDefinitionId]);
      
      // Fallback to form_definitions if agent_form_definitions doesn't have it
      if (!formDefRow.length) {
        formDefRow = await AppDataSource.query(`
          SELECT TOP 1 json_schema 
          FROM form_definitions 
          WHERE id = @0
        `, [formDefinitionId]);
      }
      
      if (!formDefRow.length) {
        throw new Error('Form definition not found');
      }
      
      const formDef = JSON.parse(formDefRow[0].json_schema);
      const validKeys = new Set<string>();
      
      // Build valid field key set from form definition (section.field format)
      for (const section of formDef.sections || []) {
        if (!section.fields) continue; // Skip sections without fields (e.g., T&Cs)
        for (const field of section.fields) {
          validKeys.add(`${section.key}.${field.key}`);
        }
      }
      
      // Validate all answer keys
      const invalidKeys: string[] = [];
      for (const key of Object.keys(answers)) {
        if (!validKeys.has(key)) {
          invalidKeys.push(key);
        }
      }
      
      if (invalidKeys.length > 0) {
        throw new Error(`Invalid field keys (must use 'section.field' format): ${invalidKeys.join(', ')}. Valid keys example: ${Array.from(validKeys).slice(0, 5).join(', ')}`);
      }
      
      // Validate dropdown values
      const dropdownErrors = await validateDropdownAnswers(answers, formDef);
      if (dropdownErrors.length > 0) {
        throw new Error(`Dropdown validation failed: ${dropdownErrors.map(e => `${e.field}: ${e.error}`).join('; ')}`);
      }
      
      // Insert answers
      for (const [key, value] of Object.entries(answers)) {
        await AppDataSource.query(`
          INSERT INTO agent_application_answers (application_id, field_key, field_value)
          VALUES (@0, @1, @2)
        `, [applicationId, key, JSON.stringify(value)]);
      }
    }
    
    await audit({ 
      actorId: String(userId), 
      action: 'agent.application.create', 
      resourceType: 'agent_application', 
      resourceId: String(applicationId), 
      applicationId: null, 
      ip: req.ip || null, 
      meta: { clientId, productId, answerCount: Object.keys(answers).length } 
    });
    
    return res.status(201).json({ 
      id: applicationId, 
      clientId, 
      productId, 
      status: 'DRAFT' 
    });
  } catch (error) {
    console.error('Error creating agent application:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agent-applications/:id - Get application details (DUPLICATE - should be removed)
// Note: This route is unreachable due to duplicate definition above, but fixing it anyway
router.get('/agent-applications/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const applicationId = req.params.id;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    const userRoles = req.user?.roles || [];
    const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
    
    // Admin/ops users can view any application, agents can only view their own
    const whereClause = isAdminOrOps 
      ? 'WHERE aa.id = @0'
      : 'WHERE aa.id = @0 AND aa.agent_id = @1 AND u.onboarded_by_agent_id = @1';
    
    const params = isAdminOrOps ? [applicationId] : [applicationId, userId];
    
    // Get application with client and product details
    // Try to get with agent_form_definitions first
    let application = await AppDataSource.query(`
      SELECT 
        aa.id,
        aa.status,
        aa.submitted_at,
        aa.rejection_reason,
        aa.notes,
        aa.created_at,
        aa.updated_at,
        u.email as client_email,
        u.cell_phone as client_phone,
        p.name as product_name,
        p.key_slug as product_key,
        afd.json_schema
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      JOIN products p ON p.id = aa.product_id
      LEFT JOIN agent_form_definitions afd ON afd.id = aa.form_definition_id
      ${whereClause}
    `, params);
    
    // If no json_schema from agent_form_definitions, try form_definitions
    if (application.length && !application[0].json_schema) {
      const formDef = await AppDataSource.query(`
        SELECT json_schema
        FROM form_definitions
        WHERE id = (SELECT form_definition_id FROM agent_applications WHERE id = @0)
      `, [applicationId]);
      
      if (formDef.length) {
        application[0].json_schema = formDef[0].json_schema;
      }
    }
    
    if (!application.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // Get answers
    const answers = await AppDataSource.query(`
      SELECT field_key, field_value
      FROM agent_application_answers
      WHERE application_id = @0
    `, [applicationId]);
    
    const answersObj = answers.reduce((acc: Record<string, any>, answer: any) => {
      acc[answer.field_key] = JSON.parse(answer.field_value);
      return acc;
    }, {} as Record<string, any>);
    
    return res.json({ 
      ...application[0], 
      answers: answersObj 
    });
  } catch (error) {
    console.error('Error fetching agent application:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// PUT /agent-applications/:id - Update application
const updateApplicationSchema = z.object({
  answers: z.record(z.string(), z.any()).optional(),
  status: z.enum(['DRAFT', 'SUBMITTED']).optional(),
  notes: z.string().optional()
});

router.put('/agent-applications/:id', requireAuth, requireAgentOrOwner(), async (req, res) => {
  const parse = updateApplicationSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { answers, status, notes } = parse.data;
  const applicationId = req.params.id;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user?.id;
    
    // Verify application belongs to agent
    const application = await AppDataSource.query(`
      SELECT TOP 1 aa.id, aa.status, aa.product_id 
      FROM agent_applications aa
      JOIN users u ON u.id = aa.client_id
      WHERE aa.id = @0 AND aa.agent_id = @1 AND u.onboarded_by_agent_id = @1
    `, [applicationId, userId]);
    
    if (!application.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const currentStatus = application[0].status;
    
    // Can't update submitted applications
    if (currentStatus === 'SUBMITTED') {
      return res.status(409).json({ error: 'application_already_submitted' });
    }
    
    // Update application and answers within a transaction
    const qr = AppDataSource.createQueryRunner();
    await qr.connect();
    await qr.startTransaction();
    
    try {
      // Update application
      const updateFields = [];
      const updateValues = [];
      let paramIndex = 0;
      
      if (status) {
        updateFields.push(`status = @${paramIndex}`);
        updateValues.push(status);
        paramIndex++;
        
        if (status === 'SUBMITTED') {
          updateFields.push(`submitted_at = GETUTCDATE()`);
        }
      }
      
      if (notes !== undefined) {
        updateFields.push(`notes = @${paramIndex}`);
        updateValues.push(notes);
        paramIndex++;
      }
      
      if (updateFields.length > 0) {
        updateFields.push(`updated_at = GETUTCDATE()`);
        updateValues.push(applicationId, userId);
        
        await qr.query(`
          UPDATE agent_applications 
          SET ${updateFields.join(', ')}
          WHERE id = @${paramIndex} AND agent_id = @${paramIndex + 1}
        `, updateValues);
      }
      
      // Update answers if provided
      if (answers) {
        // Validate all answer keys against form definition before saving
        const productId = application[0].product_id;
        // Try agent_form_definitions first, fallback to form_definitions
        let formDefRows = await qr.query(`
          SELECT TOP 1 json_schema 
          FROM agent_form_definitions 
          WHERE product_id = @0 AND is_active = 1
          ORDER BY version DESC
        `, [productId]);
        
        // Fallback to form_definitions if agent_form_definitions doesn't exist or has no results
        if (!formDefRows.length) {
          formDefRows = await qr.query(`
            SELECT TOP 1 json_schema 
            FROM form_definitions 
            WHERE product_id = @0 AND is_active = 1
            ORDER BY version DESC
          `, [productId]);
        }
        
        if (!formDefRows.length) {
          throw new Error('Form definition not found');
        }
        
        const formDef = JSON.parse(formDefRows[0].json_schema);
        const validKeys = new Set<string>();
        
        // Build valid field key set from form definition (section.field format)
        for (const section of formDef.sections || []) {
          if (!section.fields) continue; // Skip sections without fields (e.g., T&Cs)
          for (const field of section.fields) {
            validKeys.add(`${section.key}.${field.key}`);
          }
        }
        
        // Validate all answer keys
        const invalidKeys: string[] = [];
        for (const key of Object.keys(answers)) {
          if (!validKeys.has(key)) {
            invalidKeys.push(key);
          }
        }
        
        if (invalidKeys.length > 0) {
          throw new Error(`Invalid field keys (must use 'section.field' format): ${invalidKeys.join(', ')}. Valid keys: ${Array.from(validKeys).slice(0, 10).join(', ')}...`);
        }
        
        // Validate dropdown values
        const dropdownErrors = await validateDropdownAnswers(answers, formDef);
        if (dropdownErrors.length > 0) {
          throw new Error(`Dropdown validation failed: ${dropdownErrors.map(e => `${e.field}: ${e.error}`).join('; ')}`);
        }
        
        // Delete existing answers
        await qr.query(`
          DELETE FROM agent_application_answers 
          WHERE application_id = @0
        `, [applicationId]);
        
        // Insert new answers
        if (Object.keys(answers).length > 0) {
          // Use individual INSERT statements for each answer to avoid parameter indexing issues
          for (const [key, value] of Object.entries(answers)) {
            await qr.query(`
              INSERT INTO agent_application_answers (application_id, field_key, field_value)
              VALUES (@0, @1, @2)
            `, [applicationId, key, JSON.stringify(value)]);
          }
        }
      }
      
      await qr.commitTransaction();
      
      // Audit log after successful transaction commit
      await audit({ 
        actorId: String(userId), 
        action: 'agent.application.update', 
        resourceType: 'agent_application', 
        resourceId: String(applicationId), 
        applicationId: null, 
        ip: req.ip || null, 
        meta: { 
          updatedFields: Object.keys(parse.data),
          newStatus: status,
          answerCount: answers ? Object.keys(answers).length : undefined
        } 
      });
      
      // Return meaningful response
      const response: any = { 
        success: true,
        applicationId: Number(applicationId),
        updated: true,
        statusUpdated: !!status,
        answersUpdated: !!answers
      };
      
      return res.json(response);
    } catch (e) {
      await qr.rollbackTransaction();
      throw e;
    } finally {
      await qr.release();
    }
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'update_failed' });
  }
});

export default router;
