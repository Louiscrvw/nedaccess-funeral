import { Router, Request, Response, NextFunction } from 'express';
import { requireAuth } from '../middleware/auth';
import { funeralInsuranceService } from '../services/funeralInsuranceService';
import { handleNedbankError } from '../services/nedbankErrorHandler';
import { isDomesticWorker } from '../services/payloadTemplateResolver';
import { mapIconClientToNedAccess } from '../services/iconClientMapper';
import { persistIconData } from '../services/iconDataPersistence';
import { logger } from '../utils/logger';
import { applications as QApplications, identities as QIdentities, agentProfiles as QAgentProfiles, users as QUsers } from '../queries';
import { withTransaction } from '../queries/base';
import { env } from '../config/env';
import { LOCAL_FUNERAL_AGENT_CODE } from '../services/funeralLocalDev';
import type { ClientLookupResult, ParsedQuoteData, FixedSectionEligibility, PolicySectionItem } from '../types/nedbank/funeral.types';

/**
 * DEPENDANTS FINGERPRINT CONTRACT
 * ─────────────────────────────────────────────────────────────────────────────
 * A stable string that uniquely identifies the set of insured lives in a quote.
 * Used to detect when dependants change after a quote has been generated.
 *
 * Shape: sorted JSON array of tuples.
 *   Regular dependants + domestic workers:
 *     { rel: string, cover: number, dob: string }
 *     sorted ascending by rel, then dob.
 *   Family packages:
 *     { rel: "family_package", cover: number, memberCount: number }
 *     sorted ascending by cover.
 *
 * Only relationship type, cover amount, and DOB affect pricing.
 * Cosmetic fields (name, surname) are intentionally excluded.
 *
 * ⚠️  The frontend (useFuneralApi.ts) must implement the identical algorithm.
 *     If you change this function, update the frontend counterpart too.
 */
function buildDependantsFingerprint(depRows: any[], fpRows: any[]): string {
  const regular = depRows
    .map((d: any) => ({
      rel: String(d?.relationship_to_you ?? d?.category ?? '').toLowerCase(),
      cover: Number(d?.cover_amount ?? 0),
      dob: String(d?.date_of_birth ?? d?.dob ?? ''),
    }))
    .sort((a, b) => a.rel.localeCompare(b.rel) || a.dob.localeCompare(b.dob));

  const packages = (fpRows ?? [])
    .map((p: any) => ({
      rel: 'family_package' as const,
      cover: Number(p?.cover_amount ?? 0),
      memberCount: Array.isArray(p?.members) ? p.members.length : 0,
    }))
    .sort((a, b) => a.cover - b.cover);

  return JSON.stringify([...regular, ...packages]);
}

/**
 * True only when the application covers dependants alone — the plan selection
 * says so AND no cover amount is requested for the main member.
 *
 * Requires both signals to agree so the main-member cover-limit guard is only
 * skipped when it is unambiguously inapplicable. Missing, unreadable, or
 * disagreeing answers return false, which keeps the guard running.
 */
async function isDependantsOnly(applicationId: number): Promise<boolean> {
  try {
    const [planRow, coverRow] = await Promise.all([
      QApplications.getScalarAnswer(applicationId, 'setup_plan.cover_plan'),
      QApplications.getScalarAnswer(applicationId, 'setup_plan.self_cover_amount'),
    ]);

    const rawPlan = planRow?.[0]?.field_value;
    if (!rawPlan) return false;
    // Scalar answers are stored JSON-encoded, but tolerate a bare string.
    let plan: string;
    try { plan = String(JSON.parse(rawPlan)); } catch { plan = String(rawPlan); }
    if (plan !== 'dependants_only') return false;

    return Number(coverRow?.[0]?.field_value ?? 0) === 0;
  } catch (err) {
    logger.warn('[IssuePolicy] Could not resolve cover_plan, running cover guard', {
      applicationId,
      error: (err as Error).message,
    });
    return false;
  }
}

const NEDBANK_RESULT_DESCRIPTIONS: Record<string, string> = {
  R01: 'Unable to match request reference data',
  R12: 'Your existing cover, together with the cover amount of this quote, exceeds R100,000. Please complete a new quote.',
  R13: 'Cover amount of this quote exceeds R100,000',
  R14: 'Invalid value range received for family supporter rider',
  R15: 'Invalid value range received for cover escalation rider',
  R16: 'Invalid value range received for cash back rider',
  R17: 'Invalid value range received for waiver of premium rider',
  R18: 'Dependent not available for waiver of premium rider',
  R19: 'Dependent not available for family supporter rider',
  R20: 'Main member not available for the rider benefits',
  R21: 'Invalid age of party for the rider benefits',
  R22: 'Consumer not allowed for the rider benefits',
  R23: 'Invalid age of minor party for the family package',
  R24: 'Main member not available for the immediate family package',
  R25: 'Consumer not allowed for the immediate family package',
};

