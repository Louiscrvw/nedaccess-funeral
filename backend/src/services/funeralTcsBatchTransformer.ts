/**
 * Coerce a value into a CSV-safe scalar. Mirrors the same helper in
 * applicationExportService.ts — kept local to avoid a circular import.
 */
function formatCellValue(v: unknown): string | number {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

/**
 * Product keys that use the Funeral TCS / Fixed fixed-column batch export
 * format instead of the generic STATIC_HEADERS + dynamic answer_* layout.
 */
export const FUNERAL_PRODUCTS: ReadonlySet<string> = new Set([
  'funeral_cover_tcs',
  'funeral_fixed',
]);

/**
 * Ordered 131-column header definition for the Funeral TCS / Fixed scheduled
 * batch export. The `id` values are the verbatim column names as specified.
 *
 * Column groups:
 *   - application_id (1)
 *   - identity_* (28)
 *   - residential_* (12)
 *   - postal_* (12)
 *   - employment_* (14)
 *   - answer_* flat (32) — strip "answer_" prefix → merged[key]
 *   - answer_section.field (33) — strip "answer_" prefix → merged['section.field']
 */
export const FUNERAL_TCS_FIXED_HEADERS: ReadonlyArray<{ id: string; title: string }> = [
  // ── Application ──────────────────────────────────────────────────────────
  { id: 'application_id',                                       title: 'application_id' },

  // ── Identity ─────────────────────────────────────────────────────────────
  { id: 'identity_title',                                       title: 'identity_title' },
  { id: 'identity_first_name',                                  title: 'identity_first_name' },
  { id: 'identity_middle_name',                                 title: 'identity_middle_name' },
  { id: 'identity_last_name',                                   title: 'identity_last_name' },
  { id: 'identity_date_of_birth',                               title: 'identity_date_of_birth' },
  { id: 'identity_sex',                                         title: 'identity_sex' },
  { id: 'identity_nationality',                                 title: 'identity_nationality' },
  { id: 'identity_place_of_birth',                              title: 'identity_place_of_birth' },
  { id: 'identity_country_of_birth',                            title: 'identity_country_of_birth' },
  { id: 'identity_residence_status',                            title: 'identity_residence_status' },
  { id: 'identity_marital_status',                              title: 'identity_marital_status' },
  { id: 'identity_married_in_community_of_property',            title: 'identity_married_in_community_of_property' },
  { id: 'identity_spouse_first_name',                           title: 'identity_spouse_first_name' },
  { id: 'identity_spouse_last_name',                            title: 'identity_spouse_last_name' },
  { id: 'identity_spouse_id_number',                            title: 'identity_spouse_id_number' },
  { id: 'identity_spouse_date_of_birth',                        title: 'identity_spouse_date_of_birth' },
  { id: 'identity_qualification_level',                         title: 'identity_qualification_level' },
  { id: 'identity_has_multiple_citizenships',                   title: 'identity_has_multiple_citizenships' },
  { id: 'identity_is_us_citizen',                               title: 'identity_is_us_citizen' },
  { id: 'identity_has_foreign_tax_obligations',                 title: 'identity_has_foreign_tax_obligations' },
  { id: 'identity_compliance_details',                          title: 'identity_compliance_details' },
  { id: 'identity_id_type',                                     title: 'identity_id_type' },
  { id: 'identity_id_number',                                   title: 'identity_id_number' },
  { id: 'identity_cis_number',                                  title: 'identity_cis_number' },
  { id: 'identity_passport_issue_date',                         title: 'identity_passport_issue_date' },
  { id: 'identity_passport_expiry_date',                        title: 'identity_passport_expiry_date' },
  { id: 'identity_passport_issue_place',                        title: 'identity_passport_issue_place' },
  { id: 'identity_passport_issue_country',                      title: 'identity_passport_issue_country' },

  // ── Residential address ───────────────────────────────────────────────────
  { id: 'residential_unit_number',                              title: 'residential_unit_number' },
  { id: 'residential_building_name',                            title: 'residential_building_name' },
  { id: 'residential_street_number',                            title: 'residential_street_number' },
  { id: 'residential_street_name',                              title: 'residential_street_name' },
  { id: 'residential_address_line_1',                           title: 'residential_address_line_1' },
  { id: 'residential_address_line_2',                           title: 'residential_address_line_2' },
  { id: 'residential_suburb',                                   title: 'residential_suburb' },
  { id: 'residential_city',                                     title: 'residential_city' },
  { id: 'residential_region',                                   title: 'residential_region' },
  { id: 'residential_postal_code',                              title: 'residential_postal_code' },
  { id: 'residential_country',                                  title: 'residential_country' },
  { id: 'residential_is_primary',                               title: 'residential_is_primary' },

  // ── Postal address ────────────────────────────────────────────────────────
  { id: 'postal_unit_number',                                   title: 'postal_unit_number' },
  { id: 'postal_building_name',                                 title: 'postal_building_name' },
  { id: 'postal_street_number',                                 title: 'postal_street_number' },
  { id: 'postal_street_name',                                   title: 'postal_street_name' },
  { id: 'postal_address_line_1',                                title: 'postal_address_line_1' },
  { id: 'postal_address_line_2',                                title: 'postal_address_line_2' },
  { id: 'postal_suburb',                                        title: 'postal_suburb' },
  { id: 'postal_city',                                          title: 'postal_city' },
  { id: 'postal_region',                                        title: 'postal_region' },
  { id: 'postal_postal_code',                                   title: 'postal_postal_code' },
  { id: 'postal_country',                                       title: 'postal_country' },
  { id: 'postal_is_primary',                                    title: 'postal_is_primary' },

  // ── Employment ────────────────────────────────────────────────────────────
  { id: 'employment_status',                                    title: 'employment_status' },
  { id: 'employment_income_sources',                            title: 'employment_income_sources' },
  { id: 'employment_occupation',                                title: 'employment_occupation' },
  { id: 'employment_designation',                               title: 'employment_designation' },
  { id: 'employment_employer_name',                             title: 'employment_employer_name' },
  { id: 'employment_income_frequency',                          title: 'employment_income_frequency' },
  { id: 'employment_total_monthly_income',                      title: 'employment_total_monthly_income' },
  { id: 'employment_married_in_community_of_property',          title: 'employment_married_in_community_of_property' },
  { id: 'employment_srcfunds_salary',                           title: 'employment_srcfunds_salary' },
  { id: 'employment_srcfunds_business',                         title: 'employment_srcfunds_business' },
  { id: 'employment_srcfunds_investment',                       title: 'employment_srcfunds_investment' },
  { id: 'employment_srcfunds_pension',                          title: 'employment_srcfunds_pension' },
  { id: 'employment_srcfunds_other',                            title: 'employment_srcfunds_other' },
  { id: 'employment_srcfunds_other_description',                title: 'employment_srcfunds_other_description' },

  // ── Flat answer columns ───────────────────────────────────────────────────
  { id: 'answer_cover_plan',                                    title: 'answer_cover_plan' },
  { id: 'answer_dependants_restriction_notice',                 title: 'answer_dependants_restriction_notice' },
  { id: 'answer_self_cover_amount',                             title: 'answer_self_cover_amount' },
  { id: 'answer_date_of_birth',                                 title: 'answer_date_of_birth' },
  { id: 'answer_education_consent',                             title: 'answer_education_consent' },
  { id: 'answer_education_consent_at',                          title: 'answer_education_consent_at' },
  { id: 'answer_has_cancelled_previous_policy',                 title: 'answer_has_cancelled_previous_policy' },
  { id: 'answer_previous_insurer_name',                         title: 'answer_previous_insurer_name' },
  { id: 'answer_previous_policy_number',                        title: 'answer_previous_policy_number' },
  { id: 'answer_main_family_supporter',                         title: 'answer_main_family_supporter' },
  { id: 'answer_main_family_supporter_amount',                  title: 'answer_main_family_supporter_amount' },
  { id: 'answer_main_family_supporter_period',                  title: 'answer_main_family_supporter_period' },
  { id: 'answer_main_premium_waiver',                           title: 'answer_main_premium_waiver' },
  { id: 'answer_main_premium_waiver_period',                    title: 'answer_main_premium_waiver_period' },
  { id: 'answer_main_cashback',                                 title: 'answer_main_cashback' },
  { id: 'answer_policy_name',                                   title: 'answer_policy_name' },
  { id: 'answer_self_cover_amount_view',                        title: 'answer_self_cover_amount_view' },
  { id: 'answer_dependants_count_view',                         title: 'answer_dependants_count_view' },
  { id: 'answer_total_premium',                                 title: 'answer_total_premium' },
  { id: 'answer_accept_tcs',                                    title: 'answer_accept_tcs' },
  { id: 'answer_account_holder',                                title: 'answer_account_holder' },
  { id: 'answer_source_of_funds',                               title: 'answer_source_of_funds' },
  { id: 'answer_bank',                                          title: 'answer_bank' },
  { id: 'answer_branch',                                        title: 'answer_branch' },
  { id: 'answer_account_number',                                title: 'answer_account_number' },
  { id: 'answer_account_type',                                  title: 'answer_account_type' },
  { id: 'answer_deduction_date',                                title: 'answer_deduction_date' },
  { id: 'answer_beneficiary_first_name',                        title: 'answer_beneficiary_first_name' },
  { id: 'answer_beneficiary_last_name',                         title: 'answer_beneficiary_last_name' },
  { id: 'answer_beneficiary_date_of_birth',                     title: 'answer_beneficiary_date_of_birth' },
  { id: 'answer_beneficiary_relationship',                      title: 'answer_beneficiary_relationship' },
  { id: 'answer_beneficiary_id_number',                         title: 'answer_beneficiary_id_number' },

  // ── Section-scoped answer columns ─────────────────────────────────────────
  { id: 'answer_app.cancellation',                              title: 'answer_app.cancellation' },
  { id: 'answer_app.status',                                    title: 'answer_app.status' },
  { id: 'answer_beneficiary.beneficiary_date_of_birth',         title: 'answer_beneficiary.beneficiary_date_of_birth' },
  { id: 'answer_beneficiary.beneficiary_first_name',            title: 'answer_beneficiary.beneficiary_first_name' },
  { id: 'answer_beneficiary.beneficiary_id_number',             title: 'answer_beneficiary.beneficiary_id_number' },
  { id: 'answer_beneficiary.beneficiary_last_name',             title: 'answer_beneficiary.beneficiary_last_name' },
  { id: 'answer_beneficiary.beneficiary_relationship',          title: 'answer_beneficiary.beneficiary_relationship' },
  { id: 'answer_contact_confirm.contact_email',                 title: 'answer_contact_confirm.contact_email' },
  { id: 'answer_optional_benefits.main_cashback',               title: 'answer_optional_benefits.main_cashback' },
  { id: 'answer_optional_benefits.main_family_supporter',       title: 'answer_optional_benefits.main_family_supporter' },
  { id: 'answer_optional_benefits.main_family_supporter_amount', title: 'answer_optional_benefits.main_family_supporter_amount' },
  { id: 'answer_optional_benefits.main_family_supporter_period', title: 'answer_optional_benefits.main_family_supporter_period' },
  { id: 'answer_optional_benefits.main_premium_waiver',         title: 'answer_optional_benefits.main_premium_waiver' },
  { id: 'answer_optional_benefits.main_premium_waiver_period',  title: 'answer_optional_benefits.main_premium_waiver_period' },
  { id: 'answer_payment.account_holder',                        title: 'answer_payment.account_holder' },
  { id: 'answer_payment.account_number',                        title: 'answer_payment.account_number' },
  { id: 'answer_payment.account_type',                          title: 'answer_payment.account_type' },
  { id: 'answer_payment.bank',                                  title: 'answer_payment.bank' },
  { id: 'answer_payment.branch',                                title: 'answer_payment.branch' },
  { id: 'answer_payment.debit_account',                         title: 'answer_payment.debit_account' },
  { id: 'answer_payment.deduction_date',                        title: 'answer_payment.deduction_date' },
  { id: 'answer_payment.payment_date',                          title: 'answer_payment.payment_date' },
  { id: 'answer_payment.source_of_funds',                       title: 'answer_payment.source_of_funds' },
  { id: 'answer_previous_policy.has_cancelled_previous_policy', title: 'answer_previous_policy.has_cancelled_previous_policy' },
  { id: 'answer_previous_policy.previous_insurer_name',         title: 'answer_previous_policy.previous_insurer_name' },
  { id: 'answer_previous_policy.previous_policy_number',        title: 'answer_previous_policy.previous_policy_number' },
  { id: 'answer_review_quote.accept_tcs',                       title: 'answer_review_quote.accept_tcs' },
  { id: 'answer_review_quote.policy_name',                      title: 'answer_review_quote.policy_name' },
  { id: 'answer_setup_plan.cover_plan',                         title: 'answer_setup_plan.cover_plan' },
  { id: 'answer_setup_plan.date_of_birth',                      title: 'answer_setup_plan.date_of_birth' },
  { id: 'answer_setup_plan.education_consent',                  title: 'answer_setup_plan.education_consent' },
  { id: 'answer_setup_plan.education_consent_at',               title: 'answer_setup_plan.education_consent_at' },
  { id: 'answer_setup_plan.self_cover_amount',                  title: 'answer_setup_plan.self_cover_amount' },
  { id: 'answer_start.pii_consent',                             title: 'answer_start.pii_consent' },
] as const;

// Static column ids that are read directly from the joined `app` row.
// Everything else is an answer_ column sourced from the merged answers map.
const STATIC_IDS = new Set<string>([
  'application_id',
  'identity_title', 'identity_first_name', 'identity_middle_name', 'identity_last_name',
  'identity_date_of_birth', 'identity_sex', 'identity_nationality', 'identity_place_of_birth',
  'identity_country_of_birth', 'identity_residence_status', 'identity_marital_status',
  'identity_married_in_community_of_property', 'identity_spouse_first_name',
  'identity_spouse_last_name', 'identity_spouse_id_number', 'identity_spouse_date_of_birth',
  'identity_qualification_level', 'identity_has_multiple_citizenships', 'identity_is_us_citizen',
  'identity_has_foreign_tax_obligations', 'identity_compliance_details', 'identity_id_type',
  'identity_id_number', 'identity_cis_number', 'identity_passport_issue_date',
  'identity_passport_expiry_date', 'identity_passport_issue_place', 'identity_passport_issue_country',
  'residential_unit_number', 'residential_building_name', 'residential_street_number',
  'residential_street_name', 'residential_address_line_1', 'residential_address_line_2',
  'residential_suburb', 'residential_city', 'residential_region', 'residential_postal_code',
  'residential_country', 'residential_is_primary',
  'postal_unit_number', 'postal_building_name', 'postal_street_number', 'postal_street_name',
  'postal_address_line_1', 'postal_address_line_2', 'postal_suburb', 'postal_city',
  'postal_region', 'postal_postal_code', 'postal_country', 'postal_is_primary',
  'employment_status', 'employment_income_sources', 'employment_occupation',
  'employment_designation', 'employment_employer_name', 'employment_income_frequency',
  'employment_total_monthly_income', 'employment_married_in_community_of_property',
  'employment_srcfunds_salary', 'employment_srcfunds_business', 'employment_srcfunds_investment',
  'employment_srcfunds_pension', 'employment_srcfunds_other', 'employment_srcfunds_other_description',
]);

/**
 * Build one CSV record for a Funeral TCS / Fixed batch export row.
 *
 * @param app    - A row from selectApplicationsForBatchExportV2 (joined columns)
 * @param merged - Merged flat answers: { ...sectionsByApp, ...answersByApp }
 *                 Section-scoped values are stored under dotted keys like
 *                 "payment.account_holder" by fetchSectionAnswersForApplications.
 */
export function buildFuneralTcsFixedRow(
  app: Record<string, unknown>,
  merged: Record<string, unknown>,
): Record<string, unknown> {
  const row: Record<string, unknown> = {};

  for (const h of FUNERAL_TCS_FIXED_HEADERS) {
    const colId = h.id;

    if (STATIC_IDS.has(colId)) {
      // Read directly from the joined application row
      row[colId] = formatCellValue(app[colId]);
      continue;
    }

    // All remaining columns are answer_ prefixed
    const withoutPrefix = colId.slice('answer_'.length); // e.g. "cover_plan" or "payment.account_holder"

    if (withoutPrefix.includes('.')) {
      // Section-scoped: try dotted key first, then bare field key as fallback
      const dotted = withoutPrefix;                           // "payment.account_holder"
      const bare = withoutPrefix.slice(withoutPrefix.indexOf('.') + 1); // "account_holder"
      const v = merged[dotted] !== undefined ? merged[dotted] : merged[bare];
      row[colId] = formatCellValue(v);
    } else {
      // Flat answer: look up by the bare field key
      row[colId] = formatCellValue(merged[withoutPrefix]);
    }
  }

  return row;
}
