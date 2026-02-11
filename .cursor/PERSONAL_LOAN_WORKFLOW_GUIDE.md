# Personal Loan Application - Complete Workflow Guide

**Generated:** 2026-02-11  
**Product:** Personal Loan (`personal_loan`)  
**Source:** `backend/src/PersonalLoan.json`

---

## Quick Overview

The personal loan application follows a **12-state workflow** from initial application through to completion or rejection. Each state has specific roles that can edit it, specific actions that can be taken, and automatic transitions where applicable.

---

## Complete Workflow States

### Initial State: APPLICATION

**Label:** "Application"  
**Description:** Initial state for creating and filling out the application  
**Editable By:** `user`, `agent`, `admin`, `ops`  
**Transitions:**
- ➡️ **SUBMITTED** (action: `submit`) - User/agent submits completed application

**What Happens:**
- User fills out application form
- Agent can fill out on behalf of client
- No emails sent during this state
- Application can be saved as draft and edited multiple times

---

## Submission Path

### State 1: SUBMITTED

**Label:** "Submitted"  
**Reached By:** Submit action from APPLICATION state  
**Editable By:** `admin`, `ops` (user/agent can no longer edit)  
**Transitions:**
- ➡️ **UNDER_REVIEW** (action: `start_review`) - Admin starts review process
- ➡️ **PENDING_CORRECTION** (action: `flag_for_correction`) - Admin requests corrections

**What Happens Automatically:**
1. ✉️ **Email:** `sendApplicationSubmitted()` sent to client
2. 📄 **Documents:** Signature documents generated
3. 🤖 **OCR:** Document OCR processing triggered
4. 📤 **Export:** SFTP export queued (if configured)
5. 💾 **Database:** `applications.status` set to 'SUBMITTED', `submitted_at` timestamp recorded
6. 📝 **Workflow:** Workflow state transitions to 'SUBMITTED' atomically

**Code Reference:**
- Submission endpoint: `routes/applications.submit.ts`
- Workflow transition: `services/workflow.ts:527-535`

---

### State 2: UNDER_REVIEW

**Label:** "Under Review (RPA/CDE Processing)"  
**Reached By:** `start_review` action from SUBMITTED  
**Editable By:** `admin`, `ops`  
**Transitions:**
- ➡️ **PENDING_CREDIT_APPROVAL** (action: `submit_for_credit_review`) - Submit to credit team
- ➡️ **PENDING_CORRECTION** (action: `flag_for_correction`) - Request corrections

**What Happens:**
1. ✉️ **Email:** `sendApplicationUnderReview()` sent to client
2. 🤖 **RPA Processing:** Automated data extraction and validation
3. 📊 **CDE Analysis:** Credit decision engine runs (if integrated)
4. 📋 **Admin Review:** Admin/ops can review documents, OCR results, credit checks

**Timeline:** Usually 1-2 business days

---

### State 3: PENDING_CREDIT_APPROVAL

**Label:** "Pending Credit Approval"  
**Reached By:** `submit_for_credit_review` action from UNDER_REVIEW  
**Editable By:** `admin`, `ops`  
**Transitions:**
- ➡️ **APPROVED** (action: `credit_approve`) - Credit team approves
- ➡️ **REJECTED** (action: `credit_reject`) - Credit team rejects
- ➡️ **REFERRED** (action: `credit_refer`) - Escalate for further review
- ➡️ **PENDING_CORRECTION** (action: `flag_for_correction`) - Request more info

**What Happens:**
1. ✉️ **Email:** `sendCreditTeamNotification()` sent to credit team (multiple recipients)
2. 📊 **Credit Review:** Credit team reviews application, credit score, affordability
3. 💼 **Decision:** Credit team makes approve/reject/refer decision

**Email Details:**
- **To:** Credit team emails (from `product_settings.credit_team_emails`)
- **Content:** Application ID, client name, requested amount, CDE decision (if available), CDE recommended amount

**Timeline:** Usually 1-3 business days

---

## Approval Path

### State 4: APPROVED

**Label:** "Approved"  
**Reached By:** `credit_approve` action from PENDING_CREDIT_APPROVAL  
**Editable By:** `admin`, `ops`  
**Transitions:**
- ➡️ **OFFERED** (auto-transition when `has_offer` = true) - Offer automatically made
- ➡️ **PENDING_CORRECTION** (action: `return_for_corrections`) - Request corrections

**What Happens Automatically:**
1. ✉️✉️ **Emails:** TWO emails sent to client:
   - `sendApplicationApproved()` - Standard approval notification
   - `sendClientApprovalNotification()` - Detailed approval with loan terms
2. 🎁 **Offer Generation:** Admin creates formal loan offer
3. ⚡ **Auto-Transition:** Once offer exists, automatically transitions to OFFERED state

**Email Content:**
- Approved amount (N$ formatted)
- Interest rate
- Loan term (months)
- Monthly payment
- Comparison to requested amount
- Admin notes (if provided)

**Special Notes:**
- ⚠️ **Duplicate Emails:** Client receives 2 approval emails (known issue)
- Auto-transition to OFFERED happens when offer is created

