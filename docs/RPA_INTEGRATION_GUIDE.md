# RPA Integration Guide for NedAccess Personal Loan Workflow

## Overview

This guide explains how RPA (Robotic Process Automation) systems integrate with NedAccess to automate the personal loan application workflow with CDE (Credit Decision Engine).

**Version**: 2.0  
**Last Updated**: 2026-02-02  
**Product**: Personal Loan (`personal_loan`)

## Workflow Overview

```mermaid
sequenceDiagram
    participant Client as Client/Agent
    participant NedAccess as NedAccess System
    participant RPA as RPA System
    participant CDE as CDE (External)
    participant Credit as Credit Team
    
    Client->>NedAccess: Submit application
    NedAccess->>NedAccess: Status: SUBMITTED
    
    RPA->>NedAccess: Query SUBMITTED apps
    RPA->>NedAccess: Transition to UNDER_REVIEW
    
    RPA->>CDE: Submit to CDE
    CDE->>CDE: Credit assessment
    CDE->>RPA: Return credit decision + offer
    
    RPA->>NedAccess: POST offer details
    RPA->>NedAccess: Transition to PENDING_CREDIT_APPROVAL
    NedAccess->>Credit: Email notification sent
    
    Credit->>NedAccess: Review application & offer
    Credit->>NedAccess: Approve (credit_approve)
    NedAccess->>Client: Email: Loan approved
    NedAccess->>NedAccess: Auto-transition to OFFERED
    
    Client->>NedAccess: Accept or Decline offer
    NedAccess->>NedAccess: Auto-transition to ACCEPTED/DECLINED
    
    RPA->>NedAccess: Query ACCEPTED apps
    RPA->>CDE: Complete onboarding
    RPA->>NedAccess: Transition to COMPLETED
```

## Workflow States

| State | Label | Description | Editable By | Terminal |
|-------|-------|-------------|-------------|----------|
| `APPLICATION` | Application | Draft application being filled | user, agent, admin, ops | No |
| `SUBMITTED` | Submitted | Submitted, awaiting RPA pickup | admin, ops | No |
| `UNDER_REVIEW` | Under Review (RPA/CDE Processing) | RPA processing with CDE | admin, ops | No |
| `PENDING_CREDIT_APPROVAL` | Pending Credit Approval | Human credit team review | admin, ops | No |
| `APPROVED` | Approved | Credit approved by credit team | admin, ops | No |
| `OFFERED` | Offer Made | Loan offer presented to client | user, agent | No |
| `ACCEPTED` | Accepted | Client accepted offer | admin, ops | No |
| `COMPLETED` | Completed | Loan onboarded and disbursed | - | **Yes** |
| `DECLINED` | Offer Declined | Client declined offer | - | **Yes** |
| `OFFER_EXPIRED` | Offer Expired | Offer validity elapsed; auto-closed by system | - | **Yes** |
| `REJECTED` | Rejected | Credit rejected (can reconsider) | admin, ops | No |
| `REFERRED` | Referred | Referred for special review | admin, ops | No |
| `PENDING_CORRECTION` | Pending Corrections | Corrections required | user, agent, admin, ops | No |

## Email Notification Rules

| State Transition | Credit Team Email | Client Email | Notes |
|------------------|-------------------|--------------|-------|
| → PENDING_CREDIT_APPROVAL | ✅ YES | ❌ NO | Includes CDE decision, requested vs recommended amount |
| → APPROVED | ❌ NO | ✅ YES | Includes approved amount, interest rate, term, monthly payment |
| → REJECTED | ❌ NO | ❌ NO | Credit team handles client communication manually |
| → REFERRED | ❌ NO | ❌ NO | Credit team handles client communication manually |
| → OFFERED | ❌ NO | ❌ NO | Client already notified on APPROVED |
| → COMPLETED | ❌ NO | ❌ NO | RPA marks complete after external onboarding |
| → OFFER_EXPIRED | ❌ NO | USER: ✅ YES / AGENT: ❌ NO (agent notified instead) | Auto-lapse; no credit-team email; not polled by RPA |
| REJECTED/REFERRED → PENDING_CREDIT_APPROVAL | ❌ NO | ❌ NO | No duplicate emails on reconsideration |

