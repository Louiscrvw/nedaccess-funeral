# Chat Summary: Personal Loan Form Issues & Fixes
**Date:** December 17, 2025

## Session Overview
This session focused on fixing multiple critical issues with the Personal Loan application form in the NedAccess system, including profile validation, employment prefill, repeater section data saving, and conditional field visibility.

---

## Issues Reported

### 1. Profile Validation Error
**Error Message:**
```json
{
  "error": "profile_incomplete",
  "missing": ["cellphone_number", "contact.mobile_number"],
  "completionPercentage": 75,
  "message": "Please complete your profile before submitting applications",
  "redirectTo": "/complete-profile",
  "requiredSteps": ["contact_details"]
}
```

**Problem:** Users were blocked from submitting applications despite no visible fields to complete the missing requirements.

### 2. Employment Prefill Not Working
**Problem:** Employment fields (employment type, employer name, occupation, income) were not auto-filling from user's saved profile data when creating a new application.

### 3. Section Data Saved as Empty Arrays
**Database Evidence:**
```sql
id  application_id  section_key        section_data  created_at                   updated_at
7   28              debt_obligations   []            2025-12-17 06:15:46.950      2025-12-17 06:17:03.130
8   28              assets             []            2025-12-17 06:16:10.710      2025-12-17 06:16:48.447
```

**Problem:** User entered data in repeater sections (debt obligations, assets) but data was saved as empty arrays in the database.

### 4. Asset Type Conditional Fields Not Working
**Problem:** When selecting different asset types in the assets repeater section, the conditional fields were not appearing/disappearing as designed. For example:
- Selecting "VEHICLE" should show: make, model, year, market value, outstanding balance, monthly repayments
- Selecting "CREDIT_CARD" should show: supplier, outstanding balance, monthly repayments, total value of credit
- But ALL fields were either showing or none were showing

---

## Root Cause Analysis

### 1. Profile Validation Issue
**Location:** `backend/src/middleware/profilePolicy.ts`

**Root Cause:** 
- Middleware checks both `users.cell_phone` AND `contact_details.mobile_number`
- Error message references `/complete-profile` route
- No such route existed in the frontend router
- Profile settings page existed but wasn't accessible via the redirect URL

**Code Analysis:**
```typescript
// Line 66
if (!user.cell_phone) missing.push('cellphone_number');

// Line 74-82
if (profileCheck.missingFields.contact && profileCheck.missingFields.contact.length > 0) {
  missing.push(...profileCheck.missingFields.contact.map(f => `contact.${f}`));
}
```

### 2. Employment Prefill Issue
**Location:** `backend/src/PersonalLoan.json`

**Root Cause:** 
- Only ONE `prefillFromKyc` mapping existed in the entire form (for `agent_number`)
- Employment section fields had NO prefill mappings configured
- Backend prefill service (`backend/src/routes/forms.prefill.ts`) was working correctly
- Service had all employment data available from `employment_details` table
- Frontend just needed the mappings in the form schema

**Evidence:**
```json
// BEFORE - Only this existed:
{ "key": "agent_number", "prefillFromKyc": "users.agent_number", "userside": false }

// Employment fields had NO prefillFromKyc:
{ "key": "employment_type", "label": "Employment Type", "type": "dropdown", ... }
{ "key": "present_employer", "label": "Present Employer", "type": "text", ... }
```

### 3. Empty Section Data Issue
**Location:** `backend/src/routes/applications.section.ts`

**Root Cause:**
```typescript
// Line 78 - PROBLEMATIC CODE
itemShape[f.key] = isRequired ? base : base.optional();
```

**Problem:** The Zod schema builder made ALL fields with `required: true` mandatory, regardless of their `visibleWhen` conditions. This meant:
- User selects "VEHICLE" as asset type
- Only vehicle-related fields become visible
- But Zod validation still requires ALL asset fields (credit card, property, etc.)
- Validation fails → empty array saved

**Example Scenario:**
1. User adds an asset with type "VEHICLE"
2. Frontend shows only vehicle fields (make, model, market value)
3. User fills in visible fields
4. User clicks "Save rows"
5. Backend receives data with only vehicle fields populated
6. Zod validation checks for ALL required fields (including hidden ones like `cc_supplier` for credit cards)
7. Validation fails
8. No data saved, empty array returned