---

### State 5: OFFERED

**Label:** "Offer Made"  
**Reached By:** Auto-transition from APPROVED (when offer exists)  
**Editable By:** `user`, `agent` (client can respond to offer)  
**Transitions:**
- ➡️ **ACCEPTED** (auto-transition when `offer.user_decision = 'ACCEPT'`) - User accepts
- ➡️ **DECLINED** (auto-transition when `offer.user_decision = 'REJECT'`) - User declines

**What Happens:**
1. ✉️ **Email:** `sendOfferMade()` sent to client with full offer details
2. ⏰ **Expiry:** Offer has expiration date
3. 🔔 **Notification:** Client notified to review and respond

**Email Content:**
- Approved amount
- Interest rate
- Loan term (months)
- Monthly payment
- Offer expiry date
- Accept/Decline instructions

**Special Behavior - Agent Applications:**
- **Agent-initiated applications:** Offer is **automatically accepted** (no client action needed)
- No OFFERED email sent for agent applications
- Immediately transitions to ACCEPTED state

**Code:** `services/workflow.ts:396-411`

---

### State 6: ACCEPTED

**Label:** "Accepted"  
**Reached By:** User accepts offer (sets `offer.user_decision = 'ACCEPT'`)  
**Editable By:** `admin`, `ops`  
**Transitions:**
- ➡️ **COMPLETED** (action: `complete_loan`) - Loan disbursed
- ➡️ **PENDING_CORRECTION** (action: `return_for_corrections`) - Issues found

**What Happens:**
1. ✉️ **Email:** `sendOfferAccepted()` sent to client
2. 📋 **Preparation:** Admin prepares loan for disbursement
3. ✅ **Final Checks:** KYC verification, document completeness, account setup

**Timeline:** 1-3 business days for processing

---

### State 7: COMPLETED

**Label:** "Completed"  
**Reached By:** `complete_loan` action from ACCEPTED  
**Editable By:** None (terminal state)  
**Transitions:** None (terminal state)

**What Happens:**
1. ✉️ **Email:** `sendApplicationCompleted()` sent to client
2. 💰 **Disbursement:** Loan funds disbursed to client account
3. 📊 **Reporting:** Application marked as complete in reports
4. ✅ **Final State:** No further transitions possible

**Email Content:**
- Application ID
- Product name
- Completion confirmation
- Admin notes (optional)

---

## Rejection Paths

### Rejection Path 1: From PENDING_CREDIT_APPROVAL

**State:** REJECTED  
**Reached By:** `credit_reject` action from PENDING_CREDIT_APPROVAL  
**Editable By:** `admin`, `ops`  
**Transitions:**
- ➡️ **PENDING_CREDIT_APPROVAL** (action: `reconsider_decision`) - Reopen for review
- ➡️ **PENDING_CORRECTION** (action: `return_for_corrections`) - Request more info

**What Happens:**
1. ✉️ **Email:** `sendApplicationRejected()` sent to client
2. 📝 **Reason:** Rejection reason included (from transition notes)

**Email Content:**
- Application ID
- Product name
- Rejection reason (from admin notes or default message)

**Not Terminal:** Can be reconsidered and moved back to PENDING_CREDIT_APPROVAL

---

### Rejection Path 2: Offer Declined

**State:** DECLINED  
**Reached By:** User declines offer (sets `offer.user_decision = 'REJECT'`)  
**Editable By:** None  
**Transitions:** None (terminal state)

**What Happens:**
1. ✉️ **Email:** `sendOfferDeclined()` sent to client
2. 🚫 **Application Closed:** No further action possible

**Terminal State:** Application journey ends here

---

## Correction/Return Paths

### State: PENDING_CORRECTION

**Label:** "Pending Corrections"  
**Reached By:** `flag_for_correction` action from multiple states  
**Editable By:** `user`, `agent`, `admin`, `ops`  
**Transitions:**
- ➡️ **APPLICATION** (action: `return_to_draft`) - Return to editing mode

**What Happens:**
- Admin flags application for user corrections
- User/agent can edit and update application
- Once corrected, user resubmits (back to APPLICATION → SUBMITTED flow)

**Use Cases:**
- Missing documents
- Incorrect information
- Additional information needed
- KYC issues

---

### State: REFERRED

**Label:** "Referred"  
**Reached By:** `credit_refer` action from PENDING_CREDIT_APPROVAL  
**Editable By:** `admin`, `ops`  
**Transitions:**
- ➡️ **PENDING_CREDIT_APPROVAL** (action: `reconsider_decision`) - Back to credit review
- ➡️ **UNDER_REVIEW** (action: `return_to_review`) - Back to RPA/CDE review

**What Happens:**
- Application escalated for senior review
- Additional analysis required
- Exceptional circumstances

**No Email:** No automatic email for REFERRED state

---

## Complete State Diagram

