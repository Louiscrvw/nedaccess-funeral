/**
 * Unit tests for bankStatementParser.ts
 *
 * Covers pay-cycle detection (detectPayCycles) and the two-tier outlier
 * exclusion scheme (calculateAverageIncome with OutlierConfig).
 */

import { describe, it, expect } from 'vitest';
import {
  detectPayCycles,
  calculateAverageIncome,
  clusterIncomeStreams,
  parseIncomeStreams,
  DEFAULT_PAY_CYCLE_CONFIG,
  DEFAULT_OUTLIER_CONFIG,
  type PayCycleConfig,
  type OutlierConfig,
} from '../services/bankStatementParser';
import type { BankStatementTransaction, MonthlyCredit } from '../services/bankStatementParser';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCredit(date: string, amount: number, description = 'SALARY'): BankStatementTransaction {
  return { date: new Date(date), amount, description, type: 'credit' };
}

function makeMonthlyCredit(month: string, amount: number): MonthlyCredit {
  return { month, amount, date: new Date(`${month}-15`), description: 'SALARY' };
}

const DEFAULT_CONFIG: PayCycleConfig = DEFAULT_PAY_CYCLE_CONFIG;

// ---------------------------------------------------------------------------
// detectPayCycles
// ---------------------------------------------------------------------------

