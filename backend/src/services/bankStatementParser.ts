/**
 * Bank Statement Parser Service
 * 
 * Core service for parsing bank statements using Textract table extraction.
 * Routes to bank-specific parsers based on detected bank.
 */

import {
  identifyBank,
  parseTransactions,
  parseTransactionsAuto,
  type BankType,
  type BankStatementTransaction,
  type MonthlyCredit,
  type ParsedBankStatement,
} from './parsers/bankStatements';

export { identifyBank, parseTransactions, parseTransactionsAuto };
export type { BankType, BankStatementTransaction, MonthlyCredit, ParsedBankStatement };

// ---------------------------------------------------------------------------
// Pay-cycle and outlier configuration
// ---------------------------------------------------------------------------

/**
 * Controls the rolling-window pay-cycle detection algorithm.
 * All thresholds are configurable via system_settings / env vars so ops can
 * tune them without a redeploy.
 */
export interface PayCycleConfig {
  /** Gaps <= this many days are silent (normal month-to-month variance). Default: 32. */
  normalGapMaxDays: number;
  /** Gaps > this many days trigger an escalated "possible missed income period" INFO flag. Default: 45. */
  missedIncomeGapDays: number;
  /**
   * Minimum days after a detected cycle before the next cycle search window opens.
   * Prevents personal transfers shortly after salary from being counted as separate
   * pay cycles (e.g. a friend paying someone back 2 weeks after payday). Default: 20.
   */
  minCycleGapDays: number;
}

/**
 * Controls the two-tier outlier handling inside calculateAverageIncome.
 * Only applied to salaried applicants; commission earners use calculateCommissionIncome.
 */
export interface OutlierConfig {
  /** Months more than this % above median receive a 0.5x soft weight. Default: 10. */
  softOutlierPercent: number;
  /** Months more than this % above median are hard-excluded (removed entirely), subject to the floor. Default: 100. */
  hardExcludePercent: number;
  /** Hard exclusion only fires when at least this many months remain afterward. Default: 2. */
  minMonthsAfterExclusion: number;
}

export const DEFAULT_PAY_CYCLE_CONFIG: PayCycleConfig = {
  normalGapMaxDays: 32,
  missedIncomeGapDays: 45,
  minCycleGapDays: 20,
};

/**
 * Per-month trace entry describing exactly how a single month's credit was
 * treated by the two-tier outlier scheme. Persisted (via CalculationMetadata)
 * so the admin UI can render an accurate breakdown instead of re-deriving it
 * from the plain monthly_credits array (which cannot express hard-exclusion
 * or soft-weighting after the fact).
 */
export interface MonthCalculationTrace {
  month: string;
  amount: number;
  /** 1.0 = full weight, 0.5 = soft-weighted, 0 = hard-excluded. */
  weight: number;
  status: 'full' | 'soft_weighted' | 'hard_excluded' | 'commission_removed' | 'commission_adjusted';
  /** Present for soft_weighted/hard_excluded/commission_* — e.g. "150% above median". */
  reason?: string;
}

/**
 * Full calculation trace for a single income stream (one recurring payer
 * series). For the common single-stream case there is exactly one entry in
 * CalculationMetadata.streams; multi-stream detection produces one per
 * detected stream.
 */
export interface StreamCalculationTrace {
  streamIndex: number;
  medianValue: number;
  months: MonthCalculationTrace[];
  streamAverage: number;
}

/**
 * Full snapshot of how averageIncome was computed for a verification —
 * persisted to income_verifications.calculation_metadata so the admin
 * breakdown panel reflects the actual weighting/exclusions applied, and
 * remains accurate even if system_settings thresholds change later.
 */
export interface CalculationMetadata {
  payCycleConfig: PayCycleConfig;
  outlierConfig: OutlierConfig;
  streams: StreamCalculationTrace[];
  /**
   * How income cycles were selected for this calculation.
   *   payer_cluster  — a recurring-payer cluster was identified and used.
   *   window_walk    — no reliable cluster; fell back to the detectPayCycles window walk.
   */
  selectionMethod?: 'payer_cluster' | 'window_walk';
  /** Dominant payer descriptor when selectionMethod = 'payer_cluster'. */
  clusterDescriptor?: string;
}

export const DEFAULT_OUTLIER_CONFIG: OutlierConfig = {
  softOutlierPercent: 10,
  hardExcludePercent: 100,
  minMonthsAfterExclusion: 2,
};

/**
 * Last line of defence against parser defects reaching the income maths.
 *
 * Outlier weighting is the wrong layer to catch these: a single mis-parsed
 * credit large enough to matter still dominates the average after a 0.5x soft
 * weight, and only one month may ever be hard-excluded. Implausible credits are
 * therefore removed before pay-cycle selection, and their removal is surfaced as
 * a flag so the application is reviewed rather than silently passed.
 */
export interface IncomeSanityConfig {
  /** Absolute NAD ceiling for any single credit. Default: 10,000,000. */
  maxCreditAmount: number;
  /** Credits above declaredIncome x this multiple are implausible. Default: 50. */
  maxDeclaredIncomeMultiple: number;
  /** Omitted on the admin re-parse path, where only the absolute ceiling applies. */
  declaredIncome?: number;
}

export const DEFAULT_INCOME_SANITY_CONFIG: IncomeSanityConfig = {
  maxCreditAmount: 10_000_000,
  maxDeclaredIncomeMultiple: 50,
};

/**
 * Drop credits that cannot be genuine income, returning flags describing what
 * was removed. Flags are non-INFO so they force a FLAGGED status upstream.
 */