```
┌─────────────┐
│ APPLICATION │ ← Initial state (user fills application)
│ (editable)  │
└──────┬──────┘
       │ submit
       ▼
┌─────────────┐
│  SUBMITTED  │ ✉️ Application Submitted
│ (admin only)│
└──────┬──────┘
       │ start_review
       ▼
┌─────────────┐
│UNDER_REVIEW │ ✉️ Application Under Review
│ (admin only)│
└──────┬──────┘
       │ submit_for_credit_review
       ▼
┌──────────────────────┐
│PENDING_CREDIT_APPROVAL│ ✉️ Credit Team Notification
│   (admin only)        │
└──────┬────────────────┘
       │
    ┌──┴────────┬────────────┐
    │           │            │
    │credit_    │credit_     │credit_
    │approve    │reject      │refer
    │           │            │
    ▼           ▼            ▼
┌──────────┐ ┌──────────┐ ┌──────────┐
│ APPROVED │ │ REJECTED │ │ REFERRED │
└────┬─────┘ └────┬─────┘ └────┬─────┘
     │            │            │
     │ ✉️✉️ (x2)   │ ✉️          │
     │            │            │
     │ auto-      │            └──► (escalation)
     │ transition │
     │ (has_offer)│
     ▼            ▼
┌──────────┐ (terminal
│ OFFERED  │  unless 
│          │  reconsidered)
└────┬─────┘
     │ ✉️ Loan Offer Made
     │
  ┌──┴───────┐
  │          │
  │user      │user
  │accepts   │declines
  │          │
  ▼          ▼
┌──────────┐ ┌──────────┐
│ ACCEPTED │ │ DECLINED │
└────┬─────┘ └──────────┘
     │ ✉️      (terminal)
     │
     │complete_loan
     ▼
┌──────────┐
│COMPLETED │ ✉️ Application Completed
└──────────┘
(terminal)

CORRECTION PATH (from any state):
    flag_for_correction
    ─────────────────────────►
┌──────────────────┐
│PENDING_CORRECTION│
└────────┬─────────┘
         │ return_to_draft
         ▼
     APPLICATION
```

---

## Detailed Flow Breakdown

### Phase 1: Application Creation & Submission

#### Step 1: User/Agent Creates Application
**State:** APPLICATION  
**Who Can Do This:** User, Agent  
**Frontend:** Application wizard form  

**Data Collected:**
- Loan amount
- Loan term (months)
- Loan purpose
- Employment details
- Income information
- Contact information
- Bank account details
- Expense information
- Assets and liabilities

**Backend Actions:**
- Application record created with `status='DRAFT'` or `status='APPLICATION'`
- Workflow instance created with `current_state='APPLICATION'`
- Answers saved to `application_answers` table
- Documents uploaded to S3

**No Emails Sent**

---

#### Step 2: Submit Application
**Action:** `submit`  
**Triggered By:** User/Agent clicks "Submit Application"  
**API Endpoint:** `POST /applications/:id/submit`  

**Backend Process (Atomic Transaction):**
```typescript
1. Validate all required fields complete
2. Generate application snapshot (computed_snapshot)
3. Update application status to 'SUBMITTED'
4. Set submitted_at timestamp
5. Ensure workflow instance exists
6. Transition workflow: APPLICATION → SUBMITTED
7. Commit transaction (both status + workflow atomic)
8. Send email: Application Submitted
9. Generate signature documents
10. Trigger OCR processing
11. Queue SFTP export
```

**Emails Sent:**
- ✉️ `sendApplicationSubmitted()` to client

**Database Changes:**
```sql
UPDATE applications SET status='SUBMITTED', submitted_at=GETUTCDATE();
UPDATE workflow_instances SET current_state='SUBMITTED';
INSERT INTO workflow_events (from_state, to_state, action) VALUES ('APPLICATION', 'SUBMITTED', 'submit');
```

**Code:** `routes/applications.submit.ts:175-214`

---

### Phase 2: Review & Processing

#### Step 3: Start Review
**Action:** `start_review`  
**Triggered By:** Admin clicks "Start Review"  
**Who Can Do:** Admin, Ops  

**Backend Process:**
```typescript
1. Transition workflow: SUBMITTED → UNDER_REVIEW
2. Send email: Application Under Review
3. Trigger additional OCR if needed
```

**Emails Sent:**
- ✉️ `sendApplicationUnderReview()` to client

**What Happens During Review:**
- RPA (Robotic Process Automation) extracts data
- CDE (Credit Decision Engine) analyzes creditworthiness (if integrated)
- Admin reviews documents:
  - ID documents
  - Proof of income (payslips)
  - Bank statements
  - Proof of address
- OCR results reviewed for accuracy
- Affordability calculated

---

#### Step 4: Submit for Credit Approval
**Action:** `submit_for_credit_review`  
**Triggered By:** Admin/Ops after review complete  
**Who Can Do:** Admin, Ops  

**Backend Process:**
```typescript
1. Transition workflow: UNDER_REVIEW → PENDING_CREDIT_APPROVAL
2. Send email to credit team
3. Gather application summary for credit team
```

**Emails Sent:**
- ✉️ `sendCreditTeamNotification()` to credit team (internal)

