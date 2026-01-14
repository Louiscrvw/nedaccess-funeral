# SQL Query Migration Progress

**Last Updated**: 2026-01-12

## Phase 1: Low-Risk Files - ✅ **COMPLETED**

**Goal**: Migrate 7 files with 1-2 queries each to establish migration pattern

### Files Migrated (7 files, 8 queries)

| File | Queries | Status | Query Files Created/Updated |
|------|---------|--------|------------------------------|
| `certificates.ts` | 1 | ✅ CLEAN | `queries/certificates.ts` (added `getKycCertificateDocument`) |
| `kyc.ts` | 1 | ✅ CLEAN | Used existing `queries/applications.ts` |
| `uploads.ts` | 1 | ✅ CLEAN | Created `queries/tempUploads.ts` |
| `orchestration.ts` | 1 | ✅ CLEAN | `queries/applications.ts` (added `verifyAgentOwnsApplication`) |
| `notifications.ts` | 2 | ✅ CLEAN | Created `queries/notifications.ts` |
| `agent-addresses.ts` | 1 | ✅ CLEAN | Used existing `queries/users.ts` |
| `admin.awsConfig.ts` | 1 | ✅ CLEAN | Created `queries/awsConfig.ts` |

### New Query Files Created

1. **`queries/tempUploads.ts`** - Temporary upload management
2. **`queries/notifications.ts`** - User notifications
3. **`queries/awsConfig.ts`** - AWS configuration management

### Query Files Updated

1. **`queries/certificates.ts`** - Added `getKycCertificateDocument()`
2. **`queries/applications.ts`** - Added `verifyAgentOwnsApplication()`

### Verification

```bash
# Phase 1 files now show NO violations:
✅ certificates.ts - CLEAN
✅ kyc.ts - CLEAN
✅ uploads.ts - CLEAN
✅ orchestration.ts - CLEAN
✅ notifications.ts - CLEAN
✅ agent-addresses.ts - CLEAN
✅ admin.awsConfig.ts - CLEAN
```

**Progress**: 8 queries migrated out of ~237 route queries (3.4%)

---

## Remaining Work

### Phase 2: Service Files (Next)
**Estimated**: 264 queries across 45 service files  
**Top Files**:
- `kyc.ts` (28 queries)
- `documentOcrService.ts` (20 queries)
- `applicationExportService.ts` (13 queries)

### Phase 3: Medium Routes
**Estimated**: ~38 queries across 6 files  
**Files**: workflow.applications, admin.notifications, admin.tempUploads, forms.prefill, agent-kyc, kyc.liveness

### Phase 4: High-Volume Routes
**Estimated**: 82 queries across 3 files  
**Files**:
- `integrations.ts` (37 queries) - LARGEST FILE
- `profile.ts` (25 queries)
- `admin.forms.ts` (20 queries)

### Phase 5: Remaining Routes
**Estimated**: ~107 queries  
**Files**: Agent routes, document management, admin config, reports, etc.

**Total Remaining**: ~229 route queries + 264 service queries = **493 queries**

---

## Key Learnings from Phase 1

### Migration Pattern Established

```typescript
// 1. Create query function in queries/*.ts
export async function functionName(param: Type): Promise<ResultType[]> {
  return runQuery<ResultType[]>('SELECT ...', [param]);
}

// 2. Export from queries/index.ts
export * as moduleName from './moduleName';

// 3. Replace in route
const QModule = (await import('../queries')).moduleName;
const result = await QModule.functionName(param);

// 4. Remove AppDataSource import if no longer used
```

### Common Patterns Identified

1. **User verification queries** → `queries/users.ts`
2. **Application lookups** → `queries/applications.ts`
3. **Document operations** → `queries/documents.ts` or new domain files
4. **Configuration CRUD** → New `adminConfig.ts` for admin routes

### TypeScript Patterns

- Use `(await import('../queries')).moduleName` for dynamic imports (avoids syntax errors)
- Ensure `Number()` conversion where needed for user IDs
- Remove `AppDataSource.isInitialized` checks (runQuery handles it)
- Remove `AppDataSource` imports when no longer needed

---

## Next Steps

Starting Phase 2: Service Files Migration (targeting top 10 service files first)
