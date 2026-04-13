import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth';
import { funeralInsuranceService } from '../services/funeralInsuranceService';
import { handleNedbankError } from '../services/nedbankErrorHandler';
import { mapIconClientToNedAccess } from '../services/iconClientMapper';
import { persistIconData } from '../services/iconDataPersistence';
import { logger } from '../utils/logger';
import { applications as QApplications } from '../queries';
import type { ClientLookupResult } from '../types/nedbank/funeral.types';

const router = Router();

const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

router.use(requireAuth);

// ── 1. Maximum Dependents ──
router.get('/products/:productId/maximumdependents', wrap(async (req, res) => {
  try {
    const productId = req.params.productId!;
    const isMMCovered = req.query.isMMCovered === 'true';
    const data = await funeralInsuranceService.getMaximumDependents(productId, isMMCovered);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 2. Cover Amount Ranges ──
router.post('/products/:productId/coveramountranges', wrap(async (req, res) => {
  try {
    const productId = req.params.productId!;
    const data = await funeralInsuranceService.getCoverAmountRanges(productId, req.body);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 3. Cover Amount Details ──
router.post('/products/:productId/coveramountdetails', wrap(async (req, res) => {
  try {
    const productId = req.params.productId!;
    const data = await funeralInsuranceService.getCoverAmountDetails(productId, req.body);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 4. Policy Section Count ──
router.post('/products/:productCategoryId/policysectioncounts', wrap(async (req, res) => {
  try {
    const productCategoryId = req.params.productCategoryId!;
    const { id } = req.body;
    const data = await funeralInsuranceService.getPolicySectionCount(productCategoryId, id);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 5. Dependent List ──
router.post('/products/dependentlists', wrap(async (req, res) => {
  try {
    const data = await funeralInsuranceService.getDependentList(req.body);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 6. Generate Quote ──
router.post('/quote/:productCode', wrap(async (req, res) => {
  try {
    const productCode = req.params.productCode!;
    const data = await funeralInsuranceService.generateQuote(productCode, req.body);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 7. Issue Policy ──
router.post('/issue/:productCode', wrap(async (req, res) => {
  try {
    const productCode = req.params.productCode!;
    const data = await funeralInsuranceService.issuePolicy(productCode, req.body);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 8. Rejection Reasons ──
router.get('/rejectionreasons', wrap(async (req, res) => {
  try {
    const featureType = (req.query.featureType as string) ?? '1';
    const data = await funeralInsuranceService.getRejectionReasons(featureType);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 9. Banks ──
router.get('/banks', wrap(async (_req, res) => {
  try {
    const data = await funeralInsuranceService.getBanks();
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 10. Education Content ──
router.get('/products/:productId/education/:type', wrap(async (req, res) => {
  try {
    const productId = req.params.productId!;
    const type = req.params.type! as 'quote' | 'claim' | 'admin';
    const data = await funeralInsuranceService.getEducationContent(productId, type);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 11. Track Consent ──
router.put('/products/:productId/consents/:type', wrap(async (req, res) => {
  try {
    const productId = req.params.productId!;
    const type = req.params.type!;
    const data = await funeralInsuranceService.trackConsent(productId, type, req.body);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 12. Client Details (raw proxy) ──
router.post('/clientdetails', wrap(async (req, res) => {
  try {
    const { idnumber } = req.body;
    const data = await funeralInsuranceService.getClientDetails(idnumber);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 13. Generate Quote for Application ──
router.post('/generate-quote-for-application', wrap(async (req, res) => {
  const { applicationId, productCode } = req.body as { applicationId: number; productCode: string };

  if (!applicationId || !productCode) {
    res.status(400).json({ error: 'applicationId and productCode are required' });
    return;
  }

  try {
    const answerRows = await QApplications.getApplicationAnswers(applicationId);
    const answers: Record<string, any> = {};
    for (const row of answerRows) {
      answers[row.field_key] = row.field_value;
    }

    const idNumber = answers['personal_details.id_number'] || answers['id_number'] || '';
    const dob = answers['personal_details.date_of_birth'] || answers['date_of_birth'] || '';
    const gender = answers['personal_details.sex'] || answers['sex'] || 'M';
    const coverAmount = Number(
      answers['plan_selection.individual_cover'] ||
      answers['plan_selection.family_cover'] ||
      answers['individual_cover'] || 0
    );

    const age = dob ? Math.floor(
      (Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 60 * 60 * 1000)
    ) : 30;

    const payload: any = {
      mainMember: {
        idNumber,
        dateOfBirth: dob,
        age,
        gender,
        coverAmount,
        title: answers['personal_details.title'] || answers['title'],
        firstName: answers['personal_details.first_name'] || answers['first_name'],
        lastName: answers['personal_details.last_name'] || answers['last_name'],
      },
    };

    const quoteResponse = await funeralInsuranceService.generateQuote(productCode, payload);

    // Store quote ref in api_metadata (merge with existing, best-effort)
    try {
      const metaRows = await QApplications.getApplicationMetadata(applicationId);
      const existing = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
      await QApplications.updateApplicationMetadata(applicationId, {
        ...existing,
        quoteReferenceNumber: quoteResponse.quoteReferenceNumber,
        premiumAmount: quoteResponse.premiumAmount,
        quotedAt: new Date().toISOString(),
      }, false);
    } catch (e) {
      logger.warn('[GenerateQuote] Failed to persist quote metadata', { error: (e as Error).message });
    }

    logger.info('[GenerateQuote] Quote generated', {
      applicationId,
      quoteRef: quoteResponse.quoteReferenceNumber,
      premium: quoteResponse.premiumAmount,
    });

    res.json(quoteResponse);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 14. Issue Policy for Application ──
router.post('/issue-policy-for-application', wrap(async (req, res) => {
  const { applicationId, productCode } = req.body as { applicationId: number; productCode: string };

  if (!applicationId || !productCode) {
    res.status(400).json({ error: 'applicationId and productCode are required' });
    return;
  }

  try {
    const answerRows = await QApplications.getApplicationAnswers(applicationId);
    const answers: Record<string, any> = {};
    for (const row of answerRows) {
      answers[row.field_key] = row.field_value;
    }

    // Read quote ref from api_metadata
    const metaRows = await QApplications.getApplicationMetadata(applicationId);
    const metadata = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
    const quoteRef = metadata.quoteReferenceNumber;

    if (!quoteRef) {
      res.status(400).json({ error: 'No quote reference found. Generate a quote first.' });
      return;
    }

    const idNumber = answers['personal_details.id_number'] || answers['id_number'] || '';
    const dob = answers['personal_details.date_of_birth'] || answers['date_of_birth'] || '';
    const gender = answers['personal_details.sex'] || answers['sex'] || 'M';
    const coverAmount = Number(
      answers['plan_selection.individual_cover'] ||
      answers['plan_selection.family_cover'] ||
      answers['individual_cover'] || 0
    );

    const age = dob ? Math.floor(
      (Date.now() - new Date(dob).getTime()) / (365.25 * 24 * 60 * 60 * 1000)
    ) : 30;

    const payload: any = {
      quoteReferenceNumber: quoteRef,
      consentTracked: true,
      mainMember: {
        idNumber,
        dateOfBirth: dob,
        age,
        gender,
        coverAmount,
        title: answers['personal_details.title'] || answers['title'],
        firstName: answers['personal_details.first_name'] || answers['first_name'],
        lastName: answers['personal_details.last_name'] || answers['last_name'],
      },
    };

    const policyResponse = await funeralInsuranceService.issuePolicy(productCode, payload);

    // Persist policy number in metadata (merge with existing)
    try {
      await QApplications.updateApplicationMetadata(applicationId, {
        ...metadata,
        policyNumber: policyResponse.policyNumber,
        policyStatus: policyResponse.status,
        issuedAt: new Date().toISOString(),
        ...(policyResponse.rejectionReasonCode ? { rejectionReasonCode: policyResponse.rejectionReasonCode } : {}),
        ...(policyResponse.rejectionReasonDescription ? { rejectionReasonDescription: policyResponse.rejectionReasonDescription } : {}),
      }, false);
    } catch (e) {
      logger.warn('[IssuePolicy] Failed to persist policy metadata', { error: (e as Error).message });
    }

    logger.info('[IssuePolicy] Policy issued', {
      applicationId,
      policyNumber: policyResponse.policyNumber,
      status: policyResponse.status,
    });

    res.json(policyResponse);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 15. Client Lookup (ICON with NedAccess mapping) ──
router.post('/client-lookup', wrap(async (req, res) => {
  const { idNumber, userId } = req.body as { idNumber: string; userId?: string | number };

  if (!idNumber || idNumber.length < 11) {
    res.status(400).json({ isExistingClient: false, error: 'ID number is required (min 11 digits)' });
    return;
  }

  try {
    const response = await funeralInsuranceService.getClientDetails(idNumber);

    if (response.resultSet?.resultCode === 'R00' && response.data) {
      const mapped = mapIconClientToNedAccess(response.data);
      const result: ClientLookupResult = { isExistingClient: true, ...mapped };
      logger.info('[ClientLookup] Existing client found', { idNumber: idNumber.slice(0, 6) + '***' });

      // Persist ICON data if userId is provided (best-effort, non-blocking)
      const persistUserId = userId || (req as any).user?.id;
      if (persistUserId) {
        persistIconData(String(persistUserId), result).catch(() => {});
      }

      res.json(result);
    } else {
      logger.info('[ClientLookup] No client found (R01)', { idNumber: idNumber.slice(0, 6) + '***' });
      res.json({ isExistingClient: false } as ClientLookupResult);
    }
  } catch (err) {
    logger.warn('[ClientLookup] ICON API error — treating as new client', { error: (err as Error).message });
    res.json({ isExistingClient: false, error: 'ICON service unavailable' } as ClientLookupResult);
  }
}));

export default router;
