# Funeral Cover Policy Generation Flow

**Endpoint**: `PUT /api/applications/:id/section/generated_policies`  
**Purpose**: Save generated policy entries for funeral cover applications  
**Status**: Active (Working)

## Overview

When completing a Funeral Cover application, the system automatically generates multiple policy entries based on the selected cover amount. These policies are split according to maximum cover limits (N$30,000 for standard plans, N$20,000 for extended plans) and saved as a repeater section.

---

## Complete Flow Diagram

```
┌─────────────────────────────────────────────────────────────────┐
│                    FRONTEND - Agent Wizard                      │
└─────────────────────────────────────────────────────────────────┘

1. User Selects Funeral Cover Product
   └─> AgentApplicationWizardPage.tsx (line 1383)

2. User Selects Cover Amount
   ├─ Individual Plan: plan_selection.individual_cover
   ├─ Family Plan: plan_selection.family_cover  
   └─ Extended Plan: plan_selection.extended_cover

3. Policy Generation Triggered (useEffect)
   └─> AgentApplicationWizardPage.tsx (line 1664-1808)
       │
       ├─> calculatePolicySplit() (line 1604-1625)
       │   └─ Splits total amount into multiple policies
       │      • Standard: max N$30,000 per policy
       │      • Extended: max N$20,000 per policy
       │      • Example: N$50,000 → [N$30,000, N$20,000]
       │
       ├─> generateTemporaryPolicyNumbers() (line 1628-1637)
       │   └─ Creates TEMP-FC-{timestamp}-{index} policy numbers
       │
       └─> Updates sectionDataMap['generated_policies'] (line 1725-1778)
           └─ Array of policy objects:
              {
                policy_number: "TEMP-FC-1234567890-1",
                cover_amount: 30000,
                plan_type: "Individual",  // or "Family", "Extended"
                policy_status: "draft"
              }

4. RepeaterEditor Component Renders
   └─> AgentApplicationWizardPage.tsx (line 309-1382)
       │
       └─> RepeaterEditor (line 309-1382)
           ├─ Displays policies in editable table
           ├─ Allows inline editing of policy_number
           └─ "Save" button triggers saveImpl()

5. User Clicks "Save" or Auto-Save Triggered
   └─> RepeaterEditor.saveImpl() (line 427-453)
       │
       └─> ApplicationsApi.updateSection() (line 441)
           └─> PUT /api/applications/:id/section/generated_policies


┌─────────────────────────────────────────────────────────────────┐
│                    BACKEND - API Endpoint                       │
└─────────────────────────────────────────────────────────────────┘

6. Request Arrives
   └─> applications.section.ts (line 102)
       │
       └─> PUT /:id/section/:sectionKey

7. Middleware Chain
   ├─> requireAuth (authentication)
   ├─> verifyApplicationOwnership (authorization)
   ├─> verifyApplicationStatus(['DRAFT', 'RETURNED', 'APPLICATION'])
   ├─> limiter (rate limit: 20/min)
   ├─> requireAgentOrOwner() (agent or owner)
   └─> skipKycForAgents() (skip KYC for agents)

8. Validation (line 109-127)
   ├─> Load form schema
   ├─> Find section definition
   ├─> Build Zod validator for repeater section
   └─> Validate payload data

9. Save to Database (line 129-144)
   ├─> Check if section exists
   │
   ├─> If EXISTS:
   │   └─> QApplications.updateApplicationSectionAnswer()
   │       └─> UPDATE application_section_answers
   │           SET section_data = @json,
   │               updated_at = GETUTCDATE()
   │           WHERE application_id = @id
   │           AND section_key = 'generated_policies'
   │
   └─> If NOT EXISTS:
       └─> QApplications.insertApplicationSectionAnswer()
           └─> INSERT INTO application_section_answers
               (application_id, section_key, section_data, ...)
               VALUES (@id, 'generated_policies', @json, ...)

10. Audit Log (line 146-154)
    └─> audit() service
        └─> Logs: action='section.save', meta={sectionKey, itemsCount}

11. Response (line 156)
    └─> Returns: { ok: true, itemsCount: number }


┌─────────────────────────────────────────────────────────────────┐
│                  SUBMISSION - Policy Status Update              │
└─────────────────────────────────────────────────────────────────┘

12. When Application is Submitted
    └─> applications.submit.ts (line 151-173)
        │
        ├─> Detects: productKey === 'funeral_cover'
        ├─> Loads: data.sections['generated_policies']
        │
        └─> Updates all policies:
            └─> policy_status: 'draft' → 'submitted'
            └─> Saves via QApplications.updateApplicationSectionAnswer()


┌─────────────────────────────────────────────────────────────────┐
│                      EXPORT/CSV Generation                      │
└─────────────────────────────────────────────────────────────────┘

13. When Application Exported to CSV
    └─> funeralCoverExportTransformer.ts (line 243-254)
        │
        └─> extractPolicies()
            └─> Extracts policies from answers.generated_policies
            └─> Used to generate one row per policy in CSV
```

