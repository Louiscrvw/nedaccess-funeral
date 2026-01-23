# Integration API Status Update Changes

## Breaking Change (v2.0)

The status update endpoints now properly enforce workflow transitions and synchronize workflow instances.

### What Changed

- **PATCH/PUT** `/integrations/applications/:id/status` now validates workflow transitions
- Direct status changes that skip workflow states are rejected by default
- Workflow instance (`workflow_instances.current_state`) is properly updated with each status change
- The `is_agent_application` flag is now correctly propagated to workflow instances
- Workflow events are logged in `workflow_events` table for audit trail
- Role-based permissions are enforced based on workflow state

### Why This Matters

Previously, these endpoints bypassed the workflow engine, causing:
- **Data inconsistency**: `applications.status` would update but `workflow_instances.current_state` remained unchanged
- **Missing audit trail**: No events logged in `workflow_events` table
- **Broken workflows**: Applications could jump states or move backwards
- **Agent application bug**: Workflow instances had `is_agent_application = 0` even for agent-initiated applications

## Migration Guide

### Before (Invalid - Will Now Fail)

```http
PATCH /integrations/applications/123/status
Content-Type: application/json

{
  "status": "APPROVED"
}
```

**Error Response:**
```json
{
  "error": "update_status_failed",
  "message": "Workflow transition failed: Invalid transition: Cannot move from SUBMITTED to APPROVED. Valid next states: UNDER_REVIEW, REJECTED. Use force=true query parameter to override (not recommended)."
}
```

### After (Valid - Follow Workflow)

#### Option 1: Proper Sequential Transitions (Recommended)

```http
# Step 1: Submit application
PATCH /integrations/applications/123/status
Content-Type: application/json

{
  "status": "SUBMITTED",
  "notes": "Application submitted via integration"
}

# Step 2: Move to review
PATCH /integrations/applications/123/status
Content-Type: application/json

{
  "status": "UNDER_REVIEW",
  "notes": "Started review process"
}

# Step 3: Approve
PATCH /integrations/applications/123/status
Content-Type: application/json

{
  "status": "APPROVED",
  "reason": "Credit check passed"
}
```

**Success Response:**
```json
{
  "ok": true,
  "application_id": 123,
  "status": "APPROVED",
  "old_status": "UNDER_REVIEW",
  "application_type": "USER",
  "workflow_instance_id": 456,
  "message": "Successfully transitioned from UNDER_REVIEW to APPROVED",
  "from_state": "UNDER_REVIEW",
  "to_state": "APPROVED"
}
```

#### Option 2: Force Mode (NOT RECOMMENDED)

Use force mode only for backwards compatibility during migration. This bypasses workflow validation but logs warnings.

```http
PATCH /integrations/applications/123/status?force=true
Content-Type: application/json

{
  "status": "APPROVED",
  "reason": "Legacy system approval"
}
```

**Warning Response:**
```json
{
  "ok": true,
  "application_id": 123,
  "status": "APPROVED",
  "old_status": "SUBMITTED",
  "application_type": "USER",
  "workflow_instance_id": 456,
  "message": "Forced transition completed with warnings",
  "warnings": [
    "FORCED transition SUBMITTED -> APPROVED bypasses workflow validation. This may cause data inconsistencies."
  ],
  "from_state": "SUBMITTED",
  "to_state": "APPROVED"
}
```

**Server logs will show:**
```
[INTEGRATION] DEPRECATION WARNING: Force mode used for application 123.
  This bypasses workflow validation and may cause data inconsistencies.
  Please update integration to use proper workflow transitions.
```

## Workflow States and Valid Transitions

### Personal Loan Application

```
APPLICATION (start)
  ├─> SUBMITTED (action: submit)
      ├─> UNDER_REVIEW (action: start_review)
      │   ├─> APPROVED (action: approve)
      │   │   ├─> ACCEPTED (action: accept)
      │   │   │   └─> COMPLETED (action: complete)
      │   │   └─> DECLINED (action: decline)
      │   ├─> REJECTED (action: reject)
      │   └─> REFERRED (action: refer)
      └─> REJECTED (action: reject)
```

### Funeral Cover Application

```
APPLICATION (start)
  └─> SUBMITTED (action: submit)
      ├─> UNDER_REVIEW (action: start_review)
      │   ├─> APPROVED (action: approve)
      │   │   └─> COMPLETED (action: complete)
      │   ├─> REJECTED (action: reject)
      │   └─> REFERRED (action: refer)
      └─> CANCELLED (action: cancel)
```

## Error Handling

### Invalid Transition

**Request:**
```http
PATCH /integrations/applications/123/status
Content-Type: application/json

{
  "status": "APPROVED"
}
```

**Response:** `500 Internal Server Error`
```json
{
  "error": "update_status_failed",
  "message": "Workflow transition failed: Invalid transition: Cannot move from SUBMITTED to APPROVED. Valid next states: UNDER_REVIEW, REJECTED. Use force=true query parameter to override (not recommended)."
}
```

### Application Not Found

**Response:** `404 Not Found`
```json
{
  "error": "application_not_found"
}
```

### Product Not Found

**Response:** `400 Bad Request`
```json
{
  "error": "product_not_found"
}
```

## New Response Fields

All status update endpoints now return additional fields:

| Field | Type | Description |
|-------|------|-------------|
| `application_type` | string | `"USER"` or `"AGENT"` - indicates if application is agent-initiated |
| `workflow_instance_id` | number | ID of the workflow instance for audit purposes |
| `message` | string | Human-readable description of the transition |
| `warnings` | string[] \| undefined | Array of warning messages (only present if force mode used) |
| `from_state` | string | Previous workflow state |
| `to_state` | string | New workflow state |

