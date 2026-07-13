/**
 * Unit tests for the agent email suppression helper.
 * These are pure-function tests — no DB or network required.
 */

import { describe, it, expect } from 'vitest';
import {
  shouldSuppressAgentClientEmail,
  AGENT_EMAIL_SUPPRESSED_PRODUCT_KEYS,
  AGENT_EMAIL_KEPT_STATES,
} from '../constants/agentEmailSuppression';

describe('shouldSuppressAgentClientEmail', () => {
  // ── Suppressed states on opted-in products ─────────────────────────────────

  const suppressedStates = [
    'SUBMITTED',
    'UNDER_REVIEW',
    'PROCESSING',
    'PENDING_CORRECTION',
    'CREDIT_DECLINED',
    'OFFERED',
    'ACCEPTED',
    'OFFER_REJECTED',
  ];

  for (const product of AGENT_EMAIL_SUPPRESSED_PRODUCT_KEYS) {
    for (const state of suppressedStates) {
      it(`suppresses ${state} for AGENT application on ${product}`, () => {
        expect(shouldSuppressAgentClientEmail('AGENT', product, state)).toBe(true);
      });
    }
  }

  // ── Kept states on opted-in products ───────────────────────────────────────

  for (const product of AGENT_EMAIL_SUPPRESSED_PRODUCT_KEYS) {
    for (const state of AGENT_EMAIL_KEPT_STATES) {
      it(`does NOT suppress ${state} for AGENT application on ${product}`, () => {
        expect(shouldSuppressAgentClientEmail('AGENT', product, state)).toBe(false);
      });
    }
  }

  // ── USER applications are never suppressed ─────────────────────────────────

  for (const product of AGENT_EMAIL_SUPPRESSED_PRODUCT_KEYS) {
    for (const state of suppressedStates) {
      it(`does NOT suppress ${state} for USER application on ${product}`, () => {
        expect(shouldSuppressAgentClientEmail('USER', product, state)).toBe(false);
      });
    }
  }

  // ── Products NOT in the opted-in list are never suppressed ─────────────────

  it('does NOT suppress for AGENT application on an unrelated product', () => {
    expect(shouldSuppressAgentClientEmail('AGENT', 'funeral_cover', 'SUBMITTED')).toBe(false);
  });

  it('does NOT suppress for AGENT application on an unrelated product even for a kept state', () => {
    expect(shouldSuppressAgentClientEmail('AGENT', 'funeral_cover', 'APPROVED')).toBe(false);
  });

  // ── Null / undefined applicationType ───────────────────────────────────────

  it('does NOT suppress when applicationType is null', () => {
    expect(shouldSuppressAgentClientEmail(null, 'personal_loan', 'SUBMITTED')).toBe(false);
  });

  it('does NOT suppress when applicationType is undefined', () => {
    expect(shouldSuppressAgentClientEmail(undefined, 'personal_loan', 'SUBMITTED')).toBe(false);
  });
});
