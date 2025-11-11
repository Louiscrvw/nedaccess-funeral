# Prefill Debugging Guide - Agent Application Wizard

## What Was Fixed

### Issue 1: Timing Problems
**Problem:** Prefill wasn't being called because `applicationId` and `formSchema` loaded at different times.

**Solution:** 
- Fixed condition logic to properly check if application has existing answers
- Added reload of form data after successful prefill
- Added comprehensive logging at every step

### Issue 2: Edit Mode vs Create Mode
**Problem:** In edit mode, existing answers were loaded BEFORE form schema, making the hook think prefill wasn't needed.

**Solution:**
- Check `existingAppQuery.data?.answers` directly from backend
- Only skip prefill if backend actually has answers
- Don't rely on local `formData` state for the decision

### Issue 3: Form Data Not Showing After Prefill
**Problem:** Prefill API was called but form fields stayed empty.

**Solution:**
- After successful prefill, explicitly reload application data
- Convert flat dot-notation answers to nested format
- Update `formData` state with prefilled values

---

## How Prefill Works Now

### CREATE Mode Flow
```
1. Agent selects client (Step 0)
2. Agent selects product (Step 1)
   └─> Form schema loads
3. Agent clicks "Next"
   └─> Draft application created
   └─> applicationId is set
   └─> useFormPrefill hook detects both applicationId + formSchema ready
   └─> Calls POST /applications/:id/prefill-from-kyc
   └─> Reloads application answers
   └─> Updates form fields
4. Form displays with prefilled data
```

### EDIT Mode Flow
```
1. Navigate to /agent/applications/:id/edit
   └─> applicationId set from URL
   └─> Existing application loaded
2. Check: Does application have answers?
   └─> YES: Skip prefill, load existing data
   └─> NO: Trigger prefill (same as create mode)
3. Form displays with data
```

---

## Console Logs to Check

### When Everything Works (CREATE mode)

Open browser DevTools Console and look for this sequence:

```javascript
// 1. Draft Creation
[AGENT_WIZARD] Creating application draft { clientId: 18, productKey: "funeral_cover", productId: 1 }

// 2. Draft Created
[AGENT_WIZARD] ✓ Application draft created - prefill should trigger now { 
  applicationId: 123, 
  formSchemaLoaded: true, 
  hasExistingAnswers: false 
}

// 3. Prefill Conditions Check
[AGENT_WIZARD] Prefill conditions {
  applicationId: 123,
  editMode: false,
  hasExistingAnswers: false,
  shouldAttemptPrefill: true,
  formSchemaLoaded: true
}

// 4. Prefill Starting
[FORM_PREFILL] Starting prefill attempt {
  applicationId: 123,
  productKey: "funeral_cover",
  idempotencyKey: "prefill-123-1699000000-0",
  retryCount: 0
}

// 5. Prefillable Fields Found
[FORM_PREFILL] Form has prefillable fields, triggering prefill {
  prefillableFieldsCount: 15
}

// 6. Prefill Success
[FORM_PREFILL] ✓ Successfully prefilled 12 fields {
  updatedFields: [
    "agent_info.agent_number",
    "applicant.surname",
    "applicant.first_names",
    "applicant.id_number",
    ...
  ],
  idempotencyKey: "prefill-123-1699000000-0"
}

// 7. Data Reload
[AGENT_WIZARD] ✓ Prefilled 12 fields { updatedFields: [...] }
[AGENT_WIZARD] Reloaded form data after prefill { fieldCount: 12 }
```

### When KYC Not Completed

```javascript
[FORM_PREFILL] Prefill failed {
  error: {...},
  message: "KYC verification required",
  status: 422,
  responseData: {...},
  retryCount: 0
}
[FORM_PREFILL] Client KYC not verified { errorData: {...} }
```

### When Form Has No Prefillable Fields

```javascript
[FORM_PREFILL] No prefillable fields in this form {
  productKey: "some_product"
}
```

---

## Network Tab Verification

Open DevTools → Network tab and filter for "prefill". You should see:

### Request
```
POST /api/applications/123/prefill-from-kyc
Headers:
  Idempotency-Key: prefill-123-1699000000-0
  Authorization: Bearer ...
Body: {}
```

### Response (Success)
```json
{
  "updated": [
    "agent_info.agent_number",
    "applicant.surname",
    "applicant.first_names",
    "applicant.id_number",
    "applicant.date_of_birth",
    "address.postal_address_line1",
    "address.postal_address_city",
    "contact.mobile_number",
    "contact.email_address"
  ]
}
```

### Response (KYC Not Verified)
```json
{
  "error": "precondition_failed",
  "message": "KYC verification required",
  "details": "User has not completed KYC verification"
}
```

---

## Troubleshooting

### Problem: "No prefill request in Network tab"

**Check Console for:**
1. Is `shouldAttemptPrefill` true?
2. Is `formSchemaLoaded` true?
3. Is `applicationId` set?
4. Are there any error logs before prefill?