/**
 * Extract the key premium fields from the raw Nedbank oLife response structure.
 * Returns safe defaults (0 / empty string) when a field is missing.
 */
function parseNedbankQuoteResponse(raw: any): ParsedQuoteData {
  const resultCode: string = raw?.resultSet?.resultCode ?? '';
  const resultDescription: string = raw?.resultSet?.resultDescription ?? '';

  const oLifeEntry = raw?.oLife?.[0] ?? {};
  const holding = oLifeEntry?.holding?.[0] ?? {};
  const policy = holding?.policy?.[0] ?? {};
  const integrator = holding?.integrator?.[0] ?? {};
  const policyProduct = oLifeEntry?.policyProduct?.[0] ?? {};

  const rawCoverages: any[] = policy?.life?.coverage ?? [];
  const coverages = rawCoverages.map((c: any) => ({
    id: c?.lifeParticipant?.[0]?.id ?? '',
    currentAmt: Number(c?.currentAmt ?? 0),
    modalPremAmt: Number(c?.modalPremAmt ?? 0),
    covType: c?.lifeCovTypeCode?.value ?? '',
  }));

  return {
    netPremium: Number(policy?.paymentAmt ?? 0),
    grossPremium: Number(policy?.minPremiumInitialAmt ?? 0),
    discountAmount: Number(integrator?.integratorAmt ?? 0),
    discountPercentage: Number(integrator?.integratorPct ?? 0),
    adminFee: Number(policyProduct?.feeAmt ?? 0),
    trackingId: String(policy?.applicationInfo?.trackingID ?? ''),
    resultCode,
    resultDescription,
    coverages,
    coverageCount: rawCoverages.length,
    feeType: policyProduct?.feeType?.value ?? '',
  };
}

const FUNERAL_AGE_MIN = 18;
const FUNERAL_AGE_MAX = 75;

/** Resolve TCS agent code: caller profile → application's agent → local dev fallback. */
async function resolveAgentUserCode(
  callerUserId: number,
  applicationId?: number
): Promise<string | null> {
  const callerRow = await QAgentProfiles.getAgentProfileValue(callerUserId, 'tcs_agent_code');
  if (callerRow?.field_value) return callerRow.field_value;

  if (applicationId) {
    const appRows = await QApplications.getApplicationOwnership(applicationId);
    const agentId = appRows?.[0]?.created_by_agent_id;
    if (agentId) {
      const agentRow = await QAgentProfiles.getAgentProfileValue(Number(agentId), 'tcs_agent_code');
      if (agentRow?.field_value) return agentRow.field_value;
    }
  }

  if (!env.NEDBANK_API_ENABLED) {
    logger.info('[Funeral] Using local dev agent code fallback', { callerUserId, applicationId });
    return LOCAL_FUNERAL_AGENT_CODE;
  }

  return null;
}

/** Computes completed years of age from a date-of-birth string. */
function computeMainMemberAge(dob: string): number {
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const m = today.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < birth.getDate())) age--;
  return Math.max(0, age);
}

const router = Router();

const wrap = (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) =>
    fn(req, res, next).catch(next);

router.use(requireAuth);