**Email Recipients:** From `product_settings.credit_team_emails` configuration

**Email Content:**
- Application ID
- Client name
- Requested amount
- CDE decision (if available)
- CDE recommended amount (if available)
- Link to review in NedAccess

---

### Phase 3: Credit Decision

#### Step 5A: Credit Approval
**Action:** `credit_approve`  
**Triggered By:** Credit team approves  
**Who Can Do:** Admin, Ops  

**Backend Process:**
```typescript
1. Transition workflow: PENDING_CREDIT_APPROVAL → APPROVED
2. Send TWO emails to client (approval notifications)
3. Admin creates loan offer
4. Auto-transition to OFFERED (when offer created)
```

**Emails Sent:**
- ✉️ `sendApplicationApproved()` to client (email 1)
- ✉️ `sendClientApprovalNotification()` to client (email 2)

**Both emails include:**
- Approved amount
- Interest rate
- Loan term
- Monthly payment
- Next steps

**Code:** 
- Email 1: `workflow.ts:546-566`
- Email 2: `workflow.ts:319-363`

---

#### Step 5B: Create Offer (Admin Action)
**Action:** Admin creates offer via admin panel  
**API Endpoint:** `POST /admin/applications/:id/offer`  

**Offer Details:**
- Approved amount
- Interest rate
- Loan term (months)
- Monthly payment
- Offer expiry date

**Backend Process:**
```sql
INSERT INTO application_answers 
VALUES ('offer.approved_amount', ...), 
       ('offer.interest_rate', ...),
       ('offer.loan_term_months', ...),
       ('offer.monthly_payment', ...),
       ('offer.expires_at', ...);
```

**Auto-Transition Triggered:**
- Condition: `has_offer` evaluates to true
- Transition: APPROVED → OFFERED automatically

---

#### Step 6: Offer Made (Auto-Transition)
**State:** OFFERED  
**Reached By:** Auto-transition from APPROVED when offer created  
**Editable By:** `user`, `agent`  

**What Happens:**
1. ✉️ **Email:** `sendOfferMade()` sent to client
2. 🔔 **Frontend:** Client sees offer in their dashboard
3. ⏰ **Expiry:** Offer countdown timer starts

**Email Content:**
- All loan terms
- Offer expiry date
- Accept/Decline buttons or instructions

**Client Actions:**
- Accept offer → sets `offer.user_decision = 'ACCEPT'`
- Decline offer → sets `offer.user_decision = 'REJECT'`

**Auto-Transition (Agent Applications):**
```typescript
if (isAgentInitiatedApplication()) {
  // Auto-accept offer for agent applications
  saveOfferDecision(applicationId, 'ACCEPT');
  // Skip OFFERED email
  // Immediately transition to next state
}
```

**Code:** `workflow.ts:396-411`

---

### Phase 4: Client Response

#### Step 7A: Client Accepts Offer
**Reached By:** User sets `offer.user_decision = 'ACCEPT'`  
**State Transition:** OFFERED → ACCEPTED  
**Auto-Transition:** Yes (based on offer decision field)  

**What Happens:**
1. ✉️ **Email:** `sendOfferAccepted()` sent to client
2. 📋 **Processing Queue:** Application moves to processing queue
3. 💼 **Admin Action:** Admin prepares loan disbursement

**Email Content:**
- Confirmation of acceptance
- All loan terms repeated for reference
- Next steps timeline

---

#### Step 7B: Client Declines Offer
**Reached By:** User sets `offer.user_decision = 'REJECT'`  
**State Transition:** OFFERED → DECLINED  
**Auto-Transition:** Yes (based on offer decision field)  

**What Happens:**
1. ✉️ **Email:** `sendOfferDeclined()` sent to client
2. 🚫 **Application Closed:** Terminal state, no further action

**Terminal State:** Application journey ends

---

### Phase 5: Loan Processing & Completion

#### Step 8: Processing (Optional State)
**State:** PROCESSING  
**Reached By:** Manual transition or custom workflow  
**Editable By:** `admin`, `ops`  

**What Happens:**
1. ✉️ **Email:** `sendApplicationProcessing()` sent to client
2. 💰 **Disbursement:** Loan funds being prepared
3. 📋 **Account Setup:** Client account configured
4. ✅ **Final Verifications:** All checks complete

**Email Content:**
- Application ID
- Product name
- Approved amount
- Processing timeline

**Note:** This state may not be used in all workflows - some go directly from ACCEPTED → COMPLETED

---

#### Step 9: Completion
**Action:** `complete_loan`  
**Triggered By:** Admin marks loan as complete  
**State Transition:** ACCEPTED → COMPLETED  

**What Happens:**
1. ✉️ **Email:** `sendApplicationCompleted()` sent to client
2. 💰 **Funds Disbursed:** Loan amount transferred to client
3. 📊 **Reporting:** Completion metrics recorded
4. ✅ **Final State:** Application marked complete

**Terminal State:** No further transitions possible

---

## Alternative Credit Decisions

