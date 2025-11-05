import { Router } from 'express';
import { fetchForm, fetchFormByProductId } from '../services/forms';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { collectCurrentAnswers } from '../services/validation';
import { isSectionVisible, isVisible } from '../services/visibility';

const router = Router();

// KYC forms are no longer JSON-based - they use normalized database tables
// Use the /profile/* endpoints for KYC data (identity, contact, address, employment)
router.get('/kyc_onboarding', (req, res) => {
  return res.status(410).json({ 
    error: 'kyc_form_deprecated',
    message: 'KYC forms are now hardcoded and use normalized database tables.',
    guide: 'See KYC_PROFILE_FORM_FRONTEND_GUIDE.md',
    endpoints: {
      getProfile: 'GET /api/profile/complete',
      updateIdentity: 'PUT /api/profile/identity',
      updateContact: 'PUT /api/profile/contact',
      updateAddress: 'PUT /api/profile/address',
      updateEmployment: 'PUT /api/profile/employment'
    }
  });
});

router.get('/:productKey', async (req, res) => {
  const productKey = String(req.params.productKey || '').trim();
  const version = req.query.version ? Number(req.query.version) : undefined;
  if (!productKey) return res.status(400).json({ error: 'productKey_required' });
  try {
    const form = await fetchForm(productKey, version);
    if (!form) return res.status(404).json({ error: 'form_not_found' });
    res.json(form);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'form_fetch_failed' });
  }
});

// Alias: /products/:key/form → returns active form
// The product alias route is handled in routes/products.ts

export default router;

// GET /forms/by-application/:id — returns form filtered by userside, user roles, and visibility conditions
router.get('/by-application/:id', requireAuth, requireOwnerOrRole(), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(id, 'product_id');
    if (!result) return res.status(404).json({ error: 'application_not_found' });
    const form = await fetchFormByProductId(Number(result.app.product_id));
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    if (!form) return res.status(404).json({ error: 'form_not_found' });

    const roles: string[] = Array.isArray((req as any).user?.roles) ? (req as any).user.roles : [];
    const isAgent = roles.includes('agent') || roles.includes('admin') || roles.includes('ops');

    // Collect current application answers for condition evaluation
    let applicationData;
    try {
      applicationData = await collectCurrentAnswers(id, result.isAgentApplication);
    } catch (err) {
      // If we can't collect answers, use empty data (form will show all sections/fields)
      applicationData = { scalars: {}, sections: {}, documents: [] };
    }

    // Combine scalars and sections for condition evaluation
    const allAnswers = { ...applicationData.scalars, ...(applicationData.sections as any) };
    const ctx = { answers: allAnswers, userRoles: roles };

    // Filter sections based on visibility conditions
    const filteredSections = form.sections
      .filter((sec: any) => {
        // Check section visibility
        const sectionVisible = isSectionVisible(sec, ctx);
        return sectionVisible;
      })
      .map((sec: any) => {
        // Filter fields within visible sections
        const filteredFields = (sec.fields || []).filter((f: any) => {
          // Agent-only field filtering
          const flag = f.userside;
          const userside = flag === undefined ? true : !!flag;
          if (!isAgent && !userside) return false;

          // Field visibility condition
          const fieldVisible = isVisible(f, ctx);
          return fieldVisible;
        });

        return {
          ...sec,
          fields: filteredFields,
        };
      });

    const filtered = {
      ...form,
      sections: filteredSections,
    } as typeof form;

    return res.json(filtered);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'form_fetch_failed' });
  }
});


