# Workflow Email Notifications - Complete Reference

**Generated:** 2026-02-11  
**Purpose:** Comprehensive mapping of all emails sent during workflow state transitions

---

## Email Trigger Points

Emails are sent in **3 different ways** during workflow transitions:

### 1. Standard Workflow Transition Emails
**Function:** `sendWorkflowTransitionEmail()` (workflow.ts:493-686)  
**Trigger:** Every workflow state transition  
**Recipient:** Application user/client  

### 2. Special Credit Team Notifications
**Function:** `sendCreditTeamNotification()` (creditTeamNotification.ts)  
**Trigger:** When state transitions to `PENDING_CREDIT_APPROVAL`  
**Recipient:** Credit team (configured in product settings)  

### 3. Special Client Approval Notifications  
**Function:** `sendClientApprovalNotification()` (clientApprovalNotification.ts)  
**Trigger:** When state transitions to `APPROVED`  
**Recipient:** Application user/client  

---

## Complete Email Matrix by Workflow State

### ✅ SUBMITTED
**When:** Application is submitted by user  
**Email:** `sendApplicationSubmitted()`  
**Recipient:** Client  
**Subject:** "Application Submitted"  
**Content:**
- Application ID
- Product name
- Submitted timestamp
- What happens next

**Template:** `renderApplicationSubmitted()` in emailTemplates.ts

---

### 🔍 UNDER_REVIEW  
**When:** Application moves to review (usually after submission)  
**Email:** `sendApplicationUnderReview()`  
**Recipient:** Client  
**Subject:** "Application Under Review"  
**Content:**
- Application ID
- Product name
- Review timeline expectations

**Template:** `renderApplicationUnderReview()` in emailTemplates.ts

---

### 💰 PENDING_CREDIT_APPROVAL
**When:** Application requires credit team review  
**Email 1:** Standard workflow email (none configured for this state)  
**Email 2:** `sendCreditTeamNotification()` ⚠️ **SPECIAL**  
**Recipient:** Credit team (multiple recipients from product settings)  
**Subject:** "Credit Review Required: Application {ID}"  
**Content:**
- Application ID
- Client name
- Requested amount
- Product name
- CDE decision (if available)
- CDE recommended amount (if available)
- Link/instruction to review in NedAccess

**Configuration:** Requires `credit_team_emails` setting in `product_settings` table

---

### ✅ APPROVED
**When:** Application is approved by credit team/admin  
**Email 1:** `sendApplicationApproved()` (standard workflow)  
**Recipient:** Client  
**Subject:** "Application Approved"  
**Content:**
- Application ID
- Product name
- Approved amount (formatted with N$)
- Interest rate
- Loan term (months)
- Monthly payment (formatted with N$)
- Admin notes (if provided in transition)

**Email 2:** `sendClientApprovalNotification()` ⚠️ **SPECIAL**  
**Recipient:** Client  
**Subject:** "Loan Application Approved - Application {ID}"  
**Content:**
- Client name
- Application ID
- Requested amount
- Approved amount
- Note if amounts differ
- Interest rate
- Loan term
- Estimated monthly payment
- Next steps message

**Templates:**
- `renderApplicationApproved()` in emailTemplates.ts

**Notes:**
- **TWO emails sent** - one from workflow transition, one special notification
- Includes full offer details
- Can include admin notes

---

### ❌ REJECTED
**When:** Application is rejected by admin/credit team  
**Email:** `sendApplicationRejected()`  
**Recipient:** Client  
**Subject:** "Application Rejected"  
**Content:**
- Application ID
- Product name
- Rejection reason (from `notes` field or default message)

**Template:** `renderApplicationRejected()` in emailTemplates.ts

**Notes:**
- Rejection reason comes from transition `notes` parameter
- Default: "Your application did not meet our requirements"

---

### 🎁 OFFERED
**When:** Formal loan offer is made to client  
**Email:** `sendOfferMade()`  
**Recipient:** Client  
**Subject:** "Loan Offer Available"  
**Content:**
- Application ID
- Product name
- Approved amount (formatted with N$)
- Interest rate
- Loan term (months)
- Monthly payment (formatted with N$)
- Offer expiry date (formatted)

**Template:** `renderOfferMade()` in emailTemplates.ts

