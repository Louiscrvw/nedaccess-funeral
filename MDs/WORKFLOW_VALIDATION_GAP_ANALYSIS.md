# Workflow & Validation Gap Analysis

## Executive Summary

**Date:** 2025-01-15  
**Status:** Analysis Complete  
**Issue:** Applications can be submitted with incomplete data  
**Root Cause:** Validation gaps in form definitions and missing business rule enforcement

---

## System Overview

### How the Workflow Validation Works

The system uses a declarative form definition approach where each product JSON file defines:
1. **Workflow states** with role-based transitions
2. **Form sections** with fields and validation rules  
3. **Required documents** with conditional requirements

**Validation Flow on Submission:**
```
User clicks Submit
  ↓
1. Collect all answers, sections, documents
  ↓
2. Evaluate Requirements (evaluateRequirements function)
   - Check section visibility (visibleWhen)
   - Check field visibility (visibleWhen)
   - Check if field is required (required: true or requiredWhen)
   - Validate repeater sections have items
   - Validate documents exist and meet criteria
  ↓
3. If validation passes → SUBMITTED
   If validation fails → 422 error with failures list
```

**Key Finding:** The validation **only checks what's explicitly marked as required**. Fields without `required: true` or `requiredWhen` conditions are **not validated**.

---

## Form-by-Form Audit

### 1. Personal Loan (`PersonalLoan.json`)

#### Workflow Analysis
```json
"workflow": {
  "initial": "APPLICATION",
  "states": [
    {
      "key": "APPLICATION",
      "transitions": [{ "to": "SUBMITTED", "action": "submit" }]
    }
  ]
}
```

**Issue:** No `when` condition on submit transition. Any user can submit as long as required fields are filled.

#### Fields Missing Required Flags

| Section | Field | Currently | Should Be | Reason |
|---------|-------|-----------|-----------|--------|
| loan_details | nedbank_reference_number | `required: false` | Conditional | Should be required if user has prior application |
| employment | All fields | `required: true` ✅ | Keep | Correctly required |
| income | permanent_allowances | `required: false` | Optional | Acceptable - enter 0 if none |
| income | pension_or_retirement_annuities | `required: false` | Optional | Acceptable |
| income | thirteenth_cheque_bonus | `required: false` | Optional | Acceptable |
| income | disability_grant | `required: false` | Optional | Acceptable |
| income | overtime_and_non_recurring_income | `required: false` | Optional | Acceptable |
| income | commission_six_months_average | `required: false` | Optional | Acceptable |
| income | maintenance | `required: false` | Optional | Acceptable |
| income | deductions | `required: false` | Optional | Acceptable - should enter 0 |
| income | rental_income | `required: false` | Optional | Acceptable |
| income | other_income | `required: false` | Optional | Acceptable |
| household_expenses | All expense fields | `required: false` | **Should be required** | **GAP**: Can't assess affordability without expenses |
| bank | existing_nedbank_loan_account_number | `required: false` | **requiredWhen** | **GAP**: Missing `requiredWhen existing_nedbank_loan = true` |
| bank | existing_nedbank_current_account_number | `required: false` | Optional | Acceptable |
| bank | balance | `required: false` | Optional | Acceptable |
| decision | status_admin | No required flag | Required for ops | Agent/ops only field |
| decision | interest_rate | No required flag | Required for ops | Agent/ops only field |
| decision | installment | No required flag | Required for ops | Agent/ops only field |
| offer | offer_summary | Conditional visibility | Optional | Shown only in OFFERED state |
| offer | user_decision | `requiredWhen` ✅ | Keep | Correctly conditional |

#### Documents Analysis

| Document | Required | Issue |
|----------|----------|-------|
| proof_of_address | `true` ✅ | Good |
| payslip | `true`, `requiredWhen` ✅ | Good - conditional on employment type |
| bank_statement | `true` ✅ | Good |
| additional_docs | `false` | Acceptable - truly optional |

#### Critical Gaps

1. **Household Expenses Not Required**
   - Impact: Cannot calculate debt-to-income ratio or affordability
   - Risk: HIGH
   - Recommendation: Make at least `accommodation_rent`, `food_groceries`, `transport` required

