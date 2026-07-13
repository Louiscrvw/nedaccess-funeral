# Dual-Income Detection — Developer Specification

## 1. Problem statement

The existing income verification pipeline (`incomeVerification.ts`) identifies monthly income by taking the single largest credit transaction per calendar month (`findLargestCreditPerMonth`) and averaging those values. This works for applicants with one clean salary deposit per month, but silently understates income for applicants who receive a second, separate recurring deposit from the same employer, most commonly overtime, in addition to base salary.

Example, real Nedbank statement excerpt:

```
08/01/2026  K0807199500388/1358/070126BS   N$ 7,762.29   CREDIT
30/01/2026  K0807199500388/1358/300126BN   N$ 13,295.06  CREDIT
```

Both credits share the same employer batch prefix (`K0807199500388/1358/`) but only the larger one (BN) is currently captured. The BS credit is discarded entirely, even though it recurs monthly with a similar (though variable) pattern.

This spec describes a bolt-on extension to the existing pipeline that detects a second recurring income stream, decides whether it is trustworthy enough to count, and folds it into the income figure that is compared against declared income, without requiring reliable parsing of the transaction description (bank/employer description formats vary too much to parse safely, see section 4).

## 2. Scope

- Applies to `income_type === 'salary'` and `income_type === 'commission'` only.
- No new feature flag. Gated entirely by the existing `INCOME_VERIFICATION_ENABLED` flag (env default true, overridable via integration config), same as the rest of income verification.
- Does not change bank identification, parser routing, or transaction extraction (sections 3 and 4 of the base pipeline). This spec operates entirely downstream of `parseTransactionsAuto()`, on the already-extracted transaction list.
- Does not change name matching or account number matching.

## 3. Candidate pool selection (per month)

Replace the existing "keep only the single largest credit per month" step with a wider, threshold-based pool.

**Rule:** for each calendar month present in the statement, keep every credit transaction whose amount is at least 5% of that month's largest credit amount.

```
monthMax = max(credit.amount for credit in creditsInMonth)
poolFloor = monthMax * 0.05
candidatesInMonth = [credit for credit in creditsInMonth if credit.amount >= poolFloor]
```

This floor is deliberately loose. Its only job is to exclude trivially small credits (bank fee reversals, small cashback credits) from ever entering clustering. It is not the mechanism that decides what counts as income, that is the stream-qualification bar in section 5.

Do not use a fixed top-N-by-rank cutoff (e.g. "top 2 largest per month"). Rank-based cutoffs can discard a genuine secondary income credit in a month where an unrelated large one-off credit (e.g. a gift, a P2P transfer) outranks it. A percentage-of-month-max floor does not have this failure mode, since it evaluates each candidate against the month's scale rather than against other candidates.

## 4. Clustering: deciding which candidates belong to the same recurring stream

**Do not cluster on transaction description text.** This was evaluated and explicitly rejected. Real-world employer/bank reference formats vary too widely to parse safely:

- Rolling batch codes where only a trailing date + letter changes month to month (`K0807199500388/1358/070126BS` → `.../300126BN`)
- Static employee/account codes that never change (`CC123456`)
- Human-readable descriptions with an embedded changing month name (`FNB OB PMT SALARIES October 2025` → `... November 2025`)

No single stripping, stemming, or keyword rule handles all three safely without either failing to cluster valid formats or false-matching unrelated noise. Description text must not be used as the clustering key.

**Cluster on numeric recurrence instead:**

A set of candidate credits (drawn from the per-month pools in section 3) forms a cluster if, across multiple months, they show:

1. **Consistent relative rank** — the credit occupies a similar rank position within its month's candidate pool across the months it appears in (e.g. consistently the largest, or consistently the second largest). This distinguishes a genuine recurring stream from a one-off large credit that happens to occupy a top rank in a single month.
2. **Amount continuity** — each occurrence's amount is not wildly disconnected from its neighboring occurrences (no arbitrary order-of-magnitude jumps between consecutive appearances). This is what should exclude something like a P2P name (e.g. `KAVELA`, recurring but small and inconsistent relative to the payroll-scale credits in the same account) without needing a description-based or directional (credit/debit) filter, since its amounts sit far below the primary stream's scale to begin with, per the pool floor in section 3.

**Description text is retained only as an audit label**, not as a decision input. Store the most common (or most recent) description string associated with a cluster so a human reviewer can see it in the flag/audit trail (e.g. "cluster description sample: `K0807199500388/1358/*`"), but the clustering algorithm itself must never depend on parsing or matching it.

## 5. Primary and secondary stream identity