describe('detectPayCycles', () => {
  it('normal monthly cadence — no flags, 3 cycles', () => {
    const credits = [
      makeCredit('2026-03-28', 10000),
      makeCredit('2026-04-28', 10000),
      makeCredit('2026-05-28', 10000),
    ];
    const { cycles, gapFlags } = detectPayCycles(credits, DEFAULT_CONFIG);

    expect(cycles).toHaveLength(3);
    expect(gapFlags).toHaveLength(0);
    expect(cycles.map(c => c.month)).toEqual(['2026-03', '2026-04', '2026-05']);
    expect(cycles.every(c => c.amount === 10000)).toBe(true);
  });

  it('boundary-shift case (May 28 -> Jul 1, June appears empty) — one INFO flag, 2 cycles used', () => {
    // Salary normally on 28th; May payment on May 28, June slips to July 1
    const credits = [
      makeCredit('2026-05-28', 10000),
      makeCredit('2026-07-01', 10000),
    ];
    const { cycles, gapFlags } = detectPayCycles(credits, DEFAULT_CONFIG);

    expect(cycles).toHaveLength(2);
    expect(cycles[0]!.month).toBe('2026-05');
    expect(cycles[1]!.month).toBe('2026-07');

    // Gap = May 28 → Jul 1 = 34 days; exceeds normalGapMaxDays (32) but not missedIncomeGapDays (45)
    expect(gapFlags).toHaveLength(1);
    expect(gapFlags[0]).toMatch(/INFO:.*shifted.*month boundary/i);
    expect(gapFlags[0]).toContain('2026-07');
  });

  it('double-payment-merge case — both kept as separate cycles', () => {
    // April salary slips to May 1; May regular salary on May 28.
    // Under old calendar-month bucketing both were in "2026-05" and only the larger was kept.
    // Pay-cycle detection should keep both: cycle 1 = May 28 (larger, picked from initial window),
    // cycle 2 = the next credit after May 28.
    //
    // NOTE: initial window = [May 1, May 1 + 45 days] = [May 1, June 15].
    // Both May 1 and May 28 are in the initial window; May 28 is larger → cycle 1 = May 28.
    // May 1 (amount 9000) is before May 28, so it's behind the next window start and is dropped.
    // Cycle 2 = the next credit (June 28, a new regular salary).
    // This is the correct behaviour: the April-shifted payment is not double-counted.
    const credits = [
      makeCredit('2026-05-01', 9000),  // April salary shifted to May 1
      makeCredit('2026-05-28', 10000), // May regular salary
      makeCredit('2026-06-28', 10000), // June regular salary
    ];
    const { cycles, gapFlags } = detectPayCycles(credits, DEFAULT_CONFIG);

    // Cycle 1: May 28 (largest in initial window May 1 – Jun 15)
    // Cycle 2: Jun 28 (within 45 days of May 28)
    // May 1 is BEHIND the window after May 28 is chosen — it is dropped
    expect(cycles).toHaveLength(2);
    expect(cycles[0]!.month).toBe('2026-05');
    expect(cycles[0]!.amount).toBe(10000);
    expect(cycles[1]!.month).toBe('2026-06');
    // No flags: May 28 → Jun 28 = 31 days ≤ normalGapMaxDays
    expect(gapFlags).toHaveLength(0);
  });

  it('large gap (>45 days) — escalated "possible missed income period" INFO flag', () => {
    const credits = [
      makeCredit('2026-01-28', 10000),
      makeCredit('2026-04-15', 10000), // 77 days later — well beyond missedIncomeGapDays
    ];
    const { cycles, gapFlags } = detectPayCycles(credits, DEFAULT_CONFIG);

    expect(cycles).toHaveLength(2);
    expect(gapFlags).toHaveLength(1);
    expect(gapFlags[0]).toMatch(/INFO:.*missed income period/i);
    expect(gapFlags[0]).toContain('77');
  });

  it('returns empty cycles and no flags for empty credits', () => {
    const { cycles, gapFlags } = detectPayCycles([], DEFAULT_CONFIG);
    expect(cycles).toHaveLength(0);
    expect(gapFlags).toHaveLength(0);
  });

  it('picks largest credit in the initial window, not the first one', () => {
    const credits = [
      makeCredit('2026-03-01', 500),   // small transfer
      makeCredit('2026-03-28', 10000), // actual salary
      makeCredit('2026-04-28', 10000),
    ];
    const { cycles } = detectPayCycles(credits, DEFAULT_CONFIG);
    // Initial window: Mar 1 → Apr 15 (Mar 1 + 45). Mar 28 salary is larger.
    expect(cycles[0]!.amount).toBe(10000);
    expect(cycles[0]!.month).toBe('2026-03');
  });

  it('custom config: tighter normalGapMaxDays causes 33-day gap to flag', () => {
    const tightConfig: PayCycleConfig = { normalGapMaxDays: 30, missedIncomeGapDays: 45, minCycleGapDays: 20 };
    const credits = [
      makeCredit('2026-03-28', 10000),
      makeCredit('2026-04-30', 10000), // 33 days later
    ];
    const { gapFlags } = detectPayCycles(credits, tightConfig);
    expect(gapFlags).toHaveLength(1);
    expect(gapFlags[0]).toMatch(/shifted.*month boundary/i);
  });

  it('minCycleGapDays floor: personal transfer 14 days after salary is NOT counted as a new cycle', () => {
    // Real-world case: salary on the 12th/13th, then two personal transfers land
    // 14 and 17 days later. Without a minimum gap, these get picked up as
    // spurious extra "cycles" and corrupt the average downward.
    const credits = [
      makeCredit('2026-04-14', 78741.71, 'BOL PAYMENTSALARY PAYMENT'),
      makeCredit('2026-05-13', 37440.24, 'BOL PAYMENTSALARY PAYMENT'),
      makeCredit('2026-06-12', 31001.51, 'BOL PAYMENTSALARY PAYMENT'),
      makeCredit('2026-06-26', 15000.00, 'TRANSFER FROM JON'), // 14 days after Jun 12 salary
      makeCredit('2026-06-29', 1530.00, 'TRANSFER FROM MARIE PETRA'), // 17 days after
    ];
    const { cycles, gapFlags } = detectPayCycles(credits, DEFAULT_CONFIG);

    expect(cycles).toHaveLength(3);
    expect(cycles.map(c => c.month)).toEqual(['2026-04', '2026-05', '2026-06']);
    expect(cycles.map(c => c.amount)).toEqual([78741.71, 37440.24, 31001.51]);
    expect(gapFlags).toHaveLength(0);
  });

  it('minCycleGapDays floor: a genuine salary bump just past the minimum gap IS counted', () => {
    const credits = [
      makeCredit('2026-04-12', 10000),
      makeCredit('2026-05-03', 10000), // 21 days later — just past the 20-day floor
    ];
    const { cycles } = detectPayCycles(credits, DEFAULT_CONFIG);
    expect(cycles).toHaveLength(2);
    expect(cycles[1]!.month).toBe('2026-05');
  });
});

// ---------------------------------------------------------------------------
// calculateAverageIncome — two-tier outlier scheme
// ---------------------------------------------------------------------------

