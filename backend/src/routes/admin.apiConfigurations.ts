import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import {
  getConfigMetadata,
  upsertConfigValue,
  getAuditLog,
  getServiceKeys,
} from '../queries/apiConfigurations';
import { funeralInsuranceService } from '../services/funeralInsuranceService';

const router = Router();

const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

router.use(requireAuth, requireRole('admin'));

// GET /admin/api-configurations/services — list distinct service keys
router.get('/api-configurations/services', wrap(async (_req, res) => {
  const keys = await getServiceKeys();
  res.json({ services: keys });
}));

// GET /admin/api-configurations/:serviceKey/:environment — list config (secrets masked)
router.get('/api-configurations/:serviceKey/:environment', wrap(async (req, res) => {
  const serviceKey = req.params.serviceKey as string;
  const environment = req.params.environment as string;
  const rows = await getConfigMetadata(serviceKey, environment);
  res.json({ configs: rows });
}));

// PUT /admin/api-configurations/:serviceKey/:environment/:configKey — update a value
router.put('/api-configurations/:serviceKey/:environment/:configKey', wrap(async (req, res) => {
  const serviceKey = req.params.serviceKey as string;
  const environment = req.params.environment as string;
  const configKey = req.params.configKey as string;
  const { value, isSecret, description, changeReason } = req.body;

  if (value === undefined || value === null) {
    res.status(400).json({ error: 'value is required' });
    return;
  }

  try {
    await upsertConfigValue({
      serviceKey,
      environment,
      configKey,
      configValue: String(value),
      isSecret: isSecret ?? false,
      description,
      changedBy: req.user?.id ?? 'unknown',
      changeReason,
    });
  } catch (err: any) {
    if (String(err?.message || '').includes('SECRETS_ENC_KEY')) {
      res.status(503).json({
        error: 'config_encryption_not_configured',
        message: 'Server is missing SECRETS_ENC_KEY; cannot store secret config values securely.',
      });
      return;
    }
    throw err;
  }

  // Hot-reload the funeral service config when NEDBANK_FUNERAL is updated
  if (serviceKey === 'NEDBANK_FUNERAL') {
    try {
      await funeralInsuranceService.loadConfig(environment);
    } catch {
      // Non-fatal — config will be picked up on next restart
    }
  }

  res.json({ success: true });
}));

// GET /admin/api-configurations/:serviceKey/:environment/audit — audit trail
router.get('/api-configurations/:serviceKey/:environment/audit', wrap(async (req, res) => {
  const serviceKey = req.params.serviceKey as string;
  const environment = req.params.environment as string;
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const rows = await getAuditLog(serviceKey, environment, limit);
  res.json({ audit: rows });
}));

export default router;
