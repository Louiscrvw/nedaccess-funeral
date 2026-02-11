import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { detectWorkflowMismatches, syncWorkflowForApplication, syncAllMismatchedWorkflows } from '../scripts/fixWorkflowStateMismatch';

const router = Router();

/**
 * GET /admin/workflow/health
 * Detect workflow state mismatches
 */
router.get('/health', requireAuth, requireRole('admin', 'ops'), async (req, res) => {
  try {
    const mismatches = await detectWorkflowMismatches();
    
    res.json({
      healthy: mismatches.length === 0,
      mismatchCount: mismatches.length,
      mismatches: mismatches.slice(0, 100) // Return up to 100 mismatches
    });
  } catch (err) {
    console.error('[ADMIN_WORKFLOW] Health check failed:', err);
    res.status(500).json({ 
      error: 'health_check_failed',
      message: err instanceof Error ? err.message : 'Unknown error'
    });
  }
});

/**
 * POST /admin/workflow/sync/:applicationId
 * Manually sync workflow for a specific application
 */
router.post('/sync/:applicationId', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const appIdParam = req.params.applicationId;
    if (!appIdParam) {
      return res.status(400).json({ 
        error: 'invalid_application_id',
        message: 'Application ID is required'
      });
    }
    
    const applicationId = parseInt(appIdParam);
    
    if (isNaN(applicationId)) {
      return res.status(400).json({ 
        error: 'invalid_application_id',
        message: 'Application ID must be a number'
      });
    }
    
    const result = await syncWorkflowForApplication(applicationId);
    
    if (result.from === 'N/A') {
      return res.json({
        success: true,
        message: `Application ${applicationId} workflow is already in sync`,
        applicationId,
        synchronized: false
      });
    }
    
    res.json({
      success: true,
      message: `Successfully synced workflow for application ${applicationId}`,
      applicationId,
      from: result.from,
      to: result.to,
      synchronized: true
    });
  } catch (err) {
    console.error(`[ADMIN_WORKFLOW] Failed to sync application ${req.params.applicationId}:`, err);
    res.status(500).json({
      error: 'sync_failed',
      message: err instanceof Error ? err.message : 'Unknown error'
    });
  }
});

/**
 * POST /admin/workflow/sync-all
 * Sync all workflow mismatches
 */
router.post('/sync-all', requireAuth, requireRole('admin'), async (req, res) => {
  try {
    const results = await syncAllMismatchedWorkflows();
    
    const successful = results.filter(r => r.to !== 'FAILED').length;
    const failed = results.filter(r => r.to === 'FAILED').length;
    
    res.json({
      success: true,
      message: `Synced ${successful} applications, ${failed} failed`,
      total: results.length,
      successful,
      failed,
      results: results.map(r => ({
        applicationId: r.applicationId,
        from: r.from,
        to: r.to,
        success: r.to !== 'FAILED'
      }))
    });
  } catch (err) {
    console.error('[ADMIN_WORKFLOW] Failed to sync all workflows:', err);
    res.status(500).json({
      error: 'sync_all_failed',
      message: err instanceof Error ? err.message : 'Unknown error'
    });
  }
});

export default router;
