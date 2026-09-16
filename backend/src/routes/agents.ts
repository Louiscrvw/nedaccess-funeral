import { Router } from 'express';
import { requireAuth, requireRole, requireGroupActive } from '../middleware/auth';
import { audit } from '../services/audit';
import { idempotency } from '../middleware/idempotency';
import { getOrInitWorkflowInstance } from '../services/workflow';
import { logger } from '../utils/logger';
import { z } from 'zod';
import { cacheGet, cacheSet } from '../services/dashboardCache';
import { 
	applications as QApplications,
	products as QProducts,
	forms as QForms,
	users as QUsers,
	applicationAnswers as QApplicationAnswers,
	applicationSections as QApplicationSections,
	dashboard as QDashboard,
	identities as QIdentities,
	systemSettings as QSystemSettings,
	clientLifeHealthScreening as QLifeHealth,
} from '../queries';

const router = Router();

// Apply auth + group-active check to ALL agent routes.
// requireAuth must run first so req.user is populated before requireGroupActive checks it.
router.use(requireAuth, requireGroupActive);

// GET /agents/forms - List available product forms for agents
router.get('/forms', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  try {
    const products = await QProducts.listProducts({ active: true });

    const userRoles = req.user?.roles ?? [];
    const isSuperAdmin = userRoles.includes('super_admin');
    const isAdmin = userRoles.includes('admin');
    const allowedSlugs = req.user?.allowedProductSlugs;

    // Filter to agent's allowed products unless admin/super_admin
    const filteredProducts =
      !isAdmin && !isSuperAdmin && allowedSlugs !== undefined
        ? products.filter((p: { key_slug?: string; product_key?: string }) => {
            const slug = p.key_slug ?? p.product_key ?? '';
            return allowedSlugs.includes(slug);
          })
        : products;

    const forms = filteredProducts.map((p: { id: string; product_key?: string; key_slug?: string; name: string; short_description?: string | null }) => ({
      id: p.id,
      productKey: p.product_key ?? p.key_slug,
      title: p.name,
      description: p.short_description ?? null,
    }));

    return res.json({ forms });
  } catch (err) {
    console.error('Error fetching forms:', err);
    return res.status(500).json({ error: 'forms_fetch_failed' });
  }
});

// GET /agents/forms/financial-config - Financial configuration for form calculations (prime rate etc.)
// NOTE: Must be registered BEFORE /forms/:productKey to prevent the wildcard from swallowing the literal path.
router.get('/forms/financial-config', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  try {
    const primeSetting = await QSystemSettings.getSystemSetting('prime_rate');
    const primeRate = primeSetting ? parseFloat(primeSetting.setting_value ?? '11.25') : 11.25;
    return res.json({ prime_rate: primeRate });
  } catch (err) {
    console.error('Error fetching financial config:', err);
    return res.json({ prime_rate: 11.25 });
  }
});

// GET /agents/forms/:productKey - Get specific product form definition
router.get('/forms/:productKey', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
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
router.get('/clients', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  try {
    const agentId = req.user?.id;
    const { search, kycStatus } = req.query;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const size = Math.min(1000, Math.max(1, parseInt(req.query.size as string) || 25));
    const offset = (page - 1) * size;
    
    const filters: { search?: string; kycStatus?: string } = {};
    if (search) filters.search = search as string;
    if (kycStatus) filters.kycStatus = kycStatus as string;
    const filterObj = Object.keys(filters).length > 0 ? filters : undefined;
    
    const [clients, total] = await Promise.all([
      QUsers.listAgentClients(agentId!, filterObj, offset, size),
      QUsers.countAgentClients(agentId!, filterObj)
    ]);
    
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
      .json({ clients: formattedClients, page, size, total });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'clients_fetch_failed' });
  }
});

