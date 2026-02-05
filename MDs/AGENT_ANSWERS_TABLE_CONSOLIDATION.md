# Agent Application Answers Table Consolidation

## Problem Identified

The old `agent_application_answers` table was still receiving data (as recent as February 3, 2026) despite the consolidation effort to use a unified `application_answers` table. This indicated that code was still writing to the old table.

## Root Cause

Several locations in the codebase had conditional logic that checked `isAgentApplication` and routed writes to either:
- `agent_application_answers` (for agent applications) ❌
- `application_answers` (for user applications) ✅

This violated the consolidation principle of using a single unified table.

## Changes Made

### 1. Query Function Removed
**File:** `backend/src/queries/applicationAnswers.ts`
- ✅ Removed `upsertAgentApplicationAnswer()` function entirely
- ✅ Updated `getApplicationScalarAnswers()` to remove `tableName` parameter and always use `application_answers`

### 2. Write Operations Fixed (4 locations)

#### `backend/src/routes/admin.ts` (3 fixes)

**Location 1 (~line 1049):**
```typescript
// BEFORE
if (result.isAgentApplication) {
  await QApplicationAnswers.upsertAgentApplicationAnswer(params.data.id, 'app.status', val);
} else {
  await QApplicationAnswers.upsertApplicationAnswer(params.data.id, 'app.status', val);
}

// AFTER
await QApplicationAnswers.upsertApplicationAnswer(params.data.id, 'app.status', val);
```

**Location 2 (~line 1164):**
```typescript
// BEFORE
if (isAgentApplication) {
  await QApplicationAnswers.upsertAgentApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
} else {
  await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
}

// AFTER
await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
```

**Location 3 (~line 1581):**
```typescript
// BEFORE
if (result.isAgentApplication) {
  await QApplicationAnswers.upsertAgentApplicationAnswer(params.data.id, 'app.status', val);
} else {
  await QApplicationAnswers.upsertApplicationAnswer(params.data.id, 'app.status', val);
}

// AFTER
await QApplicationAnswers.upsertApplicationAnswer(params.data.id, 'app.status', val);
```

#### `backend/src/routes/integrations.ts` (~line 417)
```typescript
// BEFORE
if (isAgentApplication) {
  await QApplicationAnswers.upsertAgentApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
} else {
  await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
}

// AFTER
await QApplicationAnswers.upsertApplicationAnswer(applicationId, 'admin_decision.admin_notes', JSON.stringify(notes));
```

### 3. Read Operations Fixed (3 locations)

#### `backend/src/routes/admin.ts` (~line 1919)
```typescript
// BEFORE
answersTable = 'agent_application_answers';

// AFTER
answersTable = 'application_answers';
```

#### `backend/src/services/applicationExportService.ts` (~line 127)
```typescript
// BEFORE
const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';

// AFTER
const answersTable = 'application_answers'; // Unified table for all applications
```

#### `backend/src/services/applicationDownloadService.ts` (~line 110)
```typescript
// BEFORE
const answersTable = result.isAgentApplication ? 'agent_application_answers' : 'application_answers';

// AFTER
const answersTable = 'application_answers'; // Unified table for all applications
```

## Migration Tools Created

### 1. Database Migration
**File:** `backend/src/migrations/ops/20260204000001-MigrateAgentAnswersToUnified.ts`

This migration will:
- ✅ Count records in old table
- ✅ Use `MERGE` to migrate data to `application_answers` (handles duplicates)
- ✅ Update existing records if source is newer
- ✅ Archive old table for safety
- ✅ Keep original table for manual verification

**Run with:**
```bash
cd backend
yarn migrate:ops
```

### 2. Verification Script
**File:** `backend/src/scripts/verifyAgentAnswersMigration.ts`

This script will:
- ✅ Count records in old table
- ✅ Count migrated records
- ✅ Find records not yet migrated
- ✅ Show recent data samples
- ✅ Check for duplicates
- ✅ Provide clear next steps

