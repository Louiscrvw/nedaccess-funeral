import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { audit } from '../services/audit';
import { idempotency } from '../middleware/idempotency';
import { 
	applications as QApplications,
	products as QProducts,
	forms as QForms,
	users as QUsers,
	applicationAnswers as QApplicationAnswers,
	applicationSections as QApplicationSections
} from '../queries';

const router = Router();

// GET /agents/forms - List available product forms for agents
router.get('/forms', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  try {
    const { products: QProducts } = await import('../queries');
    const products = await QProducts.listProducts({ active: true });
    
    const forms = products.map((p: any) => ({
      id: p.id,
      productKey: p.product_key,
      title: p.name,
      description: p.short_description || null
    }));
    
    return res.json({ forms });
  } catch (err) {
    console.error('Error fetching forms:', err);
    return res.status(500).json({ error: 'forms_fetch_failed' });
  }
});

// GET /agents/forms/:productKey - Get specific product form definition
router.get('/forms/:productKey', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  const { productKey } = req.params;
  
  try {
    const product = await QProducts.getProductByKey(String(productKey));
    if (!product.length || !product[0].is_active) {
      return res.status(404).json({ error: 'form_not_found', message: `Product with key '${productKey}' not found` });
    }
    
    const formDef = await QForms.getActiveFormByProductKey(String(productKey));
    
    let schema = null;
    if (formDef.length && formDef[0].json_schema) {
      try {
        schema = JSON.parse(formDef[0].json_schema);
      } catch (parseError) {
        console.error('Error parsing form schema:', parseError);
        return res.status(500).json({ error: 'invalid_form_schema' });
      }
    }
    
    // Return schema directly (unwrapped) to match user API format
    // The schema IS the form, not wrapped under a "schema" property
    if (!schema) {
      return res.status(404).json({ error: 'form_schema_not_found' });
    }
    
    return res.json(schema);
  } catch (err) {
    console.error('Error fetching form:', err);
    return res.status(500).json({ error: 'form_fetch_failed' });
  }
});

// GET /agents/clients - List clients for agent (only clients onboarded by this agent)
router.get('/clients', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  try {
    const agentId = req.user?.id;
    const { search, kycStatus } = req.query;
    
    // Build filters object only with defined values
    const filters: { search?: string; kycStatus?: string } = {};
    if (search) filters.search = search as string;
    if (kycStatus) filters.kycStatus = kycStatus as string;
    
    const clients = await QUsers.listAgentClients(agentId!, Object.keys(filters).length > 0 ? filters : undefined);
    
    // Map to camelCase for consistency (matching old format)
    const formattedClients = clients.map((c: any) => ({
      id: c.id,
      email: c.email,
      cellPhone: c.cell_phone,
      firstName: c.first_name,
      lastName: c.last_name,
      onboardedByAgentId: c.onboarded_by_agent_id,
      kycStatus: c.kyc_status,
      kycPassedAt: c.kyc_passed_at,
      kycValidUntil: c.kyc_valid_until,
      lastKycSessionId: c.last_kyc_session_id || null,
      createdAt: c.created_at,
      updatedAt: c.updated_at
    }));
    
    return res
      .set({
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0'
      })
      .json({ clients: formattedClients });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'clients_fetch_failed' });
  }
});

// GET /agents/applications - List applications created by agent
router.get('/applications', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  try {
    const { productKey, status, fromDate, toDate, clientName } = req.query;
    
    // Build filters object only with defined values
    const filters: { productKey?: string; status?: string; fromDate?: string; toDate?: string; clientName?: string } = {};
    if (productKey) filters.productKey = productKey as string;
    if (status) filters.status = status as string;
    if (fromDate) filters.fromDate = fromDate as string;
    if (toDate) filters.toDate = toDate as string;
    if (clientName) filters.clientName = clientName as string;
    
    const applications = await QApplications.getAgentCreatedApplications(req.user!.id, Object.keys(filters).length > 0 ? filters : undefined);
    return res.json({ applications });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'applications_fetch_failed' });
  }
});