// GET /agents/applications - List applications created by agent
router.get('/applications', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  try {
    const { productKey, status, fromDate, toDate, clientName } = req.query;
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const size = Math.min(100, Math.max(1, parseInt(req.query.size as string) || 25));
    const offset = (page - 1) * size;
    
    const filters: { productKey?: string; status?: string; fromDate?: string; toDate?: string; clientName?: string } = {};
    if (productKey) filters.productKey = productKey as string;
    if (status) filters.status = status as string;
    if (fromDate) filters.fromDate = fromDate as string;
    if (toDate) filters.toDate = toDate as string;
    if (clientName) filters.clientName = clientName as string;
    const filterObj = Object.keys(filters).length > 0 ? filters : undefined;
    
    const [applications, total] = await Promise.all([
      QApplications.getAgentCreatedApplications(req.user!.id, filterObj, offset, size),
      QApplications.countAgentCreatedApplications(req.user!.id, filterObj)
    ]);
    return res.json({ applications, page, size, total });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'applications_fetch_failed' });
  }
});

// POST /agents/applications - Create application on behalf of client
router.post('/applications', requireAuth, requireRole('agent', 'admin'), idempotency(), async (req, res) => {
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

    // Resolve product key early so we can check agent product access
    let pkey = productKey as string | undefined;
    if (!pkey) {
      const prodKeyRows = await QApplications.getProductKeyById(pid);
      pkey = prodKeyRows[0]?.key_slug;
    }

    // Enforce agent product access: agent must have this product in their group
    const userRoles = req.user?.roles ?? [];
    const isSuperAdmin = userRoles.includes('super_admin');
    const isAdminRole = userRoles.includes('admin');
    if (!isSuperAdmin && !isAdminRole && pkey) {
      const allowedSlugs = req.user?.allowedProductSlugs ?? [];
      if (!allowedSlugs.includes(pkey)) {
        return res.status(403).json({
          error: 'product_not_allowed',
          message: `Your agent group does not have access to the product '${pkey}'.`,
        });
      }
    }

    // Get active form definition for product
    const formDef = await QForms.getActiveFormByProductId(pid);
    
    if (!formDef.length) {
      return res.status(404).json({ error: 'form_definition_not_found' });
    }
    
    const formDefinitionId = formDef[0].id;

    // Age gate: funeral_fixed 18–55, funeral_cover_tcs 18–74, life_cover 18–63
    const FUNERAL_PRODUCTS = ['funeral_cover_tcs', 'funeral_fixed'];
    if (pkey && (FUNERAL_PRODUCTS.includes(pkey) || pkey === 'life_cover')) {
      const identityRows = await QIdentities.getIdentityDetailsByUserId(clientUserId);
      const dob: string | undefined = identityRows?.[0]?.date_of_birth;
      if (dob) {
        const birth = new Date(dob);
        const today = new Date();
        let age = today.getFullYear() - birth.getFullYear();
        const m = today.getMonth() - birth.getMonth();
        if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
        const isFixed = pkey === 'funeral_fixed';
        const maxAge = pkey === 'life_cover' ? 63 : isFixed ? 55 : 74;
        const tooOld = isFixed ? age > maxAge : age > maxAge;
        if (age < 18 || tooOld) {
          return res.status(422).json({
            error: age < 18 ? 'main_member_too_young' : 'main_member_too_old',
            age,
            minAge: 18,
            maxAge,
            message: age < 18
              ? 'The main member must be at least 18 years old to apply for this product.'
              : isFixed || pkey === 'life_cover'
                ? `The main member must be ${maxAge} years or younger to apply for this product.`
                : `The main member must not yet have turned ${maxAge + 1} to apply for this product.`,
          });
        }
      }
    }

    // MyCover Life health / waiting-period gate (onboarding Step 7 answers)
    if (pkey === 'life_cover') {
      const lifeGate = await QLifeHealth.isLifeCoverAllowed(clientUserId);
      if (!lifeGate.allowed) {
        return res.status(422).json({
          error: lifeGate.error,
          message: lifeGate.message,
        });
      }
    }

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
      agentId,
      groupId: req.user?.agentGroupId ?? null,
    });
    const newId = Number(result[0]?.id);

    // Initialize workflow instance immediately to ensure status is never NULL
    if (pkey) {
      await getOrInitWorkflowInstance(pkey, newId);
    }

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
router.get('/applications/:id', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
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
        answersObj[a.field_key] = JSON.parse(a.field_value);
      } catch {
        answersObj[a.field_key] = a.field_value;
      }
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

    // Resolve corrections limit so the agent UI can show count/limit chip
    const { getIntegrationConfig } = await import('../services/integrationConfig');
    const correctionsLimitRaw = await getIntegrationConfig('max_correction_cycles', 3);
    const correctionsLimitParsed = Number(correctionsLimitRaw);
    const correctionsLimit = Number.isFinite(correctionsLimitParsed) && correctionsLimitParsed > 0
      ? correctionsLimitParsed
      : 3;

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
        correctionCount: Number(app.correction_count ?? 0),
        correctionsLimit,
        cisNumber: app.cis_number ?? null,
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
router.get('/clients/:clientId/applications', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  const { clientId } = req.params;
  
  try {
    const agentId = req.user!.id;
    
    // Verify client belongs to agent
    const clientRows = await QUsers.verifyClientBelongsToAgent(String(clientId), String(agentId));
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    }
    
    const includeCancelled = req.query.includeCancelled === 'true';
    const applications = await QApplications.getApplicationsByClientId(String(agentId), String(clientId), includeCancelled);
    
    return res.json({ applications });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'applications_fetch_failed' });
  }
});

