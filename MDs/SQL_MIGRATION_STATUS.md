# SQL Query Migration Status - Dec 17, 2025

## 🎯 Original Plan

**Goal**: Centralize all inline SQL queries from `routes/` and `services/` into `backend/src/queries/` folder for better maintainability and architectural consistency.

**Approach**: Phased migration in batches to minimize risk and enable testing between batches.

## ✅ COMPLETED WORK (116 queries across 9 files)

### Phase 0: Infrastructure
- ✅ Restored workspace-wide SQL rules file: `.cursor/rules/01-sql-files-rule.mdc`

### Phase 1: Low-Risk Routes (7 files, ~8 queries)
- ✅ Migrated route files with 1-5 queries each
- ✅ Created new query modules: `tempUploads.ts`, `notifications.ts`, `awsConfig.ts`

### Phase 2: Service Files - Batch 1 (59 queries)
1. ✅ `kyc.ts` - 28 queries → `queries/kycSessions.ts`
2. ✅ `documentOcrService.ts` - 20 queries → `queries/documents.ts`
3. ✅ `ocrFieldMapper.ts` - 11 queries → `queries/documents.ts`

### Phase 2: Service Files - Batch 2 (28 queries)
4. ✅ `faceLiveness.ts` - 9 queries (already migrated)
5. ✅ `otpService.ts` - 10 queries (already migrated)
6. ✅ `accountSecurity.ts` - 9 queries → `queries/securityEvents.ts`

### Phase 2: Service Files - Batch 3 (29 queries)
7. ✅ `applicationExportService.ts` - 13 queries → `queries/sftpExports.ts` + `applications.ts`
8. ✅ `kycTokenCleanup.ts` - 9 queries → `queries/kycSessions.ts` + `users.ts`
9. ✅ `documentDownloadService.ts` - 7 queries → `queries/documents.ts` + `applications.ts`

**Total Migrated: 116 queries**

## ⚠️ CRITICAL ERRORS TO FIX

### 1. `src/queries/documents.ts` - SYNTAX ERROR (lines 135-136)
**Problem**: Broken JSDoc comments (missing `/**` opening)
```
Line 135:  * @param documentId - Document ID
Line 136:  * @param isAgentApplication - Whether this is an agent application document
```
**Fix**: Add proper JSDoc opening `/**` or remove orphaned comment lines

### 2. `src/queries/applications.ts` - DUPLICATE FUNCTIONS
**Problem**: `getUserIdFromApplication` declared twice (lines 670 and 1141)
**Fix**: Remove duplicate at line 1141 (lines 1141-1146):
```typescript
export async function getUserIdFromApplication(applicationId: number) {
	return runQuery<any>(
		`SELECT TOP 1 user_id FROM applications WHERE id = @0`,
		[applicationId]
	);
}
```
Keep the one at line 670 which has UNION with agent_applications.

### 3. `src/queries/documents.ts` - DUPLICATE FUNCTION  
**Problem**: `getApplicationDocumentById` declared twice (lines 10 and 472)
**Fix**: Remove duplicate at line 472

### 4. `src/services/documentDownloadService.ts` - UNDEFINED VARIABLE
**Lines 98, 142**: `tableName` not defined
**Fix**: Variable declaration was removed during migration - need to restore it in the scope where it's used

### 5. `src/routes/orchestration.ts` - MISSING FUNCTION
**Line 94**: `verifyAgentOwnsApplication` doesn't exist in `queries/applications`
**Fix**: This function exists but may have wrong name or signature

## 🔧 NEW QUERY MODULES CREATED
- `queries/sftpExports.ts` - SFTP export operations (9 functions)
- `queries/securityEvents.ts` - Security/lockout tracking (7 functions)  
- `queries/otpCodes.ts` - OTP management (already existed)
- Expanded existing: `kycSessions.ts`, `documents.ts`, `applications.ts`, `users.ts`

## ⏳ REMAINING WORK

### 1. Fix Critical Errors (MUST DO FIRST)
- Fix `documents.ts` syntax error (lines 1-3, 135-136)
- Remove duplicate `getUserIdFromApplication` from `applications.ts` (line 1141)
- Remove duplicate `getApplicationDocumentById` from `documents.ts` (line 472)  
- Fix `documentDownloadService.ts` undefined `tableName` variables
- Fix `orchestration.ts` missing function reference

### 2. Complete Final File
- **csvExport.ts** - 9 queries (complex dynamic SQL with filters)
  - This file builds queries dynamically based on filters
  - May require parameterized query functions or query builder approach
  - Consider marking as "deferred" since it's export-only functionality

### 3. Verification
- Run `yarn tsc --noEmit` - must pass with 0 errors
- Run `yarn check:queries` - verify 0 inline SQL violations remain
- Test key workflows (KYC, applications, OCR)

### 4. Documentation
- Update `SQL_MIGRATION_PROGRESS.md` with final stats
- Document any remaining edge cases or technical debt

## 📊 Overall Progress

**Phase 2 Service Files**: 9/10 files complete (90%)
**Total Queries Migrated**: 116 queries
**Remaining**: 1 file (csvExport.ts) + bug fixes

## 🚀 Quick Fix Commands

```powershell
# Fix documents.ts syntax (line 135-136)
# Read line 130-140 and fix broken comment block

# Fix applications.ts duplicate (line 1141-1146)
# Remove the second getUserIdFromApplication function

# Verify compilation
cd backend
yarn tsc --noEmit

# Check for remaining SQL violations
yarn check:queries
```

## 💡 Recommendations for Next Session

1. **FIRST**: Fix the 5 critical TypeScript errors listed above
2. **THEN**: Decide on csvExport.ts approach:
   - Option A: Create flexible parameterized query functions
   - Option B: Use query builder pattern
   - Option C: Mark as "deferred/special case" with documentation
3. **FINALLY**: Full TypeScript compilation test + functional testing

## 📁 Key Files Modified

**Query Files Created/Expanded**:
- `queries/sftpExports.ts` (NEW)
- `queries/securityEvents.ts` (expanded)
- `queries/kycSessions.ts` (expanded significantly)
- `queries/documents.ts` (expanded significantly)
- `queries/applications.ts` (expanded significantly)
- `queries/users.ts` (expanded)
- `queries/index.ts` (updated exports)

**Service Files Migrated**:
- `services/kyc.ts`
- `services/documentOcrService.ts`
- `services/ocrFieldMapper.ts`
- `services/accountSecurity.ts`
- `services/applicationExportService.ts`
- `services/kycTokenCleanup.ts`
- `services/documentDownloadService.ts`

## ⚠️ Known Issues

1. Syntax errors in `documents.ts` from broken append operations
2. Duplicate functions from multiple append operations  
3. Some initialization checks (`AppDataSource.isInitialized`) still present in files
4. `csvExport.ts` has complex dynamic SQL that needs special handling

---

**Status**: 90% complete, blocked by syntax errors that must be fixed before continuing.
