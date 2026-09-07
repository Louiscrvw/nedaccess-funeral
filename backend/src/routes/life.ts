import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth';
import { logger } from '../utils/logger';
import { applications as QApplications } from '../queries';
import { withTransaction } from '../queries/base';
import { handleNedbankError } from '../services/nedbankErrorHandler';
import { lifeInsuranceService } from '../services/lifeInsuranceService';
import { collectCurrentAnswers } from '../services/validation';
import { extractLifeCoverSelections } from '../services/lifeCoverRules';

const router = Router();

const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };

function lifeFingerprint(applicationId: number, selections: ReturnType<typeof extractLifeCoverSelections>): string {
  return JSON.stringify({
    death: selections.deathCover,
    deathAdb: selections.deathAdbCover,
    funeralRider: selections.funeralRiderCover,
    funeralMain: selections.funeralMainCover,
    grocery: selections.groceryCover,
    funeralFamily: selections.funeralFamilyCover,
    members: selections.funeralFamilyMembers.map((m) => ({
      rel: String(m.relationship ?? ''),
      dob: String(m.date_of_birth ?? ''),
    })),
    staff: selections.staffApplication,
    bank: selections.bank,
    applicationId,
  });
}

router.post('/generate-quote-for-application', requireAuth, wrap(async (req, res) => {
  const { applicationId, productCode } = req.body as { applicationId: number; productCode?: string };
  if (!applicationId) {
    res.status(400).json({ error: 'applicationId is required' });
    return;
  }

  try {
    const code = productCode || 'LIFE';
    const quoted = await lifeInsuranceService.generateQuoteForApplication(
      applicationId,
      code,
      'agent',
    );

    if (quoted.resultCode !== 'R00') {
      res.status(422).json({
        error: 'quote_failed',
        resultCode: quoted.resultCode,
        resultDescription: quoted.resultDescription,
      });
      return;
    }

    const data = await collectCurrentAnswers(applicationId);
    const sel = extractLifeCoverSelections(data);
    const fingerprint = lifeFingerprint(applicationId, sel);

    await withTransaction(async (runner) => {
      const answerPairs: Array<[string, string]> = [
        ['review_quote.total_premium', String(quoted.netPremium)],
        ['review_quote.gross_premium', String(quoted.grossPremium)],
        ['review_quote.discount_amount', String(quoted.discountAmount)],
        ['review_quote.discount_percentage', JSON.stringify(String(quoted.discountPercentage))],
        ['review_quote.admin_fee', String(quoted.adminFee)],
        ['review_quote.tracking_id', JSON.stringify(quoted.trackingId)],
        ['review_quote.coverages', JSON.stringify(quoted.coverages)],
        ['review_quote.dependants_fingerprint', JSON.stringify(fingerprint)],
      ];
      for (const [key, value] of answerPairs) {
        await QApplications.upsertScalarAnswer(applicationId, key, value, runner);
      }
    });

    try {
      const metaRows = await QApplications.getApplicationMetadata(applicationId);
      const existing = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
      await QApplications.updateApplicationMetadata(applicationId, {
        ...existing,
        trackingID: quoted.trackingId,
        netPremium: quoted.netPremium,
        quotedAt: new Date().toISOString(),
        lifeQuoteLive: quoted.live,
      }, false);
    } catch (e) {
      logger.warn('[LifeQuote] Failed to save metadata', { error: (e as Error).message });
    }

    res.json({
      ...quoted,
      dependantsFingerprint: fingerprint,
    });
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

router.post('/issue-policy-for-application', requireAuth, wrap(async (req, res) => {
  const { applicationId, productCode } = req.body as { applicationId: number; productCode?: string };
  if (!applicationId) {
    res.status(400).json({ error: 'applicationId is required' });
    return;
  }

  try {
    const issued = await lifeInsuranceService.issuePolicyForApplication(
      applicationId,
      productCode || 'LIFE',
    );

    if (issued.resultCode && issued.resultCode !== 'R00') {
      res.status(422).json({
        error: 'policy_issue_failed',
        resultCode: issued.resultCode,
        resultDescription: issued.resultDescription,
      });
      return;
    }

    try {
      const metaRows = await QApplications.getApplicationMetadata(applicationId);
      const metadata = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
      await QApplications.updateApplicationMetadata(applicationId, {
        ...metadata,
        policyNumber: issued.policyNumber,
        policyStatus: issued.status,
        issuedAt: issued.issuedAt ?? new Date().toISOString(),
        lifeIssueLive: issued.live,
      }, false);
    } catch (e) {
      logger.warn('[LifeIssue] Failed to persist policy metadata', { error: (e as Error).message });
    }

    res.json(issued);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

export default router;
