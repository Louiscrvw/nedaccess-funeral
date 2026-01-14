# Critical Fixes Needed - SQL Migration

## 🚨 BLOCKING ERRORS (Must fix to compile)

### 1. `src/queries/documents.ts` - Broken JSDoc Comments

**Error**: Lines 135-136 have orphaned comment text without opening `/**`

**Location**: Lines 135-136 (and possibly lines 3-5)

**Current (BROKEN)**:
```typescript
 * @param documentId - Document ID
 * @param isAgentApplication - Whether this is an agent application document
```

**Fix**: Read lines 1-150 of `documents.ts` and find ALL orphaned comment blocks. Either:
- Remove the orphaned lines entirely, OR
- Add proper `/**` opening if they belong to a function below them

**Command to locate**:
```powershell
Get-Content src\queries\documents.ts | Select-Object -First 150 | ForEach-Object -Begin { $i = 1 } -Process { "$i`: $_"; $i++ }
```

---

### 2. `src/queries/applications.ts` - Duplicate Function

**Error**: `getUserIdFromApplication` declared twice (lines 670 and 1141)

**Keep**: Line 670 version (has UNION with agent_applications)
```typescript
export async function getUserIdFromApplication(applicationId: number) {
	return runQuery<any>(
		'SELECT user_id FROM applications WHERE id=@0 UNION SELECT client_id FROM agent_applications WHERE id=@0',
		[applicationId]
	);
}
```

**Remove**: Lines 1141-1146 (duplicate without UNION)
```typescript
export async function getUserIdFromApplication(applicationId: number) {
	return runQuery<any>(
		`SELECT TOP 1 user_id FROM applications WHERE id = @0`,
		[applicationId]
	);
}
```

---

### 3. `src/queries/documents.ts` - Another Duplicate Function

**Error**: `getApplicationDocumentById` declared twice (lines 10 and 472)

**Command to verify**:
```powershell
Select-String -Path "src\queries\documents.ts" -Pattern "^export async function getApplicationDocumentById" | Select-Object LineNumber, Line
```

**Fix**: Keep the FIRST one (line 10), remove the second one (line 472 and following ~10 lines)

---

### 4. `src/services/documentDownloadService.ts` - Undefined Variable

**Error**: Lines 98 and 142 - `tableName` is not defined

**Cause**: During migration, the variable declaration was removed but usage wasn't updated

**Location 1** (around line 95-100):
```typescript
const { documents: QDocs, applications: QApps } = await import('../queries');
const rows = await QDocs.getApplicationDocumentById(id, tableName); // ERROR: tableName undefined
```

**Fix**:
```typescript
const { documents: QDocs, applications: QApps } = await import('../queries');
const tableName = 'application_documents'; // ADD THIS LINE
const rows = await QDocs.getApplicationDocumentById(id, tableName);
```

**Location 2** (around line 140-145): Same fix, but use `'agent_application_documents'`

---

### 5. `src/routes/orchestration.ts` - Missing Function

**Error**: Line 94 - `verifyAgentOwnsApplication` doesn't exist

**Investigation needed**:
```powershell
Select-String -Path "src\queries\applications.ts" -Pattern "verifyAgentOwnsApplication"
Select-String -Path "src\routes\orchestration.ts" -Pattern "verifyAgentOwnsApplication" -Context 2,2
```

Either:
- Function was renamed during migration
- Function signature is wrong
- Import path is wrong

---

## 🔧 HOW TO FIX (Step-by-step)

### Step 1: Fix documents.ts syntax error
```powershell
cd c:\devs\NedAccess\NedAccess\backend

# Read the broken areas
Get-Content src\queries\documents.ts | Select-Object -Skip 1 -First 10
Get-Content src\queries\documents.ts | Select-Object -Skip 133 -First 10
Get-Content src\queries\documents.ts | Select-Object -Skip 469 -First 10