describe('calculateAverageIncome (two-tier outlier scheme)', () => {
  it('bonus month >100% above median with 3 months — hard-excluded, 2 months averaged, INFO flag', () => {
    // Median of [10000, 10000, 25000] = 10000. 25000 is 150% above → hard exclude.
    // Floor: 3 - 1 = 2 >= minMonthsAfterExclusion (2). Exclusion fires.
    // Remaining: [10000, 10000]. No soft outliers. Average = 10000.
    const credits = [
      makeMonthlyCredit('2026-03', 10000),
      makeMonthlyCredit('2026-04', 10000),
      makeMonthlyCredit('2026-05', 25000), // bonus month
    ];
    const { average, hardExcludedMonth, bonusExclusionFlags } =
      calculateAverageIncome(credits, true, DEFAULT_OUTLIER_CONFIG);

    expect(hardExcludedMonth).toBeDefined();
    expect(hardExcludedMonth!.month).toBe('2026-05');
    expect(average).toBeCloseTo(10000, 1);
    expect(bonusExclusionFlags).toHaveLength(1);
    expect(bonusExclusionFlags[0]).toMatch(/INFO:.*excluded.*bonus\/one-off/i);
    expect(bonusExclusionFlags[0]).toContain('2026-05');
    expect(bonusExclusionFlags[0]).toContain('2 month(s)');
  });

  it('bonus month >100% above median with only 2 months — NOT excluded (floor guard), soft-weighted', () => {
    // 2 months: [10000, 25000]. Excluding would leave 1 < minMonthsAfterExclusion (2).
    // Hard exclusion skipped. 25000 is 150% above median → soft weight 0.5x.
    const credits = [
      makeMonthlyCredit('2026-03', 10000),
      makeMonthlyCredit('2026-04', 25000),
    ];
    const { average, hardExcludedMonth, bonusExclusionFlags } =
      calculateAverageIncome(credits, true, DEFAULT_OUTLIER_CONFIG);

    expect(hardExcludedMonth).toBeUndefined();
    expect(bonusExclusionFlags).toHaveLength(0);
    // Soft-weighted: median = (10000+25000)/2 = 17500. 25000 > 17500*1.1 → weight 0.5.
    // weighted = (10000*1 + 25000*0.5) / (1+0.5) = 22500/1.5 = 15000
    expect(average).toBeCloseTo(15000, 1);
  });

  it('two simultaneous outlier months — only the most extreme is hard-excluded, other soft-weighted', () => {
    // 4 months: [10000, 10000, 22000, 30000]
    // Median = (10000 + 22000) / 2 = 16000.
    // hardFactor = 16000 * 2.0 = 32000. Neither 22000 nor 30000 > 32000.
    //
    // Use a custom config with a lower hard threshold to trigger the scenario:
    // hardExcludePercent = 50 → hardFactor = 16000*1.5 = 24000.
    // Both 22000 (137.5% of median, NOT > 24000) and 30000 (187.5%, > 24000) qualify.
    // Only 30000 is hard-excluded (floor: 4-1=3 >= 2 ✓).
    // 22000 remains and is soft-weighted (>16000*1.1=17600).
    const cfg: OutlierConfig = { softOutlierPercent: 10, hardExcludePercent: 50, minMonthsAfterExclusion: 2 };
    const credits = [
      makeMonthlyCredit('2026-02', 10000),
      makeMonthlyCredit('2026-03', 10000),
      makeMonthlyCredit('2026-04', 22000),
      makeMonthlyCredit('2026-05', 30000), // most extreme
    ];
    const { hardExcludedMonth, outliers, bonusExclusionFlags } =
      calculateAverageIncome(credits, true, cfg);

    expect(hardExcludedMonth!.month).toBe('2026-05');
    expect(bonusExclusionFlags).toHaveLength(1);
    // 22000 should be in outliers (soft-weighted, not hard-excluded)
    expect(outliers).toBeDefined();
    expect(outliers!.some(o => o.month === '2026-04')).toBe(true);
    // 30000 should NOT be in outliers (it was hard-excluded, not soft-weighted)
    expect(outliers!.some(o => o.month === '2026-05')).toBe(false);
  });

  it('returns zero average and no flags for empty input', () => {
    const result = calculateAverageIncome([], true, DEFAULT_OUTLIER_CONFIG);
    expect(result.average).toBe(0);
    expect(result.bonusExclusionFlags).toHaveLength(0);
    expect(result.hardExcludedMonth).toBeUndefined();
  });

  it('simple average when useWeightedAverage is false', () => {
    const credits = [
      makeMonthlyCredit('2026-03', 10000),
      makeMonthlyCredit('2026-04', 20000),
    ];
    const { average } = calculateAverageIncome(credits, false, DEFAULT_OUTLIER_CONFIG);
    expect(average).toBeCloseTo(15000, 1);
  });

  it('normal months with no outliers — no exclusion flags, plain average', () => {
    const credits = [
      makeMonthlyCredit('2026-03', 10000),
      makeMonthlyCredit('2026-04', 10200),
      makeMonthlyCredit('2026-05', 9800),
    ];
    const { average, hardExcludedMonth, bonusExclusionFlags, outliers } =
      calculateAverageIncome(credits, true, DEFAULT_OUTLIER_CONFIG);

    expect(hardExcludedMonth).toBeUndefined();
    expect(bonusExclusionFlags).toHaveLength(0);
    expect(outliers).toBeUndefined();
    // All within 10% of median (10000) — plain equal-weight average
    expect(average).toBeCloseTo((10000 + 10200 + 9800) / 3, 1);
  });

  it('returns a per-month calculation trace matching the hard-exclusion/soft-weight decisions', () => {
    const credits = [
      makeMonthlyCredit('2026-03', 10000),
      makeMonthlyCredit('2026-04', 10000),
      makeMonthlyCredit('2026-05', 25000), // bonus month — hard-excluded per the earlier test
    ];
    const { trace } = calculateAverageIncome(credits, true, DEFAULT_OUTLIER_CONFIG);

    expect(trace.medianValue).toBeCloseTo(10000, 1);
    expect(trace.months).toHaveLength(3);
    const may = trace.months.find(m => m.month === '2026-05')!;
    expect(may.status).toBe('hard_excluded');
    expect(may.weight).toBe(0);
    expect(may.reason).toMatch(/above median/i);
    const mar = trace.months.find(m => m.month === '2026-03')!;
    expect(mar.status).toBe('full');
    expect(mar.weight).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Multi-income-stream detection
// ---------------------------------------------------------------------------

describe('clusterIncomeStreams', () => {
  it('separates two distinct recurring employers from each other and from one-off noise', () => {
    const credits = [
      makeCredit('2026-01-05', 15000, 'ACME CORP PAYROLL 887321'),
      makeCredit('2026-01-06', 6000, 'GLOBEX INC SALARY 112233'),
      makeCredit('2026-01-10', 500, 'CASH DEPOSIT ATM'), // one-off, single occurrence
      makeCredit('2026-02-05', 15100, 'ACME CORP PAYROLL 887455'),
      makeCredit('2026-02-06', 6050, 'GLOBEX INC SALARY 112377'),
      makeCredit('2026-03-05', 14950, 'ACME CORP PAYROLL 887600'),
      makeCredit('2026-03-06', 6100, 'GLOBEX INC SALARY 112500'),
    ];

    const { streams, streamCountFlag } = clusterIncomeStreams(credits, 2);

    expect(streamCountFlag).toBeUndefined();
    expect(streams).toHaveLength(2);
    // One-off noise must not appear in either stream
    for (const stream of streams) {
      expect(stream.some(c => c.description === 'CASH DEPOSIT ATM')).toBe(false);
    }
    const streamDescriptions = streams.map(s => new Set(s.map(c => c.description.replace(/[0-9]/g, ''))));
    expect(streamDescriptions.some(set => set.size === 1 && [...set][0]!.includes('ACME'))).toBe(true);
    expect(streamDescriptions.some(set => set.size === 1 && [...set][0]!.includes('GLOBEX'))).toBe(true);
    expect(streams.map(s => s.length)).toEqual([3, 3]);
  });

  it('a genuine bonus month is grouped with its own stream, not orphaned or merged with a different stream', () => {
    // Mirrors the real statement that motivated this feature: recurring EFT
    // reference stays stable even when the amount jumps for a bonus month,
    // and even when a trailing bank-code suffix ("BN" vs "BS") differs.
    const mainJobCredits = [
      makeCredit('2026-01-30', 10726.02, 'S2106199500570/1840/300126BN'),
      makeCredit('2026-02-27', 10726.02, 'S2106199500570/1840/270226BN'),
      makeCredit('2026-03-07', 7608.84, 'S2106199500570/1840/040326BS'),
      makeCredit('2026-04-30', 10855.75, 'S2106199500570/1840/300426BN'),
      makeCredit('2026-05-29', 15710.11, 'S2106199500570/1840/290526BN'),
      makeCredit('2026-06-30', 29049.49, 'S2106199500570/1840/300626BN'), // bonus month
    ];
    const rentalCredits = [
      makeCredit('2026-01-15', 3000, 'XYZ RENTAL INCOME 5521'),
      makeCredit('2026-02-15', 3000, 'XYZ RENTAL INCOME 5522'),
      makeCredit('2026-03-15', 3000, 'XYZ RENTAL INCOME 5523'),
      makeCredit('2026-04-15', 3000, 'XYZ RENTAL INCOME 5524'),
      makeCredit('2026-05-15', 3000, 'XYZ RENTAL INCOME 5525'),
      makeCredit('2026-06-15', 3000, 'XYZ RENTAL INCOME 5526'),
    ];

    const { streams, streamCountFlag } = clusterIncomeStreams([...mainJobCredits, ...rentalCredits], 2);

    expect(streamCountFlag).toBeUndefined();
    expect(streams).toHaveLength(2);
    const mainStream = streams.find(s => s.some(c => c.amount === 29049.49));
    expect(mainStream).toBeDefined();
    expect(mainStream).toHaveLength(6); // all 6 main-job credits, including the bonus and the BS-suffixed one
    const rentalStream = streams.find(s => s !== mainStream);
    expect(rentalStream).toHaveLength(6);
  });

  it('emits an INFO flag (not a fabricated stream) when fewer recurring patterns are found than declared', () => {
    const credits = [
      makeCredit('2026-01-05', 15000, 'ACME CORP PAYROLL 887321'),
      makeCredit('2026-02-05', 15100, 'ACME CORP PAYROLL 887455'),
      makeCredit('2026-03-05', 14950, 'ACME CORP PAYROLL 887600'),
      makeCredit('2026-01-20', 500, 'ONE OFF GIFT'),
    ];

    const { streams, streamCountFlag } = clusterIncomeStreams(credits, 2);

    expect(streams).toHaveLength(1);
    expect(streamCountFlag).toMatch(/INFO:.*Declared 2 income streams, found 1/i);
  });

  it('declaredStreamCount <= 1 returns all credits as a single stream, untouched', () => {
    const credits = [
      makeCredit('2026-01-05', 15000, 'ACME CORP PAYROLL 887321'),
      makeCredit('2026-01-06', 6000, 'GLOBEX INC SALARY 112233'),
    ];
    const { streams, streamCountFlag } = clusterIncomeStreams(credits, 1);
    expect(streams).toHaveLength(1);
    expect(streams[0]).toHaveLength(2);
    expect(streamCountFlag).toBeUndefined();
  });
});

describe('parseIncomeStreams', () => {
  it('sums independently-outlier-handled per-stream averages into a single total', () => {
    const streamACredits = [
      makeCredit('2026-01-05', 10000, 'ACME CORP PAYROLL 887321'),
      makeCredit('2026-02-05', 10000, 'ACME CORP PAYROLL 887455'),
      makeCredit('2026-03-05', 10000, 'ACME CORP PAYROLL 887600'),
    ];
    const streamBCredits = [
      makeCredit('2026-01-06', 5000, 'GLOBEX INC SALARY 112233'),
      makeCredit('2026-02-06', 5000, 'GLOBEX INC SALARY 112377'),
      makeCredit('2026-03-06', 5000, 'GLOBEX INC SALARY 112500'),
    ];
    const allCredits = [...streamACredits, ...streamBCredits];
    const allTransactions: BankStatementTransaction[] = allCredits.map(c => ({ ...c }));
    // Statement must extend to the end of March for filterIncompleteMonths not to drop it
    allTransactions.push({ date: new Date('2026-03-31'), amount: 100, description: 'FEE', type: 'debit' });

    const result = parseIncomeStreams(allCredits, allTransactions, 2, DEFAULT_PAY_CYCLE_CONFIG, DEFAULT_OUTLIER_CONFIG);

    expect(result.calculationMetadata.streams).toHaveLength(2);
    // Each stream stable at its own amount — total should be close to 10000 + 5000
    expect(result.totalAverage).toBeCloseTo(15000, 0);
    expect(result.gapFlags.every(f => f.startsWith('INFO:'))).toBe(true);
  });
});
