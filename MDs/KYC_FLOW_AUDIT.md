# KYC Flow Audit - User vs Agent

## Date: 2025-11-07

## Summary

This document audits what data is captured and stored by both Regular User KYC and Agent KYC flows, identifying gaps and alignment opportunities.

---

## Regular User KYC Flow

### Phase 1: AWS Biometric Verification (`backend/src/services/kyc.ts` - `runKyc()`)

**Triggered by:** User self-service KYC with selfie + ID photos

**What gets saved automatically (lines 531-607):**

#### 1. `identities` table
- **Source:** AWS Rekognition/Textract extraction
- **Fields populated:**
  - `first_name` - parsed from `result.parsed.firstNames` (first word)
  - `middle_name` - parsed from `result.parsed.firstNames` (remaining words)
  - `last_name` - from `result.parsed.surname`
  - `date_of_birth` - from `result.parsed.dob`
  - `sex` - from `result.parsed.gender`
  - `nationality` - from `result.parsed.country`
  - `id_type` - from `session.document_type`
  - `id_number` - from `result.parsed.idNumber`
  - `verification_source` = `'AWS'`
  - `verified_at` = current timestamp
  - `confidence_score` = from AWS result
  - `extracted_data_json` = full AWS extraction result
  - `kyc_session_id` = session ID

#### 2. `contact_details` table
- **Source:** User record (email and cell_phone from `users` table)
- **Fields populated:**
  - `mobile_country_code` - parsed from `cell_phone` (e.g., '+264')
  - `mobile_number` - parsed from `cell_phone`
  - `email` - from `users.email`
  - `allow_email` = `true`
  - `allow_sms` = `true`
  - `allow_phone` = `true`
  - `allow_direct_mail` = `false`

**Tables NOT populated:**
- ❌ `addresses` - not populated by AWS KYC
- ❌ `employment_details` - not populated by AWS KYC

### Phase 2: Profile Completion (`frontend/src/pages/KycPage.tsx`)

**After AWS KYC passes**, user is directed to complete their profile manually.

**Available profile sections with API endpoints:**

#### 1. Identity (`PUT /profile/identity`)
- User can update/add additional identity fields
- Fields editable: title, middle_name, marital_status, place_of_birth, country_of_birth, residence_status, passport fields
- **Note:** Core identity (firstName, lastName, DOB, sex, ID number) already populated by AWS

#### 2. Contact (`PUT /profile/contact`)
- User can update contact preferences
- Fields: mobile_country_code, mobile_number, email, allow_email, allow_sms, allow_phone, allow_direct_mail
- **Note:** Already populated by AWS KYC, user can modify

#### 3. Address (`PUT /profile/address`)
- User MUST manually enter residential address
- User can optionally add postal address
- Fields: address_type (RESIDENTIAL/POSTAL), unit_number, building_name, street_number, street_name, address_line_1, address_line_2, suburb, city, region, postal_code, country, is_primary
- **Gap:** NOT auto-populated from AWS

#### 4. Employment (`PUT /profile/employment`)
- User MUST manually enter employment details
- Fields: employment_status, occupation, employer_name, income_frequency, total_monthly_income, married_in_community_of_property, srcfunds_* (salary, business, investment, pension, other)
- **Gap:** NOT auto-populated from AWS

---

## Agent KYC Flow

### Single Phase: Manual Agent Entry (`backend/src/services/agentKycService.ts`)

**Triggered by:** Agent captures ID photos and manually enters client data

**What gets saved (lines 261-381 in `upsertIdentity()`):**

#### 1. `identities` table ✅ POPULATED
- **Source:** Agent manual entry
- **Fields populated:**
  - `first_name` - from agent input
  - `middle_name` - from agent input (optional)
  - `last_name` - from agent input
  - `date_of_birth` - from agent input
  - `sex` - from agent input
  - `nationality` - from agent input
  - `id_type` - derived from `documentType` (ID_CARD/DRIVER_LICENCE/PASSPORT)
  - `id_number` - from agent input
  - `verification_source` = `'AGENT'`
  - `verified_at` = current timestamp
  - `verified_by_agent_id` = agent's user ID
  - `extracted_data_json` = includes identity + embedded address fields
  - `kyc_session_id` = session ID

**Missing identity fields:**
- ❌ `title` - captured in `IdentityData` but not mapped to table column (stored in JSON only)
- ❌ `marital_status` - NOT captured
- ❌ `place_of_birth` - NOT captured
- ❌ `country_of_birth` - NOT captured
- ❌ `residence_status` - NOT captured
- ❌ `passport_issue_date` - NOT captured
- ❌ `passport_expiry_date` - NOT captured
- ❌ `passport_issue_place` - NOT captured
- ❌ `passport_issue_country` - NOT captured