# Then manually remove orphaned comment lines
# Look for lines starting with " * " without a "/**" before them
```

### Step 2: Remove duplicate getUserIdFromApplication
```powershell
# Edit src/queries/applications.ts
# Delete lines 1141-1146 (the duplicate function)
# Keep the version at line 670
```

### Step 3: Remove duplicate getApplicationDocumentById
```powershell
# Edit src/queries/documents.ts  
# Find line 472, delete the duplicate function (~10 lines)
```

### Step 4: Fix documentDownloadService.ts
```powershell
# Edit src/services/documentDownloadService.ts
# Line ~97: Add: const tableName = 'application_documents';
# Line ~140: Add: const tableName = 'agent_application_documents';
```

### Step 5: Fix orchestration.ts
```powershell
# Check if function exists with different name:
Select-String -Path "src\queries\applications.ts" -Pattern "agent.*owns.*application" -CaseSensitive:$false
# Then update orchestration.ts line 94 accordingly
```

### Step 6: Verify compilation
```powershell
yarn tsc --noEmit
# Should have 0 errors related to migration files
```

---

## 📊 Migration Statistics

| Metric | Count |
|--------|-------|
| **Service files migrated** | 9 / 10 |
| **Queries migrated** | 116 |
| **New query modules** | 3 (sftpExports, securityEvents, otpCodes) |
| **Expanded query modules** | 6 (kycSessions, documents, applications, users, identities, products) |
| **Completion percentage** | 90% |

## 🔄 Remaining Work

1. **Fix 5 critical TypeScript errors** (documented above)
2. **Migrate csvExport.ts** (9 queries with complex dynamic SQL)
3. **Run full TypeScript check** (`yarn tsc --noEmit`)
4. **Run SQL violation check** (`yarn check:queries`)
5. **Integration testing** (KYC flow, application workflow, OCR)

## 🎯 csvExport.ts Challenge

This file has complex dynamic SQL with filters:
- Dynamic WHERE clauses based on optional filters (status, productKey, dateRange, agentId)
- Joins agent_applications and regular applications
- Builds query strings programmatically

**Options**:
1. **Parameterized functions** - Create query functions with optional parameters
2. **Query builder** - Use TypeORM query builder for dynamic queries
3. **Leave as-is** - Document as special case (export-only, low risk)

**Recommended**: Option 1 - Create flexible query functions like:
```typescript
export async function getApplicationsForExport(filters: {
  status?: string[];
  productKey?: string;
  dateRange?: { from: Date; to: Date };
  agentId?: number;
})
```

---

## 🛠️ Files Currently Broken

1. `src/queries/documents.ts` - Syntax errors (can't compile)
2. `src/queries/applications.ts` - Duplicate function (can't compile)
3. `src/services/documentDownloadService.ts` - Undefined variable (can't compile)
4. `src/routes/orchestration.ts` - Missing function (can't compile)

**None of these files will compile until errors are fixed.**

---

## ✨ Migration Patterns Established

### Pattern 1: Simple Query Function
```typescript
// In queries/module.ts
export async function getSomething(id: number) {
  return runQuery<any>(
    'SELECT * FROM table WHERE id=@0',
    [id]
  );
}

// In service/route file
const { module: QModule } = await import('../queries');
const result = await QModule.getSomething(id);
```

### Pattern 2: Dynamic Table Name
```typescript
export async function getFromTable(id: number, tableName: string) {
  return runQuery<any>(
    `SELECT * FROM ${tableName} WHERE id=@0`,
    [id]
  );
}
```

### Pattern 3: Transaction Support
```typescript
export async function updateWithTransaction(
  id: number,
  data: any,
  runner?: QueryRunner
) {
  return runQuery<any>(
    'UPDATE table SET field=@1 WHERE id=@0',
    [id, data],
    runner
  );
}
```

---

## 📝 Next Steps for Fresh Session

1. **Read this file** to understand current state
2. **Fix the 5 critical errors** listed above (should take ~10 minutes)
3. **Verify compilation**: `yarn tsc --noEmit`
4. **Migrate csvExport.ts** using established patterns
5. **Final verification**: Run `yarn check:queries`
6. **Update** `SQL_MIGRATION_PROGRESS.md` with completion summary

---

**Generated**: Dec 17, 2025
**Status**: 90% complete, blocked by syntax/duplicate errors
**Next Action**: Fix the 5 critical errors, then complete csvExport.ts migration