### Configuring Credit Team Emails

Admin users can configure credit team email addresses per product:

1. Navigate to `/admin/product-settings`
2. Select the product (e.g., "Personal Loan")
3. Add email addresses for credit team members
4. Save settings

Emails are stored in `product_settings` table with key `credit_team_emails` as JSON array.

**Example**:
```json
["credit1@nedbank.com.na", "credit2@nedbank.com.na", "credit3@nedbank.com.na"]
```

## Authentication

All RPA integration endpoints require API key authentication.

### API Key Setup

1. Admin creates API key in NedAccess:
   - Navigate to `/admin/api-keys`
   - Click "Create API Key"
   - Name: "RPA System"
   - Scopes: `applications:read`, `applications:write`
   - Copy the generated key (starts with `sk_`)

2. Configure RPA system with API key

3. Include API key in all requests:
   ```http
   X-API-Key: sk_xxxxxxxxxxxxx
   ```

### Required Scopes

- `applications:read` - Query and retrieve application data
- `applications:write` - Update application status and create offers

## RPA Integration Flow

### Phase 1: Query for Applications Ready for Processing

**Endpoint**: `GET /integrations/applications`

**Query Parameters**:
- `status` - Filter by workflow state (e.g., `SUBMITTED`, `ACCEPTED`)
- `product_key` - Filter by product (use `personal_loan`)
- `limit` - Results per page (default: 50, max: 100)
- `offset` - Pagination offset

**Example Request**:
```http
GET /integrations/applications?status=SUBMITTED&product_key=personal_loan&limit=50
X-API-Key: sk_xxxxxxxxxxxxx
```

**Example Response**:
```json
{
  "applications": [
    {
      "id": 123,
      "user_id": 456,
      "product_id": 1,
      "product_key": "personal_loan",
      "status": "SUBMITTED",
      "created_at": "2026-02-02T10:00:00.000Z",
      "updated_at": "2026-02-02T10:05:00.000Z",
      "application_type": "USER"
    }
  ],
  "pagination": {
    "total": 15,
    "limit": 50,
    "offset": 0
  }
}
```

### Phase 2: Transition Application to UNDER_REVIEW

After picking up a `SUBMITTED` application, RPA should transition it to `UNDER_REVIEW` to indicate CDE processing has started.

**Endpoint**: `PATCH /integrations/applications/:id/status`

**Request**:
```http
PATCH /integrations/applications/123/status
X-API-Key: sk_xxxxxxxxxxxxx
Content-Type: application/json

{
  "status": "UNDER_REVIEW",
  "notes": "Application picked up by RPA for CDE processing at 2026-02-02 10:15:00"
}
```

**Success Response** (200):
```json
{
  "ok": true,
  "application_id": 123,
  "status": "UNDER_REVIEW",
  "old_status": "SUBMITTED",
  "application_type": "USER",
  "workflow_instance_id": 789,
  "message": "Successfully transitioned from SUBMITTED to UNDER_REVIEW",
  "from_state": "SUBMITTED",
  "to_state": "UNDER_REVIEW"
}
```

**Error Response** (400):
```json
{
  "error": "status_update_failed",
  "message": "Workflow transition failed: Invalid transition: Cannot move from APPROVED to SUBMITTED. Valid next states: OFFERED, PENDING_CORRECTION."
}
```

### Phase 3: Post CDE Credit Decision and Offer

After CDE returns a credit decision with loan terms, RPA posts the offer to NedAccess and transitions to PENDING_CREDIT_APPROVAL for human review.

**Step 1: Post Offer**

**Endpoint**: `POST /integrations/applications/:id/offer`

**Request**:
```http
POST /integrations/applications/123/offer
X-API-Key: sk_xxxxxxxxxxxxx
Content-Type: application/json

{
  "approved_amount": 50000.00,
  "interest_rate": 12.5,
  "loan_term_months": 24,
  "expires_at": "2026-03-15T23:59:59Z"
}
```

**Validation Rules**:
- `approved_amount` must be positive number
- `interest_rate` must be between 0 and 100
- `loan_term_months` must be positive integer
- `expires_at` must be future datetime in ISO format