### Credit Rejection
**State:** REJECTED  
**Reached By:** `credit_reject` action from PENDING_CREDIT_APPROVAL  

**Emails Sent:**
- ✉️ `sendApplicationRejected()` to client

**Not Terminal:** Admin can:
- ➡️ Reconsider decision (back to PENDING_CREDIT_APPROVAL)
- ➡️ Request corrections (to PENDING_CORRECTION)

---

### Credit Referral
**State:** REFERRED  
**Reached By:** `credit_refer` action from PENDING_CREDIT_APPROVAL  

**Purpose:** Escalation for senior credit review

**Admin Can:**
- ➡️ Return to credit approval (after senior review)
- ➡️ Return to review (for additional RPA/CDE processing)

**No Automatic Email**

---

## Correction Flow (Cross-Cutting)

### PENDING_CORRECTION State
**Reached From:** SUBMITTED, UNDER_REVIEW, PENDING_CREDIT_APPROVAL, APPROVED, ACCEPTED  
**Action:** `flag_for_correction` or `return_for_corrections`  

**Purpose:**
- Request missing documents
- Request corrected information
- Request additional information
- Fix validation errors

**Flow:**
```
Any State (except terminal)
    │ flag_for_correction
    ▼
PENDING_CORRECTION
    │ return_to_draft
    ▼
APPLICATION
    │ (user edits)
    │ submit
    ▼
SUBMITTED
    │ (restart review process)
```

**Who Can Edit:** User, Agent, Admin, Ops (everyone can fix)

**No Automatic Email:** Admin should communicate what needs correction

---

## Role Permissions Summary

| State | User | Agent | Admin | Ops |
|-------|------|-------|-------|-----|
| APPLICATION | ✅ Edit | ✅ Edit | ✅ Edit | ✅ Edit |
| SUBMITTED | ❌ | ❌ | ✅ Edit | ✅ Edit |
| UNDER_REVIEW | ❌ | ❌ | ✅ Edit | ✅ Edit |
| PENDING_CREDIT_APPROVAL | ❌ | ❌ | ✅ Edit | ✅ Edit |
| APPROVED | ❌ | ❌ | ✅ Edit | ✅ Edit |
| OFFERED | ✅ Respond | ✅ Respond | ❌ | ❌ |
| ACCEPTED | ❌ | ❌ | ✅ Edit | ✅ Edit |
| PENDING_CORRECTION | ✅ Edit | ✅ Edit | ✅ Edit | ✅ Edit |
| REJECTED | ❌ | ❌ | ✅ Edit | ✅ Edit |
| REFERRED | ❌ | ❌ | ✅ Edit | ✅ Edit |
| COMPLETED | ❌ View only | ❌ View only | ❌ View only | ❌ View only |
| DECLINED | ❌ View only | ❌ View only | ❌ View only | ❌ View only |

---

## Email Timeline

### User-Initiated Application (Approved & Accepted)

```
Day 1, 09:00  - User creates application (APPLICATION state)
Day 1, 10:30  - User submits
              → ✉️ Email 1: Application Submitted

Day 1, 11:00  - Admin starts review (UNDER_REVIEW)
              → ✉️ Email 2: Application Under Review

Day 2, 10:00  - Admin submits for credit approval
              → ✉️ Email 3: Credit Team Notification (internal)

Day 3, 14:00  - Credit team approves
              → ✉️ Email 4: Application Approved
              → ✉️ Email 5: Client Approval Notification

Day 3, 14:30  - Admin creates offer
              → Auto-transition to OFFERED
              → ✉️ Email 6: Loan Offer Made

Day 4, 09:00  - Client accepts offer
              → ✉️ Email 7: Offer Accepted

Day 5, 10:00  - Admin completes loan
              → ✉️ Email 8: Application Completed

Total Client Emails: 7
Total Internal Emails: 1
Timeline: 4-5 days
```

### Agent-Initiated Application (Approved)

```
Day 1, 09:00  - Agent creates application (APPLICATION)
Day 1, 09:30  - Agent submits
              → ✉️ Email 1: Application Submitted (to client)

Day 1, 10:00  - Admin starts review
              → ✉️ Email 2: Application Under Review (to client)

Day 1, 15:00  - Admin submits for credit
              → ✉️ Email 3: Credit Team Notification (internal)

Day 2, 10:00  - Credit approves
              → ✉️ Email 4: Application Approved (to client)
              → ✉️ Email 5: Client Approval (to client)

Day 2, 10:15  - Admin creates offer
              → Auto-transition to OFFERED
              → Auto-accept (no email - agent initiated)
              → Transition to ACCEPTED

Day 2, 11:00  - Admin completes loan
              → ✉️ Email 6: Application Completed (to client)

Total Client Emails: 6
Total Internal Emails: 1
Timeline: 1-2 days
```

### Rejected Application

```
Day 1, 09:00  - Submit
              → ✉️ Application Submitted

Day 1, 10:00  - Under Review
              → ✉️ Application Under Review

Day 1, 15:00  - Submit for credit
              → ✉️ Credit Team Notification (internal)

Day 2, 10:00  - Credit rejects
              → ✉️ Application Rejected (with reason)

Total Client Emails: 4
Total Internal Emails: 1
```

