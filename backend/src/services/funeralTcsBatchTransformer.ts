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

// ── Nedbank TCS 23-column format ─────────────────────────────────────────────

/**
 * 23-column header definition for the Nedbank TCS / Fixed format.
 * Each value is padded to a fixed width; headers are written as-is.
 */
export const NEDBANK_TCS_HEADERS: ReadonlyArray<{ id: string; title: string }> = [
  { id: 'CUSTOMER_NO',        title: 'CUSTOMER_NO' },
  { id: 'ENTITY_TYPE',        title: 'ENTITY_TYPE' },
  { id: 'DCAR_CODE',          title: 'DCAR_CODE' },
  { id: 'STATUS',             title: 'STATUS' },
  { id: 'FIRST_NAME',         title: 'FIRST_NAME' },
  { id: 'LAST_NAME',          title: 'LAST_NAME' },
  { id: 'COMPANY_NAME',       title: 'COMPANY_NAME' },
  { id: 'COUNTRY_OF_BIRTH',   title: 'COUNTRY_OF_BIRTH' },
  { id: 'BIRTH_INCORP_DATE',  title: 'BIRTH_INCORP_DATE' },
  { id: 'TITLE',              title: 'TITLE' },
  { id: 'MIDDLE_NAME',        title: 'MIDDLE_NAME' },
  { id: 'GENDER',             title: 'GENDER' },
  { id: 'PHONE_WORK',         title: 'PHONE_WORK' },
  { id: 'PHONE_HOME',         title: 'PHONE_HOME' },
  { id: 'EMAIL_ADDRESS',      title: 'EMAIL_ADDRESS' },
  { id: 'ID_CARD_NO',         title: 'ID_CARD_NO' },
  { id: 'PST_ADDRESS_LINE_1', title: 'PST_ADDRESS_LINE_1' },
  { id: 'PST_ADDRESS_LINE_2', title: 'PST_ADDRESS_LINE_2' },
  { id: 'PST_ADDRESS_LINE_3', title: 'PST_ADDRESS_LINE_3' },
  { id: 'PST_CITY',           title: 'PST_CITY' },
  { id: 'PST_COUNTRY',        title: 'PST_COUNTRY' },
  { id: 'PST_POSTCODE',       title: 'PST_POSTCODE' },
  { id: 'POLICY',             title: 'POLICY' },
] as const;

/** Fixed widths (characters) for each Nedbank TCS column. */
const NEDBANK_TCS_WIDTHS: Record<string, number> = {
  CUSTOMER_NO:        13,
  ENTITY_TYPE:        10,
  DCAR_CODE:           5,
  STATUS:             12,
  FIRST_NAME:         20,
  LAST_NAME:          20,
  COMPANY_NAME:       30,
  COUNTRY_OF_BIRTH:    2,
  BIRTH_INCORP_DATE:   5,
  TITLE:               5,
  MIDDLE_NAME:        20,
  GENDER:              1,
  PHONE_WORK:         16,
  PHONE_HOME:         16,
  EMAIL_ADDRESS:      50,
  ID_CARD_NO:         13,
  PST_ADDRESS_LINE_1: 32,
  PST_ADDRESS_LINE_2: 32,
  PST_ADDRESS_LINE_3: 32,
  PST_CITY:           32,
  PST_COUNTRY:        30,
  PST_POSTCODE:        8,
  POLICY:              0,
};

/**
 * Left-align `value` and right-pad with spaces to `width` characters.
 * If `width` is 0 the result is always an empty string.
 * Values longer than `width` are truncated.
 */
function padField(value: string, width: number): string {
  if (width === 0) return '';
  const s = value.slice(0, width);
  return s.padEnd(width, ' ');
}

/**
 * Convert a date value to an Excel serial number (days since Dec 30, 1899).
 * Excel's erroneous 1900 leap-year bug is replicated here so the numbers
 * match what Excel itself would display.
 *
 * Example: 1994-12-12 → 34680
 */
function toExcelSerial(date: unknown): string {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(String(date));
  if (isNaN(d.getTime())) return '';
  const excelEpoch = new Date(Date.UTC(1899, 11, 30)); // Dec 30, 1899
  const serial = Math.round((d.getTime() - excelEpoch.getTime()) / 86_400_000);
  return String(serial);
}

