import { Router } from 'express';
import { getFeatureFlags } from '../services/featureFlags';

const router = Router();

/**
 * GET /api/feature-flags
 * Public endpoint - returns feature flags (non-sensitive only)
 * Used by frontend to determine which features are enabled
 */
router.get('/feature-flags', async (req, res) => {
  try {
    const flags = await getFeatureFlags();
    res.json({ flags });
  } catch (error) {
    console.error('Error fetching feature flags:', error);
    res.status(500).json({ error: 'Failed to fetch feature flags' });
  }
});

export default router;