**Notes:**
- **Auto-acceptance for agent applications:** If application is agent-initiated, offer is automatically accepted (no email needed as user didn't initiate)
- Includes all loan terms from offer
- Shows expiry deadline

---

### 👍 ACCEPTED
**When:** Client accepts the loan offer  
**Email:** `sendOfferAccepted()`  
**Recipient:** Client  
**Subject:** "Offer Accepted"  
**Content:**
- Application ID
- Product name  
- Approved amount (formatted with N$)
- Interest rate
- Loan term (months)
- Monthly payment (formatted with N$)

**Template:** `renderOfferAccepted()` in emailTemplates.ts

**Notes:**
- Confirms client's acceptance
- Repeats loan terms for reference

---

### 👎 DECLINED
**When:** Client declines the loan offer  
**Email:** `sendOfferDeclined()`  
**Recipient:** Client  
**Subject:** "Offer Declined"  
**Content:**
- Application ID
- Product name

**Template:** `renderOfferDeclined()` in emailTemplates.ts

---

### ⚙️ PROCESSING
**When:** Accepted offer is being processed  
**Email:** `sendApplicationProcessing()`  
**Recipient:** Client  
**Subject:** "Application Processing"  
**Content:**
- Application ID
- Product name
- Approved amount (formatted with N$)

**Template:** `renderApplicationProcessing()` in emailTemplates.ts

**Notes:**
- Indicates funds/account setup is in progress

---

### ✅ COMPLETED / ONBOARDED
**When:** Application fully completed/loan disbursed  
**Email:** `sendApplicationCompleted()`  
**Recipient:** Client  
**Subject:** "Application Completed"  
**Content:**
- Application ID
- Product name
- Admin notes (if provided)

**Template:** `renderApplicationCompleted()` in emailTemplates.ts

**Notes:**
- Both `COMPLETED` and `ONBOARDED` states trigger the same email
- Can include custom admin notes

---

## States with NO Automatic Emails

The following workflow states **do not trigger automatic emails**:

- `DRAFT` - Work in progress
- `REFERRED` - Pending additional review/escalation  
- `PENDING_DOCUMENTS` - Waiting for client to upload docs
- `VERIFICATION` - Internal verification processes
- Any other custom states not listed above

---

## Email Template Functions (Reference)

All email templates are defined in `backend/src/services/emailTemplates.ts`:

| Email Function | Template Renderer |
|----------------|------------------|
| `sendEmailVerification()` | `renderEmailVerification()` |
| `sendPasswordReset()` | `renderPasswordReset()` |
| `sendApplicationSubmitted()` | `renderApplicationSubmitted()` |
| `sendApplicationUnderReview()` | `renderApplicationUnderReview()` |
| `sendApplicationApproved()` | `renderApplicationApproved()` |
| `sendApplicationRejected()` | `renderApplicationRejected()` |
| `sendApplicationCompleted()` | `renderApplicationCompleted()` |
| `sendOfferMade()` | `renderOfferMade()` |
| `sendOfferAccepted()` | `renderOfferAccepted()` |
| `sendOfferDeclined()` | `renderOfferDeclined()` |
| `sendApplicationProcessing()` | `renderApplicationProcessing()` |
| `sendKycPassed()` | `renderKycPassed()` |
| `sendKycFailed()` | `renderKycFailed()` |
| `sendKycValidationFailedEmail()` | `renderKycValidationFailed()` |
| `sendAccountLockoutEmail()` | `renderAccountLockout()` |
| `sendAccountExistsEmail()` | `renderAccountExists()` |
| `sendOtpVerification()` | `renderOtpVerification()` |
| `sendAccountRestoration()` | `renderAccountRestoration()` |

---

## Technical Implementation Details

### Email Sending Architecture

1. **Non-Blocking:** All emails sent via `setImmediate()` to avoid blocking workflow transitions
2. **Error Handling:** Email failures are logged but don't cause workflow to fail
3. **Transaction Safety:** Emails sent AFTER database commit
4. **Format:** All amounts formatted with N$ prefix and 2 decimal places

### Data Flow

```
Workflow Transition
   ↓
Database Commit
   ↓
setImmediate(() => {
   1. Fetch user/app details
   2. Build email data
   3. Call email function
   4. Log success/failure
})
```

### Offer Data Retrieval

Emails that include offer details fetch from `getOfferFromApplication()`:
- `OFFERED`
- `APPROVED`  
- `ACCEPTED`
- `PROCESSING`

Offer includes:
- `approved_amount`
- `interest_rate`
- `loan_term_months`
- `monthly_payment`
- `expires_at`

---

## Configuration Requirements

### Credit Team Emails
**Location:** `product_settings` table  
**Key:** `credit_team_emails`  
**Value:** JSON array of email addresses  
**Example:**
```json
["credit.team@nedbank.com.na", "loans@nedbank.com.na"]
```

**Used By:** `PENDING_CREDIT_APPROVAL` state transition

---

## Special Behaviors

### Auto-Accept for Agent Applications
**When:** Application transitions to `OFFERED` state  
**Check:** `isAgentInitiatedApplication()`  
**Action:** Automatically saves offer decision as `ACCEPT`  
**Result:** Skips `OFFERED` email to client (since agent initiated)

**Code:** workflow.ts:397-411

### Auto-Transitions
**When:** After any successful transition  
**Check:** `attemptAutoTransition()`  
**Example:** `APPROVED` → `OFFERED` when offer exists (`has_offer` condition)  
**Result:** Triggers subsequent email for new state

**Code:** workflow.ts:413-430

---

## Email Failure Handling

All email sending is wrapped in try-catch with:
- Console logging of failures
- No re-throw (doesn't block workflow)
- Detailed error context in logs

**Example Log:**
```
[WORKFLOW_EMAIL] Failed to send email for app 123 to state APPROVED: 
  Error: SendGrid API error
```

---

## Testing Email Templates

To test email templates:
1. Use development email override in config
2. Check `config.email.sendgrid.fromEmail` for sender
3. SendGrid API key required in `env.SENDGRID_API_KEY`
4. Test mode available via `config.email.testMode`

---

## Workflow State Diagram (with Emails)

```
DRAFT
  ↓ (no email)
SUBMITTED ✉️ sendApplicationSubmitted()
  ↓
UNDER_REVIEW ✉️ sendApplicationUnderReview()
  ↓
PENDING_CREDIT_APPROVAL ✉️✉️ sendCreditTeamNotification()
  ↓
APPROVED ✉️✉️ sendApplicationApproved() + sendClientApprovalNotification()
  ↓ (auto-transition if has_offer)
OFFERED ✉️ sendOfferMade()
  ↓ (user accepts)
ACCEPTED ✉️ sendOfferAccepted()
  ↓
PROCESSING ✉️ sendApplicationProcessing()
  ↓
COMPLETED ✉️ sendApplicationCompleted()
```

**Rejection Path:**
```
UNDER_REVIEW → REJECTED ✉️ sendApplicationRejected()
```

**Decline Path:**
```
OFFERED → DECLINED ✉️ sendOfferDeclined()
```

---

## Quick Reference: Email Count by State

| State | Emails Sent | Recipients |
|-------|-------------|-----------|
| SUBMITTED | 1 | Client |
| UNDER_REVIEW | 1 | Client |
| PENDING_CREDIT_APPROVAL | 1 | Credit Team (multiple) |
| APPROVED | **2** | Client (both) |
| REJECTED | 1 | Client |
| OFFERED | 1 | Client |
| ACCEPTED | 1 | Client |
| DECLINED | 1 | Client |
| PROCESSING | 1 | Client |
| COMPLETED | 1 | Client |

**Total Possible Emails per Application:** Up to 10 (if following full approval path)

---

## Notes for Future Development

1. **Email Preferences:** Consider adding opt-out preferences per email type
2. **SMS Notifications:** Could mirror email triggers for SMS
3. **Email Tracking:** Consider logging email send events to database
4. **Template Versioning:** May need versioning for email templates
5. **Multi-Language:** Email templates currently English only
6. **Batch Notifications:** Credit team emails sent individually (could batch)

---

## File References

- **Main workflow logic:** `backend/src/services/workflow.ts`
- **Email functions:** `backend/src/services/email.ts`
- **Email templates:** `backend/src/services/emailTemplates.ts`
- **Credit team emails:** `backend/src/services/creditTeamNotification.ts`
- **Client approval emails:** `backend/src/services/clientApprovalNotification.ts`
- **Mailer (SendGrid):** `backend/src/services/mailer.ts`
