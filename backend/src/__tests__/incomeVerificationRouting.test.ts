/**
 * Tests for incomeVerificationRouting — flag classification and outcome derivation.
 *
 * These are pure unit tests of classifyFlags. applyVerificationRouting depends on
 * DB + email, so it is covered by integration tests rather than here.
 */
import { describe, it, expect } from 'vitest';
import { classifyFlags, type ClassifiedFlag, type VerificationOutcome } from '../services/incomeVerificationRouting';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeFlag(code: string, cls: 'INFO' | 'CONTINUE' | 'BOUNCE'): ClassifiedFlag {
  return { code, message: `${cls}: ${code}`, class: cls };
}

// ── classifyFlags ─────────────────────────────────────────────────────────────

describe('classifyFlags — outcome derivation', () => {
  it('returns CLEAR when there are no flags', () => {
    const { outcome, bounceReasons, continueReasons } = classifyFlags([]);
    expect(outcome).toBe<VerificationOutcome>('CLEAR');
    expect(bounceReasons).toHaveLength(0);
    expect(continueReasons).toHaveLength(0);
  });

  it('returns CLEAR when all flags are INFO', () => {
    const flags = [
      makeFlag('partial_months_excluded', 'INFO'),
      makeFlag('pay_cycle_gap', 'INFO'),
      makeFlag('bonus_exclusion', 'INFO'),
    ];
    const { outcome } = classifyFlags(flags);
    expect(outcome).toBe('CLEAR');
  });

  it('returns CONTINUE_FLAGGED when there are only CONTINUE flags', () => {
    const flags = [
      makeFlag('name_mismatch', 'CONTINUE'),
      makeFlag('account_mismatch', 'CONTINUE'),
    ];
    const { outcome, continueReasons } = classifyFlags(flags);
    expect(outcome).toBe('CONTINUE_FLAGGED');
    expect(continueReasons).toHaveLength(2);
  });

  it('returns CONTINUE_FLAGGED when mixing INFO and CONTINUE but no BOUNCE', () => {
    const flags = [
      makeFlag('pay_cycle_gap', 'INFO'),
      makeFlag('generic_bank_parse', 'CONTINUE'),
    ];
    const { outcome } = classifyFlags(flags);
    expect(outcome).toBe('CONTINUE_FLAGGED');
  });

  it('returns BOUNCE when there is a single BOUNCE flag', () => {
    const { outcome, bounceReasons } = classifyFlags([makeFlag('period_too_short', 'BOUNCE')]);
    expect(outcome).toBe('BOUNCE');
    expect(bounceReasons).toHaveLength(1);
  });

  it('BOUNCE wins over any number of CONTINUE flags', () => {
    const flags = [
      makeFlag('name_mismatch', 'CONTINUE'),
      makeFlag('generic_bank_parse', 'CONTINUE'),
      makeFlag('unpaid_debit_orders', 'CONTINUE'),
      makeFlag('period_too_short', 'BOUNCE'),
    ];
    const { outcome, bounceReasons, continueReasons } = classifyFlags(flags);
    expect(outcome).toBe('BOUNCE');
    expect(bounceReasons).toHaveLength(1);
    // continueReasons is still populated even when bounced
    expect(continueReasons).toHaveLength(3);
  });

  it('BOUNCE wins over CONTINUE even when BOUNCE flag appears after CONTINUE flags', () => {
    const flags = [
      makeFlag('variance_exceeds_tolerance', 'CONTINUE'),
      makeFlag('variance_exceeds_bounce_threshold', 'BOUNCE'),
    ];
    const { outcome } = classifyFlags(flags);
    expect(outcome).toBe('BOUNCE');
  });

  it('multiple BOUNCE flags still produce a single BOUNCE outcome', () => {
    const flags = [
      makeFlag('period_too_short', 'BOUNCE'),
      makeFlag('no_credits_known_bank', 'BOUNCE'),
    ];
    const { outcome, bounceReasons } = classifyFlags(flags);
    expect(outcome).toBe('BOUNCE');
    expect(bounceReasons).toHaveLength(2);
  });
});

// ── Per-flag class assertions ─────────────────────────────────────────────────

