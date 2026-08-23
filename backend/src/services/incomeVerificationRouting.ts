/**
 * Income Verification Routing
 *
 * Classifies income-verification flags into bounce-class (must go to
 * PENDING_CORRECTION) vs continue-class (application keeps flowing to RPA
 * and credit, flagged on the record) and applies the resulting workflow
 * transition plus notification. This is the single place that decides what
 * happens after a verification result is computed.
 *
 * "Any bounce flag wins" — a single BOUNCE-class flag on a verification
 * takes it out of the continue path regardless of how many CONTINUE-class
 * flags are also present.
 */

import { transitionWorkflow } from './workflow';
import { getIntegrationConfig } from './integrationConfig';
import { applications as QApplications } from '../queries';

export type FlagClass = 'INFO' | 'CONTINUE' | 'BOUNCE';
export type VerificationOutcome = 'CLEAR' | 'CONTINUE_FLAGGED' | 'BOUNCE' | 'ERROR';

export interface ClassifiedFlag {
  /** Machine identifier for the flag, stable across renamed display text. */
  code: string;
  /** Stored/displayed text — identical to what was pushed to `flags` before this split existed. */
  message: string;
  class: FlagClass;
}

/**
 * Products that never transition on income-verification flags — ops
 * reviews these manually via the verifications panel. Applies to both
 * bounce- and continue-class outcomes: a flag-only product's application
 * never moves off SUBMITTED because of income verification.
 */
export const FLAG_ONLY_PRODUCTS = ['vehicle_finance'];

/**
 * Reduce a set of classified flags to a single routing outcome.
 * Any BOUNCE-class flag wins over any number of CONTINUE-class flags.
 */
export function classifyFlags(flags: ClassifiedFlag[]): {
  outcome: VerificationOutcome;
  bounceReasons: string[];
  continueReasons: string[];
} {
  const bounceReasons = flags.filter(f => f.class === 'BOUNCE').map(f => f.message);
  const continueReasons = flags.filter(f => f.class === 'CONTINUE').map(f => f.message);

  const outcome: VerificationOutcome = bounceReasons.length > 0
    ? 'BOUNCE'
    : continueReasons.length > 0
      ? 'CONTINUE_FLAGGED'
      : 'CLEAR';

  return { outcome, bounceReasons, continueReasons };
}

export interface ApplyRoutingParams {
  applicationId: number;
  productKey: string;
  /** Only 'BOUNCE' and 'CONTINUE_FLAGGED' trigger action here; 'CLEAR' is a no-op. */
  outcome: VerificationOutcome;
  /** All stored flags (including INFO) — used for the bounce action-required email body, unchanged from today. */
  allFlags: string[];
  /** Continue-class flags only (no INFO) — used for the passthrough + credit-team emails. */
  continueFlags: string[];
  isAgentApplication: boolean;
  declaredIncome: number;
  extractedAverage: number;
  variancePercent: number;
}

/**
 * Single place that decides the workflow transition and which email fires
 * for a verification outcome.
 *
 * - BOUNCE: transitions to PENDING_CORRECTION via `flag_for_correction`
 *   (respecting FLAG_ONLY_PRODUCTS and the corrections-cycle limit), then
 *   sends the existing action-required email (agent on agent apps,
 *   applicant on user apps).
 * - CONTINUE_FLAGGED: no transition; sends the new FYI "went through with
 *   flags" email to agent applications only (no email on user apps).
 * - CLEAR: no transition, no email.
 */
export async function applyVerificationRouting(params: ApplyRoutingParams): Promise<void> {
  const { applicationId, productKey, outcome, continueFlags, isAgentApplication } = params;

  if (outcome === 'BOUNCE') {
    await bounce(params);
    return;
  }

  if (outcome === 'CONTINUE_FLAGGED') {
    if (FLAG_ONLY_PRODUCTS.includes(productKey)) {
      console.log(`[INCOME_ROUTING] Application ${applicationId} (${productKey}) continue-flagged — flag-only product reviewed by ops, no email`);
      return;
    }
    if (!isAgentApplication) {
      console.log(`[INCOME_ROUTING] Application ${applicationId} continue-flagged — user application, no email`);
      return;
    }
    try {
      const { sendIncomeVerificationPassthrough } = await import('./notificationsService');
      await sendIncomeVerificationPassthrough({
        applicationId,
        flags: continueFlags,
      });
      console.log(`[INCOME_ROUTING] Passthrough notification email sent for application ${applicationId}`);
    } catch (emailErr) {
      console.error(`[INCOME_ROUTING] Failed to send passthrough notification email for application ${applicationId}:`, emailErr);
    }
    return;
  }

  // CLEAR: no transition, no email
}

async function bounce(params: ApplyRoutingParams): Promise<void> {
  const { applicationId, productKey, allFlags, isAgentApplication } = params;

  if (FLAG_ONLY_PRODUCTS.includes(productKey)) {
    console.log(
      `[INCOME_ROUTING] Application ${applicationId} (${productKey}) bounced with ${allFlags.length} issue(s) — flag-only product, no status change`
    );
  } else {
    // Pre-check the corrections limit so that hitting it doesn't surface as
    // an error in the verification flow — the verification record itself
    // must still save so ops/RPA can pick it up as completed.
    const limitRaw = await getIntegrationConfig('max_correction_cycles', 3);
    const limit = Number.isFinite(Number(limitRaw)) && Number(limitRaw) > 0 ? Number(limitRaw) : 3;
    const count = await QApplications.getCorrectionCount(applicationId);

    if (count >= limit) {
      console.warn(
        `[INCOME_ROUTING] Application ${applicationId} already at corrections limit (${count}/${limit}) — flag recorded, no PENDING_CORRECTION transition`
      );
    } else {
      try {
        await transitionWorkflow({
          productKey,
          applicationId,
          actorId: 'system',
          actorRoles: ['admin', 'ops'],
          action: 'flag_for_correction',
          isAgentApplication,
        });
        console.log(`[INCOME_ROUTING] Application ${applicationId} transitioned to PENDING_CORRECTION (bounce)`);
      } catch (transitionErr) {
        console.error(`[INCOME_ROUTING] Failed to transition application ${applicationId} to PENDING_CORRECTION:`, transitionErr);
      }
    }
  }

  try {
    const { sendIncomeVerificationFlaggedEmail } = await import('./emailTemplates');
    await sendIncomeVerificationFlaggedEmail({
      applicationId,
      isAgentApplication,
      flags: allFlags,
      declaredIncome: params.declaredIncome,
      extractedAverage: params.extractedAverage,
      variancePercent: params.variancePercent,
    });
    console.log(`[INCOME_ROUTING] Bounce notification email sent for application ${applicationId}`);
  } catch (emailErr) {
    console.error(`[INCOME_ROUTING] Failed to send bounce notification email for application ${applicationId}:`, emailErr);
  }
}

/**
 * Convenience wrapper for failure paths that never built classified flags
 * (OCR FAILED, verification ERROR results, the 24h timeout worker). Always
 * routes as BOUNCE with a single synthetic flag describing the failure.
 */
export async function bounceForFailure(params: {
  applicationId: number;
  productKey: string;
  isAgentApplication: boolean;
  reason: string;
}): Promise<void> {
  await applyVerificationRouting({
    applicationId: params.applicationId,
    productKey: params.productKey,
    outcome: 'BOUNCE',
    allFlags: [params.reason],
    continueFlags: [],
    isAgentApplication: params.isAgentApplication,
    declaredIncome: 0,
    extractedAverage: 0,
    variancePercent: 0,
  });
}