export function filterImplausibleCredits(
  credits: BankStatementTransaction[],
  config: IncomeSanityConfig,
): { credits: BankStatementTransaction[]; parseQualityFlags: string[] } {
  const declaredCeiling =
    config.declaredIncome && config.declaredIncome > 0
      ? config.declaredIncome * config.maxDeclaredIncomeMultiple
      : Infinity;
  const ceiling = Math.min(config.maxCreditAmount, declaredCeiling);

  const kept: BankStatementTransaction[] = [];
  const rejected: BankStatementTransaction[] = [];

  for (const credit of credits) {
    if (credit.amount > ceiling) rejected.push(credit);
    else kept.push(credit);
  }

  if (rejected.length === 0) {
    return { credits: kept, parseQualityFlags: [] };
  }

  const largest = Math.max(...rejected.map(r => r.amount));
  return {
    credits: kept,
    parseQualityFlags: [
      `Statement parsing quality issue: ${rejected.length} implausible credit(s) excluded ` +
      `(largest ${largest.toFixed(2)} exceeds ceiling ${ceiling.toFixed(2)}) - review raw statement manually`,
    ],
  };
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Extract all credit transactions from parsed transactions
 */
export function extractCredits(
  transactions: BankStatementTransaction[]
): BankStatementTransaction[] {
  return transactions.filter(t => t.type === 'credit');
}

/**
 * Group credit transactions by month (YYYY-MM format)
 */
export function groupCreditsByMonth(
  credits: BankStatementTransaction[]
): Map<string, BankStatementTransaction[]> {
  const grouped = new Map<string, BankStatementTransaction[]>();
  
  for (const credit of credits) {
    const monthKey = `${credit.date.getFullYear()}-${String(credit.date.getMonth() + 1).padStart(2, '0')}`;
    
    if (!grouped.has(monthKey)) {
      grouped.set(monthKey, []);
    }
    const monthCredits = grouped.get(monthKey);
    if (monthCredits) {
      monthCredits.push(credit);
    }
  }
  
  return grouped;
}

/**
 * Find the largest credit transaction for each month
 * This is assumed to be the salary/main income
 */
export function findLargestCreditPerMonth(
  groupedCredits: Map<string, BankStatementTransaction[]>
): MonthlyCredit[] {
  const largestCredits: MonthlyCredit[] = [];
  
  for (const [month, credits] of groupedCredits) {
    if (credits.length === 0) continue;
    
    // Sort by amount descending
    const sorted = [...credits].sort((a, b) => b.amount - a.amount);
    const largest = sorted[0];
    
    if (largest) {
      largestCredits.push({
        month,
        amount: largest.amount,
        date: largest.date,
        description: largest.description,
      });
    }
  }
  
  // Sort by month
  largestCredits.sort((a, b) => a.month.localeCompare(b.month));
  
  return largestCredits;
}

/**
 * Detect pay cycles from credit transactions using a rolling window.
 *
 * Replaces the old calendar-month bucketing approach (`groupCreditsByMonth` +
 * `findLargestCreditPerMonth`), which broke when a salary payment shifted
 * across a month boundary.
 *
 * Algorithm:
 *   1. Sort credits chronologically.
 *   2. Seed: pick the largest credit within the first `missedIncomeGapDays`
 *      window as cycle 1.
 *   3. For each subsequent cycle, scan unconsumed credits at least
 *      `minCycleGapDays` after the last accepted cycle's date, up to
 *      `missedIncomeGapDays` ahead. Pick the largest as the next cycle.
 *      The `minCycleGapDays` floor prevents personal transfers shortly
 *      after salary from being miscounted as a separate pay cycle.
 *   4. If no credit falls within the window, jump to the next unconsumed
 *      credit at/after the minimum gap, regardless of distance (genuine
 *      income gap scenario).
 *   5. Emit INFO flags when the gap between cycles exceeds the thresholds.
 *
 * `MonthlyCredit.month` always reflects the actual calendar month of the
 * chosen transaction — no change to the external API shape.
 */
export function detectPayCycles(
  credits: BankStatementTransaction[],
  config: PayCycleConfig,
): { cycles: MonthlyCredit[]; gapFlags: string[] } {
  if (credits.length === 0) return { cycles: [], gapFlags: [] };

  const sorted = [...credits].sort((a, b) => a.date.getTime() - b.date.getTime());

  const cycles: MonthlyCredit[] = [];
  const gapFlags: string[] = [];
  const consumed = new Set<number>();

  const toMonthlyCredit = (tx: BankStatementTransaction): MonthlyCredit => ({
    month: `${tx.date.getFullYear()}-${String(tx.date.getMonth() + 1).padStart(2, '0')}`,
    amount: tx.amount,
    date: tx.date,
    description: tx.description,
  });

  const daysBetween = (a: Date, b: Date) =>
    Math.round((b.getTime() - a.getTime()) / MS_PER_DAY);

  // Seed: pick the largest credit within the first missedIncomeGapDays window
  const seedWindowEnd = new Date(sorted[0]!.date.getTime() + config.missedIncomeGapDays * MS_PER_DAY);
  const seedCandidates = sorted
    .map((tx, i) => ({ tx, i }))
    .filter(({ tx }) => tx.date <= seedWindowEnd);

  const seedChosen = seedCandidates.reduce(
    (best, cur) => (cur.tx.amount > best.tx.amount ? cur : best),
    seedCandidates[0]!,
  );
  cycles.push(toMonthlyCredit(seedChosen.tx));
  consumed.add(seedChosen.i);

  // Subsequent cycles
  while (true) {
    const lastCycle = cycles[cycles.length - 1]!;
    const windowStart = new Date(lastCycle.date.getTime() + config.minCycleGapDays * MS_PER_DAY);
    const windowEnd = new Date(lastCycle.date.getTime() + config.missedIncomeGapDays * MS_PER_DAY);

    // Unconsumed credits at least minCycleGapDays after the last cycle, within the rolling window.
    // The floor prevents personal transfers shortly after salary from being counted as new cycles.
    const windowCandidates = sorted
      .map((tx, i) => ({ tx, i }))
      .filter(({ tx, i }) => !consumed.has(i) && tx.date >= windowStart && tx.date <= windowEnd);

    let chosenEntry: { tx: BankStatementTransaction; i: number } | null = null;

    if (windowCandidates.length > 0) {
      chosenEntry = windowCandidates.reduce(
        (best, cur) => (cur.tx.amount > best.tx.amount ? cur : best),
        windowCandidates[0]!,
      );
    } else {
      // No credit in window — jump to the next unconsumed credit at/after the minimum gap,
      // regardless of distance (genuine income gap scenario)
      const remaining = sorted
        .map((tx, i) => ({ tx, i }))
        .filter(({ tx, i }) => !consumed.has(i) && tx.date >= windowStart);
      if (remaining.length === 0) break;
      chosenEntry = remaining[0]!;
    }

    const gap = daysBetween(lastCycle.date, chosenEntry.tx.date);
    const cycleMonthLabel = toMonthlyCredit(chosenEntry.tx).month;

    if (gap > config.missedIncomeGapDays) {
      gapFlags.push(
        `INFO: Gap of ${gap} days before income in ${cycleMonthLabel} — possible missed income period, review manually`,
      );
    } else if (gap > config.normalGapMaxDays) {
      gapFlags.push(
        `INFO: Pay date shifted across month boundary (${gap}-day gap) — income registered in ${cycleMonthLabel}`,
      );
    }

    cycles.push(toMonthlyCredit(chosenEntry.tx));
    consumed.add(chosenEntry.i);
  }

  return { cycles, gapFlags };
}

// ---------------------------------------------------------------------------
// Multi-income-stream detection
// ---------------------------------------------------------------------------

/**
 * Weights used when scoring how likely two credits belong to the same
 * recurring income stream. Description similarity is weighted higher than
 * amount similarity because a genuine bonus month can shift the amount a lot
 * while the payer reference stays stable (see the real FNB/Nedbank example
 * that motivated this: "S2106199500570/1840/300126BN" style references stay
 * constant even when the credited amount jumps for a bonus month).
 */
export const STREAM_CLUSTERING_DESCRIPTION_WEIGHT = 0.65;
export const STREAM_CLUSTERING_AMOUNT_WEIGHT = 0.35;
/** Minimum combined similarity score for two credits to be linked into the same cluster. */
export const STREAM_CLUSTERING_SIMILARITY_THRESHOLD = 0.45;

/** Strip digits and non-letter characters so recurring payer references (which embed dates/serials that change every month) compare as equal. */
function normalizeDescriptionForClustering(description: string): string {
  return description.toLowerCase().replace(/[0-9]/g, '').replace(/[^a-z]/g, '');
}

/**
 * Bigrams (not trigrams) deliberately — after digit-stripping, recurring
 * references often normalize down to very short strings (e.g. "sbn"), where
 * a single differing trailing character (a bank suffix code like "BN" vs
 * "BS") would otherwise zero out similarity entirely under trigrams.
 */
function bigramSet(s: string): Set<string> {
  const padded = s.length >= 2 ? s : s.padEnd(2, ' ');
  const grams = new Set<string>();
  for (let i = 0; i <= padded.length - 2; i++) {
    grams.add(padded.slice(i, i + 2));
  }
  return grams;
}

/** Jaccard similarity of character bigrams — tolerant of the trailing suffix codes that sometimes differ (e.g. "...BN" vs "...BS"). */
function descriptionSimilarity(a: string, b: string): number {
  const na = normalizeDescriptionForClustering(a);
  const nb = normalizeDescriptionForClustering(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ga = bigramSet(na);
  const gb = bigramSet(nb);
  let intersection = 0;
  for (const g of ga) if (gb.has(g)) intersection++;
  const union = ga.size + gb.size - intersection;
  return union > 0 ? intersection / union : 0;
}

/** 1 = identical amounts, approaching 0 as they diverge. Deliberately weak on its own (see weights above) since bonus months distort amount but not description. */
function amountSimilarity(a: number, b: number): number {
  const hi = Math.max(a, b);
  const lo = Math.min(a, b);
  if (hi === 0) return 1;
  return lo / hi;
}

function combinedStreamSimilarity(a: BankStatementTransaction, b: BankStatementTransaction): number {
  return (
    STREAM_CLUSTERING_DESCRIPTION_WEIGHT * descriptionSimilarity(a.description, b.description) +
    STREAM_CLUSTERING_AMOUNT_WEIGHT * amountSimilarity(a.amount, b.amount)
  );
}

/** Minimal union-find for grouping credits into recurring-payer clusters. */
class ClusterUnionFind {
  private parent: number[];
  constructor(size: number) {
    this.parent = Array.from({ length: size }, (_, i) => i);
  }
  find(x: number): number {
    while (this.parent[x] !== x) x = this.parent[x]!;
    return x;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[ra] = rb;
  }
}

/**
 * Cluster credit transactions into up to `declaredStreamCount` recurring
 * income streams, using a combined description+amount similarity score.
 *
 * Only used when the applicant declared more than 1 income stream
 * (income.income_stream_count); the single-stream case keeps using
 * detectPayCycles directly over all credits, unchanged.
 *
 * Clusters with fewer than 2 members cannot establish a recurring pattern
 * and are discarded as noise (one-off transfers, cash deposits, etc.).
 * Surviving clusters are ranked by member count (favouring consistent
 * monthly recurrence) then total value, and the top `declaredStreamCount`
 * are kept. If fewer than declared are found, the caller emits a
 * non-blocking INFO flag — this function does not fabricate streams.
 */
export function clusterIncomeStreams(
  credits: BankStatementTransaction[],
  declaredStreamCount: number,
): { streams: BankStatementTransaction[][]; streamCountFlag?: string } {
  if (declaredStreamCount <= 1 || credits.length === 0) {
    return { streams: credits.length > 0 ? [credits] : [] };
  }

  const n = credits.length;
  const uf = new ClusterUnionFind(n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (combinedStreamSimilarity(credits[i]!, credits[j]!) >= STREAM_CLUSTERING_SIMILARITY_THRESHOLD) {
        uf.union(i, j);
      }
    }
  }

  const groups = new Map<number, BankStatementTransaction[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(credits[i]!);
  }

  const validClusters = [...groups.values()]
    .filter(g => g.length >= 2)
    .map(g => [...g].sort((a, b) => a.date.getTime() - b.date.getTime()));

  validClusters.sort((a, b) => {
    if (b.length !== a.length) return b.length - a.length;
    const sumA = a.reduce((s, c) => s + c.amount, 0);
    const sumB = b.reduce((s, c) => s + c.amount, 0);
    return sumB - sumA;
  });

  const chosen = validClusters.slice(0, declaredStreamCount);
  chosen.sort((a, b) => a[0]!.date.getTime() - b[0]!.date.getTime());

  const streamCountFlag = chosen.length < declaredStreamCount
    ? `INFO: Declared ${declaredStreamCount} income streams, found ${chosen.length} recurring pattern(s) in statement — review manually`
    : undefined;

  return { streams: chosen, ...(streamCountFlag ? { streamCountFlag } : {}) };
}

/**
 * Full multi-stream income parse: clusters credits into streams, runs
 * pay-cycle detection and outlier handling independently per stream (so a
 * bonus in one stream doesn't distort another stream's median), then sums
 * the per-stream averages into a single total.
 *
 * For declaredStreamCount <= 1 this produces identical results to calling
 * detectPayCycles + calculateAverageIncome directly on all credits — callers
 * can always go through this function.
 */
export function parseIncomeStreams(
  credits: BankStatementTransaction[],
  allTransactions: BankStatementTransaction[],
  declaredStreamCount: number,
  payCycleConfig: PayCycleConfig,
  outlierConfig: OutlierConfig,
): {
  totalAverage: number;
  largestCreditsPerMonth: MonthlyCredit[];
  partialMonths: MonthlyCredit[];
  gapFlags: string[];
  bonusExclusionFlags: string[];
  calculationMetadata: CalculationMetadata;
} {
  const { streams, streamCountFlag } = clusterIncomeStreams(credits, declaredStreamCount);
  const multiStream = streams.length > 1;

  let totalAverage = 0;
  const largestCreditsPerMonth: MonthlyCredit[] = [];
  const partialMonths: MonthlyCredit[] = [];
  const gapFlags: string[] = streamCountFlag ? [streamCountFlag] : [];
  const bonusExclusionFlags: string[] = [];
  const traces: StreamCalculationTrace[] = [];

  let aggregateSelectionMethod: 'payer_cluster' | 'window_walk' = 'payer_cluster';
  const clusterDescs: string[] = [];

  streams.forEach((streamCredits, index) => {
    const label = multiStream ? `Stream ${index + 1}: ` : '';

    const { cycles, gapFlags: streamGapFlags, selectionMethod: sm, clusterDesc } =
      selectIncomeCycles(streamCredits, payCycleConfig);
    if (sm === 'window_walk') aggregateSelectionMethod = 'window_walk';
    if (clusterDesc) clusterDescs.push(clusterDesc);
    for (const flag of streamGapFlags) gapFlags.push(`${label}${flag}`);

    const { complete, partial } = filterIncompleteMonths(cycles, allTransactions);
    largestCreditsPerMonth.push(...complete);
    partialMonths.push(...partial);

    const { average, bonusExclusionFlags: streamBonusFlags, trace } =
      calculateAverageIncome(complete, true, outlierConfig);
    for (const flag of streamBonusFlags) bonusExclusionFlags.push(`${label}${flag}`);

    totalAverage += average;
    traces.push({ ...trace, streamIndex: index });
  });

  largestCreditsPerMonth.sort((a, b) => a.date.getTime() - b.date.getTime());
  partialMonths.sort((a, b) => a.date.getTime() - b.date.getTime());

  const calculationMetadata: CalculationMetadata = {
    payCycleConfig,
    outlierConfig,
    streams: traces,
    selectionMethod: aggregateSelectionMethod,
    ...(clusterDescs.length > 0 ? { clusterDescriptor: clusterDescs.join(' + ') } : {}),
  };

  return { totalAverage, largestCreditsPerMonth, partialMonths, gapFlags, bonusExclusionFlags, calculationMetadata };
}

/**
 * Calculate average income from largest monthly credits
 * Uses weighted average to handle outlier months (e.g., bonuses)
 *
 * Two-tier outlier scheme (salaried applicants only):
 *   - Soft tier (10%–100% above median): 0.5x weight  
 *   - Hard tier (>100% above median): fully excluded, if at least 2 months remain
 *     Only the single most extreme outlier is hard-excluded; others fall back to soft weight.
 *
 * Commission earners use calculateCommissionIncome() instead; this function is
 * not called in their path (their average is overridden by the commission calc).
 */
export function calculateAverageIncome(
  largestCredits: MonthlyCredit[],
  useWeightedAverage: boolean = true,
  outlierConfig?: OutlierConfig,
): {
  average: number;
  outliers?: MonthlyCredit[];
  hardExcludedMonth?: MonthlyCredit;
  bonusExclusionFlags: string[];
  trace: StreamCalculationTrace;
} {
  const buildSimpleTrace = (medianValue: number): StreamCalculationTrace => ({
    streamIndex: 0,
    medianValue,
    streamAverage: 0, // filled in by caller below
    months: largestCredits.map(c => ({ month: c.month, amount: c.amount, weight: 1, status: 'full' as const })),
  });

  if (largestCredits.length === 0) {
    return { average: 0, bonusExclusionFlags: [], trace: { streamIndex: 0, medianValue: 0, months: [], streamAverage: 0 } };
  }

  if (!useWeightedAverage || largestCredits.length < 2) {
    const total = largestCredits.reduce((sum, credit) => sum + credit.amount, 0);
    const average = total / largestCredits.length;
    const trace = buildSimpleTrace(0);
    trace.streamAverage = average;
    return { average, bonusExclusionFlags: [], trace };
  }

  const cfg = outlierConfig ?? DEFAULT_OUTLIER_CONFIG;
  const softFactor = 1 + cfg.softOutlierPercent / 100;  // e.g. 1.10
  const hardFactor = 1 + cfg.hardExcludePercent / 100;  // e.g. 2.00

  // Calculate median from the full set
  const amounts = [...largestCredits].map(c => c.amount).sort((a, b) => a - b);
  const medianValue = amounts.length % 2 === 0
    ? ((amounts[amounts.length / 2 - 1] ?? 0) + (amounts[amounts.length / 2] ?? 0)) / 2
    : (amounts[Math.floor(amounts.length / 2)] ?? 0);

  if (medianValue === 0) {
    const total = largestCredits.reduce((sum, credit) => sum + credit.amount, 0);
    const average = total / largestCredits.length;
    const trace = buildSimpleTrace(0);
    trace.streamAverage = average;
    return { average, bonusExclusionFlags: [], trace };
  }

  // Hard-exclusion tier: find single most extreme month above hardFactor
  const hardCandidates = largestCredits.filter(c => c.amount > medianValue * hardFactor);
  let hardExcludedMonth: MonthlyCredit | undefined;
  const bonusExclusionFlags: string[] = [];
  let workingCredits = largestCredits;

  if (
    hardCandidates.length > 0 &&
    largestCredits.length - 1 >= cfg.minMonthsAfterExclusion
  ) {
    // Only exclude the single most extreme outlier
    const mostExtreme = hardCandidates.reduce(
      (best, cur) => (cur.amount > best.amount ? cur : best),
      hardCandidates[0]!,
    );
    hardExcludedMonth = mostExtreme;
    workingCredits = largestCredits.filter(c => c !== mostExtreme);

    const pctAbove = Math.round(((mostExtreme.amount / medianValue) - 1) * 100);
    const formatted = mostExtreme.amount.toLocaleString('en-NA', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    bonusExclusionFlags.push(
      `INFO: Month ${mostExtreme.month} excluded from income average — credit of N$${formatted} is ${pctAbove}% above median (bonus/one-off), ${workingCredits.length} month(s) used for average`,
    );
  }

  // Soft-weight tier: months > softFactor above median (from the working set, after hard exclusion)
  const outliers: MonthlyCredit[] = [];
  for (const credit of workingCredits) {
    if (credit.amount > medianValue * softFactor) {
      outliers.push(credit);
    }
  }

  // Weighted average over the working set
  let weightedSum = 0;
  let totalWeight = 0;
  for (const credit of workingCredits) {
    const weight = credit.amount > medianValue * softFactor ? 0.5 : 1.0;
    weightedSum += credit.amount * weight;
    totalWeight += weight;
  }

  const average = totalWeight > 0 ? weightedSum / totalWeight : 0;

  // Build the full per-month trace, in original chronological order, covering
  // every month including the hard-excluded one (weight 0).
  const months: MonthCalculationTrace[] = largestCredits.map(credit => {
    if (hardExcludedMonth && credit === hardExcludedMonth) {
      const pctAbove = Math.round(((credit.amount / medianValue) - 1) * 100);
      return { month: credit.month, amount: credit.amount, weight: 0, status: 'hard_excluded', reason: `${pctAbove}% above median (bonus/one-off)` };
    }
    if (credit.amount > medianValue * softFactor) {
      const pctAbove = Math.round(((credit.amount / medianValue) - 1) * 100);
      return { month: credit.month, amount: credit.amount, weight: 0.5, status: 'soft_weighted', reason: `${pctAbove}% above median` };
    }
    return { month: credit.month, amount: credit.amount, weight: 1, status: 'full' };
  });

  const trace: StreamCalculationTrace = { streamIndex: 0, medianValue, months, streamAverage: average };

  return {
    average,
    ...(outliers.length > 0 ? { outliers } : {}),
    ...(hardExcludedMonth ? { hardExcludedMonth } : {}),
    bonusExclusionFlags,
    trace,
  };
}

/**
 * Calculate average income for commission-based earners.
 *
 * Algorithm:
 *   1. Sort months by amount (ascending)
 *   2. Remove the single lowest and single highest month
 *   3. Apply 80% factor to each remaining month
 *   4. Return the average of those adjusted figures
 *
 * Falls back to a simple average when fewer than 3 months are available
 * (not enough data to meaningfully strip the extremes).
 */
export function calculateCommissionIncome(largestCredits: MonthlyCredit[]): {
  average: number;
  adjustedMonths: Array<{ month: string; rawAmount: number; adjustedAmount: number }>;
  removedHighest: MonthlyCredit | null;
  removedLowest: MonthlyCredit | null;
  trace: StreamCalculationTrace;
} {
  const buildSimpleTrace = (months: MonthlyCredit[]): StreamCalculationTrace => ({
    streamIndex: 0,
    medianValue: 0,
    streamAverage: 0,
    months: months.map(c => ({
      month: c.month,
      amount: c.amount,
      weight: 1,
      status: 'full' as const,
    })),
  });

  if (largestCredits.length === 0) {
    return {
      average: 0,
      adjustedMonths: [],
      removedHighest: null,
      removedLowest: null,
      trace: buildSimpleTrace([]),
    };
  }

  if (largestCredits.length < 3) {
    // Not enough months to strip extremes — use simple average as fallback.
    const total = largestCredits.reduce((sum, c) => sum + c.amount, 0);
    const avg = total / largestCredits.length;
    const trace = buildSimpleTrace(largestCredits);
    trace.streamAverage = avg;
    return {
      average: avg,
      adjustedMonths: largestCredits.map(c => ({
        month: c.month,
        rawAmount: c.amount,
        adjustedAmount: c.amount,
      })),
      removedHighest: null,
      removedLowest: null,
      trace,
    };
  }

  // Sort by amount ascending to easily identify min and max.
  const sorted = [...largestCredits].sort((a, b) => a.amount - b.amount);

  const removedLowest  = sorted[0]!;
  const removedHighest = sorted[sorted.length - 1]!;

  // Middle months (everything except first and last in sorted order).
  const middle = sorted.slice(1, sorted.length - 1);

  // Apply 80% factor to each remaining month.
  const adjustedMonths = middle.map(c => ({
    month:           c.month,
    rawAmount:       c.amount,
    adjustedAmount:  Math.round(c.amount * 0.8 * 100) / 100,
  }));

  const average =
    adjustedMonths.length > 0
      ? adjustedMonths.reduce((sum, m) => sum + m.adjustedAmount, 0) / adjustedMonths.length
      : 0;

  // Build trace: removed months get weight 0, adjusted months record the 80% factor.
  const traceMonths: MonthCalculationTrace[] = [
    {
      month:  removedLowest.month,
      amount: removedLowest.amount,
      weight: 0,
      status: 'commission_removed',
      reason: 'lowest month stripped (commission earner)',
    },
    {
      month:  removedHighest.month,
      amount: removedHighest.amount,
      weight: 0,
      status: 'commission_removed',
      reason: 'highest month stripped (commission earner)',
    },
    ...adjustedMonths.map(m => ({
      month:  m.month,
      amount: m.rawAmount,
      weight: 0.8,
      status: 'commission_adjusted' as const,
      reason: '80% commission factor applied',
    })),
  ];

  const roundedAverage = Math.round(average * 100) / 100;
  const trace: StreamCalculationTrace = {
    streamIndex:   0,
    medianValue:   0,
    months:        traceMonths,
    streamAverage: roundedAverage,
  };

  return {
    average: roundedAverage,
    adjustedMonths,
    removedHighest,
    removedLowest,
    trace,
  };
}

/**
 * Calculate variance percentage between two amounts
 */
export function calculateVariance(declared: number, extracted: number): number {
  if (declared === 0) return extracted === 0 ? 0 : 100;
  
  const variance = Math.abs(declared - extracted) / declared * 100;
  return Math.round(variance * 100) / 100; // Round to 2 decimal places
}

/**
 * Maximum variance_percent value that fits in the DB column (DECIMAL(9,2)).
 * Used as the clamped ceiling when a data anomaly produces an out-of-range value.
 */
export const MAX_STORABLE_VARIANCE_PERCENT = 9999999.99;

/**
 * Clamp a variance percentage to a value that is safe to store in
 * income_verifications.variance_percent (DECIMAL(9,2)).
 *
 * Returns the clamped value and a flag indicating whether clamping occurred.
 * When wasClamped is true the caller should add a visible flag to the
 * verification record so reviewers know the figure is not a real measurement.
 */
export function clampVarianceForStorage(variance: number): { value: number; wasClamped: boolean } {
  if (!Number.isFinite(variance) || Math.abs(variance) > MAX_STORABLE_VARIANCE_PERCENT) {
    return {
      value: variance >= 0 ? MAX_STORABLE_VARIANCE_PERCENT : -MAX_STORABLE_VARIANCE_PERCENT,
      wasClamped: true,
    };
  }
  return { value: variance, wasClamped: false };
}

/**
 * Simple name matching with similarity score
 * Returns a score from 0 to 1 where 1 is exact match
 */
export function compareNames(name1: string, name2: string): { match: boolean; similarity: number } {
  if (!name1 || !name2) {
    return { match: false, similarity: 0 };
  }
  
  // Normalize names
  const normalize = (name: string) => 
    name.toLowerCase()
      .replace(/[^a-z\s]/g, '') // Remove non-letters
      .replace(/\s+/g, ' ')     // Normalize whitespace
      .trim();
  
  const n1 = normalize(name1);
  const n2 = normalize(name2);
  
  // Exact match
  if (n1 === n2) {
    return { match: true, similarity: 1 };
  }
  
  // Split into words
  const words1 = new Set(n1.split(' ').filter(w => w.length > 1));
  const words2 = new Set(n2.split(' ').filter(w => w.length > 1));
  
  // Check for common words
  const common = new Set([...words1].filter(w => words2.has(w)));
  
  // Calculate Jaccard similarity
  const union = new Set([...words1, ...words2]);
  const similarity = union.size > 0 ? common.size / union.size : 0;
  
  // Consider a match if at least 50% of words match
  const match = similarity >= 0.5;
  
  return { match, similarity: Math.round(similarity * 100) / 100 };
}

/**
 * Validate statement period coverage
 * Returns true if statement covers required months
 */
export function validateStatementPeriod(
  transactions: BankStatementTransaction[],
  requiredMonths: number
): { valid: boolean; actualMonths: number; message?: string } {
  if (transactions.length === 0) {
    return { valid: false, actualMonths: 0, message: 'No transactions found' };
  }
  
  // Get date range
  const dates = transactions.map(t => t.date.getTime());
  const minDate = new Date(Math.min(...dates));
  const maxDate = new Date(Math.max(...dates));
  
  // Calculate months covered
  const monthsDiff = 
    (maxDate.getFullYear() - minDate.getFullYear()) * 12 +
    (maxDate.getMonth() - minDate.getMonth()) + 1;
  
  const valid = monthsDiff >= requiredMonths;
  
  return {
    valid,
    actualMonths: monthsDiff,
    ...(valid ? {} : { message: `Statement covers ${monthsDiff} months, but ${requiredMonths} months required` }),
  };
}

/**
 * Filter out months that are not fully covered by the statement period.
 *
 * A month is considered partial when the statement ends before the last calendar
 * day of that month.  The statement end date is the latest transaction date across
 * ALL transactions (not just credits).  Partial months typically appear at the end
 * of the statement when a customer uploads mid-month (e.g. July 11 — July is
 * still running, so there may be no salary credit yet, and including it would
 * skew the average downward).
 *
 * Returns:
 *   complete  — months with full data; use these for the income average
 *   partial   — months to exclude from the average (surfaced as INFO flags)
 */
export function filterIncompleteMonths(
  largestCredits: MonthlyCredit[],
  allTransactions: BankStatementTransaction[],
): { complete: MonthlyCredit[]; partial: MonthlyCredit[] } {
  if (largestCredits.length === 0 || allTransactions.length === 0) {
    return { complete: largestCredits, partial: [] };
  }

  const statementEndDate = new Date(Math.max(...allTransactions.map(t => t.date.getTime())));

  const complete: MonthlyCredit[] = [];
  const partial: MonthlyCredit[] = [];

  for (const credit of largestCredits) {
    const [yearStr, monthStr] = credit.month.split('-');
    const year  = parseInt(yearStr  ?? '2000', 10);
    const month = parseInt(monthStr ?? '1',    10) - 1; // 0-indexed
    // Last calendar day of this month: day 0 of next month
    const lastDayOfMonth = new Date(year, month + 1, 0);

    if (statementEndDate < lastDayOfMonth) {
      partial.push(credit);
    } else {
      complete.push(credit);
    }
  }

  return { complete, partial };
}

/**
 * Validate statement recency - ensures statements are not too old
 * Checks that the latest transaction is within the last 3 months
 */
export function validateStatementRecency(
  transactions: BankStatementTransaction[]
): { valid: boolean; message?: string } {
  if (transactions.length === 0) {
    return { valid: false, message: 'No transactions found' };
  }
  
  const maxDate = new Date(Math.max(...transactions.map(t => t.date.getTime())));
  const now = new Date();
  const threeMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 3, 1);
  
  if (maxDate < threeMonthsAgo) {
    const monthsOld = Math.floor((now.getTime() - maxDate.getTime()) / (1000 * 60 * 60 * 24 * 30));
    return { 
      valid: false, 
      message: `Statement is too old: latest transaction is ${monthsOld} months old (must be within last 3 months)` 
    };
  }
  
  return { valid: true };
}

// ---------------------------------------------------------------------------
// Cluster-first income cycle selection
// ---------------------------------------------------------------------------

/**
 * Score a cluster of credits for how well it represents a recurring salary.
 *
 * Scoring axes:
 *   distinctMonths  — fraction of calendar months covered (max 1.0)
 *   dayRegularity   — how consistent the day-of-month is (month-end aware)
 *   amountStability — 1 – (stddev / mean), floored at 0
 *   memberCount     — relative member count as a soft prior
 */
function scoreCluster(cluster: BankStatementTransaction[]): number {
  if (cluster.length === 0) return 0;

  // Distinct months covered
  const months = new Set(cluster.map(t =>
    `${t.date.getFullYear()}-${t.date.getMonth()}`
  ));
  const distinctMonths = months.size / Math.max(1, cluster.length);

  // Day-of-month regularity: month-end normalised to last day
  const days = cluster.map(t => {
    const d = t.date;
    const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return d.getDate() >= lastDay - 2 ? 31 : d.getDate(); // month-end → virtual 31
  });
  const meanDay = days.reduce((s, v) => s + v, 0) / days.length;
  const dayVariance = days.reduce((s, v) => s + (v - meanDay) ** 2, 0) / days.length;
  const dayRegularity = Math.max(0, 1 - Math.sqrt(dayVariance) / 10);

  // Amount stability
  const amounts = cluster.map(t => t.amount);
  const meanAmt = amounts.reduce((s, v) => s + v, 0) / amounts.length;
  const amtStddev = Math.sqrt(amounts.reduce((s, v) => s + (v - meanAmt) ** 2, 0) / amounts.length);
  const amountStability = meanAmt > 0 ? Math.max(0, 1 - amtStddev / meanAmt) : 0;

  // Member count prior (log-scaled so more members always helps a bit)
  const memberPrior = Math.log10(Math.max(1, cluster.length)) / 2;

  return distinctMonths * 0.35 + dayRegularity * 0.30 + amountStability * 0.25 + memberPrior * 0.10;
}

/**
 * Extract a representative descriptor for a cluster (the most common payer
 * reference — useful for logging and CalculationMetadata).
 */
function clusterDescriptor(cluster: BankStatementTransaction[]): string {
  const freq = new Map<string, number>();
  for (const t of cluster) {
    const key = t.description.split(/\s+/).slice(0, 3).join(' ').toUpperCase();
    freq.set(key, (freq.get(key) ?? 0) + 1);
  }
  let best = '';
  let bestCount = 0;
  for (const [k, v] of freq) {
    if (v > bestCount) { best = k; bestCount = v; }
  }
  return best;
}

/** Minimum cluster score to prefer payer_cluster over window_walk fallback. */
const CLUSTER_SCORE_THRESHOLD = 0.4;

/**
 * Cluster-first income cycle selector.
 *
 * Replaces the window-walk anchor of detectPayCycles for the single-stream
 * path.  The key fix: detectPayCycles anchors on the LARGEST credit in the
 * initial window, which lets a stray ATM deposit (e.g. N$600) derail the
 * entire cycle chain.  This function clusters by payer descriptor first — if
 * a reliable cluster is found, only credits from that payer are considered;
 * otherwise detectPayCycles runs as before over all credits.
 *
 * Also fixes the `declaredStreamCount <= 1` early return in clusterIncomeStreams
 * by calling the union-find directly.
 *
 * Records selectionMethod in CalculationMetadata so the admin breakdown
 * explains which path was taken.
 */
export function selectIncomeCycles(
  credits: BankStatementTransaction[],
  payCycleConfig: PayCycleConfig,
): {
  cycles: MonthlyCredit[];
  gapFlags: string[];
  selectionMethod: 'payer_cluster' | 'window_walk';
  clusterDesc: string;
} {
  if (credits.length === 0) {
    return { cycles: [], gapFlags: [], selectionMethod: 'window_walk', clusterDesc: '' };
  }

  // Cluster all credits by payer similarity (same logic as clusterIncomeStreams
  // but without the declaredStreamCount <= 1 early return).
  const n = credits.length;
  const uf = new ClusterUnionFind(n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (combinedStreamSimilarity(credits[i]!, credits[j]!) >= STREAM_CLUSTERING_SIMILARITY_THRESHOLD) {
        uf.union(i, j);
      }
    }
  }

  const groups = new Map<number, BankStatementTransaction[]>();
  for (let i = 0; i < n; i++) {
    const root = uf.find(i);
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push(credits[i]!);
  }

  // Score all clusters with ≥2 members.
  const scored = [...groups.values()]
    .filter(g => g.length >= 2)
    .map(g => ({ cluster: [...g].sort((a, b) => a.date.getTime() - b.date.getTime()), score: scoreCluster(g) }))
    .sort((a, b) => b.score - a.score);

  const best = scored[0];

  if (best && best.score >= CLUSTER_SCORE_THRESHOLD) {
    // Reliable payer cluster found — run detectPayCycles only over those credits.
    const { cycles, gapFlags } = detectPayCycles(best.cluster, payCycleConfig);
    return {
      cycles,
      gapFlags,
      selectionMethod: 'payer_cluster',
      clusterDesc: clusterDescriptor(best.cluster),
    };
  }

  // Fallback: window-walk over all credits (original behaviour).
  const { cycles, gapFlags } = detectPayCycles(credits, payCycleConfig);
  return {
    cycles,
    gapFlags,
    selectionMethod: 'window_walk',
    clusterDesc: '',
  };
}