### 4. Conditional Visibility Issue
**Location:** `frontend/src/pages/ApplicationFormPage.tsx` - `RepeaterSection` component

**Root Cause:**
```typescript
// Line 708-720 - PROBLEMATIC CODE
{fields.map((f) => {
  const editorData = getValues(`${sectionKey}Editor`) || {};
  return (
    <FieldRenderer 
      key={f.key} 
      field={f as any} 
      pathPrefix={`${sectionKey}Editor`}
      formData={editorData}
      userRoles={userRoles}
    />
  );
})}
```

**Problem:** 
- Component was rendering ALL fields without checking visibility
- `FieldRenderer` does handle visibility internally, BUT
- It wasn't explicitly filtering before render
- Table views also showed all fields regardless of data

---

## Solutions Implemented

### Fix 1: Add Employment Prefill Mappings
**File:** `backend/src/PersonalLoan.json`

**Changes:**
```json
{
  "key": "employment",
  "title": "Employment",
  "fields": [
    { 
      "key": "employment_type", 
      "label": "Employment Type", 
      "type": "dropdown", 
      "optionsCategory": "employment_type", 
      "required": true, 
      "userside": true, 
      "prefillFromKyc": "employment.employment_status"  // ✅ ADDED
    },
    { 
      "key": "present_employer", 
      "label": "Present Employer", 
      "type": "text", 
      "required": true, 
      "userside": true, 
      "prefillFromKyc": "employment.employer_name"  // ✅ ADDED
    },
    { 
      "key": "occupation", 
      "label": "Occupation", 
      "type": "text", 
      "required": true, 
      "userside": true, 
      "prefillFromKyc": "employment.occupation"  // ✅ ADDED
    }
  ]
},
{
  "key": "income",
  "title": "Income",
  "fields": [
    { 
      "key": "gross_monthly_salary", 
      "label": "Gross Monthly Salary", 
      "type": "numeric", 
      "min": 0, 
      "required": true, 
      "userside": true, 
      "format": "currency", 
      "formatOptions": { "currencySymbol": "N$", "currencyPosition": "prefix" }, 
      "prefillFromKyc": "employment.total_monthly_income"  // ✅ ADDED
    }
  ]
}
```

**How It Works:**
1. Frontend calls `GET /forms/:productKey/prefill`
2. Backend's `fetchUserSourceData()` reads from `employment_details` table
3. Backend's `getNestedValue()` extracts values using dot notation (e.g., `employment.employer_name`)
4. Frontend receives prefilled data and populates form fields automatically

### Fix 2: Backend Validation for Conditional Fields
**File:** `backend/src/routes/applications.section.ts`

**Before:**
```typescript
function zodForSection(section: any): z.ZodTypeAny {
  if (section.type === 'repeater') {
    const itemShape: Record<string, z.ZodTypeAny> = {};
    for (const f of section.fields as Field[]) {
      const isRequired = (f as any).required === true;
      let base = zodForField(f);
      
      // ❌ PROBLEM: All required fields are mandatory
      itemShape[f.key] = isRequired ? base : base.optional();
    }
    return z.array(z.object(itemShape));
  }
}
```

**After:**
```typescript
function zodForSection(section: any): z.ZodTypeAny {
  if (section.type === 'repeater') {
    const itemShape: Record<string, z.ZodTypeAny> = {};
    for (const f of section.fields as Field[]) {
      const isRequired = (f as any).required === true;
      const hasVisibleWhen = !!(f as any).visibleWhen;  // ✅ CHECK FOR CONDITIONAL VISIBILITY
      let base = zodForField(f);
      
      // For required numeric fields (without visibleWhen), ensure they're numbers (not null)
      if (f.type === 'numeric' && isRequired && !hasVisibleWhen) {
        let numSchema: z.ZodNumber = z.number();
        if (typeof (f as any).min === 'number') numSchema = numSchema.min((f as any).min);
        if (typeof (f as any).max === 'number') numSchema = numSchema.max((f as any).max);
        base = numSchema;
      }
      
      // ✅ FIX: Fields with visibleWhen should always be optional in the schema,
      // since their "required" state is conditional on visibility.
      const isSchemaRequired = isRequired && !hasVisibleWhen;
      itemShape[f.key] = isSchemaRequired ? base : base.optional();
    }
    return z.array(z.object(itemShape));
  }
  // Similar fix for group-like sections...
}
```