**Common Causes:**
- Form schema not loaded yet (check `formSchemaLoaded: false`)
- Application ID not set (check `applicationId: null`)
- Edit mode with existing answers (check `hasExistingAnswers: true`)
- No prefillable fields in form definition

**Solution:**
Check the "Prefill conditions" log:
```javascript
[AGENT_WIZARD] Prefill conditions {
  applicationId: 123,        // Should be a number, not null
  editMode: false,           // true if editing
  hasExistingAnswers: false, // Should be false to trigger prefill
  shouldAttemptPrefill: true,// Must be true
  formSchemaLoaded: true     // Must be true
}
```

---

### Problem: "Prefill request made but fields still empty"

**Check:**
1. Did the prefill API return `updated` array with fields?
2. Did the form data reload happen after prefill?
3. Are field keys in `updated` array matching form field keys?

**Look for this log:**
```javascript
[AGENT_WIZARD] Reloaded form data after prefill { fieldCount: 12 }
```

If you see this, the data was reloaded. If fields are still empty:
- Check if field keys match between prefill response and form definition
- Check if `nestFromDot()` is converting the data correctly
- Verify form is using `formData` state to populate fields

---

### Problem: "Agent number not prefilled"

**Backend Checks:**
1. Does the agent user have `agent_number` set?
   ```sql
   SELECT id, email, agent_number FROM users WHERE id = <agent_id>;
   ```

2. Is the application linked to the agent?
   ```sql
   SELECT id, user_id, 
          (SELECT onboarded_by_agent_id FROM users WHERE id = applications.user_id) as agent_id
   FROM applications WHERE id = <application_id>;
   ```

**Frontend Checks:**
1. Check the prefill response includes agent_number:
   ```javascript
   [FORM_PREFILL] ✓ Successfully prefilled X fields {
     updatedFields: ["agent_info.agent_number", ...]  // ← Should be here
   }
   ```

2. Check form definition has the mapping:
   - Field key: `agent_info.agent_number`
   - Has `prefillFromKyc: "users.agent_number"`

---

### Problem: "Prefill works in create mode but not edit mode"

**Check Edit Mode Logic:**

Look for this log when opening edit page:
```javascript
[AGENT_WIZARD] Loading existing application for editing {
  applicationId: 17,
  productKey: "funeral_cover",
  hasAnswers: true  // ← If true, prefill is skipped
}
```

If `hasAnswers: true` but you want to re-prefill:
- This is intentional - we don't overwrite existing user data
- User can manually modify fields
- To force prefill, delete answers from backend first

---

## Testing Checklist

### Create New Application
- [ ] Open browser console
- [ ] Navigate to `/agent/applications/new?clientId=18`
- [ ] Select product
- [ ] Click "Next"
- [ ] Check console for prefill logs
- [ ] Check Network tab for POST prefill request
- [ ] Verify fields are populated in form
- [ ] Check agent_number field specifically

### Edit Draft Application
- [ ] Open browser console
- [ ] Navigate to `/agent/applications/17/edit` (existing draft)
- [ ] Check console for "hasExistingAnswers" log
- [ ] If hasAnswers = true, prefill should be skipped
- [ ] If hasAnswers = false, prefill should trigger
- [ ] Verify form shows data correctly

### Client Without KYC
- [ ] Create application for client who hasn't done KYC
- [ ] Should see warning: "Client has not completed KYC verification"
- [ ] Form should still load (empty fields)
- [ ] No errors should block form filling

---

## Key Files

### Main Files
- `src/pages/AgentApplicationWizardPage.tsx` - Wizard component with prefill integration
- `src/hooks/useFormPrefill.ts` - Prefill hook that calls API
- `src/lib/api.ts` - API method for prefill endpoint

### Related Files
- `src/pages/ApplicationFormPage.tsx` - User-facing form (also has prefill)
- `src/lib/logger.ts` - Logging utility

---

## Expected Form Fields to be Prefilled

### From Agent
- `agent_info.agent_number` - Agent's number

### From Client KYC (Identity)
- `applicant.surname` - Last name
- `applicant.first_names` - First name(s)
- `applicant.id_number` - National ID
- `applicant.date_of_birth` - DOB
- `applicant.gender` - Gender

### From Client KYC (Contact)
- `contact.mobile_number` - Phone
- `contact.email_address` - Email

### From Client KYC (Address)
- `address.postal_address_line1` - Street address
- `address.postal_address_line2` - Additional address
- `address.postal_address_city` - City
- `address.postal_address_province` - Province/State
- `address.postal_address_postal_code` - Postal/ZIP code

**Note:** Actual fields depend on form definition's `prefillFromKyc` mappings.

---

## Still Not Working?

1. **Clear browser cache** and reload
2. **Check browser console** for JavaScript errors
3. **Check Network tab** for failed API requests
4. **Verify backend logs** show prefill endpoint being called
5. **Check form definition** has `prefillFromKyc` properties on fields
6. **Verify client has completed KYC** in database
7. **Check agent has `agent_number` set** in users table

If all else fails, share:
- Console logs (full output)
- Network tab screenshot (prefill request/response)
- Form definition JSON
- Application ID being used