2. **Conditional Fields Not Enforced**
   - `existing_nedbank_loan_account_number` visible but not required when `existing_nedbank_loan = true`
   - Risk: MEDIUM
   - Recommendation: Add `requiredWhen` condition

3. **No Age Validation**
   - Missing: Age check (must be 18+)
   - Risk: HIGH
   - Recommendation: Add business rule validation

4. **No Income Threshold**
   - Missing: Minimum income requirement
   - Risk: HIGH
   - Recommendation: Add business rule validation (e.g., gross_monthly_salary ≥ N$5,000)

5. **No Debt-to-Income Ratio Check**
   - Missing: DTI calculation and threshold
   - Risk: HIGH
   - Recommendation: Add business rule validation (DTI ≤ 40%)

---

### 2. Funeral Cover (`Funeral Cover.json`)

#### Workflow Analysis
```json
"workflow": {
  "initial": "APPLICATION",
  "states": [
    {
      "key": "APPLICATION",
      "transitions": [{ "to": "SUBMITTED", "action": "submit" }]
    }
  ]
}
```

**Issue:** No `when` condition on submit transition.

#### Fields Analysis

**Plan Selection Section:**
- Individual/Family/Parents/Extended plans: All `required: false`
- **GAP**: User can submit without selecting any plan
- **Risk:** CRITICAL
- **Recommendation:** Add validation that at least one plan is selected

**Conditional Coverage Amounts:**
- `individual_cover`: Has `visibleWhen` and `requiredWhen` ✅
- `family_cover`: Has `visibleWhen` and `requiredWhen` ✅
- `extended_cover`: Has `visibleWhen` and `requiredWhen` ✅
- **Status:** Good - properly conditional

**Beneficiaries Sections:**
- Main beneficiaries: Repeater section, not marked as required
- **GAP**: Can submit without any beneficiaries
- **Risk:** CRITICAL
- **Recommendation:** Mark repeater as required, enforce minimum 1 beneficiary

**Premium Calculation:**
- All premium fields are `userside: false` (agent/ops only)
- **Status:** Acceptable

#### Documents Analysis

| Document | Required | Issue |
|----------|----------|-------|
| None defined | N/A | **GAP**: No document requirements for funeral cover |

**Risk:** LOW - Funeral cover may not require documents at application stage

#### Critical Gaps

1. **No Plan Selection Validation**
   - Users can submit without selecting any plan option
   - Risk: CRITICAL
   - Recommendation: Add validation that `plan_selection.individual_plan OR family_plan OR parents_plan OR extended_plan = true`

2. **No Beneficiary Requirement**
   - Can submit without any beneficiaries
   - Risk: CRITICAL
   - Recommendation: Require at least 1 beneficiary for funeral cover

3. **No Age Validation for Extended Family**
   - Extended family members have no age validation
   - Risk: MEDIUM
   - Recommendation: Add age range validation

---

### 3. Outgoing Payment Order (`OutgoingPaymentOrder.json`)

#### Workflow Analysis
```json
"workflow": {
  "initial": "APPLICATION",
  "states": [
    {
      "key": "APPLICATION",
      "transitions": [{ "to": "SUBMITTED", "action": "submit" }]
    },
    {
      "key": "SUBMITTED",
      "transitions": [
        { "to": "VALIDATION_COMPLETE", "action": "complete_validation" },
        { "to": "REQUIRES_CLARIFICATION", "action": "request_clarification" }
      ]
    }
  ]
}
```

**Status:** Good workflow with document validation state

#### Fields Analysis

**Most fields are properly marked as required.** ✅

**Conditional Fields:**
- `fec_number`: `requiredWhen fec_already_booked = true` ✅
- `intermediary_bank_name`: `visibleWhen` but not `requiredWhen` **GAP**
- `intermediary_swift_address`: `visibleWhen` but not `requiredWhen` **GAP**
- `import_permit_number`: `requiredWhen import_permit_required = true` ✅
- `permit_date`: `visibleWhen` but not `requiredWhen` **GAP**
- `permit_expiring_date`: `visibleWhen` but not `requiredWhen` **GAP**

#### Documents Analysis