// ── 0. Product config (non-secret, served from in-memory service config) ──
router.get('/product-config', wrap(async (_req, res) => {
  res.json(funeralInsuranceService.getProductConfig());
}));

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
    const applicationId = req.query.applicationId ? Number(req.query.applicationId) : undefined;
    const data = await funeralInsuranceService.getCoverAmountRanges(productId, req.body, applicationId);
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
    const applicationId = req.query.applicationId ? Number(req.query.applicationId) : undefined;
    const data = await funeralInsuranceService.getPolicySectionCount(productCategoryId, id, applicationId);
    res.json(data);
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 5. Dependent List ──
router.post('/products/dependentlists', wrap(async (req, res) => {
  try {
    const applicationId = req.query.applicationId ? Number(req.query.applicationId) : undefined;
    const data = await funeralInsuranceService.getDependentList(req.body, applicationId);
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

  // ── Family Supporter cover-cap pre-check ─────────────────────────────────
  try {
    const [allowedRow, coverRow, fsEnabledRow, fsAmtRow, fsPeriodRow] = await Promise.all([
      QApplications.getScalarAnswer(applicationId, 'setup_plan.allowed_cover_amount'),
      QApplications.getScalarAnswer(applicationId, 'setup_plan.self_cover_amount'),
      QApplications.getScalarAnswer(applicationId, 'optional_benefits.main_family_supporter'),
      QApplications.getScalarAnswer(applicationId, 'optional_benefits.main_family_supporter_amount'),
      QApplications.getScalarAnswer(applicationId, 'optional_benefits.main_family_supporter_period'),
    ]);

    const allowedAmount = Number(allowedRow?.[0]?.field_value ?? 0);
    const mainCover     = Number(coverRow?.[0]?.field_value ?? 0);
    let   fsEnabled     = false;
    try { fsEnabled = JSON.parse(fsEnabledRow?.[0]?.field_value ?? 'false'); } catch { /* ignore */ }

    if (allowedAmount > 0 && fsEnabled) {
      let monthly = 0;
      let months  = 0;
      try { monthly = Number(JSON.parse(fsAmtRow?.[0]?.field_value ?? '0')); } catch { /* ignore */ }
      try { months  = Number(String(JSON.parse(fsPeriodRow?.[0]?.field_value ?? '"0"')).split('_')[0]); } catch { /* ignore */ }

      const fsTotal = monthly * months;
      if (fsTotal > 0 && mainCover + fsTotal > allowedAmount) {
        res.status(422).json({
          error: 'fs_benefit_exceeds_cover_limit',
          resultDescription: `Total policy value (N$${(mainCover + fsTotal).toLocaleString()}) exceeds your allowed cover of N$${allowedAmount.toLocaleString()}. Remove or reduce the Family Supporter benefit.`,
        });
        return;
      }
    }
  } catch (fsCheckErr) {
    logger.warn('[GenerateQuote] FS cover-cap pre-check failed, proceeding', {
      applicationId,
      error: (fsCheckErr as Error).message,
    });
  }

  try {
    const agentUserCode = await resolveAgentUserCode(Number((req as any).user!.id), applicationId);
    if (!agentUserCode) {
      res.status(400).json({ error: 'agent_code_missing', message: 'Your agent profile does not have a TCS agent code configured. Please contact your administrator.' });
      return;
    }

    // Pre-flight: all non-domestic-worker dependants must have a relationship_code.
    // Missing codes produce generic/incorrect RelationDescription values sent to Nedbank.
    const depRowsForCheck = await QApplications.getApplicationSection(applicationId, 'dependants')
      .then((r: any[]) => r.length > 0 ? r : QApplications.getApplicationSection(applicationId, 'children'));
    const dependantsWithoutRelType = (depRowsForCheck as any[]).filter(
      (dep: any) => !isDomesticWorker(dep) && !dep.relationship_code
    );
    if (dependantsWithoutRelType.length > 0) {
      logger.warn('[GenerateQuote] Blocking quote — dependants missing relationship_code', {
        applicationId,
        count: dependantsWithoutRelType.length,
      });
      res.status(422).json({
        error: 'dependants_incomplete',
        message: 'One or more dependants are missing a relationship type. Please re-open the Dependants section, select a relationship type for each dependant, and save before continuing.',
      });
      return;
    }

    // Use the programmatic payload builder for complete OLifE structure
    const rawResponse = await funeralInsuranceService.generateQuoteForApplication(
      applicationId,
      productCode,
      agentUserCode
    );

    // Parse key premium fields out of the raw Nedbank oLife structure
    const parsed = parseNedbankQuoteResponse(rawResponse);

    // Treat any non-R00 result as a business error — validation errors (IBRVAL),
    // reference mismatches (R01), etc. should surface as 422, not as a silent
    // zero-premium success response.
    if (parsed.resultCode !== 'R00') {
      logger.warn('[GenerateQuote] Nedbank returned non-success result', {
        applicationId,
        resultCode: parsed.resultCode,
        resultDescription: parsed.resultDescription,
      });
      res.status(422).json({
        error: 'quote_failed',
        resultCode: parsed.resultCode,
        resultDescription: NEDBANK_RESULT_DESCRIPTIONS[parsed.resultCode] ?? parsed.resultDescription,
        details: (rawResponse as any)?.metadata?.validationErrors ?? [],
      });
      return;
    }

    // Persist parsed values as application answers so the review_quote
    // section is pre-filled when the form re-renders.
    // dependantsFingerprint is hoisted so it can be included in the HTTP response,
    // allowing the frontend to sync local formData immediately without a page reload.
    let dependantsFingerprint: string | undefined;
    try {
      await withTransaction(async (runner) => {
        // Numeric fields are stored as raw numbers (e.g. "11.25") so JSON.parse loads
        // them back as numbers — matching their "numeric" schema type.
        // String fields must be wrapped with JSON.stringify (e.g. '"11"') so JSON.parse
        // returns a string — matching their "text" schema type.
        const answerPairs: Array<[string, string]> = [
          ['review_quote.total_premium',       String(parsed.netPremium)],
          ['review_quote.gross_premium',        String(parsed.grossPremium)],
          ['review_quote.discount_amount',      String(parsed.discountAmount)],
          ['review_quote.discount_percentage',  JSON.stringify(String(parsed.discountPercentage))],
          ['review_quote.admin_fee',            String(parsed.adminFee)],
          ['review_quote.tracking_id',          JSON.stringify(parsed.trackingId)],
        ];
        for (const [key, value] of answerPairs) {
          await QApplications.upsertScalarAnswer(applicationId, key, value, runner);
        }

        // Store dependants fingerprint so staleness can be detected if dependants change
        // after this quote is generated. See buildDependantsFingerprint for the contract.
        try {
          const depRowsForFp = await QApplications.getApplicationSection(applicationId, 'dependants')
            .then((r: any[]) => r.length > 0 ? r : QApplications.getApplicationSection(applicationId, 'children'));
          const fpRowsForFp = await QApplications.getApplicationSection(applicationId, 'family_packages');
          dependantsFingerprint = buildDependantsFingerprint(depRowsForFp, fpRowsForFp);
          await QApplications.upsertScalarAnswer(applicationId, 'review_quote.dependants_fingerprint',
            JSON.stringify(dependantsFingerprint), runner);
        } catch (fpErr) {
          logger.warn('[GenerateQuote] Failed to store dependants fingerprint', { error: (fpErr as Error).message });
        }
      });
    } catch (e) {
      logger.warn('[GenerateQuote] Failed to save review_quote answers', { error: (e as Error).message });
    }

    // Save trackingId + summary into api_metadata (used by issue-policy-for-application)
    try {
      const metaRows = await QApplications.getApplicationMetadata(applicationId);
      const existing = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
      await QApplications.updateApplicationMetadata(applicationId, {
        ...existing,
        trackingID: parsed.trackingId,
        netPremium: parsed.netPremium,
        quotedAt: new Date().toISOString(),
      }, false);
    } catch (e) {
      logger.warn('[GenerateQuote] Failed to persist quote metadata', { error: (e as Error).message });
    }

    logger.info('[GenerateQuote] Quote generated', {
      applicationId,
      trackingId: parsed.trackingId,
      netPremium: parsed.netPremium,
    });

    res.json({ ...parsed, dependantsFingerprint });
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
    const agentUserCode = await resolveAgentUserCode(Number((req as any).user!.id), applicationId);
    if (!agentUserCode) {
      res.status(400).json({ error: 'agent_code_missing', message: 'Your agent profile does not have a TCS agent code configured. Please contact your administrator.' });
      return;
    }

    // ── Cover-limit guard for BYO (funeral_cover_tcs) ──
    // Re-check the consumer's remaining cover capacity before issuing. A negative
    // allowedAmount means the client already meets or exceeds the Nedbank ceiling.
    //
    // Skipped for dependants-only policies, which request no cover on the main
    // member and so can't breach their ceiling. Both the plan selection and the
    // requested amount have to agree before we skip — if either is missing or
    // unreadable we run the check, because a false block is recoverable but
    // issuing over the ceiling isn't.
    if (productCode === 'funeral_cover_tcs' && !(await isDependantsOnly(applicationId))) {
      const appRows = await QApplications.getApplicationOwnership(applicationId);
      const userId = appRows?.[0]?.user_id;
      if (userId) {
        const identityRows = await QIdentities.getIdentityDetailsByUserId(userId);
        const idNumber: string = identityRows?.[0]?.id_number;
        if (idNumber) {
          const epcProductId = funeralInsuranceService.getProductConfig().epcProductIdTcs;
          const coverRaw = await funeralInsuranceService.getConsumerCoverAmountDetails(epcProductId, [idNumber]);
          const details = coverRaw?.data?.[0]?.allowedcoveramountdetails;
          if (details) {
            const allowedAmount = Number(details.allowedcoveramount ?? 0);
            if (allowedAmount <= 0) {
              const existingAmount = Number(details.existingcoveramount ?? 0);
              logger.warn('[IssuePolicy] Blocked: client has reached or exceeded maximum funeral cover', {
                applicationId,
                allowedAmount,
                existingAmount,
              });
              res.status(422).json({
                error: 'cover_limit_exceeded',
                message: `This client already has N$${existingAmount.toLocaleString('en-ZA')} of Nedbank funeral cover, which meets or exceeds the maximum allowed. No additional cover can be issued.`,
                allowedAmount,
                existingAmount,
              });
              return;
            }
          }
        }
      }
    }

    // Pre-flight: dependants fingerprint check — blocks issue if dependants changed after quote.
    // See buildDependantsFingerprint for the contract. Frontend enforces this too (useFuneralApi.ts).
    try {
      const [storedFpRow, trackingRow] = await Promise.all([
        QApplications.getScalarAnswer(applicationId, 'review_quote.dependants_fingerprint'),
        QApplications.getScalarAnswer(applicationId, 'review_quote.tracking_id'),
      ]);
      if (trackingRow?.[0]?.field_value) {
        const storedFp: string | null = storedFpRow?.[0]?.field_value
          ? JSON.parse(storedFpRow[0].field_value)
          : null;
        const depRowsForFp = await QApplications.getApplicationSection(applicationId, 'dependants')
          .then((r: any[]) => r.length > 0 ? r : QApplications.getApplicationSection(applicationId, 'children'));
        const fpRowsForFp = await QApplications.getApplicationSection(applicationId, 'family_packages');
        const currentFp = buildDependantsFingerprint(depRowsForFp, fpRowsForFp);
        if (!storedFp || storedFp !== currentFp) {
          logger.warn('[IssuePolicy] Blocked: dependants changed since last quote', { applicationId });
          res.status(422).json({
            error: 'quote_stale_dependants',
            message: 'Dependants have changed since the last quote was generated. Please return to the Review Quote step and regenerate the quote before submitting.',
          });
          return;
        }
      }
    } catch (fpCheckErr) {
      logger.warn('[IssuePolicy] Fingerprint check failed, proceeding', { error: (fpCheckErr as Error).message });
    }

    // Pre-flight: same relationship_code check as generate-quote.
    const depRowsForIssueCheck = await QApplications.getApplicationSection(applicationId, 'dependants')
      .then((r: any[]) => r.length > 0 ? r : QApplications.getApplicationSection(applicationId, 'children'));
    const dependantsWithoutRelTypeForIssue = (depRowsForIssueCheck as any[]).filter(
      (dep: any) => !isDomesticWorker(dep) && !dep.relationship_code
    );
    if (dependantsWithoutRelTypeForIssue.length > 0) {
      logger.warn('[IssuePolicy] Blocking issue — dependants missing relationship_code', {
        applicationId,
        count: dependantsWithoutRelTypeForIssue.length,
      });
      res.status(422).json({
        error: 'dependants_incomplete',
        message: 'One or more dependants are missing a relationship type. Please re-open the Dependants section, select a relationship type for each dependant, and save before continuing.',
      });
      return;
    }

    const policyResponse = await funeralInsuranceService.issuePolicyProgrammatic(applicationId, productCode, agentUserCode);

    // Treat any non-R00 result as a business error — same pattern as generate-quote-for-application.
    const resultCode: string =
      (policyResponse as any)?.resultSet?.resultCode ??
      (policyResponse as any)?.resultCode ??
      '';
    const resultDescription: string =
      (policyResponse as any)?.resultSet?.resultDescription ??
      (policyResponse as any)?.resultDescription ??
      '';

    if (resultCode && resultCode !== 'R00') {
      logger.warn('[IssuePolicy] Nedbank returned non-success result', {
        applicationId,
        resultCode,
        resultDescription,
      });
      res.status(422).json({
        error: 'policy_issue_failed',
        resultCode,
        resultDescription: NEDBANK_RESULT_DESCRIPTIONS[resultCode] ?? resultDescription,
        details: (policyResponse as any)?.metadata?.validationErrors ?? [],
      });
      return;
    }

    // Persist policy details in metadata (merge with existing)
    try {
      const metaRows = await QApplications.getApplicationMetadata(applicationId);
      const metadata = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
      await QApplications.updateApplicationMetadata(applicationId, {
        ...metadata,
        policyNumber: (policyResponse as any).policyNumber,
        policyStatus: (policyResponse as any).status,
        issuedAt: new Date().toISOString(),
        resultCode,
        resultDescription,
        ...((policyResponse as any).rejectionReasonCode ? { rejectionReasonCode: (policyResponse as any).rejectionReasonCode } : {}),
        ...((policyResponse as any).rejectionReasonDescription ? { rejectionReasonDescription: (policyResponse as any).rejectionReasonDescription } : {}),
      }, false);
    } catch (e) {
      logger.warn('[IssuePolicy] Failed to persist policy metadata', { error: (e as Error).message });
    }

    logger.info('[IssuePolicy] Policy issued successfully', {
      applicationId,
      resultCode,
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

// ── 16. CIS Check (funeral_fixed) ──
// Verifies the client has a Nedbank CIS number.
// Accepts either:
//   { applicationId } — resume path: resolves userId from the application (agent must be the creator)
//   { clientId }      — pre-creation path: resolves userId directly (agent must own the client)
router.post('/cis-check', wrap(async (req, res) => {
  const { applicationId, clientId } = req.body as { applicationId?: number; clientId?: number };

  if (!applicationId && !clientId) {
    res.status(400).json({ error: 'applicationId or clientId is required' });
    return;
  }

  try {
    let userId: number;
    const logRef = applicationId ? { applicationId } : { clientId };

    if (clientId) {
      // Pre-creation path — authorize inline
      const callerId = Number(req.user!.id);
      const callerRoles: string[] = req.user!.roles || [];
      const isAdminOrOps = callerRoles.includes('admin') || callerRoles.includes('ops');
      const isSelf = callerId === Number(clientId);
      if (!isAdminOrOps && !isSelf) {
        const ownership = await QUsers.verifyClientBelongsToAgent(clientId, callerId);
        if (!ownership?.length) {
          res.status(403).json({ error: 'forbidden', message: 'You do not have access to this client.' });
          return;
        }
      }
      userId = Number(clientId);
    } else {
      const appRows = await QApplications.getApplicationOwnership(applicationId!);
      userId = appRows?.[0]?.user_id;
      if (!userId) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }
    }

    const identityRows = await QIdentities.getIdentityDetailsByUserId(userId);
    const idNumber: string = identityRows?.[0]?.id_number;
    if (!idNumber) {
      res.status(404).json({ error: 'Client identity not found' });
      return;
    }

    const response = await funeralInsuranceService.getClientDetails(idNumber, applicationId);

    if (response.resultSet?.resultCode !== 'R00' || !response.data?.cisNumber) {
      logger.info('[CisCheck] Client has no CIS number', logRef);
      res.status(422).json({
        error: 'no_cis_number',
        message: 'The client could not be verified as a Nedbank client. This product is only available to existing Nedbank clients.',
      });
      return;
    }

    logger.info('[CisCheck] CIS number verified', logRef);
    res.json({ hasCisNumber: true, cisNumber: response.data.cisNumber });
  } catch (err) {
    logger.warn('[CisCheck] ICON API error — treating as no CIS', { error: (err as Error).message });
    res.status(422).json({
      error: 'no_cis_number',
      message: 'The client could not be verified as a Nedbank client. This product is only available to existing Nedbank clients.',
    });
  }
}));

// ── 17. Fixed Product Section Check ──
// Resolves the client's ID server-side, calls Nedbank policysectioncounts,
// and returns normalised eligibility for the two fixed-product packages.
// Accepts either:
//   { applicationId } — resume path: resolves userId from the application
//   { clientId }      — pre-creation path: resolves userId directly (agent must own the client)
// Fail-closed: 422 if identity or API call fails.
router.post('/fixed-section-check', wrap(async (req, res) => {
  const { applicationId, clientId } = req.body as { applicationId?: number; clientId?: number };

  if (!applicationId && !clientId) {
    res.status(400).json({ error: 'applicationId or clientId is required' });
    return;
  }

  const SECTION_IDS = {
    individual30k: 'FNDFUN',
    familyCover: 'FUNFAMPL',
  } as const;

  try {
    let userId: number;
    const logRef = applicationId ? { applicationId } : { clientId };

    if (clientId) {
      // Pre-creation path — authorize inline
      const callerId = Number(req.user!.id);
      const callerRoles: string[] = req.user!.roles || [];
      const isAdminOrOps = callerRoles.includes('admin') || callerRoles.includes('ops');
      const isSelf = callerId === Number(clientId);
      if (!isAdminOrOps && !isSelf) {
        const ownership = await QUsers.verifyClientBelongsToAgent(clientId, callerId);
        if (!ownership?.length) {
          res.status(403).json({ error: 'forbidden', message: 'You do not have access to this client.' });
          return;
        }
      }
      userId = Number(clientId);
    } else {
      const appRows = await QApplications.getApplicationOwnership(applicationId!);
      userId = appRows?.[0]?.user_id;
      if (!userId) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }
    }

    const identityRows = await QIdentities.getIdentityDetailsByUserId(userId);
    const idNumber: string = identityRows?.[0]?.id_number;
    if (!idNumber) {
      res.status(404).json({ error: 'Client identity not found' });
      return;
    }

    const productConfig = funeralInsuranceService.getProductConfig();
    const response = await funeralInsuranceService.getPolicySectionCount(productConfig.productCategoryId, idNumber, applicationId);

    const sections: PolicySectionItem[] = response?.data?.[0]?.policyType ?? [];

    const findSection = (sectionId: string) => sections.find((s) => s.sectionId === sectionId);

    const build = (sectionId: string) => {
      const s = findSection(sectionId);
      const existingCount = s?.existingCount ?? 0;
      const maximumCount = s?.maximumCount ?? 1;
      return { existingCount, maximumCount, allowed: existingCount < maximumCount };
    };

    const result: FixedSectionEligibility = {
      individual30k: build(SECTION_IDS.individual30k),
      familyCover:   build(SECTION_IDS.familyCover),
    };

    logger.info('[FixedSectionCheck] Eligibility resolved', {
      ...logRef,
      individual30kAllowed: result.individual30k.allowed,
      familyCoverAllowed:   result.familyCover.allowed,
    });

    res.json(result);
  } catch (err) {
    logger.warn('[FixedSectionCheck] Failed to resolve eligibility', {
      ...(applicationId ? { applicationId } : { clientId }),
      error: (err as Error).message,
    });
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 18. Age Check ──
// Pre-creation gate: verifies the client's age is 18–74 (must not yet have turned 75).
// Accepts { clientId } only — age is immutable, so no applicationId path is needed.
// Fail-closed: 422 if identity or DOB is missing.
router.post('/age-check', wrap(async (req, res) => {
  const { clientId, productKey } = req.body as { clientId?: number; productKey?: string };

  if (!clientId) {
    res.status(400).json({ error: 'clientId is required' });
    return;
  }

  // Authorize: caller must be admin/ops, the client themselves, or the owning agent
  const callerId = Number(req.user!.id);
  const callerRoles: string[] = (req.user as any)?.roles || [];
  const isAdminOrOps = callerRoles.includes('admin') || callerRoles.includes('ops');
  const isSelf = callerId === Number(clientId);
  if (!isAdminOrOps && !isSelf) {
    const ownership = await QUsers.verifyClientBelongsToAgent(clientId, callerId);
    if (!ownership?.length) {
      res.status(403).json({ error: 'forbidden', message: 'You do not have access to this client.' });
      return;
    }
  }

  const identityRows = await QIdentities.getIdentityDetailsByUserId(Number(clientId));
  const dob: string | undefined = identityRows?.[0]?.date_of_birth;
  if (!dob) {
    res.status(422).json({ error: 'identity_not_found', message: 'Client identity or date of birth not found.' });
    return;
  }

  const age = computeMainMemberAge(dob);

  // Fixed products have a lower max entry age (55) than BYO (74)
  const isFixed = productKey === 'funeral_fixed';
  const effectiveMaxAge = isFixed ? 55 : FUNERAL_AGE_MAX;

  if (age < FUNERAL_AGE_MIN) {
    res.status(422).json({ error: 'main_member_too_young', age, minAge: FUNERAL_AGE_MIN, maxAge: effectiveMaxAge, message: `The main member must be at least ${FUNERAL_AGE_MIN} years old to apply for this product.` });
    return;
  }
  if (isFixed ? age > effectiveMaxAge : age >= effectiveMaxAge) {
    res.status(422).json({ error: 'main_member_too_old', age, minAge: FUNERAL_AGE_MIN, maxAge: effectiveMaxAge, message: isFixed ? `The main member must be ${effectiveMaxAge} years or younger to apply for this product.` : `The main member must not yet have turned ${effectiveMaxAge} to apply for this product.` });
    return;
  }

  logger.info('[AgeCheck] Main member age verified', { clientId, age, productKey });
  res.json({ eligible: true, age });
}));

// ── 19. Consumer Cover Check ──
router.post('/consumer-cover-check', wrap(async (req, res) => {
  const { applicationId, idNumber: directIdNumber } = req.body as {
    applicationId?: number;
    idNumber?: string;
  };

  let idNumber: string;

  if (directIdNumber) {
    idNumber = String(directIdNumber).trim();
    if (!idNumber) {
      res.status(400).json({ error: 'idNumber is required' });
      return;
    }
  } else if (applicationId) {
    try {
      const appRows = await QApplications.getApplicationOwnership(applicationId);
      const userId = appRows?.[0]?.user_id;
      if (!userId) {
        res.status(404).json({ error: 'Application not found' });
        return;
      }

      const identityRows = await QIdentities.getIdentityDetailsByUserId(userId);
      const resolvedId: string = identityRows?.[0]?.id_number;
      if (!resolvedId) {
        res.status(404).json({ error: 'Client identity not found for this application' });
        return;
      }
      idNumber = resolvedId;
    } catch (err) {
      const apiErr = handleNedbankError(err);
      res.status(apiErr.statusCode).json(apiErr);
      return;
    }
  } else {
    res.status(400).json({ error: 'applicationId or idNumber is required' });
    return;
  }

  try {
    const epcProductId = funeralInsuranceService.getProductConfig().epcProductIdTcs;
    const raw = await funeralInsuranceService.getConsumerCoverAmountDetails(epcProductId, [idNumber]);

    const resultCode: string = raw?.resultSet?.resultCode ?? '';
    const resultDescription: string = raw?.resultSet?.resultDescription ?? '';

    const item = raw?.data?.[0];
    const details = item?.allowedcoveramountdetails;

    if (!details) {
      // Nedbank answered successfully but holds no record for this identifier.
      // That is not a failure: dependants legitimately carry passports and birth
      // certificate numbers Nedbank can't match. Reported as a 200 with
      // checked:false so callers can tell it apart from a call that went wrong.
      if (!resultCode || resultCode === 'R00') {
        res.json({ checked: false, reason: 'no_details', resultCode, resultDescription });
        return;
      }
      // Nedbank rejected the request outright — a genuine failure.
      res.status(422).json({ error: 'cover_check_failed', resultCode, resultDescription });
      return;
    }

    res.json({
      checked:         true,
      existingAmount:  Number(details.existingcoveramount  ?? 0),
      allowedAmount:   Number(details.allowedcoveramount   ?? 0),
      maxAmount:       Number(details.maxallowedcoveramount ?? 0),
      minAmount:       Number(details.minallowedcoveramount ?? 0),
      resultCode,
      resultDescription,
    });
  } catch (err) {
    const apiErr = handleNedbankError(err);
    res.status(apiErr.statusCode).json(apiErr);
  }
}));

// ── 20. Clear Quote for Application ──
// Agent-accessible endpoint to wipe stale quote data when dependants change after a quote.
// Mirrors what the admin PENDING_CORRECTION transition does via clearFuneralQuoteAnswers.
router.post('/clear-quote-for-application', wrap(async (req, res) => {
  const { applicationId } = req.body as { applicationId: number };
  if (!applicationId) {
    res.status(400).json({ error: 'applicationId is required' });
    return;
  }

  // Ownership check: caller must own the application or be admin/ops
  const callerId = Number(req.user!.id);
  const callerRoles: string[] = req.user!.roles || [];
  const isAdminOrOps = callerRoles.includes('admin') || callerRoles.includes('ops');
  if (!isAdminOrOps) {
    const appRows = await QApplications.getApplicationOwnership(applicationId);
    const appUserId = appRows?.[0]?.user_id;
    if (!appUserId) {
      res.status(404).json({ error: 'Application not found' });
      return;
    }
    // Agents: check the application belongs to one of their clients
    const isOwner = callerId === Number(appUserId);
    if (!isOwner) {
      const ownership = await QUsers.verifyClientBelongsToAgent(appUserId, callerId);
      if (!ownership?.length) {
        res.status(403).json({ error: 'forbidden', message: 'You do not have access to this application.' });
        return;
      }
    }
  }

  await QApplications.clearFuneralQuoteAnswers(applicationId);
  logger.info('[ClearQuote] Cleared stale quote answers', { applicationId, callerId });
  res.json({ ok: true });
}));

export default router;
