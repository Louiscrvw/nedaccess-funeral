import { Router } from 'express';
import { logger } from '../utils/logger';
import { requireAuth } from '../middleware/auth';
import { getWorkflowInstance, transitionWorkflow, listWorkflowEvents, getWorkflowDefinition, getAllWorkflowStates } from '../services/workflow';
import { workflow as QWorkflow } from '../queries';

const router = Router();

// GET /workflow/states — all unique workflow state keys and labels across all products
router.get('/workflow/states', requireAuth, (_req, res) => {
  return res.json(getAllWorkflowStates());
});

router.get('/applications/:id/workflow', requireAuth, async (req, res) => {
  const applicationId = Number(req.params.id);
  if (!Number.isFinite(applicationId)) return res.status(400).json({ error: 'invalid_id' });
  const row = await QWorkflow.getProductKeyByApplicationId(applicationId);
  if (!row.length) return res.status(404).json({ error: 'not_found' });
  const inst = await getWorkflowInstance(row[0].product_key, applicationId);
  return res.json({ productKey: row[0].product_key, instance: inst });
});

router.get('/applications/:id/workflow/events', requireAuth, async (req, res) => {
  const applicationId = Number(req.params.id);
  if (!Number.isFinite(applicationId)) return res.status(400).json({ error: 'invalid_id' });
  const row = await QWorkflow.getWorkflowInstanceIdByApplicationId(applicationId);
  if (!row.length) return res.json({ events: [] });
  const events = await listWorkflowEvents(Number(row[0].instance_id));
  return res.json({ events });
});

router.post('/applications/:id/workflow/transition', requireAuth, async (req, res) => {
  const applicationId = Number(req.params.id);
  const { action, to, payload } = req.body || {};
  if (!Number.isFinite(applicationId)) return res.status(400).json({ error: 'invalid_id' });
  
  // Get application details including type
  const { getApplicationTypeInfo } = await import('../queries/applications');
  const appResult = await getApplicationTypeInfo(applicationId);
  if (!appResult || appResult.length === 0) return res.status(404).json({ error: 'not_found' });
  
  const row = await QWorkflow.getProductKeyByApplicationId(applicationId);
  if (!row.length) return res.status(404).json({ error: 'not_found' });
  try {
    const result = await transitionWorkflow({
      productKey: row[0].product_key,
      applicationId,
      actorId: req.user!.id,
      actorRoles: req.user!.roles || [],
      action,
      to,
      payload,
      isAgentApplication: appResult[0].application_type === 'AGENT',
    });
    return res.json({ ok: true, ...result });
  } catch (e: any) {
    const msg = String(e?.message || e);
    const map: any = { forbidden: 403, invalid_transition: 400, precondition_failed: 400 };
    const code = map[msg] ?? 500;
    return res.status(code).json({ error: msg });
  }
});

export default router;

// GET /applications/:id/workflow/actions - available actions for current user
router.get('/applications/:id/workflow/actions', requireAuth, async (req, res) => {
  const applicationId = Number(req.params.id);
  if (!Number.isFinite(applicationId)) return res.status(400).json({ error: 'invalid_id' });
  try {
    const row = await QWorkflow.getProductKeyByApplicationId(applicationId);
    if (!row.length) return res.status(404).json({ error: 'not_found' });
    const productKey = row[0].product_key as string;
    const instance = await getWorkflowInstance(productKey, applicationId);
    if (!instance) return res.json({ state: null, actions: [], canEdit: false });
    const def = await getWorkflowDefinition(productKey);
    const state = (def.states || []).find((s: any) => s.key === instance.current_state) || { key: instance.current_state };
    const roles: string[] = req.user?.roles || [];
    const editableBy: string[] = (state as any).editableBy || [];
    const canEdit = editableBy.length > 0 && roles.some(r => editableBy.includes(r));
    
    // Only show actions to users who have a role in editableBy for this state
    // If editableBy is empty, no one can take actions (waiting state)
    const canTakeActions = editableBy.length > 0 && roles.some(r => editableBy.includes(r));
    
    const actions = canTakeActions 
      ? ((state as any).transitions || [])
          .filter((t: any) => !!t.action && !(t.roles && t.roles.includes('system')))
          .map((t: any) => ({ action: t.action, to: t.to }))
      : [];
    
    return res.json({ state: { key: state.key, label: (state as any).label || state.key, canEdit, isTerminal: !!(state as any).terminal }, actions });
  } catch (err) {
    logger.error('Workflow actions failed', { err, userId: req.user?.id, path: req.path });
    return res.status(500).json({ error: 'get_actions_failed' });
  }
});