**Strong document validation with conditional requirements:** ✅

| Document | Required | Condition | Status |
|----------|----------|-----------|--------|
| invoice | `true` | Always | ✅ Good |
| gift_affidavit | Conditional | `bop_code = 40100 OR payment_purpose = GIFT` | ✅ Good |
| service_agreement | Conditional | `bop_code = B20Q OR payment_purpose = SERVICES` | ✅ Good |
| proof_of_service | Conditional | `bop_code = B20Q OR payment_purpose = SERVICES` | ✅ Good |
| admission_letter | Conditional | `bop_code = TUITION` | ✅ Good |
| student_id | Conditional | `bop_code = TUITION` | ✅ Good |
| work_contract | Conditional | `is_contract_worker_payment = true` | ✅ Good |
| work_visa | Conditional | `is_contract_worker_payment = true` | ✅ Good |
| sad500 | Conditional | `bop_code = 10301 OR payment_purpose = IMPORT` | ✅ Good |
| customs_invoice | Conditional | `bop_code = 10301` | ✅ Good |
| purchase_order | Conditional | `bop_code = ADVANCE` | ✅ Good |
| supplier_agreement | Conditional | `bop_code = ADVANCE` | ✅ Good |

**Advanced Textract Validation Configured:** ✅

#### Critical Gaps

1. **Intermediary Bank Fields**
   - Visible when `has_intermediary_bank = true` but not required
   - Risk: MEDIUM
   - Recommendation: Add `requiredWhen` conditions

2. **Import Permit Dates**
   - Visible when permit required but not enforced as required
   - Risk: MEDIUM
   - Recommendation: Add `requiredWhen` for `permit_date` and `permit_expiring_date`

3. **Bank Internal Fields**
   - Many bank internal fields are `required: true` but `userside: false`
   - Issue: Will fail validation if user tries to submit before bank fills them
   - Risk: HIGH
   - Recommendation: Change bank internal fields to `required: false` or only validate when in appropriate workflow state

---

### 4. CASA Account (`CASAACCOUNT.json`)

#### Workflow Analysis
```json
"workflow": {
  "initial": "APPLICATION",
  "states": [
    {
      "key": "APPLICATION",
      "transitions": [{ "to": "SUBMITTED", "action": "submit" }]
    },
    {
      "key": "SUBMITTED",
      "editableBy": ["admin", "ops", "agent"],
      "transitions": [{ "to": "ONBOARDED", "action": "verify_and_onboard" }]
    }
  ]
}
```

**Status:** Simple workflow, appropriate for account opening

#### Fields Analysis

**Generally well-structured with most critical fields marked as required.** ✅

**Conditional Fields:**
- `post_addr_region`: `visibleWhen post_addr_type = NAMIBIAN_ADDRESS`, **required: true** ✅
- `post_addr_region_text`: `visibleWhen post_addr_type = FOREIGN_ADDRESS`, **required: true** ✅
- `perm_addr_region`: `visibleWhen perm_addr_type = NAMIBIAN_ADDRESS`, **required: true** ✅
- `perm_addr_region_text`: `visibleWhen perm_addr_type = FOREIGN_ADDRESS`, **required: true** ✅
- Passport fields: `visibleWhen unique_id_name = PASSPORT`, **required: false** **GAP**
- National ID fields: `visibleWhen unique_id_name = NATIONAL_ID`, **required: false** **GAP**

#### Documents Analysis

**No documents section defined.** 

**Issue:** CASA account has no document requirements
**Risk:** LOW-MEDIUM (KYC documents may be required separately)

#### Critical Gaps

1. **Passport/ID Conditional Fields Not Required**
   - Passport fields visible but not required when ID type is passport
   - Risk: MEDIUM
   - Recommendation: Add `requiredWhen unique_id_name = PASSPORT` for:
     - `ppt_iss_date`
     - `ppt_exp_date`
     - `ppt_iss_place`
     - `ppt_iss_country`

2. **No Document Requirements**
   - No proof of identity, address, or income documents
   - Risk: MEDIUM
   - Recommendation: Add document requirements:
     - ID/Passport copy (required)
     - Proof of address (required)
     - Proof of income (conditional based on account type)