---

## Actions Reference

| Action | From State | To State | Who Can Trigger |
|--------|-----------|----------|-----------------|
| `submit` | APPLICATION | SUBMITTED | User, Agent |
| `start_review` | SUBMITTED | UNDER_REVIEW | Admin, Ops |
| `submit_for_credit_review` | UNDER_REVIEW | PENDING_CREDIT_APPROVAL | Admin, Ops |
| `credit_approve` | PENDING_CREDIT_APPROVAL | APPROVED | Admin, Ops |
| `credit_reject` | PENDING_CREDIT_APPROVAL | REJECTED | Admin, Ops |
| `credit_refer` | PENDING_CREDIT_APPROVAL | REFERRED | Admin, Ops |
| `make_offer` | APPROVED | OFFERED | Auto (when has_offer) |
| (user accepts) | OFFERED | ACCEPTED | Auto (offer decision) |
| (user declines) | OFFERED | DECLINED | Auto (offer decision) |
| `complete_loan` | ACCEPTED | COMPLETED | Admin, Ops |
| `flag_for_correction` | Various | PENDING_CORRECTION | Admin, Ops |
| `return_to_draft` | PENDING_CORRECTION | APPLICATION | User, Agent, Admin |
| `return_for_corrections` | APPROVED, ACCEPTED | PENDING_CORRECTION | Admin, Ops |
| `reconsider_decision` | REJECTED, REFERRED | PENDING_CREDIT_APPROVAL | Admin, Ops |
| `return_to_review` | REFERRED | UNDER_REVIEW | Admin, Ops |

---

## Auto-Transitions

### 1. APPROVED → OFFERED
**Condition:** `has_offer` = true  
**When:** Admin creates offer while in APPROVED state  
**Code:** `workflow.ts:63` (workflow definition)

**Process:**
```typescript
1. Admin clicks "Create Offer" in admin panel
2. Offer details saved to application_answers
3. Workflow checks has_offer condition
4. Auto-transition: APPROVED → OFFERED
5. Email sent: Loan Offer Made
```

### 2. OFFERED → ACCEPTED/DECLINED
**Condition:** `offer.user_decision` field value  
**When:** Client responds to offer  

**Accept Flow:**
```typescript
1. Client clicks "Accept Offer"
2. Sets offer.user_decision = 'ACCEPT'
3. Workflow checks condition
4. Auto-transition: OFFERED → ACCEPTED
5. Email sent: Offer Accepted
```

**Decline Flow:**
```typescript
1. Client clicks "Decline Offer"
2. Sets offer.user_decision = 'REJECT'
3. Workflow checks condition
4. Auto-transition: OFFERED → DECLINED
5. Email sent: Offer Declined
```

### 3. OFFERED → ACCEPTED (Agent Applications)
**Special Case:** Agent-initiated applications  
**When:** Offer is created for agent application  

**Process:**
```typescript
1. Offer created (transition to OFFERED)
2. Check: isAgentInitiatedApplication()
3. Auto-set: offer.user_decision = 'ACCEPT'
4. Skip OFFERED email (client didn't initiate)
5. Transition to ACCEPTED immediately
```

**Code:** `workflow.ts:396-411`

---

## API Endpoints

### Application Submission
- `POST /applications/:id/submit` - Submit application
- `PUT /applications/:id` - Update application (before submission)

### Workflow Transitions
- `POST /workflow/applications/:id/transition` - General workflow transition
- Requires: `action` or `to` in request body
- Validates: Role permissions, state transitions, conditions

### Admin Actions
- `POST /admin/applications/:id/start-review` - Start review
- `POST /admin/applications/:id/approve` - Approve application
- `POST /admin/applications/:id/offer` - Create offer
- `POST /admin/applications/:id/complete` - Complete loan

### Workflow Monitoring (New)
- `GET /admin/workflow/health` - Check for state mismatches
- `POST /admin/workflow/sync/:id` - Fix specific application
- `POST /admin/workflow/sync-all` - Fix all mismatches

---

## Database Tables Involved

### Core Tables
1. **applications** - Main application data
   - `id`, `user_id`, `product_id`, `status`, `submitted_at`
   
2. **workflow_instances** - Workflow state tracking
   - `id`, `application_id`, `current_state`, `is_agent_application`
   
3. **workflow_events** - Workflow transition history
   - `workflow_instance_id`, `from_state`, `to_state`, `action`, `actor_id`
   
4. **application_answers** - Form field answers
   - `application_id`, `field_key`, `field_value`

### Supporting Tables
- **users** - Client information
- **products** - Product definitions
- **form_definitions** - Form schemas
- **documents** - Uploaded documents
- **kyc_sessions** - KYC verification data

---

## Frontend Views

### User Dashboard
**Route:** `/applications`  
**Shows:**
- My Applications list
- Application status
- Next actions (if any)
- Offer details (if in OFFERED state)