#### 2. `contact_details` table ✅ POPULATED
- **Source:** Client's `users` table record (email and cell_phone)
- **Fields populated:**
  - `mobile_country_code` - parsed from `users.cell_phone`
  - `mobile_number` - parsed from `users.cell_phone`
  - `email` - from `users.email`
  - `allow_email` = `true`
  - `allow_sms` = `true`
  - `allow_phone` = `true`
  - `allow_direct_mail` = `false`

**Note:** Agent does NOT manually enter contact details - they come from existing user record

#### 3. `addresses` table ✅ POPULATED (lines 319-348)
- **Source:** Agent manual entry (embedded in `IdentityData`)
- **Creates TWO address records:**
  
  **RESIDENTIAL address:**
  - `address_type` = `'RESIDENTIAL'`
  - `address_line_1` - from `identityData.address`
  - `address_line_2` - from `identityData.addressLine2`
  - `suburb` - from `identityData.suburb`
  - `city` - from `identityData.city`
  - `region` - from `identityData.region`
  - `postal_code` - from `identityData.postalCode`
  - `country` - from `identityData.country` (default: 'Namibia')
  - `is_primary` = `true`
  
  **POSTAL address (copy of residential):**
  - Same fields as residential
  - `address_type` = `'POSTAL'`
  - `is_primary` = `false`

**Missing address fields:**
- ⚠️ `unit_number` - NOT captured by agent form
- ⚠️ `building_name` - NOT captured by agent form
- ⚠️ `street_number` - NOT captured by agent form
- ⚠️ `street_name` - NOT captured by agent form
- **Note:** Agent captures `address` (address_line_1) as free-text, but doesn't break it down into structured fields

#### 4. `employment_details` table ❌ NOT POPULATED
- **Gap:** Agent KYC does NOT capture employment information at all

---

## Gap Analysis Matrix

| Data Category | Field | Regular User KYC (AWS) | Regular User KYC (Manual) | Agent KYC | Gap |
|---------------|-------|------------------------|---------------------------|-----------|-----|
| **Identity - Core** | | | | | |
| | first_name | ✅ AWS extraction | ✅ Editable | ✅ Agent entry | ✅ Aligned |
| | middle_name | ✅ AWS extraction | ✅ Editable | ✅ Agent entry | ✅ Aligned |
| | last_name | ✅ AWS extraction | ✅ Editable | ✅ Agent entry | ✅ Aligned |
| | date_of_birth | ✅ AWS extraction | ✅ Editable | ✅ Agent entry | ✅ Aligned |
| | sex | ✅ AWS extraction | ✅ Editable | ✅ Agent entry | ✅ Aligned |
| | nationality | ✅ AWS extraction | ✅ Editable | ✅ Agent entry | ✅ Aligned |
| | id_type | ✅ AWS extraction | ✅ Editable | ✅ Derived from documentType | ✅ Aligned |
| | id_number | ✅ AWS extraction | ✅ Editable | ✅ Agent entry | ✅ Aligned |
| | verification_source | ✅ 'AWS' | - | ✅ 'AGENT' | ✅ Aligned |
| **Identity - Extended** | | | | | |
| | title | ❌ Not captured | ✅ Manual entry | ⚠️ Captured in JSON only | ⚠️ ADD to agent form + DB |
| | marital_status | ❌ Not captured | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | place_of_birth | ❌ Not captured | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | country_of_birth | ❌ Not captured | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | residence_status | ❌ Not captured | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | passport_* fields | ❌ Not captured | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form (conditional) |
| **Contact** | | | | | |
| | mobile_country_code | ✅ From user record | ✅ Editable | ✅ From user record | ✅ Aligned |
| | mobile_number | ✅ From user record | ✅ Editable | ✅ From user record | ✅ Aligned |
| | email | ✅ From user record | ✅ Editable | ✅ From user record | ✅ Aligned |
| | allow_* preferences | ✅ Default values | ✅ Editable | ✅ Default values | ✅ Aligned |
| **Address** | | | | | |
| | Full structure | ❌ Not captured | ✅ Manual entry | ⚠️ Partial (free-text) | ⚠️ ADD structured fields to agent form |
| | address_type | ❌ | ✅ RESIDENTIAL/POSTAL | ✅ Both created | ✅ Aligned |
| | unit_number | ❌ | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | building_name | ❌ | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | street_number | ❌ | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | street_name | ❌ | ✅ Manual entry | ❌ Not captured | ⚠️ ADD to agent form |
| | address_line_1 | ❌ | ✅ Manual entry | ✅ Free-text | ⚠️ Can improve |
| | address_line_2 | ❌ | ✅ Manual entry | ✅ Agent entry | ✅ Aligned |
| | suburb | ❌ | ✅ Manual entry | ✅ Agent entry | ✅ Aligned |
| | city | ❌ | ✅ Manual entry | ✅ Agent entry | ✅ Aligned |
| | region | ❌ | ✅ Manual entry | ✅ Agent entry | ✅ Aligned |
| | postal_code | ❌ | ✅ Manual entry | ✅ Agent entry | ✅ Aligned |
| | country | ❌ | ✅ Manual entry | ✅ Agent entry | ✅ Aligned |
| **Employment** | | | | | |
| | ALL fields | ❌ Not captured | ✅ Manual entry | ❌ Not captured | ❌ ADD entire section to agent form |