3. **No Age Validation**
   - Missing: Age check from date_of_birth
   - Risk: HIGH
   - Recommendation: Add business rule validation (age ≥ 18)

4. **Indemnity Reason Conditional Missing**
   - `indemnity_reason` visible when `indemnity = true` but already `required: true`
   - Issue: Will fail validation if user doesn't agree to indemnity
   - Risk: LOW
   - Recommendation: Change to `requiredWhen indemnity = true`

---

## System-Wide Gaps

### 1. No KYC Requirement Check in Workflow

**Current Code:** `applications.submit.ts` line 13
```typescript
router.post('/:id/submit', 
  requireAuth, 
  requireAgentOrOwner(), 
  skipKycForAgents(),  // ← Skips KYC for agents
  requireProfileComplete, 
  async (req, res) => {
```

**Issue:** 
- `skipKycForAgents()` **skips** KYC validation for agents
- For regular users, there's **no explicit KYC check**
- Relies on separate middleware (`requireProfileComplete`) which may not check KYC status

**Risk:** CRITICAL

**Recommendation:**
- Rename `skipKycForAgents()` to `requireKycOrSkipForAgents()`
- Implement proper KYC check for regular users
- Add workflow `when` condition: `{ "field": "kyc.status", "equals": "PASSED" }`

### 2. No Business Rule Validation Layer

**Current State:**
- Only form-level validations (required fields, MIME types, file sizes)
- No business logic validations

**Missing Validations:**
1. **Age verification** - Must be 18+ to apply
2. **Income thresholds** - Minimum income requirements per product
3. **Debt-to-Income ratio** - DTI calculation and limits
4. **Logical consistency** - net_salary ≤ gross_salary, etc.
5. **Repeater minimums** - At least 1 item in critical repeaters (beneficiaries, debt obligations)
6. **Date validations** - Birth date not in future, employment dates logical, etc.

**Risk:** HIGH

**Recommendation:** Create `backend/src/services/businessRules.ts`

### 3. Profile Completeness Not Defined

**Current Middleware:** `requireProfileComplete`

**Unknown:**
- What fields constitute a "complete" profile?
- Does it check KYC status?
- Does it verify minimum data quality?

**Risk:** MEDIUM

**Recommendation:** Audit `middleware/profilePolicy.ts` to understand completeness definition

### 4. Workflow Transitions Have No Pre-Conditions

**Current Pattern:**
```json
{
  "key": "APPLICATION",
  "transitions": [
    { "to": "SUBMITTED", "action": "submit" }
  ]
}
```

**Issue:** No `when` condition to enforce readiness

**Recommendation:**
```json
{
  "key": "APPLICATION",
  "transitions": [{
    "to": "SUBMITTED",
    "action": "submit",
    "when": {
      "all": [
        { "field": "kyc.status", "equals": "PASSED" },
        { "field": "profile.complete", "equals": true },
        { "field": "terms.accepted", "equals": true }
      ]
    }
  }]
}
```

### 5. No Minimum Completeness Score

**Issue:** Even with required fields, applications can be minimally filled

**Missing:**
- Overall completeness percentage
- Section-level completion tracking
- Warning when submitting partially complete applications

**Risk:** MEDIUM

**Recommendation:**
- Add completeness calculation endpoint
- Warn users if completeness < 80%
- Consider blocking submission if critical sections < 50% complete

---

## Recommended Fixes

### Priority 1: CRITICAL (Immediate Action Required)

#### 1.1 Add Business Rule Validation Layer

**File:** `backend/src/services/businessRules.ts` (new)