## Affected Endpoints

- `PATCH /integrations/applications/:id/status`
- `PUT /integrations/applications/:id/status` (legacy)
- `POST /integrations/applications/:id/approve`

## Testing Your Integration

### 1. Test Valid Transitions

```bash
# Create draft application
curl -X POST https://api.nedaccess.today-ww.net/integrations/applications \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"user_email": "test@example.com", "product_id": 14}'

# Submit application
curl -X PATCH https://api.nedaccess.today-ww.net/integrations/applications/123/status \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"status": "SUBMITTED"}'

# Start review
curl -X PATCH https://api.nedaccess.today-ww.net/integrations/applications/123/status \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"status": "UNDER_REVIEW"}'

# Approve
curl -X PATCH https://api.nedaccess.today-ww.net/integrations/applications/123/status \
  -H "X-API-Key: your-api-key" \
  -H "Content-Type: application/json" \
  -d '{"status": "APPROVED", "reason": "All checks passed"}'
```

### 2. Verify Workflow Synchronization

After each status update, verify the workflow instance is synchronized:

```sql
-- Check applications table
SELECT id, status, updated_at FROM applications WHERE id = 123;

-- Check workflow_instances table (should match)
SELECT id, application_id, current_state, is_agent_application, updated_at 
FROM workflow_instances 
WHERE application_id = 123;

-- Check workflow_events table (should have transition logged)
SELECT * FROM workflow_events WHERE instance_id = (
  SELECT id FROM workflow_instances WHERE application_id = 123
) ORDER BY created_at DESC;
```

## Backwards Compatibility

To maintain backwards compatibility during migration:

1. **Use force mode temporarily**: Add `?force=true` to your requests
2. **Monitor warnings**: Check server logs for deprecation warnings
3. **Update integration**: Modify your code to follow proper workflow transitions
4. **Remove force mode**: Once updated, remove the `?force=true` parameter

## Support

For questions or issues:
- Check workflow states in your form definition (`PersonalLoan.json`, `Funeral Cover.json`)
- Review workflow instance state: `SELECT * FROM workflow_instances WHERE application_id = ?`
- Contact the development team if you need assistance

## Loan Acceptance Flow

### Personal Loan Acceptance

1. Application moves to `APPROVED` status after credit decision
2. Loan offer is created (API: `POST /integrations/applications/:id/offer`)
3. Application status changes to `OFFERED`
4. Client accepts or declines:
   - **User-initiated applications**: Client uses frontend or API to accept/decline
   - **Agent-initiated applications**: Auto-accepted (transitions to ACCEPTED automatically)
5. On acceptance: `OFFERED` → `ACCEPTED` → `PROCESSING` → `FULFILLMENT` → `DISBURSEMENT`
6. On declination: `OFFERED` → `DECLINED` (terminal state)

### API Endpoints

**Update Offer Decision** (user-facing):
```http
POST /applications/:id/offer/respond
Authorization: Bearer <token>
Content-Type: application/json

{
  "decision": "ACCEPT" | "REJECT"
}
```

**Status Update** (integration API):
```http
PATCH /integrations/applications/:id/status
X-API-Key: <api-key>
Content-Type: application/json

{
  "status": "ACCEPTED",
  "reason": "Customer accepted loan terms"
}
```

### Auto-Acceptance for Agent Applications

Applications with `application_type = 'AGENT'` are automatically accepted when they reach `OFFERED` state. Integration partners should expect these applications to skip manual acceptance and move directly to `ACCEPTED` → `PROCESSING`.

**Workflow for Agent Applications:**
```
OFFERED → (auto-accept) → ACCEPTED → PROCESSING → FULFILLMENT → DISBURSEMENT
```

**Workflow for User Applications:**
```
OFFERED → (user accepts) → ACCEPTED → PROCESSING → FULFILLMENT → DISBURSEMENT
       └─> (user declines) → DECLINED
```

### Querying Applications by Status

```bash
# Get all offered applications
GET /integrations/applications?status=OFFERED

# Get all accepted applications
GET /integrations/applications?status=ACCEPTED

# Get all processing applications
GET /integrations/applications?status=PROCESSING
```

### Email Notifications

The following emails are automatically sent during the loan acceptance flow:

| Status Transition | Email Trigger | Recipient |
|------------------|---------------|-----------|
| `APPROVED` → `OFFERED` | Offer made | Customer |
| `OFFERED` → `ACCEPTED` | Offer accepted | Customer |
| `OFFERED` → `DECLINED` | Offer declined | Customer |
| `ACCEPTED` → `PROCESSING` | Application processing | Customer |
| `PROCESSING` → `FULFILLMENT` | Processing complete | Customer |
| `FULFILLMENT` → `DISBURSEMENT` | Loan disbursed | Customer |

## Changelog

### v2.1.0 (2026-01-21)
- ✅ Added loan acceptance flow documentation
- ✅ Auto-acceptance for agent-initiated applications
- ✅ New email notifications for ACCEPTED, DECLINED, PROCESSING states
- ✅ Frontend status filters for application tracking

### v2.0.0 (2026-01-15)
- ✅ Workflow transitions now properly validated
- ✅ Workflow instances synchronized with application status
- ✅ `is_agent_application` flag correctly propagated
- ✅ Workflow events logged for audit trail
- ✅ Deprecation warnings for force mode
- ⚠️ Breaking: Invalid transitions now rejected (use `force=true` for compatibility)