### Agent Dashboard
**Route:** `/agent/applications`  
**Shows:**
- Client applications (agent-initiated)
- Application status
- Can create applications on behalf of clients
- Can submit applications

### Admin Dashboard
**Route:** `/admin/applications`  
**Shows:**
- All applications (paginated)
- Filter by status
- Bulk actions
- Workflow transitions
- Review tools

---

## Critical Business Rules

### 1. Submission Validation
✅ **Required:**
- All required form fields completed
- KYC verification passed (for user-initiated)
- At least one valid ID document
- Valid bank account information

❌ **Prevents Submission:**
- Missing required fields
- Invalid field values
- No bank details
- Failed KYC (user-initiated only)

### 2. Credit Approval Criteria
**Evaluated During Review:**
- Credit score (if available)
- Affordability (income vs expenses)
- Debt-to-income ratio
- Employment stability
- Banking behavior (from bank statements)
- Previous loan history

### 3. Offer Expiry
- Default: 30 days from offer creation
- Configurable per product
- If expired: Admin must recreate offer

### 4. Agent vs User Applications
**User-Initiated:**
- Must complete own KYC
- Receives all emails
- Must respond to offers
- Can edit own applications (in APPLICATION state)

**Agent-Initiated:**
- Agent completes KYC on behalf of client
- Client receives emails (except offer response)
- Offers auto-accepted
- Faster processing (1-2 days vs 4-5 days)

---

## Error Handling & Recovery

### State Mismatch Detection
**Script:** `yarn ts-node src/scripts/fixWorkflowStateMismatch.ts --detect-only`  
**Finds:** Applications where `applications.status` ≠ `workflow_instances.current_state`

### State Mismatch Repair
**Script:** `yarn ts-node src/scripts/fixWorkflowStateMismatch.ts`  
**Fixes:** All detected mismatches by syncing workflow to match application status

### Manual Sync (Admin API)
```bash
# Check health
curl -X GET https://nedaccess.today-ww.net/api/admin/workflow/health

# Fix specific application
curl -X POST https://nedaccess.today-ww.net/api/admin/workflow/sync/305

# Fix all mismatches
curl -X POST https://nedaccess.today-ww.net/api/admin/workflow/sync-all
```

---

## Troubleshooting Common Issues

### Issue: Application Stuck in SUBMITTED
**Symptom:** Application shows SUBMITTED but no progress  
**Cause:** Admin hasn't started review  
**Fix:** Admin must click "Start Review" to move to UNDER_REVIEW

### Issue: Workflow State Mismatch
**Symptom:** Cannot edit application, "invalid_workflow_state" error  
**Cause:** `applications.status` doesn't match `workflow_instances.current_state`  
**Fix:** Run sync script or use admin API to sync

### Issue: Client Can't Respond to Offer
**Symptom:** Offer visible but no action buttons  
**Cause:** Workflow not in OFFERED state  
**Fix:** Check workflow state, may need to transition to OFFERED

### Issue: Duplicate Approval Emails
**Symptom:** Client receives 2 approval emails  
**Cause:** Both `sendApplicationApproved()` and `sendClientApprovalNotification()` triggered  
**Fix:** Known issue, consolidation planned

---

## Performance Characteristics

### Database Operations per Submission
- ✅ 1 transaction with ~10-15 queries
- ✅ Atomic commit (all or nothing)
- ✅ Row-level locking on workflow_instances
- ✅ ~100-200ms total time