---

## Key Files & Components

### Frontend

| File | Purpose | Key Functions |
|------|---------|---------------|
| `frontend/src/pages/AgentApplicationWizardPage.tsx` | Main wizard page | Policy generation logic (line 1664-1808), `calculatePolicySplit()` (line 1604), `generateTemporaryPolicyNumbers()` (line 1628) |
| `frontend/src/pages/AgentApplicationWizardPage.tsx` | RepeaterEditor component | Renders policy table, handles inline editing, saves via `ApplicationsApi.updateSection()` (line 441) |
| `frontend/src/lib/api.ts` | API client | `ApplicationsApi.updateSection()` (line 980-981) → `PUT /api/applications/:id/section/:sectionKey` |

### Backend

| File | Purpose | Key Functions |
|------|---------|---------------|
| `backend/src/routes/applications.section.ts` | Section save endpoint | `PUT /:id/section/:sectionKey` handler (line 102), validation, database save |
| `backend/src/queries/applications.ts` | Database queries | `updateApplicationSectionAnswer()`, `insertApplicationSectionAnswer()` |
| `backend/src/queries/applicationSections.ts` | Section queries | `getPreviousSectionData()`, `checkSectionAnswerExists()` |
| `backend/src/routes/applications.submit.ts` | Submission handler | Updates policy status to 'submitted' on submit (line 151-173) |
| `backend/src/services/funeralCoverExportTransformer.ts` | CSV export | Extracts policies for CSV generation (line 243-254) |

### Form Schema

| File | Purpose | Section Definition |
|------|---------|-------------------|
| `backend/src/Funeral Cover.json` | Form schema | `generated_policies` section (line 110-145) - repeater with fields: `policy_number`, `cover_amount`, `plan_type`, `policy_status` |

---

## Data Structures

### Frontend State: `sectionDataMap['generated_policies']`

```typescript
Array<{
  policy_number: string;      // "TEMP-FC-1234567890-1" or actual policy number
  cover_amount: number;       // N$30000, N$20000, etc.
  plan_type: string;          // "Individual", "Family", "Extended"
  policy_status: string;      // "draft" (before submit), "submitted" (after submit)
}>
```

**Example:**
```json
[
  {
    "policy_number": "TEMP-FC-1705152345678-1",
    "cover_amount": 30000,
    "plan_type": "Individual",
    "policy_status": "draft"
  },
  {
    "policy_number": "TEMP-FC-1705152345678-2",
    "cover_amount": 20000,
    "plan_type": "Individual",
    "policy_status": "draft"
  }
]
```

### Backend Storage: `application_section_answers` Table

```sql
CREATE TABLE application_section_answers (
  id BIGINT PRIMARY KEY,
  application_id BIGINT NOT NULL,
  section_key NVARCHAR(255) NOT NULL,  -- 'generated_policies'
  section_data NTEXT NOT NULL,          -- JSON array stringified
  created_at DATETIME2,
  updated_at DATETIME2,
  CONSTRAINT uq_application_section UNIQUE (application_id, section_key)
);
```

