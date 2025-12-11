# CSV Export Issue - Troubleshooting Summary

**Date**: December 10, 2025  
**Status**: IN PROGRESS - Debugging  
**Priority**: HIGH

---

## Problem Statement

The CSV export feature in the admin panel (`/admin/applications/submitted`) is generating CSV files with **headers only, no data rows**, despite applications having complete form answers visible in the application review page.

### User Experience
- User clicks "Export to CSV" from Submitted Applications page
- CSV downloads successfully
- CSV contains correct column headers
- **CSV has ZERO data rows** (empty)

### Evidence of Data Existence
Application #11 (Personal Loan) shows complete answers in the UI:
- Employment details (employer: Innovox, occupation: Director)
- Income details (gross monthly: 100000, net: 76000)
- Household expenses (rent: 17000, groceries: 12000)
- Bank details (Nedbank, branch: 461090)
- Section data (debt_obligations, assets)

**This data exists in the database but is NOT appearing in the CSV export.**

---

## Root Cause Investigation

### Initial Hypothesis: Status Filtering
**Issue**: Added status filter `WHERE status NOT IN ('DRAFT', 'IN_PROGRESS')` to match the "Submitted Applications" page.

**Problem**: This filter might be excluding ALL applications if they have statuses we didn't account for.

**Action Taken**: Temporarily removed status filter to isolate the issue.

**Result**: Still no data in CSV - **This ruled out status filtering as the cause.**

---

## Missing Feature Discovery

### Section Answers Not Being Fetched

**Critical Finding**: The CSV export was **NOT fetching section answers** (repeater sections like `debt_obligations`, `assets`).

**Code Issue in `csvExport.ts` (lines 350-380)**:

```typescript
// BEFORE (MISSING):
// Only fetched from application_answers and agent_application_answers
const agentAnswersSql = `
  SELECT application_id, field_key, field_value 
  FROM agent_application_answers 
  WHERE application_id IN (${placeholders})
`;
const userAnswersSql = `
  SELECT application_id, field_key, field_value 
  FROM application_answers 
  WHERE application_id IN (${placeholders})
`;

// AFTER (FIXED):
// Now also fetching section answers
const agentSectionAnswersSql = `
  SELECT application_id, section_key, section_data 
  FROM agent_application_section_answers 
  WHERE application_id IN (${placeholders})
`;
const userSectionAnswersSql = `
  SELECT application_id, section_key, section_data 
  FROM application_section_answers 
  WHERE application_id IN (${placeholders})
`;
```

**Fix Applied**: Added queries to fetch section answers from both tables:
- `agent_application_section_answers`
- `application_section_answers`

---

## Changes Made

### 1. Added Section Answer Fetching
**File**: `backend/src/services/csvExport.ts` (lines 365-395)

- Added SQL queries for section answers
- Added `ingestSections()` function to parse section data
- Merged section data into `answersByAppId` object

### 2. Added Status Filtering (Later Removed for Testing)
**File**: `backend/src/services/csvExport.ts` (lines 300, 327)

```sql
-- Initially added:
WHERE 1=1
  AND aa.status NOT IN ('DRAFT', 'IN_PROGRESS')
  
-- Later removed for debugging:
WHERE 1=1
```

### 3. Added Debug Logging
**File**: `backend/src/services/csvExport.ts` (lines 280, 336, 365, 397, 410, 433)

Added comprehensive logging to track:
- Export filters (productKey, agentId)
- Application counts (agent vs user apps)
- Answer fetch results (counts and samples)
- Final data structure

### 4. Updated API Documentation
**File**: `backend/src/routes/admin.ts` (line 1311)

```typescript
// GET /admin/applications/export/csv - Export submitted applications to CSV
// Excludes DRAFT and IN_PROGRESS applications (currently disabled for debugging)
```

---

## Current Status

### Deployed Changes
1. ✅ Section answer fetching implemented
2. ✅ Status filter removed (for debugging)
3. ✅ Comprehensive debug logging added
4. ✅ Backend deployed to staging

### Next Steps
1. **Export CSV from admin panel**
2. **Run command to check logs**:
   ```powershell
   ssh deployer@nedaccess.today-ww.net "tail -200 /home/deployer/.pm2/logs/backend-staging-out.log | grep CSV_EXPORT"
   ```
3. **Analyze debug output** to identify where data is lost:
   - Are applications being found?
   - Are answers being fetched?
   - Are answers being matched to the correct application IDs?
   - Is the CSV generation receiving the data?