/**
 * Main parsing function — combines all steps.
 *
 * Uses pay-cycle recurrence detection (selectIncomeCycles → detectPayCycles)
 * instead of calendar-month bucketing so that salary payments shifted across
 * month boundaries are handled correctly. The two-tier outlier config is
 * forwarded to calculateAverageIncome (used for salaried applicants;
 * commission earners override averageIncome via calculateCommissionIncome in
 * the service layer).
 *
 * `declaredStreamCount` (default 1) activates multi-income-stream detection
 * (see parseIncomeStreams / clusterIncomeStreams) when > 1 — credits are
 * clustered into that many recurring payer series, each independently
 * pay-cycle-detected and outlier-handled, then summed. Values <= 1 are
 * fully equivalent to the pre-existing single-series behaviour below.
 *
 * New return fields:
 *   gapFlags           — INFO flags from pay-cycle gap detection
 *   bonusExclusionFlags — INFO flags when a month is hard-excluded as a bonus
 *   hardExcludedMonth  — the excluded MonthlyCredit (single-stream only)
 */
export function parseBankStatementForVerification(
  tableBlocks: any[],
  bankNameHint?: string,
  queryResults?: Record<string, any>,
  payCycleConfig?: PayCycleConfig,
  outlierConfig?: OutlierConfig,
  declaredStreamCount: number = 1,
  sanityConfig?: IncomeSanityConfig,
  incomeType?: 'salary' | 'commission' | string,
): {
  bankType: BankType;
  transactions: BankStatementTransaction[];
  credits: BankStatementTransaction[];
  creditsByMonth: Map<string, BankStatementTransaction[]>;
  largestCreditsPerMonth: MonthlyCredit[];
  averageIncome: number;
  outlierMonths?: MonthlyCredit[];
  hardExcludedMonth?: MonthlyCredit;
  partialMonths?: MonthlyCredit[];
  gapFlags: string[];
  bonusExclusionFlags: string[];
  parseQualityFlags: string[];
  calculationMetadata: CalculationMetadata;
} {
  const { bankType, transactions } = parseTransactionsAuto(tableBlocks, bankNameHint, queryResults);

  // -------------------------------------------------------------------------
  // Derive parse quality flags from provenance set by balanceContinuity.
  // -------------------------------------------------------------------------
  const provenanceFlags: string[] = [];

  const repairedCount     = transactions.filter(t => t.origin === 'repaired').length;
  const signCorrectedCount = transactions.filter(t => t.origin === 'sign_corrected').length;
  const ledgerGaps        = transactions.filter(t => t.origin === 'ledger_gap');

  if (repairedCount > 0) {
    provenanceFlags.push(
      `INFO: ${repairedCount} transaction amount(s) corrected from ledger (OCR separator corruption) — amounts are correct`,
    );
  }
  if (signCorrectedCount > 0) {
    provenanceFlags.push(
      `INFO: ${signCorrectedCount} transaction(s) reclassified (credit/debit sign corrected by running balance)`,
    );
  }

  const declaredIncomeCeiling = (sanityConfig?.declaredIncome ?? 0) / 2;
  const largeLedgerGapCredits = ledgerGaps.filter(
    t => t.type === 'credit' && t.amount >= declaredIncomeCeiling && declaredIncomeCeiling > 0,
  );
  if (largeLedgerGapCredits.length > 0) {
    provenanceFlags.push(
      `Statement has ${largeLedgerGapCredits.length} unattributed ledger credit(s) at or above half declared income ` +
      `(${largeLedgerGapCredits.map(t => `${t.date.toISOString().slice(0, 10)} N$${t.amount.toFixed(2)}`).join(', ')}) ` +
      `— possible missing salary row; review raw statement manually`,
    );
  } else if (ledgerGaps.length > 0) {
    const gapCreditCount = ledgerGaps.filter(t => t.type === 'credit').length;
    const gapDebitCount  = ledgerGaps.filter(t => t.type === 'debit').length;
    provenanceFlags.push(
      `INFO: ${ledgerGaps.length} unattributed ledger movement(s) detected ` +
      `(${gapCreditCount} credit, ${gapDebitCount} debit) — rows could not be reconciled with their stated amounts`,
    );
  }

  // ledger_gap credits are excluded from income selection (no payer descriptor).
  const allCreditsForIncome = extractCredits(transactions).filter(t => t.origin !== 'ledger_gap');

  // Remove impossible credits before any income maths sees them.
  const { credits, parseQualityFlags: implausibleFlags } = filterImplausibleCredits(
    allCreditsForIncome,
    sanityConfig ?? DEFAULT_INCOME_SANITY_CONFIG,
  );

  const parseQualityFlags = [...provenanceFlags, ...implausibleFlags];

  const resolvedPayCycleConfig = payCycleConfig ?? DEFAULT_PAY_CYCLE_CONFIG;
  const resolvedOutlierConfig = outlierConfig ?? DEFAULT_OUTLIER_CONFIG;

  // Retain creditsByMonth for backward compatibility (built from raw credits, not cycles)
  const creditsByMonth = groupCreditsByMonth(credits);

  if (declaredStreamCount > 1) {
    const { totalAverage, largestCreditsPerMonth, partialMonths, gapFlags, bonusExclusionFlags, calculationMetadata } =
      parseIncomeStreams(credits, transactions, declaredStreamCount, resolvedPayCycleConfig, resolvedOutlierConfig);

    return {
      bankType,
      transactions,
      credits,
      creditsByMonth,
      largestCreditsPerMonth,
      averageIncome: totalAverage,
      ...(partialMonths.length ? { partialMonths } : {}),
      gapFlags,
      bonusExclusionFlags,
      parseQualityFlags,
      calculationMetadata,
    };
  }

  // Detect pay cycles: cluster-first selection, window-walk fallback.
  const {
    cycles: allCycles,
    gapFlags,
    selectionMethod,
    clusterDesc,
  } = selectIncomeCycles(credits, resolvedPayCycleConfig);

  // Filter partial months (statement cut mid-month, last pay cycle not yet complete)
  const { complete: largestCreditsPerMonth, partial: partialMonths } =
    filterIncompleteMonths(allCycles, transactions);

  let averageIncome: number;
  let outliers: MonthlyCredit[] | undefined;
  let hardExcludedMonth: MonthlyCredit | undefined;
  let bonusExclusionFlags: string[];
  let trace: StreamCalculationTrace;

  if (incomeType === 'commission') {
    // Commission earners: strip highest/lowest, apply 80% factor.  The trace
    // is the record of the calculation that actually happened, so it is stored
    // in CalculationMetadata rather than being overridden by the service layer.
    const commResult = calculateCommissionIncome(largestCreditsPerMonth);
    averageIncome        = commResult.average;
    outliers             = undefined;
    hardExcludedMonth    = undefined;
    bonusExclusionFlags  = [];
    trace                = commResult.trace;
  } else {
    // Salaried applicants: two-tier outlier handling.
    const salariedResult = calculateAverageIncome(largestCreditsPerMonth, true, resolvedOutlierConfig);
    averageIncome        = salariedResult.average;
    outliers             = salariedResult.outliers;
    hardExcludedMonth    = salariedResult.hardExcludedMonth;
    bonusExclusionFlags  = salariedResult.bonusExclusionFlags;
    trace                = salariedResult.trace;
  }

  const calculationMetadata: CalculationMetadata = {
    payCycleConfig: resolvedPayCycleConfig,
    outlierConfig: resolvedOutlierConfig,
    streams: [trace],
    selectionMethod,
    ...(clusterDesc ? { clusterDescriptor: clusterDesc } : {}),
  };

  return {
    bankType,
    transactions,
    credits,
    creditsByMonth,
    largestCreditsPerMonth,
    averageIncome,
    ...(outliers ? { outlierMonths: outliers } : {}),
    ...(hardExcludedMonth ? { hardExcludedMonth } : {}),
    ...(partialMonths?.length ? { partialMonths } : {}),
    gapFlags,
    bonusExclusionFlags,
    parseQualityFlags,
    calculationMetadata,
  };
}