**Stored Data (NTEXT):**
```json
[
  {"policy_number": "TEMP-FC-123-1", "cover_amount": 30000, "plan_type": "Individual", "policy_status": "draft"},
  {"policy_number": "TEMP-FC-123-2", "cover_amount": 20000, "plan_type": "Individual", "policy_status": "draft"}
]
```

---

## Policy Generation Logic

### `calculatePolicySplit()` Function

**Location**: `frontend/src/pages/AgentApplicationWizardPage.tsx` (line 1604-1625)

**Logic**:
```typescript
function calculatePolicySplit(
  totalAmount: number,
  planType: 'individual' | 'family' | 'extended'
): Array<{ amount: number; planType: string }> {
  // Determine max per policy
  const maxPerPolicy = planType === 'extended' ? 20000 : 30000;
  
  // Calculate how many full policies
  const fullPolicies = Math.floor(totalAmount / maxPerPolicy);
  
  // Calculate remainder
  const remainder = totalAmount % maxPerPolicy;
  
  // Generate array
  const policies = [];
  
  // Add full policies
  for (let i = 0; i < fullPolicies; i++) {
    policies.push({ amount: maxPerPolicy, planType });
  }
  
  // Add remainder if exists
  if (remainder > 0) {
    policies.push({ amount: remainder, planType });
  }
  
  return policies;
}
```

**Examples**:

| Total Amount | Plan Type | Max Per Policy | Result |
|--------------|-----------|----------------|--------|
| N$50,000 | Individual | N$30,000 | [N$30,000, N$20,000] |
| N$60,000 | Family | N$30,000 | [N$30,000, N$30,000] |
| N$75,000 | Extended | N$20,000 | [N$20,000, N$20,000, N$20,000, N$15,000] |
| N$25,000 | Individual | N$30,000 | [N$25,000] |

---

## Trigger Points

### 1. **Policy Generation** (Automatic)
- **When**: User selects/changes cover amount in `plan_selection` section
- **Trigger**: `useEffect` watching `planSelection` object (line 1664)
- **Action**: Automatically generates policies and updates `sectionDataMap`

### 2. **Manual Save** (User-Initiated)
- **When**: User clicks "Save" button in RepeaterEditor
- **Trigger**: `RepeaterEditor.saveImpl()` (line 427)
- **Action**: `PUT /api/applications/:id/section/generated_policies`

### 3. **Auto-Save** (Automatic)
- **When**: 
  - User navigates to next/previous section
  - User moves to next wizard step
  - Manual "Save Draft" clicked
- **Trigger**: `saveDraftMutation` (line 2217-2261)
- **Action**: Saves all sections including `generated_policies` via `ApplicationsApi.updateSection()`

### 4. **Submission** (Status Update)
- **When**: Application is submitted
- **Trigger**: `applications.submit.ts` (line 151)
- **Action**: Updates all policy `policy_status` from `'draft'` to `'submitted'`

---

## Request/Response Examples

### Request (PUT)

```http
PUT /api/applications/173/section/generated_policies
Content-Type: application/json
Cookie: session=...

{
  "data": [
    {
      "policy_number": "TEMP-FC-1705152345678-1",
      "cover_amount": 30000,
      "plan_type": "Individual",
      "policy_status": "draft"
    },
    {
      "policy_number": "TEMP-FC-1705152345678-2",
      "cover_amount": 20000,
      "plan_type": "Individual",
      "policy_status": "draft"
    }
  ]
}
```

### Response (Success)

```json
{
  "ok": true,
  "itemsCount": 2
}
```

### Response (Validation Error)

```json
{
  "error": "validation_failed",
  "details": {
    "_errors": [],
    "0": {
      "cover_amount": {
        "_errors": ["Expected number, received string"]
      }
    }
  }
}
```

---

## Validation Rules

### Schema Validation (Backend)

The backend validates the payload using a **dynamically generated Zod schema** based on the form section definition:

1. **Load Form Schema** → Find `generated_policies` section
2. **Extract Field Definitions**:
   - `policy_number`: `text`, required
   - `cover_amount`: `numeric`, required, readonly
   - `plan_type`: `text`, required, readonly
   - `policy_status`: `dropdown`, required, options from `policy_status` category
