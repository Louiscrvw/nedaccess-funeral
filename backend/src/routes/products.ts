import { Router } from 'express';
import { z } from 'zod';
import { fetchForm } from '../services/forms';
import { requireAuth } from '../middleware/auth';
import { filterFormSchema, type FilterContext } from '../services/formFilter';
import { products as QProducts } from '../queries';
import { applications as QApplications } from '../queries';
import { agentApplications as QAgentApplications } from '../queries';
import type { FormJson } from '../types/form';

const router = Router();

// List products (active + show_in_listing by default)
router.get('/', requireAuth, async (req, res) => {
  const qs = z.object({ active: z.coerce.boolean().default(true), listed: z.coerce.boolean().default(true) }).safeParse(req.query);
  const active = qs.success ? qs.data.active : true;
  const listed = qs.success ? qs.data.listed : true;
  try {
    const rows = await QProducts.listProducts({ active, listed });
    
    // Filter products based on user role and userside property
    const isAgent = req.user?.roles?.includes('agent') || req.user?.roles?.includes('admin');
    
    // Load form schemas to check userside property
    const filteredProducts = [];
    for (const product of rows) {
      try {
        const form = await fetchForm(product.product_key);
        
        // If product is marked agent-only (userside: false), only show to agents
        if (form && (form as any).userside === false && !isAgent) {
          continue; // Skip this product for non-agents
        }
        
        filteredProducts.push(product);
      } catch (err) {
        // If form fetch fails, include the product anyway (fail open)
        filteredProducts.push(product);
      }
    }
    
    res.json({ products: filteredProducts });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'products_fetch_failed' });
  }
});

// Get active form by product key with optional filtering
// Query params:
//   - version: specific form version (optional)
//   - applicationId: filter form based on application context (optional)
//   - status: override status for filtering (optional, defaults to application.status or 'DRAFT')
router.get('/:key/form', requireAuth, async (req, res) => {
  const productKey = String(req.params.key || '').trim();
  const version = req.query.version ? Number(req.query.version) : undefined;
  const applicationIdParam = req.query.applicationId as string | undefined;
  const statusParam = req.query.status as string | undefined;
  
  if (!productKey) return res.status(400).json({ error: 'productKey_required' });
  
  try {
    // Fetch the base form schema
    const form = await fetchForm(productKey, version);
    if (!form) return res.status(404).json({ error: 'form_not_found' });
    
    // Build filter context
    const context: FilterContext = {
      userRoles: req.user?.roles || [],
      formData: {},
    };
    
    // If applicationId is provided, fetch application data for context
    if (applicationIdParam) {
      const applicationId = Number(applicationIdParam);
      
      // Fetch application (supports both regular and agent applications)
      let application: any = null;
      
      // Try agent_applications first
      const agentApps = await QAgentApplications.getAgentApplicationById(applicationId);
      
      if (agentApps.length > 0) {
        application = agentApps[0];
        
        // Fetch answers separately for agent applications
        const answers = await QAgentApplications.getAgentApplicationAnswers(applicationId);
        
        // Build answers object
        application.answers = {};
        for (const row of answers) {
          try {
            application.answers[row.field_key] = JSON.parse(row.field_value);
          } catch {
            application.answers[row.field_key] = row.field_value;
          }
        }
      } else {
        // Try regular applications
        const regularApps = await QApplications.getApplicationByIdWithStatus(applicationId);
        
        if (regularApps.length > 0) {
          application = regularApps[0];
          
          // Fetch answers separately for regular applications
          const answers = await QApplications.getApplicationAnswers(applicationId);
          
          // Build answers object
          application.answers = {};
          for (const row of answers) {
            try {
              application.answers[row.field_key] = JSON.parse(row.field_value);
            } catch {
              application.answers[row.field_key] = row.field_value;
            }
          }
        }
      }
      
      if (application) {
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
    // Type assertion needed because fetchForm may return forms with optional accept arrays
    const filteredForm = filterFormSchema(form as FormJson, context);
    
    res.json(filteredForm);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'form_fetch_failed' });
  }
});

export default router;