/**
 * Keywords that mark the start of a transaction-table header row across all
 * supported banks.  When a LINE block contains ALL tokens in any one group,
 * it is treated as the column-header row and everything after it is excluded
 * from the name-search scan.
 */
const TABLE_HEADER_KEYWORD_GROUPS: string[][] = [
  ['date', 'debit', 'credit'],
  ['date', 'description', 'balance'],
  ['date', 'detail', 'balance'],
  ['date', 'transaction', 'balance'],
  ['datum', 'debiet', 'krediet'],
  ['tran', 'code', 'description'],
  ['tran', 'code', 'balance'],
];

/**
 * Scan the header region of raw Textract LINE blocks for text that closely
 * matches the declared account-holder name.
 *
 * Used as a fallback when the Textract QUERIES `account_holder` answer is
 * empty (which happens when the name is printed in an unlabeled two-column
 * header block, so Textract's query engine finds no labeled answer to associate
 * with the question — while the OCR text itself is perfectly correct).
 *
 * Strategy:
 *   1. Collect all LINE blocks from the full block set.
 *   2. Locate the first LINE whose normalised text contains all tokens from any
 *      of the TABLE_HEADER_KEYWORD_GROUPS — that marks the start of the
 *      transaction table and is the search boundary.
 *   3. If no boundary is found, cap the search to the first 40 LINE blocks.
 *   4. For each LINE in the header window, run compareNames() and keep the
 *      best candidate that meets the ≥50% Jaccard threshold.
 *
 * Returns null when no candidate meets the threshold.
 */