```typescript
import { CollectedData, ValidationFailure } from './validation';
import { env } from '../config/env';

export function validateBusinessRules(
  productKey: string,
  data: CollectedData
): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Age validation (applies to all products)
  if (data.scalars['personal.date_of_birth']) {
    const dob = new Date(String(data.scalars['personal.date_of_birth']));
    const age = (Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000);
    if (age < 18) {
      failures.push({
        path: 'personal.date_of_birth',
        message: 'applicant_must_be_18_or_older'
      });
    }
  }

  // Product-specific rules
  if (productKey === 'personal_loan') {
    failures.push(...validatePersonalLoanRules(data));
  } else if (productKey === 'funeral_cover') {
    failures.push(...validateFuneralCoverRules(data));
  } else if (productKey === 'casa_account') {
    failures.push(...validateCasaAccountRules(data));
  }

  return failures;
}

function validatePersonalLoanRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Minimum income check
  const grossIncome = Number(data.scalars['income.gross_monthly_salary'] || 0);
  if (grossIncome < 5000) {
    failures.push({
      path: 'income.gross_monthly_salary',
      message: 'minimum_monthly_income_5000_required'
    });
  }

  // Debt-to-income ratio
  const totalDebt = calculateTotalMonthlyDebt(data);
  const dti = totalDebt / grossIncome;
  if (dti > 0.4) {
    failures.push({
      path: 'debt_obligations',
      message: 'debt_to_income_ratio_exceeds_40_percent'
    });
  }

  // Net vs Gross salary check
  const netSalary = Number(data.scalars['income.net_salary'] || 0);
  if (netSalary > grossIncome) {
    failures.push({
      path: 'income.net_salary',
      message: 'net_salary_cannot_exceed_gross_salary'
    });
  }

  return failures;
}

function calculateTotalMonthlyDebt(data: CollectedData): number {
  const debtObligations = data.sections['debt_obligations'] || [];
  if (!Array.isArray(debtObligations)) return 0;

  return debtObligations.reduce((sum, debt) => {
    return sum + Number(debt.installment || 0);
  }, 0);
}

function validateFuneralCoverRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // At least one plan must be selected
  const hasIndividual = data.scalars['plan_selection.individual_plan'] === true;
  const hasFamily = data.scalars['plan_selection.family_plan'] === true;
  const hasParents = data.scalars['plan_selection.parents_plan'] === true;
  const hasExtended = data.scalars['plan_selection.extended_plan'] === true;

  if (!hasIndividual && !hasFamily && !hasParents && !hasExtended) {
    failures.push({
      path: 'plan_selection',
      message: 'at_least_one_plan_must_be_selected'
    });
  }

  // At least one beneficiary required
  const beneficiaries = data.sections['beneficiaries'] || [];
  if (!Array.isArray(beneficiaries) || beneficiaries.length === 0) {
    failures.push({
      path: 'beneficiaries',
      message: 'at_least_one_beneficiary_required'
    });
  }

  return failures;
}

function validateCasaAccountRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Passport fields required when ID type is passport
  const idType = data.scalars['identification.unique_id_name'];
  if (idType === 'PASSPORT') {
    if (!data.scalars['identification.ppt_iss_date']) {
      failures.push({
        path: 'identification.ppt_iss_date',
        message: 'passport_issue_date_required'
      });
    }
    if (!data.scalars['identification.ppt_exp_date']) {
      failures.push({
        path: 'identification.ppt_exp_date',
        message: 'passport_expiry_date_required'
      });
    }
  }

  return failures;
}
```

**Integration in submission flow:**

```typescript
// In applications.submit.ts, line 34-35
const formFailures = evaluateRequirements(form, data, req.user?.roles);
const businessFailures = validateBusinessRules(productKey, data);
const allFailures = [...formFailures, ...businessFailures];

if (allFailures.length) {
  return res.status(422).json({ 
    error: 'validation_failed', 
    failures: allFailures 
  });
}
```

#### 1.2 Fix Funeral Cover Plan Selection

**File:** `backend/src/Funeral Cover.json`

Add validation that at least one plan is selected (handled by business rules above, OR add to form definition):

Option A: Form-level (preferred for UX - immediate feedback)
```json
{
  "key": "plan_selection",
  "validation": {
    "custom": "at_least_one_plan_selected"
  }
}
```

Option B: Business rules (fallback validation)
- Already implemented in business rules above ✅

#### 1.3 Add KYC Check Middleware

**File:** `backend/src/middleware/agent.ts`

