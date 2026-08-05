# Dropdown Fields Audit

## Executive Summary

**Total Dropdown Fields**: 49 across 4 form definitions
**Using `optionsCategory`**: 38 (77.6%)
**Using embedded `options`**: 11 (22.4%)

**Forms analyzed:**
- Funeral Cover.json (12 dropdowns)
- OutgoingPaymentOrder.json (10 dropdowns)
- PersonalLoan.json (12 dropdowns)
- CASAACCOUNT.json (15 dropdowns)

---

## 1. Funeral Cover.json

### Fields Using `optionsCategory` ✅ (7/12)

| Section | Field Key | Options Category | Notes |
|---------|-----------|------------------|-------|
| main_insured | title | `title` | Prefills from KYC |
| main_insured | gender | `gender` | Prefills from KYC |
| main_insured | marital_status | `marital_status` | - |
| plan_details | individual_cover_amount | `funeral_cover_amount_individual` | Conditional visibility |
| payment_options | bank_name | `bank_name` | Conditional visibility |
| payment_options | account_type | `account_type` | Conditional visibility |
| payment_options | preferred_debit_date | `preferred_debit_date` | Conditional visibility |

### Fields with Embedded Options ❌ (5/12)

| Section | Field Key | Embedded Options | Migration Category |
|---------|-----------|------------------|-------------------|
| main_insured | employment_status | EMPLOYED, SELF_EMPLOYED, UNEMPLOYED, RETIRED | `funeral_employment_status` |
| plan_details | plan_option | A_INDIVIDUAL, B_FAMILY, C_GROUP | `funeral_plan_option` |
| payment_options | payment_option | DEBIT_ORDER, CASH, CARD | `payment_method` |
| declaration | preferred_correspondence | EMAIL, SMS, PHONE, POST | `correspondence_method` |

**Note**: Embedded options must be migrated to lookup table.

---

## 2. OutgoingPaymentOrder.json

### Fields Using `optionsCategory` ✅ (5/10)

| Section | Field Key | Options Category | Notes |
|---------|-----------|------------------|-------|
| applicant | gender | `gender` | - |
| applicant | residential_status | `residential_status` | - |
| payment | fx_currency | `currency` | - |
| beneficiary | country | `country` | - |
| beneficiary_bank | clearing_code_type | `clearing_code_type` | - |

### Fields with Embedded Options ❌ (5/10)

| Section | Field Key | Embedded Options | Migration Category |
|---------|-----------|------------------|-------------------|
| fx_rate_management | special_rate_status | PENDING, QUOTED, APPLIED | `fx_rate_status` |
| charges_options | charge_type | BEN, OUR, SHA | `charge_type` |
| bop | bop_code | 40100, B20Q, 10301, TUITION, ADVANCE, CONTRACT_WORKER, OTHER | `bop_code` |
| bop | payment_purpose | GIFT, SERVICES, TUITION, IMPORT, ADVANCE, CONTRACT_WORKER, OTHER | `payment_purpose` |
| document_validation | validation_status | PENDING, PASSED, FAILED, REQUIRES_CLARIFICATION | `validation_status` |

**Note**: All BOP and validation fields need migration.

---

## 3. PersonalLoan.json

### Fields Using `optionsCategory` ✅ (10/12)

| Section | Field Key | Options Category | Notes |
|---------|-----------|------------------|-------|
| loan_details | loan_term_in_months | `loan_term` | - |
| loan_details | loan_purpose | `loan_purpose` | - |
| employment | employment_type | `employment_type` | - |
| employment | employment_industry | `employment_industry` | - |
| bank | bank_name | `bank_name` | - |
| debt_obligations (repeater) | type | `debt_type` | Repeater section |
| assets (repeater) | type | `asset_type` | Repeater section |
| insurance (repeater) | type | `insurance_type` | Repeater section |

### Fields with Embedded Options ❌ (2/12)

| Section | Field Key | Embedded Options | Migration Category |
|---------|-----------|------------------|-------------------|
| decision | status_admin | UNDER_REVIEW, APPROVED, OFFERED, REJECTED | `loan_decision_status` |
| offer | user_decision | ACCEPT, REJECT | `offer_decision` |

