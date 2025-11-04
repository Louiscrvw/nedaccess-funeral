# Agent Application Document Upload Fix

**Date:** 2025-11-04  
**Status:** ✅ DEPLOYED

## Problem Summary

Document uploads to agent applications were failing with `404 Not Found` error. The temp upload step (`POST /uploads`) worked correctly, but the document registration step (`POST /applications/:id/documents`) failed at the middleware authorization level.

## Root Cause

The `requireOwnerOrRole()` middleware in `backend/src/middleware/auth.ts` and `requireAgentOrOwner()` middleware in `backend/src/middleware/agent.ts` were querying the wrong column when checking agent application ownership:

```sql
-- WRONG (before fix)
SELECT TOP 1 user_id FROM agent_applications WHERE id = @0
```

The `agent_applications` table has `client_id` column (not `user_id`), which caused the query to fail with 0 rows, resulting in 404 error.

## Table Schema Difference

- **`applications` table**: Uses `user_id` column (owner of application)
- **`agent_applications` table**: Uses `client_id` column (client) and `agent_id` column (agent who created it)

## Solution

Fixed both middleware files to check **BOTH** `agent_id` and `client_id` for agent applications:

```sql
-- CORRECT (after fix)
SELECT TOP 1 agent_id, client_id FROM agent_applications WHERE id = @0
```

Then check if the user is either:
- The agent who created the application (`agent_id` matches `req.user.id`)
- OR the client for whom it was created (`client_id` matches `req.user.id`)

This allows both agents and their clients to upload documents.

## Files Changed

1. **`backend/src/middleware/auth.ts`** (lines 75-90)
   - Changed to query both `agent_id` and `client_id`
   - Check if user matches either column
   
2. **`backend/src/middleware/agent.ts`** (lines 34-48)
   - Changed to query both `agent_id` and `client_id`
   - Check if user matches either column

## Expected Flow (After Fix)

1. Frontend uploads file: `POST /uploads` → Returns `tempId` (e.g., 126)
2. Temp stored in: `kyc_documents` table with `doc_key='temp_upload'`
3. Frontend registers document: `POST /applications/:id/documents` with `{tempId, docKey}`
4. Middleware checks ownership:
   - Query `agent_applications` for application ID
   - Get `client_id` (aliased as `user_id`) and verify against `req.user.id`
   - ✅ Pass to document handler
5. Document handler:
   - Fetches blob from `kyc_documents` WHERE `id=tempId`
   - Inserts into `application_documents` table with `application_id`
   - Deletes temp record from `kyc_documents` (cleanup)
6. Success: Document now in `application_documents` table

## Why Temp System Exists

The two-step upload process (temp → register) provides:
- Separation of file upload from document validation
- Ability to upload files before associating with application
- Better error handling and retry logic
- Reusability for both KYC and application documents

## Testing

After deployment, verify:
- ✅ Regular user application document upload still works
- ✅ Agent application document upload now works
- ✅ Temp cleanup removes records from `kyc_documents` after successful registration

## Deployment

**First deployment (incorrect fix):** 2025-11-04 at 20:04 UTC - Only checked `client_id`, which prevented agents from uploading
**Second deployment (correct fix):** 2025-11-04 at 20:10 UTC - Checks both `agent_id` and `client_id`
Backend service restarted successfully via PM2.

