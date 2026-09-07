/**
 * Product key slugs for which income verification is performed.
 *
 * OPS users must have at least one of these products granted in
 * `user_product_access` to access the Income Verification tab and its API.
 * The list of verifications they can see is then filtered to only the
 * products they are authorized for (intersection of granted products and
 * this list).
 */
export const INCOME_VERIFICATION_PRODUCT_KEYS = [
  'personal_loan',
  'vehicle_finance',
  'overdraft',
] as const;

export type IncomeVerificationProductKey =
  (typeof INCOME_VERIFICATION_PRODUCT_KEYS)[number];