**Note**: Both are workflow-related admin fields.

---

## 4. CASAACCOUNT.json

### Fields Using `optionsCategory` ✅ (15/15)

| Section | Field Key | Options Category | Notes |
|---------|-----------|------------------|-------|
| personal_details | title | `title` | - |
| personal_details | country_of_birth | `country` | - |
| personal_details | nationality | `nationality` | - |
| personal_details | residence_status | `residence_status` | - |
| personal_details | resident_country | `country` | - |
| personal_details | sex | `gender` | - |
| personal_details | frequency | `income_frequency` | - |
| employment | employment_status | `employment_status` | - |
| contact_details | mob_isd_no | `country_dial_code` | - |
| postal_address | post_addr_region | `region` | Conditional visibility |
| postal_address | post_addr_country | `country` | - |
| physical_address | perm_addr_region | `region` | Conditional visibility |
| physical_address | perm_addr_country | `country` | - |
| branch_preference | branch | `branch` | - |
| identification | unique_id_name | `id_type` | - |
| identification | ppt_iss_country | `country` | Conditional visibility |
| marketing_and_compliance | geog_area | `region` | - |
| indemnity | indemnity_reason | `indemnity_reason` | Conditional visibility |

**Status**: ✅ **All fields already use `optionsCategory`** - No migration needed!

---

## Migration Requirements

### New Lookup Categories Needed (11 total)

1. **funeral_employment_status**
   - EMPLOYED → "Employed"
   - SELF_EMPLOYED → "Self Employed"
   - UNEMPLOYED → "Unemployed"
   - RETIRED → "Retired"

2. **funeral_plan_option**
   - A_INDIVIDUAL → "Individual Plan"
   - B_FAMILY → "Family Plan"
   - C_GROUP → "Group Plan"

3. **payment_method**
   - DEBIT_ORDER → "Debit Order"
   - CASH → "Cash"
   - CARD → "Credit/Debit Card"

4. **correspondence_method**
   - EMAIL → "Email"
   - SMS → "SMS"
   - PHONE → "Phone"
   - POST → "Post"

5. **loan_decision_status**
   - UNDER_REVIEW → "Under Review"
   - APPROVED → "Approved"
   - OFFERED → "Offered"
   - REJECTED → "Rejected"

6. **offer_decision**
   - ACCEPT → "Accept"
   - REJECT → "Reject"

7. **fx_rate_status**
   - PENDING → "Pending FX Dealer Quote"
   - QUOTED → "Quote Provided"
   - APPLIED → "Rate Applied"

8. **charge_type**
   - BEN → "All local and overseas charges borne by Beneficiary (BEN)"
   - OUR → "All local and overseas charges borne by remitter (OUR)"
   - SHA → "All local charges borne by remitter and overseas charges by Beneficiary (SHA)"

9. **bop_code**
   - 40100 → "40100 - Gift Payment"
   - B20Q → "B20Q - Services Delivered"
   - 10301 → "10301 - Imports"
   - TUITION → "Tuition Fees"
   - ADVANCE → "Advance Payments"
   - CONTRACT_WORKER → "Contract Worker Payment"
   - OTHER → "Other"

10. **payment_purpose**
    - GIFT → "Gift Payment"
    - SERVICES → "Services Delivered"
    - TUITION → "Tuition Fees"
    - IMPORT → "Import Payment"
    - ADVANCE → "Advance Payment"
    - CONTRACT_WORKER → "Contract Worker Payment"
    - OTHER → "Other"

11. **validation_status**
    - PENDING → "Pending Validation"
    - PASSED → "All Checks Passed"
    - FAILED → "Validation Failed"
    - REQUIRES_CLARIFICATION → "Requires Clarification"

---

## Existing Lookup Categories to Standardize

### Current Issues in dropdown_values.json

**Problem**: Many existing categories use display values instead of codes.

#### Gender
- **Current**: `value: "Male"` ❌
- **Should be**: `value: "M"` ✅
- **Database**: stores "M" or "F"
- **Fix Required**: Yes

#### Marital Status
- **Current**: Needs review
- **Should be**: "S", "M", "D", "W" (Single, Married, Divorced, Widowed)
- **Database**: Check what codes are stored
- **Fix Required**: Likely yes