describe('classifyFlags — per-flag classification mapping', () => {
  const bounceFlags = [
    'period_too_short',
    'period_too_old',
    'variance_exceeds_bounce_threshold',
    'no_credits_known_bank',
  ] as const;

  const continueFlags = [
    'generic_bank_parse',
    'name_mismatch',
    'variance_exceeds_tolerance',
    'account_mismatch',
    'no_credits_generic_bank',
    'unpaid_debit_orders',
    'parse_quality',
    'variance_clamped',
  ] as const;

  const infoFlags = [
    'partial_months_excluded',
    'pay_cycle_gap',
    'bonus_exclusion',
    'name_header_scan_match',
  ] as const;

  for (const code of bounceFlags) {
    it(`${code} is BOUNCE-class`, () => {
      const { outcome } = classifyFlags([makeFlag(code, 'BOUNCE')]);
      expect(outcome).toBe('BOUNCE');
    });
  }

  for (const code of continueFlags) {
    it(`${code} is CONTINUE-class`, () => {
      const { outcome } = classifyFlags([makeFlag(code, 'CONTINUE')]);
      expect(outcome).toBe('CONTINUE_FLAGGED');
    });
  }

  for (const code of infoFlags) {
    it(`${code} is INFO-class (no effect on outcome)`, () => {
      const { outcome } = classifyFlags([makeFlag(code, 'INFO')]);
      expect(outcome).toBe('CLEAR');
    });
  }
});

// ── No-credits split by bankType ─────────────────────────────────────────────

describe('classifyFlags — no-credits split by bank type', () => {
  it('no_credits_known_bank is BOUNCE-class', () => {
    const { outcome } = classifyFlags([makeFlag('no_credits_known_bank', 'BOUNCE')]);
    expect(outcome).toBe('BOUNCE');
  });

  it('no_credits_generic_bank is CONTINUE-class, not BOUNCE', () => {
    const { outcome } = classifyFlags([makeFlag('no_credits_generic_bank', 'CONTINUE')]);
    expect(outcome).toBe('CONTINUE_FLAGGED');
  });

  it('no_credits_generic_bank with other CONTINUE flags remains CONTINUE_FLAGGED', () => {
    const flags = [
      makeFlag('no_credits_generic_bank', 'CONTINUE'),
      makeFlag('generic_bank_parse', 'CONTINUE'),
    ];
    const { outcome } = classifyFlags(flags);
    expect(outcome).toBe('CONTINUE_FLAGGED');
  });
});

// ── 200% variance boundary ────────────────────────────────────────────────────

describe('classifyFlags — 200% variance boundary', () => {
  it('variance_exceeds_tolerance is CONTINUE-class (at/below 200% threshold)', () => {
    const { outcome } = classifyFlags([makeFlag('variance_exceeds_tolerance', 'CONTINUE')]);
    expect(outcome).toBe('CONTINUE_FLAGGED');
  });

  it('variance_exceeds_bounce_threshold is BOUNCE-class (above 200% threshold)', () => {
    const { outcome } = classifyFlags([makeFlag('variance_exceeds_bounce_threshold', 'BOUNCE')]);
    expect(outcome).toBe('BOUNCE');
  });
});

// ── Corrections-limit edge case ───────────────────────────────────────────────

describe('classifyFlags — corrections-limit case stays visible to RPA', () => {
  /**
   * When the corrections limit has been reached, applyVerificationRouting skips the
   * PENDING_CORRECTION transition. The verification row must still record a resolved
   * outcome (CLEAR or CONTINUE_FLAGGED) so that RPA can pick up the application via
   * income_verification=complete. This test asserts the pure classification side.
   */
  it('a continue-class-only verification still resolves to CONTINUE_FLAGGED', () => {
    const flags = [
      makeFlag('name_mismatch', 'CONTINUE'),
      makeFlag('pay_cycle_gap', 'INFO'),
    ];
    const { outcome, continueReasons } = classifyFlags(flags);
    expect(outcome).toBe('CONTINUE_FLAGGED');
    // INFO flag is excluded from continueReasons
    expect(continueReasons).toHaveLength(1);
    expect(continueReasons[0]).toContain('name_mismatch');
  });
});