/**
 * Issuer markers that indicate a candidate string is a bank / company name
 * rather than an individual account holder.
 */
const ISSUER_MARKERS = [
  'LTD', 'PTY', 'LIMITED', 'BANK', 'BRANCH', 'REG NO', 'VAT NO',
  'SWIFT', 'PO BOX', 'P O BOX', 'NAMIBIA', 'WINDHOEK',
];

/**
 * Returns true when the candidate text is likely a bank or entity name rather
 * than an individual's name.
 *
 * Logic:
 *  1. If `detectedBankName` is known, reject candidates that share ≥1 significant
 *     token with it (e.g. "BANK WINDHOEK LTD" shares "WINDHOEK" with the
 *     detected bank "Bank Windhoek").
 *  2. Reject any candidate that contains an issuer marker from ISSUER_MARKERS.
 */
function isIssuerName(candidate: string, detectedBankName: string): boolean {
  const upper = candidate.toUpperCase();

  if (ISSUER_MARKERS.some(m => upper.includes(m))) return true;

  if (detectedBankName) {
    const bankTokens = detectedBankName
      .toUpperCase()
      .split(/\s+/)
      .filter(t => t.length > 3);
    if (bankTokens.some(t => upper.includes(t))) return true;
  }

  return false;
}

/**
 * Resolve the account holder name from all available signals.
 *
 * The current two-site fallback pattern (`if (!accountHolder) { scan }`) only
 * runs when Textract returned *nothing* — a wrong-but-confident answer like
 * "WINDHOEK LTD" bypasses it entirely.  This function treats the Textract
 * answer as one candidate among many and always runs the issuer filter.
 *
 *   1. Candidate set = the Textract query answer + every LINE block in the
 *      header region (up to the first transaction-table boundary).
 *   2. Issuer filter rejects candidates sharing a significant token with the
 *      detected bank name, or carrying issuer markers (LTD, BANK, PTY, etc.).
 *   3. Survivors are scored with compareNames(); the query answer wins ties so
 *      a correct labelled answer is still preferred over the header scan.
 *   4. The winning source is returned so the admin panel can show provenance.
 *
 * Both call sites in incomeVerification.ts collapse to one call to this
 * function, removing the duplicated fallback logic.
 */