**Success Response** (200):
```json
{
  "success": true,
  "application_id": 123,
  "offer": {
    "approved_amount": 50000.00,
    "interest_rate": 12.5,
    "loan_term_months": 24,
    "monthly_payment": 2357.50,
    "expires_at": "2026-03-15T23:59:59Z"
  }
}
```

**Step 2: Transition to PENDING_CREDIT_APPROVAL**

After posting the offer, transition to PENDING_CREDIT_APPROVAL to trigger credit team review:

```http
PATCH /integrations/applications/123/status
X-API-Key: sk_xxxxxxxxxxxxx
Content-Type: application/json

{
  "status": "PENDING_CREDIT_APPROVAL",
  "notes": "CDE decision posted - awaiting credit team approval"
}
```

**This automatically triggers email to credit team** (no client email sent).

**Error Responses**:
- `404` - Application not found
- `400` - Invalid offer data (validation failed)
- `400` - Expiry date in past
- `500` - Offer creation failed

### Phase 4: Credit Team Manual Review

Credit officers review applications in NedAccess admin UI at `/admin/applications/:id/review`.

**Email Notification**:
- Credit team receives email when application enters PENDING_CREDIT_APPROVAL
- Email includes: Application ID, Client Name, Requested Amount, CDE Decision, CDE Recommended Amount
- Configured per product in `/admin/product-settings`

**What Credit Team Can Do**:
- View application data, documents, and CDE offer
- Verify offer terms match CDE decision
- Make corrections if needed (manual process - update both NedAccess and CDE)
- Approve application (`credit_approve` action) - **triggers email to client**
- Reject application (`credit_reject` action) - **no client email**
- Refer application (`credit_refer` action) - **no client email**

**Override Capability**:
- If application is REJECTED or REFERRED, credit team can reconsider
- "Reconsider Decision" button transitions back to PENDING_CREDIT_APPROVAL
- From there, can approve (triggers client email)

**No RPA Action Required**: Credit team works directly in NedAccess UI.

### Phase 5: Automatic Transition to OFFERED

After credit team approves (`PENDING_CREDIT_APPROVAL` → `APPROVED`), the application automatically transitions to `OFFERED` state.

**Automatic Transition**:
- When credit team approves, client receives approval email
- Application automatically transitions from `APPROVED` to `OFFERED` (when offer exists)
- No manual action required

**What Happens**:
1. Credit team clicks "Approve" in NedAccess UI
2. Application moves to `APPROVED` state
3. Client receives approval email with loan details
4. Application automatically transitions to `OFFERED`
5. Client can now accept or decline the offer

### Phase 6: Monitor Offer Acceptance

After an offer is made (`OFFERED` state), the client or agent must accept or decline it.

**Auto-Acceptance for Agent Applications**:
- Applications with `application_type = "AGENT"` automatically accept when reaching `OFFERED`
- Auto-transition: `OFFERED` → `ACCEPTED` (no manual step required)
- RPA can immediately proceed to Phase 7

**Manual Acceptance for User Applications**:
- Client uses frontend UI to accept/decline
- OR Agent accepts on behalf of client
- Transition triggered by setting `offer.user_decision` field

**Query for Accepted Applications**:
```http
GET /integrations/applications?status=ACCEPTED&product_key=personal_loan
X-API-Key: sk_xxxxxxxxxxxxx
```

### Phase 7: Finalization (Onboarding and Disbursement)

RPA completes onboarding, contracting, and disbursement externally, then marks the application as complete in NedAccess.

**Complete Application** (Terminal State)
```http
PATCH /integrations/applications/123/status
X-API-Key: sk_xxxxxxxxxxxxx
Content-Type: application/json

{
  "status": "COMPLETED",
  "notes": "Loan onboarded and disbursed successfully"
}
```

**Success Response**:
```json
{
  "ok": true,
  "application_id": 123,
  "status": "COMPLETED",
  "old_status": "ACCEPTED",
  "workflow_instance_id": 789,
  "message": "Successfully transitioned from ACCEPTED to COMPLETED"
}
```

**No email notifications sent** at this stage - client was already notified on approval.

## Complete RPA Workflow Example

### 1. Poll for New Applications

