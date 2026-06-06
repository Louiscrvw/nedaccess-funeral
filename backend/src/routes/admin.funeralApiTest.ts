import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { funeralInsuranceService } from '../services/funeralInsuranceService';
import { buildIssuePolicyPayload } from '../services/funeralIssuePolicyBuilder';
import { buildGenerateQuotePayload } from '../services/funeralQuoteBuilder';
import { handleNedbankError } from '../services/nedbankErrorHandler';
import { agentProfiles as QAgentProfiles } from '../queries';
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
  const { endpoint, params, environment = 'QA', applicationId } = req.body as {
    endpoint: FuneralEndpointName;
    params: Record<string, any>;
    environment?: string;
    applicationId?: number;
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

  const appId = applicationId && Number.isFinite(Number(applicationId)) ? Number(applicationId) : undefined;

  const start = Date.now();
  try {
    const data = await dispatch(endpoint, params || {}, appId);
    res.json({ success: true, data, durationMs: Date.now() - start });
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.json({ success: false, error: apiErr, durationMs: Date.now() - start });
  }
}));

async function dispatch(endpoint: FuneralEndpointName, p: Record<string, any>, applicationId?: number): Promise<unknown> {
  switch (endpoint) {
    case 'getMaximumDependents':
      return funeralInsuranceService.getMaximumDependents(p.productId, p.isMMCovered === true || p.isMMCovered === 'true');
    case 'getCoverAmountRanges':
      return funeralInsuranceService.getCoverAmountRanges(p.productId, p.payload, applicationId);
    case 'getCoverAmountDetails':
      return funeralInsuranceService.getCoverAmountDetails(p.productId, p.idNumbers, applicationId);
    case 'getPolicySectionCount': {
      // productCategoryId comes from DB config (PRODUCT_CATEGORY_ID), not from user-entered test params
      const productCategoryId = funeralInsuranceService.getProductConfig().productCategoryId;
      return funeralInsuranceService.getPolicySectionCount(productCategoryId, p.clientId ?? '', applicationId);
    }
    case 'getDependentList':
      return funeralInsuranceService.getDependentList(p.payload, applicationId);
    case 'generateQuote':
      return funeralInsuranceService.generateQuote(p.productCode, p.payload, applicationId);
    case 'issuePolicy':
      return funeralInsuranceService.issuePolicy(p.productCode, p.payload, applicationId);
    case 'getRejectionReasons':
      return funeralInsuranceService.getRejectionReasons(p.featureType ?? '1');
    case 'getBanks':
      return funeralInsuranceService.getBanks();
    case 'getEducationContent':
      return funeralInsuranceService.getEducationContent(p.productId, p.type ?? 'quote');
    case 'trackConsent':
      return funeralInsuranceService.trackConsent(p.productId, p.type ?? 'quote', p.payload, applicationId);
    case 'getClientDetails':
      return funeralInsuranceService.getClientDetails(p.idNumber, applicationId);
    default:
      throw new Error(`Unknown endpoint: ${endpoint}`);
  }
}

/**
 * POST /admin/funeral-api-test/preview-generate-quote
 * Returns the OLifE payload that would be sent to Nedbank for a quote,
 * without making the actual API call.
 */
router.post('/preview-generate-quote', wrap(async (req, res) => {
  const { applicationId, productCode, environment = 'QA' } = req.body as {
    applicationId: number;
    productCode: string;
    environment?: string;
  };

  if (!applicationId || !productCode) {
    res.status(400).json({ error: 'applicationId and productCode are required' });
    return;
  }

  await funeralInsuranceService.loadConfig(environment);

  const agentCodeRow = await QAgentProfiles.getAgentProfileValue(Number((req as any).user!.id), 'tcs_agent_code');
  const payload = await buildGenerateQuotePayload({
    applicationId,
    productCode,
    agentUserCode: agentCodeRow?.field_value || 'PREVIEW',
    distributionChannelCode: funeralInsuranceService.getDistributionChannelCode(),
  });
  res.json({ payload });
}));

/**
 * POST /admin/funeral-api-test/preview-issue-policy
 * Returns the OLifE payload that would be sent to Nedbank for policy issuance,
 * without making the actual API call.
 */
router.post('/preview-issue-policy', wrap(async (req, res) => {
  const { applicationId, productCode, environment = 'QA' } = req.body as {
    applicationId: number;
    productCode: string;
    environment?: string;
  };

  if (!applicationId || !productCode) {
    res.status(400).json({ error: 'applicationId and productCode are required' });
    return;
  }

  await funeralInsuranceService.loadConfig(environment);

  const agentCodeRow = await QAgentProfiles.getAgentProfileValue(Number((req as any).user!.id), 'tcs_agent_code');
  const payload = await buildIssuePolicyPayload({ applicationId, productCode, agentUserCode: agentCodeRow?.field_value || 'PREVIEW' });
  res.json({ payload });
}));

export default router;
