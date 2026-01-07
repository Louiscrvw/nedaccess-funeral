import { Router } from 'express';
import { z } from 'zod';
import { AppDataSource } from '../config/typeorm.ops';
import { requireAuth } from '../middleware/auth';
import { requireAgentOrOwner } from '../middleware/agent';
import { rateLimit } from '../middleware/rateLimit';
import { audit } from '../services/audit';
import { validateDropdownValue } from '../utils/validateDropdownValue';
import { getAllowedFieldKeys, validateFieldKeys, buildFieldValidationError, type FilterContext } from '../services/formFilter';
import { agentApplications as QAgentApplications } from '../queries';
import { forms as QForms } from '../queries';
import { users as QUsers } from '../queries';
import { applicationSections as QApplicationSections } from '../queries';

const router = Router();

// Rate limiters for agent application endpoints
// More generous for authenticated agents who need to save frequently during form filling
const readLimiter = rateLimit({ 
  windowMs: 60_000, // 1 minute
  max: 60, // 60 requests per minute (generous for authenticated users)
  skipAuthenticated: false, // Apply to all, but with burst allowance
  burstMultiplier: 5, // Authenticated users get 300 requests per minute in bursts
  message: 'Too many requests. Please wait a moment before trying again.'
});

const writeLimiter = rateLimit({ 
  windowMs: 60_000, // 1 minute
  max: 30, // 30 requests per minute base
  skipAuthenticated: false,
  burstMultiplier: 10, // Authenticated users get 300 requests per minute in bursts (for auto-save)
  message: 'Too many save requests. Please wait a moment before trying again.'
});

const createLimiter = rateLimit({ 
  windowMs: 60_000, // 1 minute
  max: 10, // 10 creates per minute
  message: 'Too many application creation requests. Please wait before creating another application.'
});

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
router.get('/agent-applications', requireAuth, readLimiter, requireAgentOrOwner(), async (req, res) => {
  try {
    const userId = req.user!.id;
    const applications = await QAgentApplications.listAgentApplicationsByAgentId(userId);

    return res.json({ applications });
  } catch (error) {
    console.error('Error fetching agent applications:', error);
    return res.status(500).json({ error: 'internal_error' });
  }
});