```bash
curl -X GET "https://nedaccess.today-ww.net/api/integrations/applications?status=SUBMITTED&product_key=personal_loan" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx"
```

### 2. Pick Up Application

```bash
curl -X PATCH "https://nedaccess.today-ww.net/api/integrations/applications/123/status" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"status": "UNDER_REVIEW", "notes": "RPA pickup - CDE processing started"}'
```

### 3. Submit to CDE and Wait for Decision

(External CDE process - outside NedAccess)

### 4. Post CDE Offer to NedAccess

```bash
curl -X POST "https://nedaccess.today-ww.net/api/integrations/applications/123/offer" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{
    "approved_amount": 50000.00,
    "interest_rate": 12.5,
    "loan_term_months": 24,
    "expires_at": "2026-03-15T23:59:59Z"
  }'
```

### 5. Transition to PENDING_CREDIT_APPROVAL

```bash
curl -X PATCH "https://nedaccess.today-ww.net/api/integrations/applications/123/status" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"status": "PENDING_CREDIT_APPROVAL", "notes": "CDE decision posted - awaiting credit team review"}'
```

**This triggers email to credit team** - no action required, wait for credit team to approve.

### 6. Wait for Credit Team Approval

Credit team reviews in NedAccess UI and approves/rejects/refers.

When approved:
- Client receives approval email
- Application auto-transitions to OFFERED
- Ready for client acceptance

### 7. Poll for Accepted Applications

```bash
curl -X GET "https://nedaccess.today-ww.net/api/integrations/applications?status=ACCEPTED&product_key=personal_loan" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx"
```

### 8. Complete Application

```bash
# Mark as completed after onboarding and disbursement
curl -X PATCH "https://nedaccess.today-ww.net/api/integrations/applications/123/status" \
  -H "X-API-Key: sk_xxxxxxxxxxxxx" \
  -H "Content-Type: application/json" \
  -d '{"status": "COMPLETED", "notes": "Loan onboarded and disbursed"}'
```

Terminal state reached - workflow complete.

## Application Data Retrieval

### Get Application Details

**Endpoint**: `GET /integrations/applications/:id/details`

Retrieves complete application data including answers, documents, and user information.

**Example Request**:
```http
GET /integrations/applications/123/details
X-API-Key: sk_xxxxxxxxxxxxx
```

**Example Response**:
```json
{
  "application": {
    "id": 123,
    "user_id": 456,
    "product_id": 1,
    "status": "SUBMITTED",
    "created_at": "2026-02-02T10:00:00.000Z",
    "created_by_agent_id": 789
  },
  "answers": {
    "loan_details.loan_amount": 50000,
    "loan_details.loan_term_in_months": 24,
    "loan_details.loan_purpose": "Home Improvement",
    "employment.employment_type": "Permanent Employee",
    "employment.present_employer": "Company XYZ",
    "income.gross_monthly_salary": 15000,
    "income.net_salary": 12000,
    "bank.bank_name": "Nedbank",
    "bank.account_number": "1234567890"
  },
  "sections": [],
  "documents": [],
  "kyc": {
    "session": null,
    "identity": null,
    "comparisons": [],
    "documents": []
  },
  "addresses": [],
  "employment": null,
  "contact": null,
  "agent": {
    "name": "Jane Consultant",
    "phone": "+264811234567",
    "email": "jane@example.com",
    "branch": "Windhoek"
  },
  "snapshot": null
}
```

> **Note:** `agent` is `null` when the application was submitted directly by the client (not via an agent). Individual agent profile fields (`name`, `phone`, `email`, `branch`) may also be `null` if the agent has not filled in their profile.

### Get Offer Details

**Endpoint**: `GET /integrations/applications/:id/offer`

**Example Request**:
```http
GET /integrations/applications/123/offer
X-API-Key: sk_xxxxxxxxxxxxx
```

**Example Response**:
```json
{
  "application_id": 123,
  "offer": {
    "approved_amount": 50000.00,
    "interest_rate": 12.5,
    "loan_term_months": 24,
    "monthly_payment": 2357.50,
    "expires_at": "2026-03-15T23:59:59Z",
    "user_decision": "ACCEPT",
    "decided_at": "2026-02-04T08:30:00Z"
  }
}
```