```typescript
export function requireKycOrSkipForAgents() {
  return async (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const user = req.user;
    if (!user) return res.status(401).json({ error: 'unauthorized' });

    const roles = user.roles || [];
    const isAgent = roles.includes('agent') || roles.includes('admin') || roles.includes('ops');

    // Agents skip KYC requirement
    if (isAgent) {
      return next();
    }

    // Regular users must have completed KYC
    // Check latest KYC session status
    const kycSession = await AppDataSource.query(
      `SELECT TOP 1 status FROM kyc_sessions 
       WHERE user_id=@0 
       ORDER BY created_at DESC`,
      [user.id]
    );

    if (!kycSession.length || kycSession[0].status !== 'PASSED') {
      return res.status(403).json({ 
        error: 'kyc_required',
        message: 'You must complete KYC verification before submitting applications'
      });
    }

    next();
  };
}
```

**Update submission route:**
```typescript
router.post('/:id/submit', 
  requireAuth, 
  requireAgentOrOwner(), 
  requireKycOrSkipForAgents(),  // ← Updated
  requireProfileComplete, 
  async (req, res) => {
```

### Priority 2: HIGH (Required Before Production)

#### 2.1 Update Personal Loan Form

**File:** `backend/src/PersonalLoan.json`

1. Add `requiredWhen` for conditional fields:
```json
{
  "key": "existing_nedbank_loan_account_number",
  "label": "Existing Nedbank Loan Acc No.",
  "required": false,
  "requiredWhen": { "field": "bank.existing_nedbank_loan", "equals": true },
  "visibleWhen": { "field": "bank.existing_nedbank_loan", "equals": true }
}
```

2. Make critical household expenses required:
```json
{ "key": "accommodation_rent", "required": true },
{ "key": "food_groceries", "required": true },
{ "key": "transport", "required": true }
```

#### 2.2 Update OutgoingPaymentOrder Form

**File:** `backend/src/OutgoingPaymentOrder.json`

Add `requiredWhen` for intermediary bank fields:
```json
{
  "key": "intermediary_bank_name",
  "required": false,
  "requiredWhen": { "field": "beneficiary_bank.has_intermediary_bank", "equals": true },
  "visibleWhen": { "field": "beneficiary_bank.has_intermediary_bank", "equals": true }
},
{
  "key": "intermediary_swift_address",
  "required": false,
  "requiredWhen": { "field": "beneficiary_bank.has_intermediary_bank", "equals": true },
  "visibleWhen": { "field": "beneficiary_bank.has_intermediary_bank", "equals": true }
}
```

#### 2.3 Update CASA Account Form

**File:** `backend/src/CASAACCOUNT.json`

Add passport field conditional requirements (OR use business rules):
```json
{
  "key": "ppt_iss_date",
  "required": false,
  "requiredWhen": { "field": "identification.unique_id_name", "equals": "PASSPORT" },
  "visibleWhen": { "field": "identification.unique_id_name", "equals": "PASSPORT" }
}
```

Repeat for all passport fields.

### Priority 3: MEDIUM (Enhance User Experience)

#### 3.1 Create Validation Report Endpoint

**File:** `backend/src/routes/admin.ts` (or new `backend/src/routes/applications.validation.ts`)

```typescript
router.get('/admin/applications/:id/validation-report', 
  requireAuth, 
  requireRole(['admin', 'ops']), 
  async (req, res) => {
    const applicationId = Number(req.params.id);
    
    // Get application data
    const { lookupApplication } = await import('../utils/applicationLookup');
    const result = await lookupApplication(applicationId, 'id, product_id, status');
    if (!result) return res.status(404).json({ error: 'application_not_found' });

    // Get form definition
    const form = await fetchFormByProductId(result.app.product_id);
    
    // Collect data
    const data = await collectCurrentAnswers(applicationId, result.isAgentApplication);
    
    // Run validations
    const formFailures = evaluateRequirements(form, data, ['user']);
    const businessFailures = validateBusinessRules(form.productKey, data);
    
    // Calculate completeness
    const completeness = calculateCompleteness(form, data);
    
    return res.json({
      applicationId,
      status: result.app.status,
      completeness,
      canSubmit: formFailures.length === 0 && businessFailures.length === 0,
      blockers: [...formFailures, ...businessFailures]
    });
  }
);
```

#### 3.2 Add Workflow Pre-Conditions

Update all form JSONs to include submit conditions:

