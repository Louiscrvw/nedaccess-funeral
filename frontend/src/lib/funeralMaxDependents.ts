/**
 * Nedbank MaximumDependents documented defaults when the live call fails
 * or returns no value (isMMCovered=true → 29, false → 14).
 * Schema maxItems:29 is only a static ceiling; runtime uses this + API.
 */
export const FUNERAL_MAX_DEPENDENTS_MM_COVERED = 29;
export const FUNERAL_MAX_DEPENDENTS_DEPS_ONLY = 14;

/** Prefer API value; otherwise Nedbank documented default for isMMCovered. */
export function resolveFuneralMaxDependentsCap(
  apiValue: number | null | undefined,
  isMMCovered: boolean,
): number {
  const n = apiValue == null ? NaN : Number(apiValue);
  if (Number.isFinite(n) && n >= 0) return n;
  return isMMCovered ? FUNERAL_MAX_DEPENDENTS_MM_COVERED : FUNERAL_MAX_DEPENDENTS_DEPS_ONLY;
}