## Error Handling

### Common Error Codes

| Code | Error | Cause | Solution |
|------|-------|-------|----------|
| 400 | `invalid_id` | Application ID is not a number | Check ID format |
| 400 | `validation_failed` | Request body validation failed | Check required fields and formats |
| 400 | `invalid_transition` | Cannot move from current state to target state | Follow workflow transitions in order |
| 401 | `unauthorized` | API key missing or invalid | Check X-API-Key header |
| 403 | `forbidden` | API key lacks required scope | Check API key scopes |
| 404 | `application_not_found` | Application doesn't exist | Verify application ID |
| 404 | `product_not_found` | Product not found | Verify application has valid product_id |
| 429 | `Too many requests` | Rate limit exceeded | Implement exponential backoff |
| 500 | `offer_creation_failed` | Internal error creating offer | Check server logs, retry |
| 500 | `status_update_failed` | Internal error updating status | Check server logs, retry |

### Invalid Transition Error

**Error Response**:
```json
{
  "error": "status_update_failed",
  "message": "Workflow transition failed: Invalid transition: Cannot move from SUBMITTED to APPROVED. Valid next states: RPA_QUEUE, UNDER_REVIEW, PENDING_CORRECTION. Use force=true query parameter to override (not recommended)."
}
```

**Solution**: Follow the workflow sequence. To go from `SUBMITTED` to `APPROVED`, you must first transition through `UNDER_REVIEW`.

### Force Mode (NOT RECOMMENDED)

For emergency situations or backward compatibility, you can bypass workflow validation:

```http
PATCH /integrations/applications/123/status?force=true
```

**WARNING**: Force mode:
- Bypasses workflow validation
- Can cause data inconsistencies
- Logs deprecation warnings
- Should only be used during migration or emergencies

## Retry Logic

### Recommended Retry Strategy

```python
import time
import requests

def transition_with_retry(app_id, status, notes, max_retries=3):
    """Transition application status with exponential backoff"""
    
    for attempt in range(max_retries):
        try:
            response = requests.patch(
                f"https://nedaccess.today-ww.net/api/integrations/applications/{app_id}/status",
                headers={
                    "X-API-Key": "sk_xxxxxxxxxxxxx",
                    "Content-Type": "application/json"
                },
                json={"status": status, "notes": notes},
                timeout=30
            )
            
            if response.status_code == 200:
                return response.json()
            elif response.status_code in [400, 404]:
                # Client error - don't retry
                raise Exception(f"Client error: {response.json()}")
            elif response.status_code == 429:
                # Rate limited - wait longer
                wait_time = (2 ** attempt) * 5  # 5s, 10s, 20s
                time.sleep(wait_time)
            else:
                # Server error - retry with backoff
                wait_time = (2 ** attempt) * 2  # 2s, 4s, 8s
                time.sleep(wait_time)
        except requests.exceptions.Timeout:
            if attempt == max_retries - 1:
                raise
            time.sleep(2 ** attempt)
    
    raise Exception(f"Failed after {max_retries} attempts")
```

## Monitoring and Logging

### Check Application Status

```http
GET /integrations/applications/:id/details
X-API-Key: sk_xxxxxxxxxxxxx
```

Check the `status` field in the response.

### Workflow Events

Workflow transitions are logged in the `workflow_events` table. Each transition creates an audit trail record with:
- `from_state` - Previous state
- `to_state` - New state
- `action` - Action that triggered transition
- `actor_id` - ID of the actor (RPA API key ID or user ID)
- `created_at` - Timestamp of transition

Contact NedAccess admin to query workflow events if needed.

## Rate Limits

| Endpoint | Window | Max Requests |
|----------|--------|--------------|
| GET /integrations/applications | 15 min | 200 |
| PATCH /integrations/applications/:id/status | 15 min | 100 |
| POST /integrations/applications/:id/offer | 15 min | 100 |
| POST /integrations/applications/:id/approve | 15 min | 50 |

**Recommendation**: Implement request queuing with exponential backoff if you hit rate limits.

## Testing Endpoints

### Base URLs

- **Staging**: `https://nedaccess.today-ww.net/api`
- **Production**: TBD