```json
{
  "key": "APPLICATION",
  "editableBy": ["user", "agent"],
  "transitions": [{
    "to": "SUBMITTED",
    "action": "submit",
    "when": {
      "all": [
        { "field": "kyc.status", "equals": "PASSED" },
        { "field": "profile.complete", "equals": true }
      ]
    }
  }]
}
```

**Note:** Requires extending workflow engine to support compound `when` conditions (currently only supports simple field checks).

### Priority 4: LOW (Nice to Have)

#### 4.1 Enhanced Validation Error Messages

Update error messages to be more user-friendly and actionable.

#### 4.2 Real-time Completeness Indicator

Add frontend component showing application completeness percentage.

#### 4.3 Smart Defaults

Pre-fill fields based on KYC data or previous applications.

---

## Testing Plan

### Test Scenario 1: Minimal Personal Loan Submission

**Steps:**
1. Create personal loan application
2. Fill only required fields:
   - Loan amount
   - Loan term
   - Employment details
   - Net salary (set to 1000)
3. Skip household expenses
4. Upload required documents
5. Attempt submit

**Expected (Current System):** ✅ Submission succeeds
**Expected (After Fix):** ❌ Submission blocked - household expenses required, income too low

### Test Scenario 2: Funeral Cover Without Plan

**Steps:**
1. Create funeral cover application
2. Fill personal details
3. Do not select any plan
4. Attempt submit

**Expected (Current System):** ✅ Submission may succeed
**Expected (After Fix):** ❌ Submission blocked - no plan selected

### Test Scenario 3: OPO Without Intermediary Bank Details

**Steps:**
1. Create OPO application
2. Check "has intermediary bank" = true
3. Do not fill intermediary bank name
4. Attempt submit

**Expected (Current System):** ✅ Submission succeeds
**Expected (After Fix):** ❌ Submission blocked - intermediary bank details required

### Test Scenario 4: Regular User Without KYC

**Steps:**
1. Register as regular user (not agent)
2. Do not complete KYC
3. Create application
4. Fill all required fields
5. Attempt submit

**Expected (Current System):** Depends on `requireProfileComplete` implementation
**Expected (After Fix):** ❌ Submission blocked - KYC not completed

---

## Implementation Timeline

| Priority | Task | Estimated Effort | Dependencies |
|----------|------|------------------|--------------|
| P1 | Business Rules Layer | 4 hours | None |
| P1 | KYC Middleware | 2 hours | None |
| P1 | Funeral Cover Fix | 1 hour | Business Rules |
| P2 | Update Personal Loan Form | 2 hours | None |
| P2 | Update OPO Form | 1 hour | None |
| P2 | Update CASA Form | 1 hour | None |
| P3 | Validation Report Endpoint | 4 hours | Business Rules |
| P3 | Workflow Pre-Conditions | 8 hours | Workflow engine enhancement |
| P4 | Enhanced Error Messages | 2 hours | All above |
| P4 | Completeness Indicator (Frontend) | 4 hours | Validation Report Endpoint |

**Total Estimated Effort:** ~30 hours

**Recommended Sprint Plan:**
- **Sprint 1 (1 week):** P1 items - Critical fixes
- **Sprint 2 (1 week):** P2 items - Form updates
- **Sprint 3 (2 weeks):** P3 items - Enhanced validation
- **Sprint 4 (1 week):** P4 items - UX improvements

---

## Conclusion

The workflow validation system is **architecturally sound** but has **configuration gaps** in the form definitions and **missing business logic validation**.

**Key Findings:**
1. ✅ Validation framework works correctly
2. ❌ Form definitions missing critical `required` and `requiredWhen` flags
3. ❌ No business rule validation layer (age, income, DTI)
4. ❌ KYC requirement not enforced for regular users
5. ❌ Workflow transitions have no pre-conditions

**Impact:** Applications can be submitted with incomplete or invalid data, requiring manual review and potentially causing downstream processing issues.

**Recommendation:** Implement Priority 1 and Priority 2 fixes immediately before allowing production submissions. Priority 3 and 4 enhancements will improve user experience but are not blocking.

---

**Document Status:** Complete  
**Next Steps:** Review with stakeholders and prioritize implementation