// GET /agents/applications/:id/offer - Get offer details for client application
router.get('/applications/:id/offer', requireAuth, requireRole('agent'), async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    const agentId = req.user!.id;
    
    if (isNaN(applicationId) || applicationId <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    
    // Verify agent created this application or has client access
    const app = await QApplications.getApplicationOwnership(applicationId);
    if (!app || app.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const isCreator = Number(app[0].created_by_agent_id) === Number(agentId);
    if (!isCreator) {
      // Check agent_clients relationship
      const { hasAgentClientAccess } = await import('../services/agentClientService');
      const hasAccess = await hasAgentClientAccess(Number(agentId), Number(app[0].user_id));
      if (!hasAccess) {
        return res.status(403).json({ error: 'forbidden' });
      }
    }
    
    // Get offer
    const offer = await QApplications.getOfferFromApplication(applicationId);
    if (!offer) {
      return res.status(404).json({ error: 'offer_not_found' });
    }
    
    return res.json(offer);
  } catch (error) {
    logger.error('[AGENT] Get offer failed:', { error: error instanceof Error ? error.message : String(error) });
    return res.status(500).json({ error: 'server_error' });
  }
});

// POST /agents/applications/:id/offer/respond - Respond to loan offer on behalf of client
router.post('/applications/:id/offer/respond', requireAuth, requireRole('agent'), async (req, res) => {
  try {
    const applicationId = Number(req.params.id);
    const agentId = req.user!.id;
    const { decision } = req.body;
    
    if (isNaN(applicationId) || applicationId <= 0) {
      return res.status(400).json({ error: 'invalid_id' });
    }
    
    if (!['ACCEPT', 'REJECT'].includes(decision)) {
      return res.status(400).json({ error: 'invalid_decision' });
    }
    
    // Verify agent access
    const app = await QApplications.getApplicationOwnership(applicationId);
    if (!app || app.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const isCreator = Number(app[0].created_by_agent_id) === Number(agentId);
    if (!isCreator) {
      const { hasAgentClientAccess } = await import('../services/agentClientService');
      const hasAccess = await hasAgentClientAccess(Number(agentId), Number(app[0].user_id));
      if (!hasAccess) {
        return res.status(403).json({ error: 'forbidden' });
      }
    }
    
    // Check workflow state — already decided if not in OFFERED
    const currentApp = await QApplications.getApplicationById(applicationId);
    if (!currentApp || currentApp.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    const currentStatus = currentApp[0].status;
    if (currentStatus === 'ACCEPTED') {
      return res.status(400).json({ error: 'already_decided', message: 'Offer was already accepted' });
    }
    if (currentStatus === 'OFFER_REJECTED') {
      return res.status(400).json({ error: 'already_decided', message: 'Offer was already rejected' });
    }
    if (currentStatus === 'OFFER_EXPIRED') {
      return res.status(400).json({ error: 'offer_expired', message: 'This offer has expired' });
    }
    if (currentStatus !== 'OFFERED') {
      return res.status(400).json({ error: 'offer_not_available', message: 'Application is not in OFFERED state' });
    }

    // Get offer and check expiry
    const offer = await QApplications.getOfferFromApplication(applicationId);
    if (!offer || !offer.approved_amount) {
      return res.status(404).json({ error: 'offer_not_found' });
    }
    
    // Check if offer is expired
    const now = new Date();
    const expiresAt = offer.expires_at ? new Date(offer.expires_at) : null;
    if (expiresAt && expiresAt < now) {
      return res.status(400).json({ error: 'offer_expired', message: 'This offer has expired' });
    }
    
    // Get product key for workflow transition
    const appWithProduct = await QApplications.getApplicationByIdWithProduct(applicationId);
    if (!appWithProduct || appWithProduct.length === 0) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    const productKey = appWithProduct[0].productKey;
    
    // Transition workflow — this IS the decision
    const { transitionWorkflow } = await import('../services/workflow');
    await transitionWorkflow({
      productKey,
      applicationId,
      actorId: String(agentId),
      actorRoles: req.user!.roles || ['agent'],
      action: decision === 'ACCEPT' ? 'accept_offer' : 'reject_offer',
      payload: { decidedBy: 'agent', decidedAt: new Date().toISOString() },
      isAgentApplication: app[0].application_type === 'AGENT'
    });
    
    logger.info('[AGENT] Offer response recorded', { applicationId, decision, agentId });
    
    return res.json({ success: true, decision, status: decision === 'ACCEPT' ? 'ACCEPTED' : 'OFFER_REJECTED' });
  } catch (error) {
    logger.error('[AGENT] Offer response failed:', { error: error instanceof Error ? error.message : String(error) });
    return res.status(500).json({ error: 'server_error', message: 'Failed to process offer response' });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// GET /agents/dashboard/stats — Agent self-stats (scoped to logged-in agent)
// ─────────────────────────────────────────────────────────────────────────────
router.get('/dashboard/stats', requireAuth, requireRole('agent', 'admin'), async (req, res) => {
  try {
    const agentId = req.user!.id;
    const cacheKey = `dashboard:agent-stats:${agentId}:` + JSON.stringify(req.query);
    const cached = cacheGet(cacheKey);
    if (cached) return res.json(cached);

    const qs = z.object({
      from: z.string().optional(),
      to: z.string().optional(),
      productKey: z.string().optional(),
    }).safeParse(req.query);

    const filters: { from?: Date; to?: Date; productKey?: string } = {};
    if (qs.success) {
      if (qs.data.from) filters.from = new Date(qs.data.from);
      if (qs.data.to) filters.to = new Date(qs.data.to);
      if (qs.data.productKey) filters.productKey = qs.data.productKey;
    }

    const data = await QDashboard.getAgentSelfStats(agentId, filters);
    cacheSet(cacheKey, data);
    return res.json(data);
  } catch (err) {
    logger.error('[AGENT] dashboard stats failed', { error: err instanceof Error ? err.message : String(err) });
    return res.status(500).json({ error: 'agent_dashboard_stats_failed' });
  }
});

export default router;