export function resolveAccountHolder(params: {
  queryAnswer: string | undefined | null;
  blocks: any[];
  declaredName: string;
  detectedBankName: string;
}): {
  name: string;
  source: 'query' | 'header_scan' | 'none';
  match: boolean;
  similarity: number;
  rejected: string[];
} {
  const { queryAnswer, blocks, declaredName, detectedBankName } = params;
  const rejected: string[] = [];

  // Build candidate list: Textract answer first, then header-region LINE blocks.
  const lineBlocks = (blocks ?? []).filter(
    (b: any) => b.BlockType === 'LINE' && typeof b.Text === 'string'
  );

  // Find the search boundary (same logic as findNameInRawBlocks).
  let boundaryIdx = lineBlocks.length;
  for (let i = 0; i < lineBlocks.length; i++) {
    const lower = (lineBlocks[i].Text as string).toLowerCase();
    const isHeader = TABLE_HEADER_KEYWORD_GROUPS.some(group =>
      group.every(kw => lower.includes(kw))
    );
    if (isHeader) {
      boundaryIdx = i;
      break;
    }
  }
  const searchLimit = Math.min(boundaryIdx, 40);

  // Collect candidates: query answer + header LINE blocks.
  const candidates: Array<{ text: string; source: 'query' | 'header_scan' }> = [];
  if (queryAnswer && queryAnswer.trim()) {
    candidates.push({ text: queryAnswer.trim(), source: 'query' });
  }
  for (let i = 0; i < searchLimit; i++) {
    const text = (lineBlocks[i].Text as string).trim();
    if (text) candidates.push({ text, source: 'header_scan' });
  }

  if (!declaredName || candidates.length === 0) {
    return { name: queryAnswer?.trim() ?? '', source: 'none', match: false, similarity: 0, rejected };
  }

  // Filter issuer names and score survivors.
  let best: { text: string; source: 'query' | 'header_scan'; similarity: number } | null = null;

  for (const { text, source } of candidates) {
    if (isIssuerName(text, detectedBankName)) {
      rejected.push(text);
      continue;
    }
    const { match, similarity } = compareNames(declaredName, text);
    if (!match) continue;
    // Query answer wins ties (prefer labelled answer over header scan).
    if (
      !best ||
      similarity > best.similarity ||
      (similarity === best.similarity && source === 'query' && best.source !== 'query')
    ) {
      best = { text, source, similarity };
    }
  }

  if (best) {
    return {
      name: best.text,
      source: best.source,
      match: true,
      similarity: best.similarity,
      rejected,
    };
  }

  // No survivor passed the filter + threshold.  Fall back to reporting the
  // raw query answer (even if it's an issuer name) so the mismatch flag
  // shows exactly what Textract returned.
  return {
    name: queryAnswer?.trim() ?? '',
    source: queryAnswer?.trim() ? 'query' : 'none',
    match: false,
    similarity: 0,
    rejected,
  };
}

