import { Router } from 'express';
import { z } from 'zod';
import { fetchForm } from '../services/forms';
import { requireAuth } from '../middleware/auth';
import { filterFormSchema, type FilterContext } from '../services/formFilter';
import { products as QProducts, users as QUsers, agentProfiles as QAgentProfiles } from '../queries';
import { applications as QApplications } from '../queries';
// agentApplications removed - unified with applications
import type { FormJson } from '../types/form';
import { getSystemSetting } from '../queries/systemSettings';
import { checkBrokerAccreditation } from '../services/accreditationService';
import { logger } from '../utils/logger';

const router = Router();

// List products (active + show_in_listing by default)
router.get('/', requireAuth, async (req, res) => {
  const qs = z.object({ active: z.coerce.boolean().default(true), listed: z.coerce.boolean().default(true) }).safeParse(req.query);
  const active = qs.success ? qs.data.active : true;
  const listed = qs.success ? qs.data.listed : true;
  try {
    const rows = await QProducts.listProducts({ active, listed });
    
    // Determine user role
    const userRoles = req.user?.roles || [];
    const isUser = userRoles.includes('user');
    const isAgent = userRoles.includes('agent');
    const isAdmin = userRoles.includes('admin');
    const isOps = userRoles.includes('ops');
    
    // Filter products based on target_audience
    const audienceFiltered = rows.filter((product: { target_audience?: string }) => {
      const audience = product.target_audience || 'both';
      switch (audience) {
        case 'user':
          return true;
        case 'agent':
          return isAgent || isAdmin || isOps;
        case 'both':
          return true;
        default:
          return true;
      }
    });

    // For agents: further restrict to only the products their group allows.
    // Admins and super_admins see all products.
    const allowedSlugs = req.user?.allowedProductSlugs;
    const isSuperAdmin = (req.user?.roles ?? []).includes('super_admin');
    let filteredProducts: typeof audienceFiltered =
      isAgent && !isAdmin && !isSuperAdmin && allowedSlugs !== undefined
        ? audienceFiltered.filter((p: { key_slug?: string; product_key?: string }) => {
            const slug = p.key_slug ?? p.product_key ?? '';
            return allowedSlugs.includes(slug);
          })
        : audienceFiltered;

    // Accreditation gate — agents only, when feature flag is enabled.
    // Group filter already ran above; accreditation is a second gate that can only
    // remove funeral products, never add ones the group didn't already allow.
    const FUNERAL_PRODUCT_SLUGS = ['funeral_cover_tcs', 'funeral_fixed'];
    let accreditationStatus: { error: string } | undefined;

    if (isAgent && !isAdmin && !isSuperAdmin) {
      // Short-circuit: if the group filter already excluded all funeral products,
      // the accreditation check has nothing to gate — skip the Nedbank API call entirely.
      const hasFuneralProducts = filteredProducts.some(
        (p: { key_slug?: string; product_key?: string }) =>
          FUNERAL_PRODUCT_SLUGS.includes(p.key_slug ?? p.product_key ?? '')
      );

      if (hasFuneralProducts) {
        try {
          const setting = await getSystemSetting('accreditation_check_enabled');
          const checkEnabled = setting?.setting_value === 'true';

          if (checkEnabled) {
            const userId = req.user?.id;
            let agentNumber: string | null = null;

            if (userId) {
              const profileRow = await QAgentProfiles.getAgentProfileValue(Number(userId), 'tcs_agent_code');
              agentNumber = profileRow?.field_value ?? null;
            }

            if (!agentNumber) {
              logger.warn('[Accreditation] Agent has no agent_number — hiding funeral products', { userId });
              filteredProducts = filteredProducts.filter(
                (p: { key_slug?: string; product_key?: string }) =>
                  !FUNERAL_PRODUCT_SLUGS.includes(p.key_slug ?? p.product_key ?? '')
              );
              accreditationStatus = { error: 'Your agent number is not set. Please contact your administrator to enable funeral products.' };
            } else {
              try {
                const { accredited } = await checkBrokerAccreditation(agentNumber);
                if (!accredited) {
                  logger.info('[Accreditation] Agent not accredited — hiding funeral products', { userId, agentNumber });
                  filteredProducts = filteredProducts.filter(
                    (p: { key_slug?: string; product_key?: string }) =>
                      !FUNERAL_PRODUCT_SLUGS.includes(p.key_slug ?? p.product_key ?? '')
                  );
                }
              } catch (accreditationError) {
                logger.error('[Accreditation] API call failed — hiding funeral products', { userId, agentNumber, error: accreditationError });
                filteredProducts = filteredProducts.filter(
                  (p: { key_slug?: string; product_key?: string }) =>
                    !FUNERAL_PRODUCT_SLUGS.includes(p.key_slug ?? p.product_key ?? '')
                );
                accreditationStatus = { error: 'Accreditation check failed. Please try again later.' };
              }
            }
          }
        } catch (settingError) {
          // If we can't read the feature flag, skip the check (fail open for the flag itself)
          logger.error('[Accreditation] Failed to read accreditation_check_enabled setting', { error: settingError });
        }
      }
    }

    res.json({ products: filteredProducts, ...(accreditationStatus && { accreditationStatus }) });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[PRODUCTS] List failed:', err);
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
      
      // Fetch application from unified table
      let application: any = null;
      
      const apps = await QApplications.getApplicationByIdWithStatus(applicationId);
      
      if (apps.length > 0) {
        application = apps[0];
        
        // Fetch answers from unified table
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


