import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { audit } from '../services/audit';
import { idempotency } from '../middleware/idempotency';

const router = Router();

// GET /agents/forms - List available product forms for agents
router.get('/forms', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const forms = await AppDataSource.query(`
      SELECT 
        id,
        key_slug as productKey,
        name as title,
        description
      FROM products
      WHERE is_active = 1
      ORDER BY name ASC
    `);
    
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const result = await AppDataSource.query(`
      SELECT 
        p.id,
        p.key_slug as productKey,
        p.name as title,
        p.short_description as description,
        fd.json_schema,
        fd.version
      FROM products p
      LEFT JOIN form_definitions fd ON fd.product_id = p.id AND fd.is_active = 1
      WHERE p.key_slug = @0 AND p.is_active = 1
      ORDER BY fd.version DESC
    `, [productKey]);
    
    if (!result.length) {
      return res.status(404).json({ error: 'form_not_found', message: `Product with key '${productKey}' not found` });
    }
    
    const formData = result[0];
    let schema = null;
    
    if (formData.json_schema) {
      try {
        schema = JSON.parse(formData.json_schema);
      } catch (parseError) {
        console.error('Error parsing form schema:', parseError);
        return res.status(500).json({ error: 'invalid_form_schema' });
      }
    }
    
    return res.json({
      productId: formData.id,
      productKey: formData.productKey,
      title: formData.title,
      description: formData.description,
      version: formData.version,
      schema
    });
  } catch (err) {
    console.error('Error fetching form:', err);
    return res.status(500).json({ error: 'form_fetch_failed' });
  }
});

// GET /agents/clients - List clients for agent (only clients onboarded by this agent)
router.get('/clients', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user?.id;
    
    const clients = await AppDataSource.query(`
      SELECT 
        u.id,
        u.email,
        u.cell_phone,
        u.onboarded_by_agent_id,
        u.kyc_status,
        CONVERT(VARCHAR(33), u.kyc_passed_at, 127) as kyc_passed_at,
        CONVERT(VARCHAR(33), u.kyc_valid_until, 127) as kyc_valid_until,
        u.last_kyc_session_id,
        CONVERT(VARCHAR(33), u.created_at, 127) as created_at,
        CONVERT(VARCHAR(33), u.updated_at, 127) as updated_at
      FROM users u
      WHERE u.onboarded_by_agent_id = @0
      ORDER BY u.created_at DESC
    `, [agentId]);
    
    // Map to camelCase for consistency
    const formattedClients = clients.map((c: any) => ({
      id: c.id,
      email: c.email,
      cellPhone: c.cell_phone,
      onboardedByAgentId: c.onboarded_by_agent_id,
      kycStatus: c.kyc_status,
      kycPassedAt: c.kyc_passed_at,
      kycValidUntil: c.kyc_valid_until,
      lastKycSessionId: c.last_kyc_session_id,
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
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
      WHERE aa.agent_id = @0
      ORDER BY aa.created_at DESC
    `, [req.user!.id]);
    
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
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user!.id;
    
    // Verify client exists and belongs to agent
    const clientRows = await AppDataSource.query(
      'SELECT TOP 1 id FROM users WHERE id=@0 AND onboarded_by_agent_id=@1', 
      [clientUserId, agentId]
    );
    if (!clientRows.length) return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    
    let pid = productId as number | undefined;
    if (!pid && productKey) {
      const rows = await AppDataSource.query('SELECT TOP 1 id FROM products WHERE key_slug=@0', [productKey]);
      if (!rows.length) return res.status(404).json({ error: 'product_not_found' });
      pid = Number(rows[0].id);
    }
    if (!pid) return res.status(400).json({ error: 'product_required' });

    // Get active form definition for product
    const formDef = await AppDataSource.query(`
      SELECT TOP 1 id FROM form_definitions 
      WHERE product_id = @0 AND is_active = 1
      ORDER BY version DESC
    `, [pid]);
    
    if (!formDef.length) {
      return res.status(404).json({ error: 'form_definition_not_found' });
    }
    
    const formDefinitionId = formDef[0].id;

    // Check for existing draft in agent_applications
    const existing = await AppDataSource.query(
      `SELECT TOP 1 id, created_at FROM agent_applications WHERE agent_id=@0 AND client_id=@1 AND product_id=@2 AND status='DRAFT' ORDER BY created_at DESC`,
      [agentId, clientUserId, pid]
    );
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

    const result = await AppDataSource.query(
      'INSERT INTO agent_applications (agent_id, client_id, product_id, form_definition_id, status) OUTPUT INSERTED.id VALUES (@0,@1,@2,@3,\'DRAFT\')',
      [agentId, clientUserId, pid, formDefinitionId]
    );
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

// GET /agents/clients/:clientId/applications - Get applications for a specific client
router.get('/clients/:clientId/applications', requireAuth, requireRole('agent', 'admin', 'ops'), async (req, res) => {
  const { clientId } = req.params;
  
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    
    const agentId = req.user!.id;
    
    // Verify client belongs to agent
    const clientRows = await AppDataSource.query(
      'SELECT TOP 1 id FROM users WHERE id=@0 AND onboarded_by_agent_id=@1', 
      [clientId, agentId]
    );
    if (!clientRows.length) {
      return res.status(404).json({ error: 'client_not_found_or_not_yours' });
    }
    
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
      WHERE aa.agent_id = @0 AND aa.client_id = @1
      ORDER BY aa.created_at DESC
    `, [agentId, clientId]);
    
    return res.json({ applications });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'applications_fetch_failed' });
  }
});

export default router;
