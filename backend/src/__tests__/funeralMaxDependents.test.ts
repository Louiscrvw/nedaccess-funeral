import { describe, it, expect } from 'vitest';

/**
 * Mirrors frontend/src/lib/funeralMaxDependents.ts — keep in sync.
 * Frontend has no vitest runner; contract covered here for Plan 1 max-deps fallback.
 */
function resolveFuneralMaxDependentsCap(
  apiValue: number | null | undefined,
  isMMCovered: boolean,
): number {
  const n = apiValue == null ? NaN : Number(apiValue);
  if (Number.isFinite(n) && n >= 0) return n;
  return isMMCovered ? 29 : 14;
}

describe('resolveFuneralMaxDependentsCap', () => {
  it('prefers a finite API value', () => {
    expect(resolveFuneralMaxDependentsCap(12, true)).toBe(12);
    expect(resolveFuneralMaxDependentsCap(0, false)).toBe(0);
  });

  it('falls back to Nedbank defaults when API missing', () => {
    expect(resolveFuneralMaxDependentsCap(null, true)).toBe(29);
    expect(resolveFuneralMaxDependentsCap(undefined, false)).toBe(14);
    expect(resolveFuneralMaxDependentsCap(Number.NaN, true)).toBe(29);
  });
});