// GET /agent-applications/:id - Get specific agent application
router.get('/agent-applications/:id', requireAuth, readLimiter, requireAgentOrOwner(), async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    const userId = req.user!.id;
    const userRoles = req.user?.roles || [];
    const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
    
    const application = await QAgentApplications.getAgentApplicationWithDetails(
      applicationId,
      userId,
      isAdminOrOps
    );

    if (!application.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }

    // Get answers for this application
    const answers = await QAgentApplications.getAgentApplicationAnswers(applicationId);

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

router.post('/agent-applications', requireAuth, createLimiter, requireAgentOrOwner(), async (req, res) => {
  const parse = createApplicationSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { clientId, productId, answers } = parse.data;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user!.id;
    
    // Verify client belongs to agent
    const client = await QUsers.verifyClientBelongsToAgent(clientId, userId);
    
    if (!client.length) {
      return res.status(404).json({ error: 'client_not_found' });
    }
    
    // Get active form definition for product
    // Try agent_form_definitions first, fallback to form_definitions
    let formDef = await QForms.getActiveAgentFormDefinitionByProductId(productId);
    
    // Fallback to form_definitions if agent_form_definitions doesn't exist or has no results
    if (!formDef.length) {
      formDef = await QForms.getActiveFormDefinitionByProductId(productId);
    }
    
    if (!formDef.length) {
      return res.status(404).json({ error: 'form_definition_not_found' });
    }
    
    const formDefinitionId = formDef[0].id;
    
    // Create application
    const appResult = await QAgentApplications.createAgentApplication({
      agentId: userId!,
      clientId,
      productId,
      formDefinitionId
    });
    
    const applicationId = appResult[0]?.id;
    
    // Validate and insert answers
    if (Object.keys(answers).length > 0) {
      // Get form definition for validation
      // Try agent_form_definitions first, fallback to form_definitions
      let formDefRow = await QForms.getAgentFormDefinitionSchema(formDefinitionId);
      
      // Fallback to form_definitions if agent_form_definitions doesn't have it
      if (!formDefRow.length) {
        formDefRow = await QForms.getFormDefinitionSchema(formDefinitionId);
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
      
      // System-level fields that are allowed but not in form definition
      // These are used for workflow visibility conditions (app.status, app.id, etc.)
      const systemFields = new Set<string>([
        'app.status',
        'app.id',
        'app.created_at',
        'app.updated_at',
      ]);
      
      // Validate all answer keys
      const invalidKeys: string[] = [];
      for (const key of Object.keys(answers)) {
        if (!validKeys.has(key) && !systemFields.has(key)) {
          invalidKeys.push(key);
        }
      }
      
      if (invalidKeys.length > 0) {
        throw new Error(`Invalid field keys (must use 'section.field' format): ${invalidKeys.join(', ')}. Valid keys example: ${Array.from(validKeys).slice(0, 5).join(', ')}`);
      }
      
      // WORKFLOW-BASED FIELD VALIDATION
      // New applications are always DRAFT, validate fields are allowed in DRAFT state
      const context: FilterContext = {
        appStatus: 'DRAFT',
        appId: applicationId,
        userRoles: req.user?.roles || [],
        formData: answers,
      };
      
      // Get allowed field keys based on DRAFT workflow state
      const allowedKeys = getAllowedFieldKeys(formDef, context);
      
      // Validate submitted fields against allowed keys
      const submittedKeys = Object.keys(answers);
      const disallowedKeys = validateFieldKeys(submittedKeys, allowedKeys);
      
      if (disallowedKeys.length > 0) {
        // Build detailed error response
        const errorDetails = buildFieldValidationError(
          disallowedKeys,
          'DRAFT',
          formDef
        );
        
        // Delete the just-created application before returning error
        await QAgentApplications.deleteAgentApplication(applicationId);
        
        return res.status(403).json(errorDetails);
      }
      
      // Validate dropdown values
      const dropdownErrors = await validateDropdownAnswers(answers, formDef);
      if (dropdownErrors.length > 0) {
        throw new Error(`Dropdown validation failed: ${dropdownErrors.map(e => `${e.field}: ${e.error}`).join('; ')}`);
      }
      
      // Insert answers
      for (const [key, value] of Object.entries(answers)) {
        await QAgentApplications.insertAgentApplicationAnswer(
          applicationId,
          key,
          JSON.stringify(value)
        );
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
  const applicationId = Number(req.params.id);
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user!.id;
    const userRoles = req.user?.roles || [];
    const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
    
    // Admin/ops users can view any application, agents can only view their own
    // Get application with client and product details
    // Try to get with agent_form_definitions first
    let application = await QAgentApplications.getAgentApplicationWithFormDefinition(
      applicationId,
      userId,
      isAdminOrOps
    );
    
    // If no json_schema from agent_form_definitions, try form_definitions
    if (application.length && !application[0].json_schema) {
      const formDef = await QForms.getFormDefinitionSchemaByAgentApplicationId(applicationId);
      
      if (formDef.length) {
        application[0].json_schema = formDef[0].json_schema;
      }
    }
    
    if (!application.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    // Get answers
    const answers = await QAgentApplications.getAgentApplicationAnswers(applicationId);
    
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

router.put('/agent-applications/:id', requireAuth, writeLimiter, requireAgentOrOwner(), async (req, res) => {
  const parse = updateApplicationSchema.safeParse(req.body);
  if (!parse.success) return res.status(400).json({ error: 'invalid_body', details: parse.error.format() });
  
  const { answers, status, notes } = parse.data;
  const applicationId = Number(req.params.id);
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const userId = req.user!.id;
    
    // Verify application belongs to agent
    const application = await QAgentApplications.getAgentApplicationForUpdate(applicationId, userId);
    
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
      if (status || notes !== undefined) {
        const updates: { status?: string; notes?: string } = {};
        if (status !== undefined && status !== null) updates.status = status;
        if (notes !== undefined && notes !== null) updates.notes = notes;
        await QAgentApplications.updateAgentApplication(
          applicationId,
          userId,
          updates,
          qr
        );
      }
      
      // Get form definition for validation and policy generation
      let formDef: any = null;
      if (answers || status === 'SUBMITTED') {
        // Validate all answer keys against form definition before saving
        const productId = application[0].product_id;
        // Try agent_form_definitions first, fallback to form_definitions
        let formDefRows = await QForms.getActiveAgentFormDefinitionByProductId(productId);
        
        // Fallback to form_definitions if agent_form_definitions doesn't exist or has no results
        if (!formDefRows.length) {
          formDefRows = await QForms.getActiveFormDefinitionByProductId(productId);
        }
        
        if (!formDefRows.length) {
          throw new Error('Form definition not found');
        }
        
        // Get form definition schema
        let formDefSchemaRow = await QForms.getAgentFormDefinitionSchema(formDefRows[0].id);
        if (!formDefSchemaRow.length) {
          formDefSchemaRow = await QForms.getFormDefinitionSchema(formDefRows[0].id);
        }
        
        if (!formDefSchemaRow.length) {
          throw new Error('Form definition schema not found');
        }
        
        formDef = JSON.parse(formDefSchemaRow[0].json_schema);
      }
      
      // Update answers if provided
      if (answers && formDef) {

        // Validate funeral cover specific rules ONLY on submission
        if (status === 'SUBMITTED') {
          const { validateFuneralCover } = await import('../validation/formSchema');
          const funeralErrors = validateFuneralCover(answers, formDef.productKey);
          if (funeralErrors.length > 0) {
            throw new Error(`Funeral cover validation failed: ${funeralErrors.join('; ')}`);
          }
        }
        
        const validKeys = new Set<string>();
        
        // Build valid field key set from form definition (section.field format)
        for (const section of formDef.sections || []) {
          if (!section.fields) continue; // Skip sections without fields (e.g., T&Cs)
          for (const field of section.fields) {
            validKeys.add(`${section.key}.${field.key}`);
          }
        }
        
        // System-level fields that are allowed but not in form definition
        // These are used for workflow visibility conditions (app.status, app.id, etc.)
        const systemFields = new Set<string>([
          'app.status',
          'app.id',
          'app.created_at',
          'app.updated_at',
        ]);
        
        // Validate all answer keys
        const invalidKeys: string[] = [];
        for (const key of Object.keys(answers)) {
          if (!validKeys.has(key) && !systemFields.has(key)) {
            invalidKeys.push(key);
          }
        }
        
        if (invalidKeys.length > 0) {
          throw new Error(`Invalid field keys (must use 'section.field' format): ${invalidKeys.join(', ')}. Valid keys: ${Array.from(validKeys).slice(0, 10).join(', ')}...`);
        }
        
        // WORKFLOW-BASED FIELD VALIDATION
        // Validate that submitted fields are allowed in current application state
        // Fetch current application status (answers are in separate table)
        const currentAppStatus = await QAgentApplications.getAgentApplicationStatus(applicationId, qr);
        const currentAnswersRows = await QAgentApplications.getAgentApplicationAnswers(applicationId);
        
        // Build current answers object
        const currentAnswers: Record<string, any> = {};
        for (const row of currentAnswersRows) {
          try {
            currentAnswers[row.field_key] = JSON.parse(row.field_value);
          } catch {
            currentAnswers[row.field_key] = row.field_value;
          }
        }
        
        const mergedAnswers = { ...currentAnswers, ...answers };
        
        const context: FilterContext = {
          appStatus: currentStatus,
          appId: Number(applicationId),
          userRoles: req.user?.roles || [],
          formData: mergedAnswers,
        };
        
        // Get allowed field keys based on current workflow state
        const allowedKeys = getAllowedFieldKeys(formDef, context);
        
        // Validate submitted fields against allowed keys
        const submittedKeys = Object.keys(answers);
        const disallowedKeys = validateFieldKeys(submittedKeys, allowedKeys);
        
        if (disallowedKeys.length > 0) {
          // Build detailed error response
          const errorDetails = buildFieldValidationError(
            disallowedKeys,
            currentStatus,
            formDef
          );
          
          await qr.rollbackTransaction();
          return res.status(403).json(errorDetails);
        }
        
        // Validate dropdown values
        const dropdownErrors = await validateDropdownAnswers(answers, formDef);
        if (dropdownErrors.length > 0) {
          throw new Error(`Dropdown validation failed: ${dropdownErrors.map(e => `${e.field}: ${e.error}`).join('; ')}`);
        }
        
        // Delete existing answers
        await QAgentApplications.deleteAgentApplicationAnswers(applicationId, qr);
        
        // Insert new answers
        if (Object.keys(answers).length > 0) {
          // Use individual INSERT statements for each answer to avoid parameter indexing issues
          for (const [key, value] of Object.entries(answers)) {
            await QAgentApplications.insertAgentApplicationAnswer(
              applicationId,
              key,
              JSON.stringify(value),
              qr
            );
          }
        }
      }
      
      // Auto-generate policy entries for Funeral Cover if being submitted
      if (status === 'SUBMITTED' && formDef && formDef.productKey === 'funeral_cover' && answers) {
        const { calculatePolicySplit, generatePolicyNumbers } = await import('../services/funeralPolicyService');
        
        // Determine plan type and total amount from answers
        let totalAmount = 0;
        let planType: string | null = null;
        
        if (answers['plan_selection.individual_plan'] && answers['plan_selection.individual_cover']) {
          totalAmount = Number(answers['plan_selection.individual_cover']);
          planType = 'Individual';
        } else if (answers['plan_selection.family_plan'] && answers['plan_selection.family_cover']) {
          totalAmount = Number(answers['plan_selection.family_cover']);
          planType = 'Family';
        } else if (answers['plan_selection.extended_plan'] && answers['plan_selection.extended_cover']) {
          totalAmount = Number(answers['plan_selection.extended_cover']);
          planType = 'Extended';
        }
        
        if (totalAmount > 0 && planType) {
          try {
            const split = calculatePolicySplit(
              totalAmount, 
              planType.toLowerCase() as 'individual' | 'family' | 'extended'
            );
            
            const policyNumbers = generatePolicyNumbers(split.totalPolicies);
            
            // Auto-populate generated_policies section
            const generatedPolicies = split.policies.map((p, idx) => ({
              policy_number: policyNumbers[idx],
              cover_amount: p.amount,
              plan_type: planType,
              policy_status: 'submitted'
            }));
            
            // Save to agent_application_section_answers table
            const sectionData = JSON.stringify(generatedPolicies);
            
            // Check if section already exists
            const existingSection = await QAgentApplications.getAgentApplicationSectionAnswer(
              applicationId,
              'generated_policies',
              qr
            );
            
            if (existingSection.length > 0) {
              // Update existing section
              await QAgentApplications.updateAgentApplicationSectionAnswer(
                applicationId,
                'generated_policies',
                sectionData,
                qr
              );
            } else {
              // Insert new section
              await QAgentApplications.insertAgentApplicationSectionAnswer(
                applicationId,
                'generated_policies',
                sectionData,
                qr
              );
            }
          } catch (policyError: any) {
            console.error('Failed to generate policies for funeral cover:', policyError);
            // Don't fail the entire submission - just log the error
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
      
      // Create/update workflow instance when agent application is submitted
      if (status === 'SUBMITTED') {
        try {
          const productId = application[0].product_id;
          const productRows = await AppDataSource.query(
            'SELECT key_slug FROM products WHERE id=@0',
            [productId]
          );
          const productKey = productRows[0]?.key_slug;
          
          if (productKey) {
            const { getOrInitWorkflowInstance } = await import('../services/workflow');
            const { workflow: QWorkflow } = await import('../queries');
            
            // Create workflow instance if it doesn't exist
            const instance = await getOrInitWorkflowInstance(productKey, applicationId, undefined, true);
            
            // Update to SUBMITTED state if not already there
            if (instance.current_state !== 'SUBMITTED') {
              await QWorkflow.updateWorkflowInstanceState(instance.id, 'SUBMITTED');
              console.log(`[AGENT_APP] Workflow instance ${instance.id} updated to SUBMITTED for application ${applicationId}`);
            }
          }
        } catch (wfErr) {
          console.error(`[AGENT_APP] Failed to create/update workflow instance for application ${applicationId}:`, wfErr);
          // Don't fail the request - workflow can be fixed manually
        }
      }
      
      // Trigger OCR processing if application was submitted (non-blocking)
      if (status === 'SUBMITTED') {
        const { triggerDocumentOcr } = await import('../services/documentOcrTrigger');
        setImmediate(async () => {
          try {
            await triggerDocumentOcr(Number(applicationId), 'SUBMITTED');
            console.log(`[AGENT_APP] Triggered OCR for agent application ${applicationId}`);
          } catch (ocrErr) {
            console.error(`[AGENT_APP] Failed to trigger OCR for application ${applicationId}:`, ocrErr);
            // Don't fail the request - OCR can be retried later
          }
        });
      }
      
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

// POST /agent-applications/:id/cancel - Agent cancel application
router.post('/agent-applications/:id/cancel', requireAuth, writeLimiter, requireAgentOrOwner(), async (req, res) => {
  const params = z.object({ id: z.coerce.number().int().positive() }).safeParse(req.params);
  const body = z.object({ 
    reason: z.string().max(500).optional(),
    notes: z.string().max(1000).optional()
  }).safeParse(req.body);
  
  if (!params.success || !body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error?.flatten() });
  }
  
  const applicationId = params.data.id;
  const userId = req.user!.id;
  const userRoles = req.user?.roles || [];
  const isAdminOrOps = userRoles.includes('admin') || userRoles.includes('ops');
  
  try {
    // Get application details
    const application = await QAgentApplications.getAgentApplicationWithDetails(
      applicationId,
      userId,
      isAdminOrOps
    );

    if (!application.length) {
      return res.status(404).json({ error: 'application_not_found' });
    }

    const app = application[0];
    
    // Verify ownership (agent can only cancel their own apps unless admin/ops)
    if (!isAdminOrOps && String(app.agent_id) !== String(userId)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    
    // Only allow cancelling DRAFT or SUBMITTED applications
    if (!['DRAFT', 'SUBMITTED'].includes(app.status)) {
      return res.status(409).json({ 
        error: 'cannot_cancel',
        message: 'You can only cancel applications in DRAFT or SUBMITTED status',
        currentStatus: app.status
      });
    }
    
    // Update status to CANCELLED
    await QAgentApplications.updateAgentApplicationStatus(applicationId, 'CANCELLED');
    
    // Update status in answers for visibility
    const statusValue = JSON.stringify('CANCELLED');
    const exists = await QAgentApplications.checkAgentApplicationAnswerExists(
      applicationId,
      'app.status'
    );
    
    if (exists && exists.length) {
      await QAgentApplications.updateAgentApplicationAnswer(
        applicationId,
        'app.status',
        statusValue
      );
    } else {
      await QAgentApplications.insertAgentApplicationAnswer(
        applicationId,
        'app.status',
        statusValue
      );
    }
    
    // Store cancellation metadata
    const cancellationData = JSON.stringify({ 
      cancelled_at: new Date().toISOString(), 
      cancelled_by: userId,
      cancelled_by_role: isAdminOrOps ? 'admin' : 'agent',
      old_status: app.status,
      reason: body.data.reason || null,
      notes: body.data.notes || null
    });
    
    const cancellationExists = await QAgentApplications.checkAgentApplicationAnswerExists(
      applicationId,
      'app.cancellation'
    );
    
    if (cancellationExists && cancellationExists.length) {
      await QAgentApplications.updateAgentApplicationAnswer(
        applicationId,
        'app.cancellation',
        cancellationData
      );
    } else {
      await QAgentApplications.insertAgentApplicationAnswer(
        applicationId,
        'app.cancellation',
        cancellationData
      );
    }
    
    // Audit log
    await audit({
      actorId: userId,
      action: 'agent_application.cancel',
      resourceType: 'agent_application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        oldStatus: app.status,
        reason: body.data.reason || null
      }
    });
    
    return res.json({ 
      success: true, 
      applicationId, 
      status: 'CANCELLED',
      oldStatus: app.status,
      message: 'Application cancelled successfully'
    });
  } catch (err) {
    console.error('[AGENT] Cancel application failed:', err);
    return res.status(500).json({ error: 'cancel_failed' });
  }
});

export default router;