### Email Delivery
- ✅ Non-blocking (via setImmediate)
- ✅ Don't delay workflow transitions
- ✅ Logged on failure (don't throw)

### Auto-Transitions
- ✅ Checked after every manual transition
- ✅ Multiple auto-transitions can chain
- ✅ Example: APPROVED → OFFERED → ACCEPTED (for agent apps)

---

## Monitoring & Logging

### Workflow Logs
```bash
# Check workflow transitions
pm2 logs backend-staging | grep WORKFLOW

# Check specific application
pm2 logs backend-staging | grep "app 305"

# Check workflow errors
pm2 logs backend-staging --err | grep WORKFLOW
```

### Log Patterns
```
[WORKFLOW_START] { productKey, applicationId, action, to }
[WORKFLOW_CURRENT_STATE] { currentState, editableBy, transitions }
[WORKFLOW_ROLE_CHECK] { editableBy, actorRoles, roleAllowed }
[WORKFLOW_TRANSITION_SEARCH] { searchingFor, found }
[WORKFLOW_SUCCESS] { from, to, applicationId }
[WORKFLOW_ERROR] { error, productKey, applicationId }
[WORKFLOW_TX] Transitioning workflow instance X: STATE1 → STATE2
[WORKFLOW_TX] ✓ Successfully transitioned
```

### Email Logs
```
[WORKFLOW_EMAIL] Sent SUBMITTED notification to email@example.com for app 305
[CLIENT_APPROVAL] Sent approval email to email@example.com for app 305
[CREDIT_NOTIFICATION] Sent email to credit@bank.com for application 305
```

---

## Configuration

### Required Settings

**Credit Team Emails:**
```sql
INSERT INTO product_settings (product_id, setting_key, setting_value)
VALUES (
  (SELECT id FROM products WHERE key_slug = 'personal_loan'),
  'credit_team_emails',
  '["credit.team@nedbank.com.na", "loans.manager@nedbank.com.na"]'
);
```

**Environment Variables:**
```bash
SENDGRID_API_KEY=SG.xxx
EMAIL_FROM_ADDRESS=noreply@nedaccess.today.com.na
FRONTEND_ORIGIN=https://nedaccess.today-ww.net
```

---

## State Machine Validation

### Valid Transitions Matrix

| From | To | Action | Auto | Notes |
|------|----|----|------|-------|
| APPLICATION | SUBMITTED | submit | No | User/agent submits |
| SUBMITTED | UNDER_REVIEW | start_review | No | Admin starts |
| SUBMITTED | PENDING_CORRECTION | flag_for_correction | No | Admin flags |
| UNDER_REVIEW | PENDING_CREDIT_APPROVAL | submit_for_credit_review | No | Admin submits |
| UNDER_REVIEW | PENDING_CORRECTION | flag_for_correction | No | Admin flags |
| PENDING_CREDIT_APPROVAL | APPROVED | credit_approve | No | Credit approves |
| PENDING_CREDIT_APPROVAL | REJECTED | credit_reject | No | Credit rejects |
| PENDING_CREDIT_APPROVAL | REFERRED | credit_refer | No | Credit escalates |
| PENDING_CREDIT_APPROVAL | PENDING_CORRECTION | flag_for_correction | No | Need more info |
| APPROVED | OFFERED | - | **Yes** | When has_offer |
| APPROVED | PENDING_CORRECTION | return_for_corrections | No | Issues found |
| OFFERED | ACCEPTED | - | **Yes** | When decision=ACCEPT |
| OFFERED | DECLINED | - | **Yes** | When decision=REJECT |
| ACCEPTED | COMPLETED | complete_loan | No | Admin completes |
| ACCEPTED | PENDING_CORRECTION | return_for_corrections | No | Issues found |
| REJECTED | PENDING_CREDIT_APPROVAL | reconsider_decision | No | Admin reconsiders |
| REJECTED | PENDING_CORRECTION | return_for_corrections | No | Get more info |
| REFERRED | PENDING_CREDIT_APPROVAL | reconsider_decision | No | After senior review |
| REFERRED | UNDER_REVIEW | return_to_review | No | Need more data |
| PENDING_CORRECTION | APPLICATION | return_to_draft | No | Ready to edit |

---

## Testing Checklist

### Test Case 1: User Application (Happy Path)
- [ ] Create application (APPLICATION state)
- [ ] Submit application
- [ ] Verify email sent (Application Submitted)
- [ ] Verify workflow state = SUBMITTED
- [ ] Admin starts review
- [ ] Verify email sent (Under Review)
- [ ] Admin submits for credit
- [ ] Verify credit team email sent
- [ ] Credit team approves
- [ ] Verify 2 approval emails sent
- [ ] Admin creates offer
- [ ] Verify auto-transition to OFFERED
- [ ] Verify offer email sent
- [ ] User accepts offer
- [ ] Verify acceptance email sent
- [ ] Admin completes loan
- [ ] Verify completion email sent

### Test Case 2: Agent Application (Happy Path)
- [ ] Agent creates application for client
- [ ] Agent submits
- [ ] Verify workflow transitions correctly
- [ ] Verify offer auto-accepts
- [ ] Verify no offer email sent to client

### Test Case 3: Rejection Path
- [ ] Submit application
- [ ] Admin reviews
- [ ] Credit team rejects
- [ ] Verify rejection email with reason

### Test Case 4: Correction Flow
- [ ] Submit application
- [ ] Admin flags for correction
- [ ] Verify transition to PENDING_CORRECTION
- [ ] User edits and resubmits
- [ ] Verify back through workflow

---

## Summary

**Total Workflow States:** 12  
**Total Actions:** 15  
**Auto-Transitions:** 3  
**Emails per Journey:** 4-8 (depending on path)  
**Average Timeline:** 4-5 days (user), 1-2 days (agent)  

**Key Features:**
- ✅ Atomic state transitions (database + workflow)
- ✅ Role-based permissions at each state
- ✅ Automatic email notifications
- ✅ Auto-transitions based on conditions
- ✅ Correction flow for missing info
- ✅ Audit trail via workflow_events
- ✅ Recovery tools for state mismatches

**Known Issues:**
- ⚠️ Duplicate approval emails (2 emails sent on APPROVED)
- ⚠️ State validation needed for DRAFT vs APPLICATION

---

**For email details, see:** [COMPLETE_EMAIL_REFERENCE.md](.cursor/COMPLETE_EMAIL_REFERENCE.md)  
**For workflow internals, see:** [WORKFLOW_EMAIL_MAPPING.md](.cursor/WORKFLOW_EMAIL_MAPPING.md)