**Primary stream:** the cluster that is the largest cluster most often across the review window (majority vote across months). This identity is fixed for the whole review window, it is not re-evaluated month to month. This is a deliberate choice: fixing identity by majority vote means a single unusual month (a bonus spike, a one-off overtime surge, or even the month of a promotion where backpay lands) does not cause the system to misidentify which stream is the base salary. If a genuine mid-window promotion occurs, the resulting variance is caught downstream by the variance check (section 7) and routed to manual correction rather than by the clustering logic trying to detect a level-shift.

**Secondary stream qualification:** a non-primary cluster counts as real secondary income only if both of the following hold:

- It appears in at least 50% of the statement's covered months, with a minimum of 2 distinct months.
- Its average amount is at least 10% of the primary stream's average amount (this is a different threshold from the 5% pool floor in section 3, they operate at different stages, see section 8 for naming clarity).

A cluster that fails either test is not counted as income. It is not silently discarded either, see section 6 for the third-plus-stream case.

**Only one secondary stream is combined automatically.** If more than one non-primary cluster qualifies, take the highest-ranked (by month-appearance count, then by average amount as tiebreaker) as the secondary stream. Any further qualifying clusters beyond primary + one secondary are not folded into the combined income figure. Add an informational flag noting their existence (e.g. `INFO: additional recurring credit stream detected, not included in income calculation, description sample: "..."`) so a reviewer knows it exists, since more than two recurring streams likely indicates something the automated check should not guess about (e.g. shared account, second employer).

**Secondary stream averaging:** average the secondary stream's amounts only over the months it actually appeared in. Do not apply the existing outlier down-weighting logic (`calculateAverageIncome`'s 10%-above-median → 0.5 weight rule) to the secondary stream. That logic assumes a stable base salary with occasional bonus spikes; a genuine overtime/allowance stream is expected to fluctuate as a matter of course, and applying the same smoothing would misrepresent it.

## 6. Insufficient-history handling (3-month statements, salary only)

Commission-type applicants already require 6 months of statement coverage under the existing `validateStatementPeriod` rule (section 7 of the base pipeline), so the logic in this section applies to `salary` only, since it already has enough data on day one.

If, on a 3-month salary statement, 2 or more clusters are found that show recurring shape (per section 4) but the secondary cluster cannot yet clear the qualification bar in section 5 purely because 3 months is not enough data to evaluate a "≥50% of months" bar meaningfully:

- Raise a distinct flag: `dual_income_suspected_insufficient_history`.
- Route to `PENDING_CORRECTION`, requesting a 6-month bank statement specifically (not the generic resubmission message).
- This consumes the shared `max_correction_cycles` counter (no separate counter, per decision). Raise `max_correction_cycles` from its current default (3) to accommodate this as an additional likely correction round, exact new default to be decided operationally, not part of this spec's algorithmic scope.

On resubmission with 6 months of coverage, re-run clustering and qualification against the full 6-month window:

- If the secondary cluster now clears the qualification bar (≥50% of 6 months, i.e. ≥3 of 6, ≥2 distinct months, ≥10% of primary average), confirm dual income and proceed as described in sections 5 and 7.
- If it does not clear the bar over 6 months, fall back to primary-only, single-stream logic. The earlier suspicion is treated as disproven, not as a persistent flag.

Commission-type applicants skip this correction round-trip entirely. Since 6 months is already mandatory for commission, run clustering and qualification directly against the submitted statement with no intermediate "insufficient history" state.

## 7. Combined income figure and variance comparison

**Combined income:**

```
extractedIncome = primaryStreamAverage + (secondaryStreamAverage if secondary stream qualifies, else 0)
```

This replaces the current single largest-credit-per-month average as the value stored in `extracted_income` and compared against declared income. `primaryStreamAverage` keeps using the existing weighted/outlier-adjusted average logic (`calculateAverageIncome` for salary, `calculateCommissionIncome` for commission). `secondaryStreamAverage` is a plain average over the months it appeared in, per section 5.

**Variance comparison, asymmetric when dual income is detected:**

