/**
 * Controls which workflow-state client emails are suppressed for agent-created
 * applications on specific products. The agent is responsible for communicating
 * interim status to the client; only the final APPROVED/COMPLETED emails are
 * sent to the client automatically.
 */

export const AGENT_EMAIL_SUPPRESSED_PRODUCT_KEYS = ['personal_loan', 'vehicle_finance', 'overdraft'] as const;

/** States for which the client email is KEPT even on agent-created applications. */
export const AGENT_EMAIL_KEPT_STATES = ['APPROVED', 'COMPLETED', 'ONBOARDED'] as const;

/**
 * Returns true when a client-facing workflow email should be suppressed.
 *
 * Suppression applies when ALL three conditions are met:
 *   1. The application was created by an agent (`applicationType === 'AGENT'`)
 *   2. The product is one that has opted in to this suppression rule
 *   3. The target state is not in the kept list (APPROVED, COMPLETED, ONBOARDED)
 *
 * Pure function — no side effects, no DB access.
 */
export function shouldSuppressAgentClientEmail(
  applicationType: string | null | undefined,
  productKey: string,
  toState: string,
): boolean {
  if (applicationType !== 'AGENT') return false;
  if (!(AGENT_EMAIL_SUPPRESSED_PRODUCT_KEYS as readonly string[]).includes(productKey)) return false;
  if ((AGENT_EMAIL_KEPT_STATES as readonly string[]).includes(toState)) return false;
  return true;
}