### Test Sequence

1. Create test application via NedAccess UI (agent or user)
2. Submit application → verify `status = SUBMITTED`
3. Call `PATCH /integrations/applications/:id/status` with `status: UNDER_REVIEW`
4. Verify transition successful
5. Call `POST /integrations/applications/:id/offer` with test offer data
6. Verify auto-transition to `OFFERED`
7. Accept offer via frontend UI
8. Verify auto-transition to `ACCEPTED`
9. Call `PATCH /integrations/applications/:id/status` with `status: PROCESSING`
10. Call `PATCH /integrations/applications/:id/status` with `status: FULFILLMENT`
11. Call `PATCH /integrations/applications/:id/status` with `status: DISBURSEMENT`
12. Verify terminal state reached

## Troubleshooting

### Application Stuck in UNDER_REVIEW

**Cause**: RPA didn't post offer from CDE  
**Solution**: Post offer via `POST /integrations/applications/:id/offer`

### Application Stuck in OFFERED

**Cause**: Client hasn't accepted/declined offer  
**Solution**:
- For agent applications: Should auto-accept (check logs)
- For user applications: Client must respond via frontend
- Manual override: Admin can transition via `/admin/applications/:id/transition`

### Application Stuck in ACCEPTED

**Cause**: RPA hasn't progressed to PROCESSING  
**Solution**: Call `PATCH /integrations/applications/:id/status` with `status: PROCESSING`

### Cannot Transition to Desired State

**Cause**: Invalid workflow transition  
**Solution**: Check current state and valid next states in error message. Follow workflow sequence.

## Support and Contact

For integration issues:
- Check NedAccess admin logs: `pm2 logs backend-staging`
- Review workflow events in database
- Contact NedAccess development team

## Appendix: Workflow Transitions Reference

### From SUBMITTED
- → `UNDER_REVIEW` (action: `start_review`)
- → `PENDING_CORRECTION` (action: `flag_for_correction`)

### From UNDER_REVIEW
- → `PENDING_CREDIT_APPROVAL` (action: `submit_for_credit_review`)
- → `PENDING_CORRECTION` (action: `flag_for_correction`)

### From PENDING_CREDIT_APPROVAL
- → `APPROVED` (action: `credit_approve`) - **Triggers client email**
- → `REJECTED` (action: `credit_reject`) - **No client email**
- → `REFERRED` (action: `credit_refer`) - **No client email**
- → `PENDING_CORRECTION` (action: `flag_for_correction`)

### From APPROVED
- → `OFFERED` (automatic when `has_offer` condition met) - **No manual action**
- → `PENDING_CORRECTION` (action: `return_for_corrections`)

### From OFFERED
- → `ACCEPTED` (automatic when `offer.user_decision = "ACCEPT"`)
- → `DECLINED` (automatic when `offer.user_decision = "REJECT"`)

### From ACCEPTED
- → `COMPLETED` (action: `complete_loan`) - **Terminal state**
- → `PENDING_CORRECTION` (action: `return_for_corrections`)

### From REJECTED
- → `PENDING_CREDIT_APPROVAL` (action: `reconsider_decision`) - **Credit team override**
- → `PENDING_CORRECTION` (action: `return_for_corrections`)

### From REFERRED
- → `PENDING_CREDIT_APPROVAL` (action: `reconsider_decision`) - **Credit team override**
- → `UNDER_REVIEW` (action: `return_to_review`)

### From PENDING_CORRECTION
- → `APPLICATION` (action: `return_to_draft`)

## Environment Configuration

Ensure these settings in NedAccess `.env`:

```env
# Disable OCR and income verification (workers not available)
OCR_ENABLED=false
INCOME_VERIFICATION_ENABLED=false

# RPA API access
INTEGRATION_TOKENS=[{"token":"<RPA_API_KEY>","scopes":["applications:read","applications:write"]}]
```

## Security Notes

- **Never** log or expose the full API key
- API keys grant full access to application data
- Rotate API keys regularly
- Use HTTPS for all requests (enforced by NedAccess)
- Store API keys securely (environment variables, secrets manager)
- Monitor API key usage in NedAccess audit logs