#### Employment Status
- **Current**: Needs review
- **Should use codes**: Not display text
- **Fix Required**: Likely yes

**Action**: All existing categories must be reviewed and standardized to use codes.

---

## Database Impact Analysis

### Tables Affected
- `dropdown_values` - Central lookup table
- `application_answers` - Will store codes
- `agent_application_answers` - Will store codes
- `identities` - Already stores codes (e.g., sex: "M")

### Data Migration Strategy

Since user requested to **delete existing data and start fresh**:

1. ✅ No need to migrate application answers
2. ✅ Can safely update dropdown_values structure
3. ✅ Update form definitions
4. ✅ Re-upload all forms
5. ✅ KYC data (identities table) already uses codes - no change needed

---

## Form Update Strategy

### Funeral Cover.json
- Remove 5 embedded `options` arrays
- Add `optionsCategory` for each
- Update field definitions

### OutgoingPaymentOrder.json
- Remove 5 embedded `options` arrays
- Add `optionsCategory` for each
- Update field definitions

### PersonalLoan.json
- Remove 2 embedded `options` arrays
- Add `optionsCategory` for each
- Update field definitions

### CASAACCOUNT.json
- ✅ No changes needed - already compliant!

---

## API Impact

### Endpoints Affected
- `GET /api/lookups/:category` - Will return new categories
- `GET /api/forms/{productKey}/prefill` - Already returns codes
- `PATCH /api/applications/:id/answers` - Should validate codes
- `PUT /api/agent-applications/:id` - Should validate codes

### Validation Required
- Dropdown values must be validated against lookup table on save
- Invalid codes should be rejected with clear error messages
- Frontend must use lookups API to get valid options

---

## Testing Checklist

### Backend Testing
- [ ] All 11 new categories exist in dropdown_values table
- [ ] All existing categories use codes (not display values)
- [ ] Lookups API returns correct { value, label } pairs
- [ ] Prefill API returns codes from KYC data
- [ ] Answer save validates codes against lookups

### Frontend Testing
- [ ] All dropdowns load options from /api/lookups/{category}
- [ ] Selected values are codes (verify in network tab)
- [ ] Prefilled values map to correct dropdown options
- [ ] Form submission saves codes (not labels)
- [ ] Retrieved applications display correct labels

### Integration Testing
- [ ] Complete KYC (stores sex: "M")
- [ ] Start application
- [ ] Verify prefill maps "M" to "Male" in dropdown
- [ ] Select different options
- [ ] Save application
- [ ] Verify database has codes
- [ ] Reload application
- [ ] Verify dropdowns show correct selected labels

---

## Risk Assessment

### High Risk
- ⚠️ **Prefill mapping mismatch**: If codes don't match between KYC and lookups
- ⚠️ **Data inconsistency**: If some old data has labels instead of codes
- ⚠️ **Frontend breaking**: If not updated to use lookups API

### Medium Risk
- ⚠️ **Validation failures**: If codes change and old forms reference old codes
- ⚠️ **Cache issues**: If lookups cache not properly invalidated

### Low Risk
- ⚠️ **Performance**: Lookups API is cached (10 min TTL)
- ⚠️ **Sorting**: Lookup entries have sort_order for consistent ordering

---

## Recommendations

1. **Immediate Actions**:
   - Update dropdown_values.json with all 11 new categories
   - Standardize all existing categories to use codes
   - Create import script
   - Test lookups API with new data

2. **Form Updates**:
   - Remove all embedded options arrays
   - Add optionsCategory references
   - Validate with schema
   - Re-upload forms

3. **Backend Changes**:
   - Add dropdown validation on save
   - Create lookup mapper utilities
   - Update form upload script to reject embedded options

4. **Frontend Documentation**:
   - Create comprehensive guide for dropdown usage
   - Include code examples for React
   - Document prefill integration
   - Provide testing checklist

5. **Deployment**:
   - Clear all test application data
   - Import updated lookups
   - Deploy backend changes
   - Upload updated forms
   - Coordinate with frontend team

---

## Success Metrics

