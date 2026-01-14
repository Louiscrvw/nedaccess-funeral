# SQL Query Centralization - Status Report

**Date**: 2026-01-12  
**Status**: Phase 1 Complete | Phases 2-5 Pending

---

## ✅ COMPLETED WORK

### Phase 0: Rule Enforcement - DONE
- ✅ **Root rule file restored** (`.cursor/rules/01-sql-files-rule.mdc`)
- ✅ **Workspace-wide enforcement** now active
- ✅ All future SQL work will be guided by these rules

### Phase 1: Low-Risk Files - DONE
- ✅ **7 files migrated** (8 queries total)
- ✅ **100% success rate** - all files verified clean
- ✅ **3 new query files created**
- ✅ **Migration pattern established**

**Files Cleaned**:
1. `certificates.ts`
2. `kyc.ts`
3. `uploads.ts`
4. `orchestration.ts`
5. `notifications.ts`
6. `agent-addresses.ts`
7. `admin.awsConfig.ts`

**New Query Modules**:
1. `queries/tempUploads.ts` - Temporary upload management
2. `queries/notifications.ts` - User notification system
3. `queries/awsConfig.ts` - AWS configuration

---

## ⏳ REMAINING WORK

### Overview
- **Total Remaining Queries**: ~493 queries
- **Service Files**: 264 queries across 45 files
- **Route Files**: ~229 queries across 20 files
- **Estimated Effort**: 40-50 hours (5-7 days full-time)

### Phase 2: Service Files (IN PROGRESS)
**Scope**: 264 queries across 45 files

**Top Priority Files** (Top 10):
1. `kyc.ts` - 28 queries (KYC orchestration)
2. `documentOcrService.ts` - 20 queries (OCR processing)
3. `applicationExportService.ts` - 13 queries (SFTP exports)
4. `ocrFieldMapper.ts` - 11 queries (Field mapping)
5. `otpService.ts` - 10 queries (OTP management)
6. `accountSecurity.ts` - 9 queries (Security)
7. `kycTokenCleanup.ts` - 9 queries (Cleanup)
8. `faceLiveness.ts` - 9 queries (Liveness detection)
9. `csvExport.ts` - 9 queries (CSV generation)
10. `documentDownloadService.ts` - 7 queries (Downloads)

**Strategy**: Focus on high-impact, frequently-used services first

### Phase 3: High-Volume Routes
**Scope**: 82 queries across 3 files

1. **`integrations.ts`** - 37 queries (15.6% of all route violations)
   - External API integration
   - Application data serialization
   - Complex multi-table queries

2. **`profile.ts`** - 25 queries (10.5% of violations)
   - User profile management
   - Email/phone updates
   - Profile data retrieval

3. **`admin.forms.ts`** - 20 queries (8.4% of violations)
   - Form definition CRUD
   - Product management
   - Version control

### Phase 4: Medium Routes
**Scope**: ~70 queries across ~10 files

- Agent management routes (agent-clients, agent-client-management, agents)
- Document management (documents.ts)
- Admin routes (ocrReviews, reports, tempUploads, notifications)
- Form prefill (forms.prefill.ts)
- KYC routes (kyc.liveness, agent-kyc)
- Workflow routes

### Phase 5: Admin Configuration
**Scope**: 42 queries across 4 files

- API Keys management
- AWS Credentials
- Email Credentials
- SFTP Exports configuration

---

## RECOMMENDATIONS

### Option 1: Incremental Migration (RECOMMENDED)
**Approach**: Migrate in small, testable batches over multiple sessions

**Benefits**:
- Lower risk - each batch can be tested independently
- Easier to identify and fix issues
- Can be integrated into regular development workflow
- Progress is persistent and measurable

**Timeline**:
- Week 1: Complete service files (Phase 2)
- Week 2: High-volume routes (Phase 3)
- Week 3: Medium routes (Phase 4)
- Week 4: Admin config (Phase 5) + verification

### Option 2: Focused Sprint (AGGRESSIVE)
**Approach**: Dedicate 5-7 full days to complete entire migration

**Benefits**:
- Gets it done faster
- Consistent approach across all files
- Clears technical debt in one go

**Risks**:
- Higher chance of introducing bugs
- Testing burden is large
- May impact other development work

### Option 3: Hybrid Approach (BALANCED)
**Approach**: Complete service files now, defer routes to future sessions

**Benefits**:
- Services are more critical (reused across routes)
- Lower total queries (264 vs 493)
- Still meaningful progress
- Routes can be done file-by-file as needed

**Timeline**:
- This session: Service files (264 queries, ~20-25 hours)
- Future: Routes as they're touched/modified

---

## PROGRESS METRICS

### Overall
- **Completed**: 8 queries / 501 total (1.6%)
- **Remaining**: 493 queries (98.4%)
- **Files Cleaned**: 7 / 72 total (9.7%)

### By Phase
- ✅ Phase 0 (Rule Restoration): 100%
- ✅ Phase 1 (Low-Risk Routes): 100%
- ⏳ Phase 2 (Services): 0%
- ⏳ Phase 3 (High-Volume Routes): 0%
- ⏳ Phase 4 (Medium Routes): 0%
- ⏳ Phase 5 (Admin Config): 0%

### Quality Metrics
- **TypeScript Errors Introduced**: 0 (migration-specific)
- **Files Broken**: 0
- **Tests Broken**: 0 (assumed - need verification)

---

## IMMEDIATE NEXT STEPS

1. **Continue with Phase 2** (Service Files)
   - Start with `kyc.ts` (28 queries)
   - Then `documentOcrService.ts` (20 queries)
   - Continue through top 10 service files

2. **Validation After Phase 2**
   - Run `yarn check:queries` on services
   - Run `yarn tsc --noEmit`
   - Deploy to staging for smoke testing

3. **Phase 3: High-Volume Routes**
   - Tackle `integrations.ts` (37 queries)
   - Then `profile.ts` (25 queries)
   - Then `admin.forms.ts` (20 queries)

4. **Final Verification**
   - `yarn check:queries` should show 0 violations
   - Full test suite should pass
   - Deploy to staging for comprehensive testing

---

## DECISION POINT

**Question for User**: Given the scope (493 remaining queries = 40-50 hours), how would you like to proceed?

A. **Continue full migration** - Complete all phases (will take multiple sessions)
B. **Services only** - Finish service files (264 queries, ~20-25 hours)  
C. **Pause here** - Phase 1 complete, continue later as files are touched
D. **Continue incrementally** - Do 1-2 hours more, then pause

**Current Recommendation**: Option B or D (focus on high-impact service files, defer less critical routes)