**Impact:**
- Fields with `visibleWhen` are now always optional in Zod validation
- Frontend still enforces "required" for visible fields
- Backend validation no longer fails when hidden required fields are omitted
- Users can save repeater items with only visible fields populated

### Fix 3: Frontend RepeaterSection Visibility
**File:** `frontend/src/pages/ApplicationFormPage.tsx`

**Changes:**

1. **Import visibility utility:**
```typescript
import { isFieldVisible } from '../lib/formConditions';
```

2. **Filter fields in editor:**
```typescript
// BEFORE:
{fields.map((f) => {
  const editorData = getValues(`${sectionKey}Editor`) || {};
  return <FieldRenderer ... />;
})}

// AFTER:
{fields.map((f) => {
  const editorData = getValues(`${sectionKey}Editor`) || {};
  
  // ✅ CHECK VISIBILITY
  const visible = isFieldVisible(f as FieldBase, editorData, userRoles);
  if (!visible) return null;
  
  return <FieldRenderer ... />;
})}
```

3. **Filter fields in saved items display (mobile):**
```typescript
// BEFORE:
{(fields || []).map((f) => (
  <Box key={f.key}>
    <Typography>{f.label}</Typography>
    <Typography>{row?.[f.key] ?? ''}</Typography>
  </Box>
))}

// AFTER:
{(fields || []).filter((f) => isFieldVisible(f as FieldBase, row, userRoles)).map((f) => (
  <Box key={f.key}>
    <Typography>{f.label}</Typography>
    <Typography>{row?.[f.key] ?? ''}</Typography>
  </Box>
))}
```

4. **Fix table headers (desktop):**
```typescript
// BEFORE: Showed all fields
{(fields || []).map((f) => (
  <TableCell key={f.key}>{f.label}</TableCell>
))}

// AFTER: Show only fields without visibleWhen (always visible fields)
{(fields || []).filter((f) => !(f as any).visibleWhen).map((f) => (
  <TableCell key={f.key}>{f.label}</TableCell>
))}
```

**How It Works:**
- `isFieldVisible()` evaluates `visibleWhen` conditions against current form data
- For repeater items, it uses the current editor item's data (not global form data)
- Hidden fields are not rendered, avoiding confusion and validation issues
- Saved items only display fields that were visible when that item was created

### Fix 4: Profile Completion Route
**Files:** 
- `frontend/src/app/router.tsx`
- `frontend/src/pages/ProfileSettingsPage.tsx`

**Changes to Router:**
```typescript
// Added new route
{ path: '/complete-profile', element: <RequireAuth><RequireUser><ProtectedLayout><RouteLogger /><ProfileSettingsPage /></ProtectedLayout></RequireUser></RequireAuth> },
```