✅ Zero embedded `options` arrays in form definitions
✅ All dropdown fields use `optionsCategory`
✅ Database stores codes consistently
✅ Prefill works end-to-end without manual mapping
✅ Frontend receives standardized { value, label } pairs
✅ Validation rejects invalid codes
✅ Integration tests pass

---

## Appendix: Complete Field List

### All Dropdown Fields by Form

**Funeral Cover.json** (12 total):
1. main_insured.title (optionsCategory) ✅
2. main_insured.gender (optionsCategory) ✅
3. main_insured.marital_status (optionsCategory) ✅
4. main_insured.employment_status (embedded) ❌
5. plan_details.plan_option (embedded) ❌
6. plan_details.individual_cover_amount (optionsCategory) ✅
7. payment_options.payment_option (embedded) ❌
8. payment_options.bank_name (optionsCategory) ✅
9. payment_options.account_type (optionsCategory) ✅
10. payment_options.preferred_debit_date (optionsCategory) ✅
11. declaration.preferred_correspondence (embedded) ❌

**OutgoingPaymentOrder.json** (10 total):
1. applicant.gender (optionsCategory) ✅
2. applicant.residential_status (optionsCategory) ✅
3. payment.fx_currency (optionsCategory) ✅
4. fx_rate_management.special_rate_status (embedded) ❌
5. beneficiary.country (optionsCategory) ✅
6. beneficiary_bank.clearing_code_type (optionsCategory) ✅
7. charges_options.charge_type (embedded) ❌
8. bop.bop_code (embedded) ❌
9. bop.payment_purpose (embedded) ❌
10. document_validation.validation_status (embedded) ❌

**PersonalLoan.json** (12 total):
1. loan_details.loan_term_in_months (optionsCategory) ✅
2. loan_details.loan_purpose (optionsCategory) ✅
3. employment.employment_type (optionsCategory) ✅
4. employment.employment_industry (optionsCategory) ✅
5. bank.bank_name (optionsCategory) ✅
6. debt_obligations.type (optionsCategory) ✅
7. assets.type (optionsCategory) ✅
8. insurance.type (optionsCategory) ✅
9. decision.status_admin (embedded) ❌
10. offer.user_decision (embedded) ❌

**CASAACCOUNT.json** (15 total):
1. personal_details.title (optionsCategory) ✅
2. personal_details.country_of_birth (optionsCategory) ✅
3. personal_details.nationality (optionsCategory) ✅
4. personal_details.residence_status (optionsCategory) ✅
5. personal_details.resident_country (optionsCategory) ✅
6. personal_details.sex (optionsCategory) ✅
7. personal_details.frequency (optionsCategory) ✅
8. employment.employment_status (optionsCategory) ✅
9. contact_details.mob_isd_no (optionsCategory) ✅
10. postal_address.post_addr_region (optionsCategory) ✅
11. postal_address.post_addr_country (optionsCategory) ✅
12. physical_address.perm_addr_region (optionsCategory) ✅
13. physical_address.perm_addr_country (optionsCategory) ✅
14. branch_preference.branch (optionsCategory) ✅
15. identification.unique_id_name (optionsCategory) ✅
16. identification.ppt_iss_country (optionsCategory) ✅
17. marketing_and_compliance.geog_area (optionsCategory) ✅
18. indemnity.indemnity_reason (optionsCategory) ✅

**Total**: 49 dropdown fields
**Compliant**: 38 (77.6%)
**Needs Migration**: 11 (22.4%)

---

## Admin Maintenance UI (Dropdown Values Maintenance)

`dropdown_values` and the new `dropdown_categories` table (category-level metadata,
including cascading `parent_category`) are now maintained via the admin console at
`/admin/dropdown-values`, backed by `backend/src/routes/admin.dropdowns.ts`. Writes take
effect immediately against `GET /lookups/:category` (see `services/lookupsCache.ts`) and
are audit-logged.

**As a result, `backend/src/dropdown_values.json` and the seed/sync scripts
(`scripts/importLookups.ts`, `scripts/syncFormDropdowns.ts`) are dev/local-only from here
on.** Do not run them against production or staging — they upsert directly against the
database and can silently clobber admin-made edits (including any code/label changes made
through the maintenance UI). Use the admin UI for all production reference-data changes.

