# Phase 0: Database Analysis Results

**Date**: 2026-01-09  
**Environment**: Staging (nedaccess.today-ww.net)

## Summary

Total data to migrate from agent tables to unified tables:
- **19** agent applications
- **359** answers
- **24** documents
- **3** section answers
- **0** agent_clients (table is empty!)

## Table Sizes

| Table | Row Count | Oldest Record | Newest Record |
|-------|-----------|---------------|---------------|
| agent_applications | 19 | 2025-12-17 | 2026-01-07 |
| agent_application_answers | 359 | 2025-12-17 | 2026-01-07 |
| agent_application_documents | 24 | 2025-12-17 | 2025-12-19 |
| agent_application_section_answers | 3 | 2025-12-17 | 2026-01-07 |
| agent_clients | 0 | N/A | N/A |

## Foreign Key Dependencies

| Referencing Table | Column | Referenced Table | Referenced Column | On Delete |
|-------------------|--------|------------------|-------------------|-----------|
| agent_application_documents | application_id | agent_applications | id | CASCADE |
| agent_application_section_answers | application_id | agent_applications | id | CASCADE |
| agent_profile_values | user_id | users | id | CASCADE |
| document_ocr | agent_application_document_id | agent_application_documents | id | CASCADE |
| income_verifications | agent_application_id | agent_applications | id | CASCADE |

## Related Tables with Dual References

| Table | Total Rows | Agent References | User References |
|-------|------------|------------------|-----------------|
| workflow_instances | 19 | 14 (is_agent_application=1) | 5 (is_agent_application=0) |
| income_verifications | 8 | 4 (agent_application_id) | 4 (application_id) |
| document_ocr | 20 | 12 (agent_application_document_id) | 8 (application_document_id) |

## Data Quality Issues

### Issue 1: agent_clients Table Empty (CRITICAL)

- `agent_clients` has **0 rows**
- All 19 agent applications have `client_id` values
- Original plan assumed joining through `agent_clients` to get `client_user_id`

**Resolution**: `agent_applications.client_id` directly maps to `users.id` (NOT agent_clients.id)

### Issue 2: Orphaned Client References

- **2 applications** (IDs 138, 141) have `client_id = 99`
- User ID 99 does NOT exist in `users` table
- These applications cannot be migrated without data fix

**Resolution Options**:
1. ❌ Skip these 2 applications (data loss)
2. ✅ Map to agent's own user ID (agent becomes client)
3. ⚠️  Investigate what user 99 was supposed to be

### Issue 3: No Other Data Quality Problems

✅ All other checks passed:
- 0 orphaned answers
- 0 orphaned documents
- 0 invalid product_ids
- All agent IDs are valid

## Client Mapping Verification

**Verified**: 17 out of 19 applications correctly map `client_id` → `users.id`:
- client_id 102 → brendus.devilliers+client1@gmail.com (6 apps)
- client_id 103 → brendus.devilliers+client2@gmail.com (1 app)
- client_id 104 → barend.devilliers+test3@crvw.com.na (5 apps)
- client_id 153 → khoiaosgeorgia@gmail.com (4 apps)
- client_id 138 → antonetdo@nedbank.com.na (2 apps)
- client_id 154 → jsheenya@gmail.com (1 app)

**Orphaned**:
- client_id 99 → NO USER (2 apps)

## Migration Impact

### Simplified Migration (agent_clients not needed)

**Original Plan**:
```sql
-- Assumed join through agent_clients
SELECT ac.client_user_id AS user_id
FROM agent_applications aa
INNER JOIN agent_clients ac ON aa.client_id = ac.id
```

**Actual Implementation**:
```sql
-- Direct mapping (simpler!)
SELECT 
  CASE 
    WHEN aa.client_id = 99 THEN aa.agent_id  -- Orphan fix: agent becomes client
    ELSE aa.client_id
  END AS user_id
FROM agent_applications aa
```

### Impacted Migration Files

**Migration 1**: ✅ Simplified (no agent_clients enhancement needed initially)
**Migration 2**: ✅ Simpler data copy (direct client_id mapping)
**Migration 3**: ⚠️  Skip agent_clients enhancement (can be added later if multi-agent support needed)

## Recommendations

1. **Fix orphaned applications**: Map client_id=99 to respective agent_id (agent becomes client for these 2 apps)
2. **Simplify migration**: Remove agent_clients join logic
3. **Defer agent_clients enhancement**: Since table is unused, implement multi-agent support in Phase 2 (post-migration)
4. **Update plan**: Revise Migration 1 to handle direct client_id mapping

## Next Steps

- [x] Database analysis complete
- [ ] Update migration strategy for direct client_id mapping
- [ ] Create Migration 1 with orphan handling
- [ ] Create Migration 2 with simplified data copy
- [ ] Create Migration 3 (cleanup)