/** Extract first character uppercase (for single-char gender field). */
function firstCharUpper(s: unknown): string {
  if (!s || typeof s !== 'string') return '';
  return s.charAt(0).toUpperCase();
}

/**
 * Build one CSV record for the Nedbank TCS 23-column batch export format.
 *
 * Each field value is left-aligned and right-padded with spaces to the
 * column's fixed width. Names, titles, and address fields are uppercased.
 *
 * @param app    - Joined application row from selectApplicationsForBatchExportV2
 * @param _merged - Merged answers (unused for this format; all data comes from KYC/identity)
 */
export function buildNedbankTcsRow(
  app: Record<string, unknown>,
  _merged: Record<string, unknown>,
): Record<string, unknown> {
  const str = (v: unknown) => (v != null ? String(v) : '');
  const up  = (v: unknown) => str(v).toUpperCase();

  const row: Record<string, string> = {
    CUSTOMER_NO:        padField(str(app['identity_id_number']),         NEDBANK_TCS_WIDTHS['CUSTOMER_NO']!),
    ENTITY_TYPE:        padField('Individual',                            NEDBANK_TCS_WIDTHS['ENTITY_TYPE']!),
    DCAR_CODE:          padField('41700',                                 NEDBANK_TCS_WIDTHS['DCAR_CODE']!),
    STATUS:             padField('Active',                                NEDBANK_TCS_WIDTHS['STATUS']!),
    FIRST_NAME:         padField(up(app['identity_first_name']),          NEDBANK_TCS_WIDTHS['FIRST_NAME']!),
    LAST_NAME:          padField(up(app['identity_last_name']),           NEDBANK_TCS_WIDTHS['LAST_NAME']!),
    COMPANY_NAME:       padField('',                                      NEDBANK_TCS_WIDTHS['COMPANY_NAME']!),
    COUNTRY_OF_BIRTH:   padField(str(app['identity_country_of_birth']),   NEDBANK_TCS_WIDTHS['COUNTRY_OF_BIRTH']!),
    BIRTH_INCORP_DATE:  padField(toExcelSerial(app['identity_date_of_birth']), NEDBANK_TCS_WIDTHS['BIRTH_INCORP_DATE']!),
    TITLE:              padField(up(app['identity_title']),               NEDBANK_TCS_WIDTHS['TITLE']!),
    MIDDLE_NAME:        padField(up(app['identity_middle_name']),         NEDBANK_TCS_WIDTHS['MIDDLE_NAME']!),
    GENDER:             padField(firstCharUpper(app['identity_sex']),     NEDBANK_TCS_WIDTHS['GENDER']!),
    PHONE_WORK:         padField('',                                      NEDBANK_TCS_WIDTHS['PHONE_WORK']!),
    PHONE_HOME:         padField(
      app['contact_mobile_country_code'] && app['contact_mobile_number']
        ? `${str(app['contact_mobile_country_code'])}${str(app['contact_mobile_number'])}`
        : '',
      NEDBANK_TCS_WIDTHS['PHONE_HOME']!
    ),
    EMAIL_ADDRESS:      padField(str(app['user_email']),                  NEDBANK_TCS_WIDTHS['EMAIL_ADDRESS']!),
    ID_CARD_NO:         padField(str(app['identity_id_number']),          NEDBANK_TCS_WIDTHS['ID_CARD_NO']!),
    PST_ADDRESS_LINE_1: padField(up(app['postal_address_line_1']),        NEDBANK_TCS_WIDTHS['PST_ADDRESS_LINE_1']!),
    PST_ADDRESS_LINE_2: padField(up(app['postal_address_line_2']),        NEDBANK_TCS_WIDTHS['PST_ADDRESS_LINE_2']!),
    PST_ADDRESS_LINE_3: padField(up(app['postal_suburb']),                NEDBANK_TCS_WIDTHS['PST_ADDRESS_LINE_3']!),
    PST_CITY:           padField(up(app['postal_city']),                  NEDBANK_TCS_WIDTHS['PST_CITY']!),
    PST_COUNTRY:        padField(up(app['postal_country']),               NEDBANK_TCS_WIDTHS['PST_COUNTRY']!),
    PST_POSTCODE:       padField(str(app['postal_postal_code']),          NEDBANK_TCS_WIDTHS['PST_POSTCODE']!),
    POLICY:             '',
  };

  return row;
}

// ── Standard 131-column format ────────────────────────────────────────────────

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