export function findNameInRawBlocks(
  blocks: any[],
  declaredName: string,
): { text: string; similarity: number } | null {
  if (!blocks || blocks.length === 0 || !declaredName) return null;

  const lineBlocks = blocks.filter((b: any) => b.BlockType === 'LINE' && typeof b.Text === 'string');

  // Find the boundary — the first line that looks like a transaction-table header
  let boundaryIdx = lineBlocks.length; // default: no boundary found
  for (let i = 0; i < lineBlocks.length; i++) {
    const lower = (lineBlocks[i].Text as string).toLowerCase();
    const isHeader = TABLE_HEADER_KEYWORD_GROUPS.some(group =>
      group.every(kw => lower.includes(kw))
    );
    if (isHeader) {
      boundaryIdx = i;
      break;
    }
  }

  // Safety cap if no header boundary was detected
  const searchLimit = Math.min(boundaryIdx, 40);

  let bestMatch: { text: string; similarity: number } | null = null;

  for (let i = 0; i < searchLimit; i++) {
    const lineText = lineBlocks[i].Text as string;
    const result = compareNames(declaredName, lineText);
    if (result.match && result.similarity > (bestMatch?.similarity ?? 0)) {
      bestMatch = { text: lineText, similarity: result.similarity };
    }
  }

  return bestMatch;
}