3. **Build Zod Schema**:
   ```typescript
   z.array(z.object({
     policy_number: z.string().min(1),
     cover_amount: z.number(),
     plan_type: z.string().min(1),
     policy_status: z.string().refine(v => ['draft', 'submitted', ...].includes(v))
   }))
   ```
4. **Validate Payload** → Return 400 if validation fails

---

## Database Schema

### Table: `application_section_answers`

```sql
CREATE TABLE application_section_answers (
  id BIGINT IDENTITY(1,1) PRIMARY KEY,
  application_id BIGINT NOT NULL,
  section_key NVARCHAR(255) NOT NULL,
  section_data NTEXT NOT NULL,  -- JSON stringified array/object
  created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
  updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
  
  CONSTRAINT uq_application_section 
    UNIQUE (application_id, section_key),
  
  CONSTRAINT fk_application_section_app
    FOREIGN KEY (application_id) 
    REFERENCES applications(id) 
    ON DELETE CASCADE
);

-- Index for fast lookups
CREATE INDEX idx_application_section_app_id 
  ON application_section_answers(application_id);

CREATE INDEX idx_application_section_key 
  ON application_section_answers(section_key);
```

---

## Query Functions Used

### `QApplications.getApplicationSectionAnswer()`

**Location**: `backend/src/queries/applications.ts`

**Query**:
```sql
SELECT TOP 1 id FROM application_section_answers 
WHERE application_id = @0 AND section_key = @1
```

**Purpose**: Check if section already exists (for upsert logic)

---

### `QApplications.updateApplicationSectionAnswer()`

**Location**: `backend/src/queries/applications.ts`

**Query**:
```sql
UPDATE application_section_answers 
SET section_data = @0, updated_at = GETUTCDATE() 
WHERE application_id = @1 AND section_key = @2
```

**Purpose**: Update existing section data

---

### `QApplications.insertApplicationSectionAnswer()`

**Location**: `backend/src/queries/applications.ts`

**Query**:
```sql
INSERT INTO application_section_answers 
(application_id, section_key, section_data, created_at, updated_at) 
VALUES (@0, @1, @2, GETUTCDATE(), GETUTCDATE())
```

**Purpose**: Insert new section data

---

## Policy Number Lifecycle

### 1. **Initial Generation** (Frontend)
- Format: `TEMP-FC-{timestamp}-{index}`
- Example: `TEMP-FC-1705152345678-1`
- Generated when cover amount is selected
- Stored in local state (`sectionDataMap`)

### 2. **First Save** (Backend)
- TEMP policy numbers saved to database
- Still marked as temporary (can be edited)

### 3. **User Editing** (Frontend)
- User can edit `policy_number` field inline in table
- Can replace TEMP numbers with actual policy numbers
- Changes saved on "Save" button click

### 4. **Submission** (Backend)
- Policy status updated: `'draft'` → `'submitted'`
- Policy numbers remain as-is (TEMP or actual)

### 5. **Final Policy Numbers** (Post-Submission)
- Actual policy numbers may be assigned by backend system
- Typically via admin/orchestration processes
- Not part of this endpoint's responsibility

---

## Error Scenarios

### 1. **Validation Failure**

**Cause**: Invalid data structure or field values

**Example**:
```json
{
  "error": "validation_failed",
  "details": {
    "0": {
      "cover_amount": {
        "_errors": ["Expected number, received string"]
      }
    }
  }
}
```

**Frontend Handling**: Shows error message, prevents save

---

### 2. **Application Not Found**

**Cause**: Invalid `applicationId` or user doesn't own application

**Response**: `404 { error: "application_not_found" }`

---

### 3. **Section Not Found**

**Cause**: Section key doesn't exist in form schema

**Response**: `404 { error: "section_not_found" }`

---

### 4. **Status Check Failed**

**Cause**: Application status is not DRAFT, RETURNED, or APPLICATION

**Response**: `409 { error: "application_not_editable" }`

---

### 5. **Rate Limit Exceeded**

**Cause**: Too many requests (>20/min)

**Response**: `429 { error: "Too many requests, please try again later." }`

---

## Security & Authorization