---

## Potential Root Causes (Remaining)

### 1. Application ID Type Mismatch
- App IDs might be stored as strings in some tables, numbers in others
- SQL `IN` clause might not match if types don't align

### 2. Form Schema Not Found
- `json_schema` might be NULL for these applications
- Without schema, no columns are generated (except base columns)
- Line 343: `const jsonSchema = applications[0]?.json_schema ? JSON.parse(applications[0].json_schema) : null;`

### 3. Product Key Filter Issue
- Frontend might be sending a product filter
- Filter might not match the actual product key in the database

### 4. Answer Data Structure Mismatch
- Answers might exist but with different field keys than expected
- Column definitions might not match actual answer keys

---

## Debug Logging Output (Expected)

When export is triggered, logs should show:

```
[CSV_EXPORT] Starting export with filters: { productKey: undefined, agentId: undefined }
[CSV_EXPORT] Applications found: {
  agentAppsCount: 7,
  userAppsCount: 1,
  totalCount: 8,
  sampleStatuses: [
    { id: '11', status: 'SUBMITTED' },
    { id: '120', status: 'SUBMITTED' }
  ]
}
[CSV_EXPORT] Fetching answers for app IDs: [11, 120, 117, ...]
[CSV_EXPORT] Answers fetched: {
  agentAnswersCount: 150,
  userAnswersCount: 45,
  agentSectionAnswersCount: 12,
  userSectionAnswersCount: 2,
  sampleAgentAnswer: { application_id: 120, field_key: 'employment.employment_type', field_value: '...' }
}
[CSV_EXPORT] Answers by app ID: {
  appIdsWithAnswers: ['11', '120', '117'],
  sampleAnswers: { 'employment.employment_type': 'PermanentEmployee', ... },
  totalAnswerKeys: 8
}
[CSV_EXPORT] Final result: {
  applicationsCount: 8,
  columnsCount: 45,
  sampleAnswersKeys: ['employment.employment_type', 'income.gross_monthly_salary', ...],
  productName: 'All Products'
}
```

---

## Related Files

### Backend
- `backend/src/services/csvExport.ts` - Main CSV export logic
- `backend/src/routes/admin.ts` - `/admin/applications/export/csv` endpoint
- `backend/src/queries/products.ts` - Product queries for export

### Frontend
- `frontend/src/components/admin/ExportCSVDropdown.tsx` - Export UI component
- `frontend/src/lib/api.ts` - API client methods
- `frontend/src/pages/admin/SubmittedApplicationsPage.tsx` - Page with export button

### Database Tables
- `applications` - User-submitted applications
- `agent_applications` - Agent-submitted applications
- `application_answers` - User app field answers
- `agent_application_answers` - Agent app field answers
- `application_section_answers` - User app section data (NEW - now fetched)
- `agent_application_section_answers` - Agent app section data (NEW - now fetched)
- `form_definitions` - Form schemas
- `agent_form_definitions` - Agent form schemas

---

## Testing Checklist

Once the root cause is identified and fixed:

- [ ] Export CSV for "All Products"
- [ ] Verify basic columns present (ID, Status, Email, Phone, Dates)
- [ ] Verify form field columns present (employment, income, etc.)
- [ ] Verify section data columns present (debt_obligations, assets as JSON)
- [ ] Verify data matches what's visible in application review page
- [ ] Test export for specific product (Personal Loan)
- [ ] Test export for agent-submitted applications
- [ ] Test export for user-submitted applications
- [ ] Verify CSV opens correctly in Excel
- [ ] Verify UTF-8 encoding with special characters
- [ ] Re-add status filtering once data is working
- [ ] Verify filtered export excludes DRAFT/IN_PROGRESS

---

## Lessons Learned

1. **Always fetch ALL answer sources**: Regular answers AND section answers
2. **Test with real data first**: Don't assume filters work without verification
3. **Add debug logging early**: Would have saved time identifying the issue
4. **Document database schema**: Need clear mapping of which tables store what data
5. **Match UI data sources**: If UI shows data, CSV should fetch from same sources

---

## Next Actions Required

1. User to export CSV from admin panel
2. User to run log command and provide output
3. Analyze logs to identify exact failure point
4. Implement targeted fix based on log analysis
5. Redeploy and verify
6. Re-add status filtering if needed
7. Update this document with final resolution

---

**Last Updated**: December 10, 2025  
**Updated By**: AI Assistant  
**Status**: Awaiting debug log output from user