**Run with:**
```bash
cd backend
yarn verify:agent-answers
```

## Deployment Steps

### 1. Verify Current State (Before Changes)
```bash
cd backend
yarn verify:agent-answers
```

This will show you:
- How many records exist in `agent_application_answers`
- Sample of recent data
- Any duplicates

### 2. Deploy Code Changes

**Staging:**
```powershell
cd backend
.\deploy-staging.ps1
```

**Production (when ready):**
```powershell
cd backend
.\deploy-production.ps1
```

### 3. Run Data Migration
```bash
# On the server (after deployment)
cd /var/www/backend-staging/current
yarn migrate:ops
```

The migration will:
- Archive old data to `_archived_agent_application_answers_YYYY-MM-DD`
- Migrate all data to `application_answers`
- Keep original table for verification

### 4. Verify Migration
```bash
# On the server
cd /var/www/backend-staging/current
yarn verify:agent-answers
```

Expected output:
```
Old table (agent_application_answers): 13855 records
Migrated to new table: 13855 records
Not yet migrated: 0 records

✅ All records have been migrated successfully!
✅ Safe to drop the agent_application_answers table
```

### 5. Drop Old Table (After Verification)

**⚠️ Only after confirming migration is successful!**

```sql
-- On the database server
USE nedaccess;
DROP TABLE agent_application_answers;
```

## Verification Queries

### Check if old table still exists:
```sql
SELECT COUNT(*) as count 
FROM INFORMATION_SCHEMA.TABLES 
WHERE TABLE_NAME = 'agent_application_answers';
```

### Find records in old table:
```sql
SELECT TOP 10 * 
FROM agent_application_answers 
ORDER BY updated_at DESC;
```

### Verify records exist in new table:
```sql
SELECT COUNT(*) as migrated_count 
FROM application_answers aa
WHERE EXISTS (
    SELECT 1 FROM agent_application_answers aaa
    WHERE aaa.application_id = aa.application_id 
        AND aaa.field_key = aa.field_key
);
```

### Check for records not yet migrated:
```sql
SELECT COUNT(*) as not_migrated_count
FROM agent_application_answers aaa
WHERE NOT EXISTS (
    SELECT 1 FROM application_answers aa
    WHERE aa.application_id = aaa.application_id 
        AND aa.field_key = aaa.field_key
);
```

## Impact Assessment

### ✅ What Will Continue Working
- All existing applications (both agent and user) ✅
- Status updates ✅
- Admin notes ✅
- Application exports ✅
- Application downloads ✅
- CSV exports ✅

### 🔄 What Changes
- All new data goes to `application_answers` table ✅
- No more conditional logic based on `isAgentApplication` ✅
- Simplified codebase ✅

### ⚠️ What to Monitor
- After deployment, monitor `agent_application_answers` table should receive NO new data
- Verify `application_answers` table receives all new records
- Check application workflows still function correctly

## Rollback Plan

If issues are discovered after deployment:

### 1. Rollback Code
```bash
# On server
cd /var/www/backend-staging
rm -f current
ln -s releases/PREVIOUS_RELEASE current
pm2 restart backend-staging
```

### 2. Restore Data (if needed)
```sql
-- If you dropped the table and need to restore
SELECT * 
INTO agent_application_answers
FROM _archived_agent_application_answers_YYYY-MM-DD;
```

## Success Criteria

✅ **Before marking as complete:**
1. All code changes deployed
2. Migration script run successfully
3. Verification script confirms 100% migration
4. No new data appearing in `agent_application_answers`
5. All application workflows tested
6. Production deployment completed (after staging verification)

## Related Documentation

- `MDs/MIGRATION_STATUS_REPORT.md` - Original consolidation plan
- `backend/src/queries/README.md` - Query structure guidelines
- `.cursor/rules/01-sql-files-rule.mdc` - SQL query rules

---

**Date:** February 4, 2026  
**Status:** Code changes complete, ready for deployment and migration  
**Next Step:** Deploy to staging and run migration