**Changes to ProfileSettingsPage:**
```typescript
// Import location hook
import { useLocation } from 'react-router-dom';

export default function ProfileSettingsPage() {
  const location = useLocation();
  
  // ✅ Detect if user was redirected for profile completion
  const isCompleteProfileRoute = location.pathname === '/complete-profile';
  
  // ✅ Auto-open Contact tab (index 2) if on /complete-profile
  const [activeTab, setActiveTab] = useState(isCompleteProfileRoute ? 2 : 0);
  
  // ✅ Show alert about incomplete profile
  const [showProfileIncompleteAlert, setShowProfileIncompleteAlert] = useState(isCompleteProfileRoute);
  
  // ... rest of component
  
  return (
    <Box>
      {/* ✅ Profile incomplete alert */}
      {showProfileIncompleteAlert && (
        <Alert severity="warning" sx={{ mb: 2 }} onClose={() => setShowProfileIncompleteAlert(false)}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            Profile Incomplete
          </Typography>
          <Typography variant="body2">
            Please complete your contact details (including mobile number) to submit applications.
            Fill in the required fields in the Contact tab below.
          </Typography>
        </Alert>
      )}
      
      <Card>
        <Tabs value={activeTab} onChange={(_, newValue) => setActiveTab(newValue)}>
          <Tab label="Security" />
          <Tab label="Identity" />
          <Tab label="Contact" />  {/* ✅ This tab auto-opens */}
          <Tab label="Addresses" />
          <Tab label="Employment" />
        </Tabs>
        
        {/* Contact tab already has PhoneInput component */}
        <TabPanel value={activeTab} index={2}>
          <PhoneInput
            label="Mobile Number"
            value={`${contactForm.mobileCountryCode}${contactForm.mobileNumber}`}
            onChange={(value) => {/* ... */}}
            error={contactErrors.mobile}
            countryCode={contactForm.mobileCountryCode}
            fullWidth
          />
        </TabPanel>
      </Card>
    </Box>
  );
}
```

**User Flow:**
1. User tries to submit application without complete profile
2. Backend returns 422 error with `redirectTo: "/complete-profile"`
3. Frontend redirects to `/complete-profile`
4. ProfileSettingsPage opens with Contact tab active
5. Alert explains what needs to be completed
6. User fills in mobile number using PhoneInput component
7. User saves contact details
8. User can now submit applications

---

## Deployment Process

### Backend Deployment
```bash
cd backend
.\deploy-staging.ps1
```

**Issue Encountered:** `.env` file missing in new release
**Resolution:** 
```bash
ssh deployer@nedaccess.today-ww.net "cp /var/www/backend-staging/releases/20251217060018/.env /var/www/backend-staging/current/.env; pm2 restart backend-staging"
```

**Result:** ✅ Backend deployed successfully, health check passing

### Frontend Deployment
```bash
cd frontend
.\deploy-staging.ps1
```

**Result:** ✅ Frontend deployed successfully
- Build time: 11.22s
- Bundle size: 1,463.19 kB (412.13 kB gzipped)
- Nginx static files updated
- PM2 restarted successfully

### Verification
```bash
ssh deployer@nedaccess.today-ww.net "curl -s http://127.0.0.1:4001/healthz"
# Response: {"status":"ok"}

ssh deployer@nedaccess.today-ww.net "pm2 status"
# All services online:
# - backend-staging: ✅ online
# - frontend-staging: ✅ online
# - kyc-worker-staging: ✅ online
# - ocr-worker-staging: ✅ online
# - textract-worker-staging: ✅ online
# - textract-polling-worker-staging: ✅ online
```

---

## Testing Checklist

### 1. Employment Prefill Test
- [ ] Login as a user with complete employment details in profile
- [ ] Navigate to Products → Select Personal Loan
- [ ] Create new application
- [ ] Verify employment section auto-fills:
  - Employment Type → matches profile employment_status
  - Present Employer → matches profile employer_name
  - Occupation → matches profile occupation
  - Gross Monthly Salary → matches profile total_monthly_income

### 2. Asset Section Dynamic Fields Test
- [ ] Create Personal Loan application
- [ ] Navigate to Assets section
- [ ] Select "VEHICLE" as asset type
- [ ] Verify ONLY these fields appear:
  - Make, Model, Year
  - Market Value
  - Outstanding Balance
  - Monthly Repayments
  - Total Value of Credit
- [ ] Select "CREDIT_CARD" as asset type
- [ ] Verify ONLY these fields appear:
  - Credit Card Supplier
  - Outstanding Balance
  - Monthly Repayments
  - Total Value of Credit
- [ ] Select "INVESTMENT" as asset type
- [ ] Verify ONLY these fields appear:
  - Institution
  - Type
  - Market Value

### 3. Section Data Saving Test
- [ ] Add multiple assets with different types
- [ ] Fill in visible fields for each asset
- [ ] Click "Save rows"
- [ ] Verify success message appears
- [ ] Check database:
```sql
SELECT section_key, section_data 
FROM application_section_answers 
WHERE application_id = [your_app_id] 
  AND section_key = 'assets';
```
- [ ] Verify `section_data` is NOT empty `[]`
- [ ] Verify `section_data` contains all added assets with their respective fields