---

## Critical Findings

### ✅ Already Aligned
1. **Core identity fields** - Both flows populate: first_name, middle_name, last_name, date_of_birth, sex, nationality, id_type, id_number
2. **Contact details** - Both flows populate contact_details table from user record
3. **Basic address** - Agent KYC DOES save to addresses table (both RESIDENTIAL and POSTAL)

### ⚠️ Partial Gaps
1. **Extended identity fields** - Regular user CAN capture (via profile form), but agent CANNOT capture:
   - title (captured but not saved to DB column)
   - marital_status
   - place_of_birth
   - country_of_birth
   - residence_status
   - passport fields (if document type is PASSPORT)

2. **Structured address fields** - Agent captures address as free-text, missing:
   - unit_number
   - building_name
   - street_number
   - street_name

### ❌ Critical Gap
1. **Employment details** - Agent KYC does NOT capture employment information at all
   - Regular users MUST manually enter this after KYC
   - Agent-KYC'd clients have NO employment data
   - This blocks profile completion for agent clients

---

## Client Login & Profile View Implications

### Current State
When an agent-KYC'd client logs in and views their profile (`/kyc`):

✅ **They WILL see:**
- Identity section: pre-filled with core fields (name, DOB, sex, nationality, ID number)
- Contact section: pre-filled with mobile and email
- Address section: pre-filled with BOTH residential and postal addresses

❌ **They WILL NOT see:**
- Employment section: EMPTY - not captured by agent

⚠️ **They CANNOT see:**
- Extended identity fields: marital_status, place_of_birth, etc. - not captured by agent

### User Experience Issues
1. **Profile incompleteness:** Agent-KYC'd clients show lower profile completion % due to missing employment
2. **Application blocks:** Some products may require employment details, forcing client to manually add them
3. **Data inconsistency:** Regular KYC users are prompted to complete all 4 sections, but agent-KYC'd users start with only 3

---

## Recommendation: Fields to Add to Agent KYC Form

Based on this audit, the agent KYC wizard should be enhanced to capture:

### Priority 1: CRITICAL (blocks profile completion)
1. **Employment section (NEW):**
   - employment_status (dropdown: EMPLOYED/SELF_EMPLOYED/UNEMPLOYED/RETIRED/STUDENT)
   - occupation (text)
   - employer_name (text)
   - income_frequency (dropdown: MONTHLY/WEEKLY/ANNUALLY)
   - total_monthly_income (number)
   - married_in_community_of_property (checkbox)
   - Source of funds checkboxes: salary, business, investment, pension, other
   - Other description (text, conditional)
   - **Make this section OPTIONAL with "Skip" button** - not all clients have employment

### Priority 2: HIGH (improves data quality)
2. **Extended identity fields:**
   - title (dropdown: Mr/Mrs/Ms/Dr/Prof)
   - marital_status (dropdown: SINGLE/MARRIED/DIVORCED/WIDOWED/SEPARATED)
   - place_of_birth (text)
   - country_of_birth (dropdown)
   - residence_status (dropdown: CITIZEN/PERMANENT_RESIDENT/WORK_PERMIT/VISITOR)

3. **Passport fields (conditional - only if documentType === 'PASSPORT'):**
   - passport_issue_date (date)
   - passport_expiry_date (date)
   - passport_issue_place (text)
   - passport_issue_country (dropdown)

### Priority 3: MEDIUM (improves address structure)
4. **Structured address fields (replace or supplement free-text):**
   - unit_number (text)
   - building_name (text)
   - street_number (text)
   - street_name (text)
   - Keep address_line_1 as fallback for non-structured input

---

## Next Steps

1. ✅ **Phase 1 Complete:** Audit both KYC flows (this document)
2. **Phase 2:** Update agent KYC wizard UI to capture missing fields
3. **Phase 3:** Update `agentKycService.ts` to save to employment_details table
4. **Phase 4:** Test end-to-end: agent KYC → client login → profile view
5. **Phase 5:** Verify all 4 tables populated for agent-KYC'd clients
6. **Phase 6:** Update profile completeness checks to account for optional employment

---

## Database Verification Queries

To verify table population after agent KYC for a test client (replace `@userId`):

```sql
-- Identity
SELECT * FROM identities WHERE user_id = @userId;

-- Contact
SELECT * FROM contact_details WHERE user_id = @userId;

-- Addresses
SELECT * FROM addresses WHERE user_id = @userId ORDER BY is_primary DESC;

-- Employment (expect EMPTY currently)
SELECT * FROM employment_details WHERE user_id = @userId;

-- User KYC status
SELECT id, email, kyc_status, kyc_passed_at, kyc_valid_until FROM users WHERE id = @userId;
```

