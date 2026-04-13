import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { funeralInsuranceService } from '../services/funeralInsuranceService';
import { handleNedbankError } from '../services/nedbankErrorHandler';
import type { FuneralEndpointName } from '../types/nedbank/funeral.types';

const router = Router();

const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

router.use(requireAuth, requireRole('admin'));

/**
 * POST /admin/funeral-api-test
 * Body: { endpoint: FuneralEndpointName, params: Record<string, any>, environment?: 'QA' | 'PRODUCTION' }
 * Returns: { success, data?, error?, durationMs }
 */
router.post('/funeral-api-test', wrap(async (req, res) => {
  const { endpoint, params, environment = 'QA' } = req.body as {
    endpoint: FuneralEndpointName;
    params: Record<string, any>;
    environment?: string;
  };

  if (!endpoint) {
    res.status(400).json({ error: 'endpoint is required' });
    return;
  }

  if (endpoint === 'issuePolicy' && environment === 'PRODUCTION') {
    res.status(403).json({ error: 'issuePolicy is blocked against PRODUCTION from the test UI' });
    return;
  }

  await funeralInsuranceService.loadConfig(environment);

  const start = Date.now();
  try {
    const data = await dispatch(endpoint, params || {});
    res.json({ success: true, data, durationMs: Date.now() - start });
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.json({ success: false, error: apiErr, durationMs: Date.now() - start });
  }
}));

async function dispatch(endpoint: FuneralEndpointName, p: Record<string, any>): Promise<unknown> {
  switch (endpoint) {
    case 'getMaximumDependents':
      return funeralInsuranceService.getMaximumDependents(p.productId, p.isMMCovered === true || p.isMMCovered === 'true');
    case 'getCoverAmountRanges':
      return funeralInsuranceService.getCoverAmountRanges(p.productId, p.payload);
    case 'getCoverAmountDetails':
      return funeralInsuranceService.getCoverAmountDetails(p.productId, p.idNumbers);
    case 'getPolicySectionCount':
      return funeralInsuranceService.getPolicySectionCount(p.productCategoryId, p.clientId);
    case 'getDependentList':
      return funeralInsuranceService.getDependentList(p.payload);
    case 'generateQuote':
      return funeralInsuranceService.generateQuote(p.productCode, p.payload);
    case 'issuePolicy':
      return funeralInsuranceService.issuePolicy(p.productCode, p.payload);
    case 'getRejectionReasons':
      return funeralInsuranceService.getRejectionReasons(p.featureType ?? '1');
    case 'getBanks':
      return funeralInsuranceService.getBanks();
    case 'getEducationContent':
      return funeralInsuranceService.getEducationContent(p.productId, p.type ?? 'quote');
    case 'trackConsent':
      return funeralInsuranceService.trackConsent(p.productId, p.type ?? 'quote', p.payload);
    case 'getClientDetails':
      return funeralInsuranceService.getClientDetails(p.idNumber);
    default:
      throw new Error(`Unknown endpoint: ${endpoint}`);
  }
}

export default router;