### 4. Profile Completion Flow Test
- [ ] Create a new user account (or use test user with incomplete profile)
- [ ] DO NOT complete contact details (leave mobile number empty)
- [ ] Try to create and submit a Personal Loan application
- [ ] Verify error appears with profile incomplete message
- [ ] Verify redirect to `/complete-profile`
- [ ] Verify Contact tab is automatically selected (not Security or Identity)
- [ ] Verify warning alert is displayed
- [ ] Fill in mobile number using PhoneInput component
- [ ] Save contact details
- [ ] Return to application and try submitting again
- [ ] Verify submission now succeeds

### 5. Debt Obligations Test
- [ ] Add multiple debt obligations
- [ ] Fill in all required fields
- [ ] Save
- [ ] Verify data saves correctly (not empty)

---

## Technical Details

### Modified Files Summary

**Backend (3 files):**
1. `backend/src/PersonalLoan.json` - Added 4 prefillFromKyc mappings
2. `backend/src/routes/applications.section.ts` - Fixed Zod validation for conditional fields

**Frontend (3 files):**
1. `frontend/src/pages/ApplicationFormPage.tsx` - Added visibility filtering for repeater sections
2. `frontend/src/app/router.tsx` - Added /complete-profile route
3. `frontend/src/pages/ProfileSettingsPage.tsx` - Added auto-tab selection and alert

### Key Code Patterns

**Conditional Field Pattern (Form Schema):**
```json
{
  "key": "field_name",
  "label": "Field Label",
  "type": "text",
  "required": true,
  "userside": true,
  "visibleWhen": {
    "all": [
      { "fieldKey": "type", "operator": "eq", "value": "VEHICLE" }
    ]
  }
}
```

**Prefill Pattern (Form Schema):**
```json
{
  "key": "field_name",
  "label": "Field Label",
  "type": "text",
  "required": true,
  "userside": true,
  "prefillFromKyc": "employment.employer_name"
}
```

**Visibility Check Pattern (Frontend):**
```typescript
import { isFieldVisible } from '../lib/formConditions';

const visible = isFieldVisible(field, currentFormData, userRoles);
if (!visible) return null;
```

---

## Related Issues Previously Fixed

This session built upon previous fixes:
1. **Phone Number Handling** - Fixed regex parsing for country codes
2. **KYC Data Validation** - Fixed ID number mismatch detection
3. **Agent Income Verification** - Fixed dual FK columns for OCR
4. **Address Field Alignment** - Fixed residential vs postal address structure

---

## Environment

- **Staging URL:** https://nedaccess.today-ww.net
- **Backend Port:** 4001
- **Frontend Port:** 3000
- **Node Version:** v20.19.5
- **Yarn Version:** 4.10.3 (backend), 4.4.1 (frontend)
- **Database:** MS SQL Server

---

## Known Warnings (Non-Critical)

1. **Express Rate Limit IPv6 Warning** - Existing warning about keyGenerator and IPv6
2. **Vite Bundle Size Warning** - Bundle exceeds 500 kB (expected for large SPA)
3. **Yarn Peer Dependencies** - React 19 vs AWS Amplify expecting React 18 (works fine)

---

## Next Steps

1. **User Testing:** Test all 5 scenarios in the testing checklist on staging
2. **Data Migration:** If needed, clean up any applications with empty section_data arrays
3. **Production Deployment:** Once staging tests pass, deploy to production
4. **Monitoring:** Watch for any validation errors in PM2 logs after deployment

---

## Additional Context

### Previous Related Work in This Session
- Fixed user 91 data cleanup
- Deployed KYC ID validation fixes
- Fixed agent income verification OCR flows

### Files NOT Modified (But Related)
- `backend/src/routes/forms.prefill.ts` - Already working correctly
- `backend/src/services/profileCompletenessService.ts` - Already checking contact details
- `frontend/src/components/form/PhoneInput.tsx` - Already implemented
- `frontend/src/lib/formConditions.ts` - Already has isFieldVisible function

---

**End of Summary**