// POST /agents/applications - Create application on behalf of client
router.post('/applications', requireAuth, requireRole('agent', 'admin', 'ops'), idempotency(), async (req, res) => {
  const { productKey, productId, clientUserId } = req.body;
  
  if (!clientUserId) {
    return res.status(400).json({ error: 'clientUserId_required' });
  }
  
  if (!productKey && !productId) {
    return res.status(400).json({ error: 'productKey_or_productId_required' });
  }
  
  try {
    const agentId = req.user!.id;
    
    // Verify client exists and belongs to agent
    const clientRows = await QUsers.verifyClientBelongsToAgent(clientUserId, agentId);
    if (!clientRows.length) return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    
    let pid = productId as number | undefined;
    if (!pid && productKey) {
      const rows = await QProducts.getProductIdByKey(productKey);
      if (!rows.length) return res.status(404).json({ error: 'product_not_found' });
      pid = Number(rows[0].id);
    }
    if (!pid) return res.status(400).json({ error: 'product_required' });

    // Get active form definition for product
    const formDef = await QForms.getActiveFormByProductId(pid);
    
    if (!formDef.length) {
      return res.status(404).json({ error: 'form_definition_not_found' });
    }
    
    const formDefinitionId = formDef[0].id;

    // Check for existing draft in unified applications table
    const existing = await QApplications.getExistingDraftApplication(agentId, clientUserId, pid);
    if (existing.length) {
      return res.status(409).json({
        error: 'draft_exists_for_product',
        details: {
          applicationId: Number(existing[0].id),
          productId: pid,
          createdAt: existing[0].created_at,
        },
        message: 'A draft application for this product already exists for this client.'
      });
    }

    const result = await QApplications.createAgentApplication({
      userId: clientUserId,
      productId: pid,
      formDefinitionId,
      agentId
    });
    const newId = Number(result[0]?.id);

    await audit({
      actorId: req.user!.id,
      action: 'applications.create',
      resourceType: 'application',
      resourceId: String(newId),
      applicationId: String(newId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { 
        productId: pid, 
        clientUserId: clientUserId,
        agentActing: true 
      },
    });

    return res.status(201).json({ 
      id: newId, 
      status: 'DRAFT',
      clientUserId: clientUserId,
      agentCreated: true
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'application_create_failed' });
  }
});

// GET /agents/applications/:id - Get full application details (for agent-created apps)
router.get('/applications/:id', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  const applicationId = Number(req.params.id);
  const agentId = req.user!.id;

  try {
    // Get application from unified table with client info
    const { applications: QApplications } = await import('../queries');
    const appRows = await QApplications.getApplicationByIdWithClientInfo(applicationId, agentId);

    if (!appRows || appRows.length === 0) {
      return res.status(404).json({ error: 'application_not_found_or_not_yours' });
    }
    const app = appRows[0];

    // Get answers
    const answers = await QApplicationAnswers.getApplicationScalarAnswers(applicationId);
    const answersObj: Record<string, any> = {};
    for (const a of answers) {
      try {
        let parsed = JSON.parse(a.field_value);
        
        // Normalize boolean-like values for premium calculation
        if (parsed === "true" || parsed === "yes") {
          parsed = true;
        } else if (parsed === "false" || parsed === "no") {
          parsed = false;
        }
        
        answersObj[a.field_key] = parsed;
      } catch {
        answersObj[a.field_key] = a.field_value;
      }
    }
    
    // Log plan selection values for premium calculation debugging
    if (app.product_key === 'funeral_cover') {
      // eslint-disable-next-line no-console
      console.log('[PREMIUM_DEBUG] Plan selection values:', {
        individual_plan: answersObj['plan_selection.individual_plan'],
        individual_plan_type: typeof answersObj['plan_selection.individual_plan'],
        individual_cover: answersObj['plan_selection.individual_cover'],
        individual_cover_type: typeof answersObj['plan_selection.individual_cover'],
        family_plan: answersObj['plan_selection.family_plan'],
        family_plan_type: typeof answersObj['plan_selection.family_plan'],
        family_cover: answersObj['plan_selection.family_cover'],
        family_cover_type: typeof answersObj['plan_selection.family_cover']
      });
    }

    // Get sections
    const sections = await QApplicationSections.getApplicationSectionAnswers(applicationId);
    const sectionsObj: Record<string, any> = {};
    for (const s of sections) {
      try {
        sectionsObj[s.section_key] = typeof s.section_data === 'string' ? JSON.parse(s.section_data) : s.section_data;
      } catch {
        sectionsObj[s.section_key] = s.section_data;
      }
    }

    return res.json({
      application: {
        id: app.id,
        userId: app.user_id,
        productId: app.product_id,
        productName: app.product_name,
        productKey: app.product_key,
        status: app.status,
        applicationType: app.application_type,
        createdByAgentId: app.created_by_agent_id,
        clientEmail: app.client_email,
        clientPhone: app.client_phone,
        createdAt: app.created_at,
        updatedAt: app.updated_at,
        submittedAt: app.submitted_at,
        answers: answersObj,
        sections: sectionsObj
      }
    });
  } catch (err) {
    console.error('[AGENT_GET_APP] Error:', err);
    return res.status(500).json({ error: 'application_fetch_failed' });
  }
});

// GET /agents/clients/:clientId/applications - Get applications for a specific client
router.get('/clients/:clientId/applications', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  const { clientId } = req.params;
  
  try {
    const agentId = req.user!.id;
    
    // Verify client belongs to agent
    const clientRows = await QUsers.verifyClientBelongsToAgent(String(clientId), String(agentId));
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    }
    
    const applications = await QApplications.getApplicationsByClientId(String(agentId), String(clientId));
    
    return res.json({ applications });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'applications_fetch_failed' });
  }
});

export default router;
