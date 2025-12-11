# KYC Flows Documentation

## Overview

NedAccess implements two distinct KYC (Know Your Customer) verification flows, each designed for specific use cases and security requirements.

## Two KYC Flows

### 1. User Self-Service KYC

**Purpose:** Allows users to complete KYC verification independently using automated biometric verification.

**Document Requirements:**
- `SELFIE` - Live selfie photo of the user
- `ID_FRONT` - Front of identity document (ID card, passport, or driver's license)
- `ID_BACK` - Back of identity document
- `ID_HOLD` - Photo of user holding their ID document

**Verification Method:**
- AWS Textract for document OCR and data extraction
- AWS Rekognition for facial comparison
- Automated identity data extraction from documents
- Multi-point facial verification (selfie vs ID photo, selfie vs ID hold, ID photo vs ID hold)

**Identity Data:** Automatically extracted from documents using AWS services

**Status Flow:**
- `CREATED` → `PROCESSING` → `PASSED` | `FAILED` | `PENDING_REVIEW`

**Security Level:** HIGH - Multiple biometric checks ensure the person submitting is the document owner

---

### 2. Agent-Assisted KYC

**Purpose:** Allows authorized agents to perform KYC verification for clients during in-person interactions.

**Document Requirements:**
- `ID_FRONT` - Front of identity document
- `ID_BACK` - Back of identity document
- ❌ **NO SELFIE REQUIRED**
- ❌ **NO ID_HOLD REQUIRED**

**Verification Method:**
- Agent physically inspects the original document
- Agent manually enters identity data from the document
- Agent verifies the client's identity in person
- `AGENT_MANUAL` verification source

**Identity Data:** Manually entered by the agent after physical verification

**Status Flow:**
- Directly set to `PASSED` upon agent submission (no processing phase)

**Security Level:** VERY HIGH - Physical presence and trained agent verification

---

## Why Document Requirements Differ

### Selfie Not Required for Agent Flow

**Reason:** The agent performs **in-person physical verification**. The agent:
- Sees the client face-to-face
- Verifies the person matches their ID photo
- Confirms physical presence
- Has been trained in identity verification procedures

**Conclusion:** A selfie photo is redundant when the agent is physically present with the client.

### ID Hold Not Required for Agent Flow

**Reason:** The `ID_HOLD` document (photo of person holding their ID) serves to:
- Prove the person submitting the KYC owns the ID
- Prevent use of stolen/found identity documents
- Link the person to the document in real-time

**For Agent Flow:** The agent:
- Physically handles and inspects the original document
- Watches the client present their ID
- Verifies document security features (holograms, watermarks, etc.)
- Confirms the document is genuine and belongs to the person present

**Conclusion:** An ID hold photo is redundant when the agent physically inspects the original document.

---

## Identity Data Validation

Both flows now validate the **same minimum required fields** to ensure data completeness:

### Required Fields (Both Flows)

| Field | Description | Validation |
|-------|-------------|------------|
| `firstName` | First name | Required, non-empty |
| `lastName` | Last name / Surname | Required, non-empty |
| `dateOfBirth` | Date of birth | Required, valid date |
| `sex` | Gender (M/F/Other) | Required |
| `nationality` | Nationality | Required, validated against country dropdown |
| `idType` | ID document type | Required |
| `idNumber` | ID/Passport number | Required, non-empty |

### Conditional Fields (Both Flows)

When `documentType` = `'PASSPORT'`:
- `passportIssueDate` - Issue date (required)
- `passportExpiryDate` - Expiry date (required)
- `passportIssuePlace` - Issue place (required)
- `passportIssueCountry` - Issue country (required, validated against country dropdown)

---

## Country and Nationality Validation

Both KYC flows now validate country and nationality fields against the `dropdown_values` database table.

### Validated Fields

- `nationality` - Must be a valid country code from `dropdown_values` where `category='country'`
- `countryOfBirth` - If provided, must be valid country code
- `country` (address) - If provided, must be valid country code
- `passportIssueCountry` - If provided, must be valid country code

### Benefits

✅ **Data Consistency:** Ensures all country references use standardized codes  
✅ **Data Integrity:** Prevents typos and invalid country names  
✅ **Integration Ready:** Standardized codes work seamlessly with third-party systems  
✅ **Reporting Accuracy:** Enables reliable country-based analytics

---

## User Self-Service KYC Validation

### Extraction Validation

After AWS processes documents, the system validates that critical identity fields were successfully extracted.

**If critical fields are missing:**
- Status is set to `PENDING_REVIEW` instead of `PASSED`
- A review record is created with `INCOMPLETE_EXTRACTION` type
- Manual ops team review is required
- User is notified their KYC requires additional verification

**Critical Fields Checked:**
- First Name
- Last Name
- Date of Birth
- ID Number
- Sex/Gender

**Why This Matters:**
- AWS Textract may fail to extract all fields from poor quality images
- Ensures no user is marked as "verified" with incomplete data
- Maintains data quality standards
- Protects against system failures in automation

---

## Agent KYC Enhanced Validation

### Passport Document Type

When an agent selects `documentType='PASSPORT'`, the system now enforces that all passport-specific fields are provided:

```typescript
// Validation rule
if (documentType === 'PASSPORT') {
  required: [
    'passportIssueDate',
    'passportExpiryDate',
    'passportIssuePlace',
    'passportIssueCountry'
  ]
}
```

### Country Dropdown Validation

All country-related fields are validated against the database:

```typescript
// Example validation
nationality: z.string().min(1).refine(
  async (val) => await validateCountry(val),
  { message: 'invalid_country_code_for_nationality' }
)
```

**Error Messages:**
- `invalid_country_code_for_nationality`
- `invalid_country_code_for_country_of_birth`
- `invalid_country_code_for_passport_issue_country`
- `invalid_country_code_for_address_country`

---

## Security Comparison

| Aspect | User Self-Service | Agent-Assisted |
|--------|------------------|----------------|
| **Biometric Verification** | ✅ Yes (AWS Rekognition) | ❌ No (Agent visual) |
| **Physical Presence** | ❌ No (Remote) | ✅ Yes (In-person) |
| **Document Inspection** | Automated (Images) | Manual (Original docs) |
| **Identity Verification** | Facial matching algorithms | Trained agent assessment |
| **Fraud Risk** | Low (multi-factor biometric) | Very Low (physical + agent) |
| **Processing Time** | 30-60 seconds | Immediate |
| **Data Quality** | Automated extraction (may have gaps) | Manual entry (complete) |

---

## Frontend Integration

### Country/Nationality Dropdowns

Agents must use dropdown selectors for country fields, powered by the `/lookups/country` API endpoint.

**Example Frontend Usage:**

```typescript
// Fetch countries for dropdown
const countries = await fetch('/api/lookups/country')
  .then(res => res.json());

// Display in form
<Select
  label="Nationality"
  options={countries.map(c => ({ value: c.value, label: c.label }))}
  required
/>
```

### Validation Error Handling

```typescript
// Backend will return validation errors
{
  "error": "invalid_body",
  "details": {
    "identity": {
      "nationality": {
        "_errors": ["invalid_country_code_for_nationality"]
      }
    }
  }
}
```

---

## Migration Path

### For Existing Data

Existing identity records with free-text country values should be migrated:

1. **Audit existing data:**
   ```sql
   SELECT DISTINCT nationality FROM identities
   WHERE nationality NOT IN (
     SELECT value FROM dropdown_values WHERE category='country'
   );
   ```

2. **Map to valid codes:**
   - "Namibia" → "NA"
   - "South Africa" → "ZA"
   - etc.

3. **Update records:**
   ```sql
   UPDATE identities SET nationality='NA' WHERE nationality='Namibia';
   ```

### For Frontend Updates

1. ✅ Backend API updated with validation (COMPLETE)
2. ⏳ Update frontend agent KYC forms to use dropdown components
3. ⏳ Test with valid and invalid country codes
4. ⏳ Deploy to staging
5. ⏳ Full integration testing

---

## Backward Compatibility

### Breaking Changes

⚠️ **Agent KYC API will now reject invalid country codes**

**Before:**
```json
{
  "identity": {
    "nationality": "Namibian" // Free text accepted
  }
}
```

**After:**
```json
{
  "identity": {
    "nationality": "NA" // Must be valid dropdown value
  }
}
```

### Rollback Plan

If issues arise, validation can be temporarily disabled by removing the `.refine()` validators from the Zod schema in `backend/src/routes/agent-kyc.ts`.

---

## Testing Checklist

### Agent KYC Tests

- [ ] ✅ Submit KYC with valid country code (e.g., `nationality='NA'`)
- [ ] ✅ Submit KYC with invalid country code (should return 400 error)
- [ ] ✅ Submit KYC with passport type but missing passport fields (should return 400 error)
- [ ] ✅ Submit KYC with all required fields (should succeed)

### User Self-Service KYC Tests

- [ ] ✅ Upload documents with good quality → All fields extracted → Status = `PASSED`
- [ ] ✅ Upload documents with poor quality → Some fields missing → Status = `PENDING_REVIEW`
- [ ] ✅ Verify review record created when extraction incomplete
- [ ] ✅ Verify user not marked as KYC verified when status is `PENDING_REVIEW`

---

## Summary

### Design Decisions

1. **Different document requirements are intentional and enhance security**
   - User self-service: More documents for automated verification
   - Agent-assisted: Fewer documents because of in-person verification

2. **Same data validation ensures consistency**
   - Both flows validate required fields
   - Both flows use country dropdown validation
   - Both flows enforce passport field requirements

3. **User self-service includes extraction validation**
   - Protects against incomplete AWS extraction
   - Ensures data quality
   - Routes edge cases to manual review

### Key Takeaways

✅ **Security:** Both flows are secure, just using different methods (automated vs. manual)  
✅ **Data Quality:** Enhanced validation ensures complete, accurate identity data  
✅ **User Experience:** Appropriate requirements for each flow type  
✅ **Maintainability:** Centralized validation logic, reusable components

---

## Related Files

### Backend
- `backend/src/routes/agent-kyc.ts` - Agent KYC API endpoint with validation
- `backend/src/services/agentKycService.ts` - Agent KYC business logic
- `backend/src/routes/kyc.ts` - User self-service KYC API
- `backend/src/services/kyc.ts` - User self-service KYC processing and extraction validation
- `backend/src/services/dropdownValidation.ts` - Country dropdown validation helper
- `backend/src/routes/lookups.ts` - Dropdown values API endpoint

### Frontend
- `frontend/src/pages/AgentKycWizardPage.tsx` - Agent KYC form
- `frontend/src/lib/api.ts` - API client (contains `AgentApi.runKyc`)

### Database
- `dropdown_values` table - Country codes and other dropdown options
- `identities` table - Identity records
- `kyc_sessions` table - KYC verification sessions