- If no secondary stream qualifies: behavior is unchanged, existing symmetric `calculateVariance` (absolute percentage difference either direction) against the existing tolerance (default 20%, `INCOME_VERIFICATION_TOLERANCE_PERCENT`).
- If a secondary stream qualifies: only evaluate the downside. Extracted income above declared income is accepted without penalty (the applicant declared their stable base salary, as expected on the application form's `net_salary` field; a variable overtime top-up making actual income higher than declared is not a risk signal and should not fail the check). Extracted income below declared income is still evaluated against the existing tolerance and can flag as before.

```
if dualIncomeDetected:
    downsideVariance = max(0, declared - extractedIncome) / declared * 100  // 0 if declared == 0, guard as existing calculateVariance does
    if downsideVariance > tolerancePercent:
        flag "Income variance exceeds tolerance (dual income): declared N$X, combined extracted N$Y"
else:
    // existing symmetric calculateVariance behavior, unchanged
```

Regardless of pass/fail, when a secondary stream qualifies, always append an informational flag recording both stream averages and coverage, so the combined figure is auditable without needing to re-derive it:

```
INFO: Dual income detected. Primary stream average N$13,254.60 (6 of 6 months). 
Secondary stream average N$4,738.20 (5 of 6 months). Combined N$17,992.80.
```

## 8. Threshold summary (new, in addition to existing table in the base pipeline doc)

| Rule | Value | Notes |
|---|---|---|
| Per-month candidate pool floor | 5% of that month's largest credit | Loose, pre-clustering filter only. Not the income-qualification decision. |
| Secondary stream month-coverage bar | >=50% of covered months, minimum 2 distinct months | Evaluated over 3 months (salary, initial) or 6 months (commission, or salary after re-request) |
| Secondary stream minimum size | >=10% of primary stream's average | Distinct threshold from the pool floor above, operates at a later stage on proven-recurring averages, not raw per-month candidates |
| Max automatically-combined streams | 2 (primary + 1 secondary) | Additional qualifying clusters are flagged informationally, not combined |
| Salary insufficient-history trigger | 3-month statement, 2+ recurring-shaped candidates, secondary not yet qualifying | Triggers 6-month statement request |
| Commission dual-income evaluation | Immediate, on initial submission | No correction round-trip, 6 months already mandatory |
| Variance tolerance on dual income | Downside only (declared > combined) | Upside (combined > declared) always passes when dual income detected |

## 9. Workflow effects

No new bypass path. A dual-income variance failure (section 7) or an insufficient-history flag (section 6) flows into the existing `verifyIncomeFromOcrResults` workflow logic unchanged: non-`vehicle_finance` products transition to `PENDING_CORRECTION` via `transitionWorkflow({ action: 'flag_for_correction' })`, subject to the shared `max_correction_cycles` limit (raised, per section 6). `vehicle_finance` remains a flag-only product with no automatic transition, unchanged from existing behavior. This can be revisited to route dual-income cases directly to manual review once ownership of manual review is established operationally, that is explicitly out of scope for this implementation.

## 10. New flags introduced

| Flag | Prefix | Meaning |
|---|---|---|
| `dual_income_suspected_insufficient_history` | (blocking) | 3-month salary statement shows 2 recurring-shaped candidates, cannot yet confirm. Triggers 6-month statement request. |
| Dual income detected note | `INFO:` | Always appended when a secondary stream qualifies, regardless of variance pass/fail. Records both stream averages and month coverage. |
| Additional stream detected | `INFO:` | A third-or-later qualifying recurring cluster exists but was not combined into the income figure. |
| Dual income variance failure | (blocking) | Combined income falls below declared income beyond tolerance. Distinguish in flag text from a standard single-stream variance failure so reviewers understand the downside-only comparison was used. |

`INFO:`-prefixed flags do not affect status per the existing rule in section 11 of the base pipeline (any non-`INFO:` flag flips status to `FLAGGED`).

## 11. Storage changes

No new numeric columns for stream-level figures. `extracted_income` keeps its existing meaning and role, it is simply computed differently (combined, per section 7) when dual income qualifies.

- Add one new column: `dual_income_detected` (boolean).
- Extend the existing `monthly_credits` JSON column to record all qualifying candidate credits per month (the full pool from section 3), not just the single winning credit as today. This is required so a reviewer can see the raw evidence behind a clustering decision without re-running OCR.
- Use the existing `flags` JSON column for the audit narrative described in sections 7 and 10. No new column required for this.

This keeps the change consistent with the existing storage convention (flat table, JSON columns for structured sub-data), and matches the level of migration effort already established by the recent `DECIMAL(5,2)` to `DECIMAL(9,2)` widening for variance, i.e. small, additive, no new relational tables.

## 12. Explicitly out of scope / deferred

- Description-based parsing or classification of any kind (rejected, section 4).
- A separate feature flag for dual-income detection (rejected, ships under `INCOME_VERIFICATION_ENABLED`).
- A separate `max_correction_cycles` counter for the 6-month re-request (rejected, shares the existing counter, ceiling raised instead).
- Bypassing `PENDING_CORRECTION` to route dual-income failures directly to manual review (deferred until manual review ownership is defined).
- Month-by-month re-ranking of primary/secondary identity within a single review window (rejected in favor of fixed majority-vote identity).
- Any change to the existing symmetric variance tolerance for single-stream (non-dual-income) applicants.