### Middleware Chain

1. **`requireAuth`**: User must be logged in
2. **`verifyApplicationOwnership`**: 
   - Regular users: Must own application (`application.user_id === req.user.id`)
   - Agents: Application must belong to their client (`client.onboarded_by_agent_id === req.user.id`)
3. **`verifyApplicationStatus`**: Only DRAFT, RETURNED, APPLICATION can be edited
4. **`requireAgentOrOwner`**: User must be agent or application owner
5. **`skipKycForAgents`**: Skip KYC requirements for agent-submitted applications

### Audit Logging

Every section save is logged:
```typescript
await audit({
  actorId: req.user!.id,
  action: 'section.save',
  resourceType: 'application',
  resourceId: String(applicationId),
  applicationId: String(applicationId),
  ip: req.ip,
  meta: { 
    sectionKey: 'generated_policies',
    itemsCount: 2 
  }
});
```

---

## Related Features

### 1. **Policy Split Preview**

**Location**: `policy_split_preview` section in form schema

**Purpose**: Shows user how cover amount will be split before policies are generated

**Fields**:
- `total_policies_count`: Number of policies to be created
- `policy_breakdown`: Human-readable breakdown (e.g., "Policy 1: N$30,000, Policy 2: N$20,000")

**Update Trigger**: Same `useEffect` that generates policies (line 1716-1720)

---

### 2. **Premium Calculation**

**Location**: `frontend/src/pages/AgentApplicationWizardPage.tsx` (line 1822-1920)

**Purpose**: Calculates monthly premium for all policies combined

**Service**: `funeralPremiumService.ts` (backend)

**Update Trigger**: Separate `useEffect` watching form data changes

---

### 3. **CSV Export**

**Location**: `backend/src/services/funeralCoverExportTransformer.ts`

**Purpose**: Generates CSV export with one row per policy

**Extraction**: `extractPolicies()` function (line 243-254)

---

## Testing Checklist

- [ ] Generate policies for Individual plan (N$50,000 → 2 policies)
- [ ] Generate policies for Family plan (N$60,000 → 2 policies)
- [ ] Generate policies for Extended plan (N$75,000 → 4 policies)
- [ ] Edit policy numbers inline in table
- [ ] Save policies to backend
- [ ] Verify policies persist on page reload
- [ ] Verify policies update status on submission
- [ ] Verify policies appear in CSV export
- [ ] Test validation errors (invalid data types)
- [ ] Test authorization (unauthorized user)
- [ ] Test rate limiting

---

## Troubleshooting

### Policies Not Generating

**Check**:
1. Is product key `'funeral_cover'`?
2. Is cover amount > 0?
3. Is plan type selected (individual/family/extended)?
4. Check browser console for errors in `useEffect`

---

### Policies Not Saving

**Check**:
1. Is `applicationId` set?
2. Check network tab for PUT request to `/api/applications/:id/section/generated_policies`
3. Check response status (should be 200)
4. Check backend logs for validation errors
5. Verify user has permission (agent or owner)

---

### Policies Disappearing on Reload

**Check**:
1. Are policies actually saved to database?
2. Check `application_section_answers` table:
   ```sql
   SELECT * FROM application_section_answers 
   WHERE application_id = 173 
   AND section_key = 'generated_policies';
   ```
3. Check frontend `useEffect` that loads sections (line 1559-1601)

---

## Future Enhancements

### Potential Improvements

1. **Real Policy Number Assignment**: Integrate with policy management system to assign actual policy numbers automatically
2. **Policy Validation**: Validate policy numbers against external system before save
3. **Bulk Policy Operations**: Add/remove policies in bulk
4. **Policy History**: Track policy number changes over time
5. **Policy Status Workflow**: Add more statuses (e.g., 'pending_activation', 'active', 'cancelled')

---

**Document Version**: 1.0  
**Last Updated**: 2026-01-13  
**Related Docs**: 
- [SQL Migration Test Cases](./SQL_MIGRATION_TEST_CASES.md)
- [Application Form Consolidation Plan](./APPLICATION_FORM_CONSOLIDATION_PLAN.md)
