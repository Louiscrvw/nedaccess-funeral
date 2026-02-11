# Complete Email Notifications Reference

**Generated:** 2026-02-11  
**Purpose:** Comprehensive documentation of ALL emails sent by NedAccess system

---

## Table of Contents

1. [Workflow Emails](#workflow-emails)
2. [Authentication & Account Emails](#authentication--account-emails)
3. [KYC Emails](#kyc-emails)
4. [Admin Notifications](#admin-notifications)
5. [Special Case Emails](#special-case-emails)
6. [Summary Tables](#summary-tables)

---

## Workflow Emails

These emails are triggered by application workflow state transitions.

### 1. Application Submitted
**Trigger:** State → `SUBMITTED`  
**Function:** `sendApplicationSubmitted()`  
**Recipient:** Client  
**When:** User completes and submits application  
**Content:**
- Application ID
- Product name  
- Submission timestamp
- Next steps message

---

### 2. Application Under Review
**Trigger:** State → `UNDER_REVIEW`  
**Function:** `sendApplicationUnderReview()`  
**Recipient:** Client  
**When:** Application enters review process  
**Content:**
- Application ID
- Product name
- Expected review timeline

---

### 3. Credit Team Notification ⚠️ INTERNAL
**Trigger:** State → `PENDING_CREDIT_APPROVAL`  
**Function:** `sendCreditTeamNotification()`  
**Recipient:** Credit Team (multiple addresses from product settings)  
**When:** Application needs credit approval  
**Content:**
- Application ID
- Client name
- Requested amount
- Product name
- CDE decision (if available)
- CDE recommended amount (if differs from requested)
- Instruction to review in NedAccess

**Configuration:** `product_settings.credit_team_emails` (JSON array)

---

### 4. Application Approved (Dual Emails) ⚠️ TWO EMAILS
**Trigger:** State → `APPROVED`  
**Recipient:** Client  
**When:** Credit team/admin approves application  

**Email 1:** `sendApplicationApproved()`
- Application ID
- Product name
- Approved amount
- Interest rate
- Loan term
- Monthly payment
- Admin notes (optional)

**Email 2:** `sendClientApprovalNotification()`
- Same details with different template
- Includes comparison to requested amount
- Next steps for offer

**Note:** Client receives **TWO** emails for approval!

---

### 5. Application Rejected
**Trigger:** State → `REJECTED`  
**Function:** `sendApplicationRejected()`  
**Recipient:** Client  
**When:** Admin/credit team rejects application  
**Content:**
- Application ID
- Product name
- Rejection reason (from transition notes)

---

### 6. Loan Offer Made
**Trigger:** State → `OFFERED`  
**Function:** `sendOfferMade()`  
**Recipient:** Client  
**When:** Formal offer is generated  
**Content:**
- Application ID
- Product name
- Approved amount
- Interest rate
- Loan term (months)
- Monthly payment
- Offer expiry date

**Special Behavior:** 
- **Agent-initiated applications:** Offer is auto-accepted, no email sent

---

### 7. Offer Accepted
**Trigger:** State → `ACCEPTED`  
**Function:** `sendOfferAccepted()`  
**Recipient:** Client  
**When:** Client accepts the loan offer  
**Content:**
- Application ID
- Product name
- Approved amount
- Interest rate
- Loan term
- Monthly payment
- Confirmation message

---

### 8. Offer Declined
**Trigger:** State → `DECLINED`  
**Function:** `sendOfferDeclined()`  
**Recipient:** Client  
**When:** Client declines the loan offer  
**Content:**
- Application ID
- Product name
- Declination acknowledgment

---

### 9. Application Processing
**Trigger:** State → `PROCESSING`  
**Function:** `sendApplicationProcessing()`  
**Recipient:** Client  
**When:** Accepted offer is being processed (funds disbursement, account setup)  
**Content:**
- Application ID
- Product name
- Approved amount
- Processing timeline

---

### 10. Application Completed
**Trigger:** State → `COMPLETED` or `ONBOARDED`  
**Function:** `sendApplicationCompleted()`  
**Recipient:** Client  
**When:** Application fully processed, loan disbursed, or account opened  
**Content:**
- Application ID
- Product name
- Admin notes (optional)
- Completion confirmation

---

## Authentication & Account Emails

### 11. Email Verification
**Trigger:** User registration (POST `/auth/register`)  
**Function:** `sendEmailVerification()`  
**File:** `routes/auth.ts:371, 514`  
**Recipient:** New user  
**When:**
- Self-signup registration
- Admin creates user account  
**Content:**
- Verification URL with token
- Token expires in 24 hours
- Instructions to verify email

**Template:** `renderEmailVerification()`

---

### 12. Password Reset
**Trigger:** User requests password reset (POST `/auth/forgot-password`)  
**Function:** `sendPasswordReset()`  
**File:** `routes/auth.ts` (password reset endpoint)  
**Recipient:** User requesting reset  
**When:** User clicks "Forgot Password"  
**Content:**
- Password reset URL with token
- Token expires in 1 hour
- Security reminder

**Template:** `renderPasswordReset()`

---

### 13. Account Lockout ⚠️ SECURITY
**Trigger:** Failed login attempts exceed threshold  
**Function:** `sendAccountLockoutEmail()`  
**File:** `services/accountSecurity.ts:83`  
**Recipient:** Account owner  
**When:** 5 failed login attempts within 15 minutes  
**Content:**
- Account locked notification
- Lockout expiry time
- IP address of attempts
- Security contact info

**Template:** `renderAccountLockout()`

**Auto-Unlock:** 30 minutes

---

### 14. Account Exists (Registration Attempt)
**Trigger:** Duplicate registration attempt  
**Function:** `sendAccountExistsEmail()`  
**File:** `routes/auth.ts`  
**Recipient:** Existing user  
**When:** Someone tries to register with existing email  
**Content:**
- Notification of registration attempt
- IP address
- Timestamp
- Password reset link if needed

**Template:** `renderAccountExists()`

**Security:** Prevents email enumeration while informing legitimate users

---

### 15. OTP Verification
**Trigger:** OTP code generation (POST `/auth/otp/send`)  
**Function:** `sendOtpVerification()`  
**File:** `services/otpService.ts:100`  
**Recipient:** User requesting OTP  
**When:** Two-factor authentication or sensitive actions  
**Content:**
- 6-digit OTP code
- Expiry time (10 minutes)
- Security warnings

**Template:** `renderOtpVerification()`

**Note:** OTP codes also logged to database for audit

---

### 16. Account Restoration
**Trigger:** Deleted account is restored (POST `/admin/users/restore/:userId`)  
**Function:** `sendAccountRestoration()`  
**File:** `routes/admin.ts`  
**Recipient:** Restored user  
**When:** Admin restores previously deleted account  
**Content:**
- Account restored notification
- New temporary password (if password was reset)
- Login instructions

**Template:** `renderAccountRestoration()`

---

## KYC Emails

### 17. KYC Passed ✅
**Trigger:** Admin approves KYC session (POST `/admin/kyc/reviews/:sessionId` with action=APPROVE)  
**Function:** `sendKycPassed()`  
**File:** `routes/admin.ts:123`  
**Recipient:** User who completed KYC  
**When:** Admin manually approves KYC review  
**Content:**
- KYC session ID
- Verification success message
- Frontend URL to continue

**Template:** `renderKycPassed()`

---

### 18. KYC Failed ❌
**Trigger:** KYC verification fails (automatic or manual)  
**Function:** `sendKycFailed()`  
**File:** `services/email.ts`  
**Recipient:** User who attempted KYC  
**When:** Face liveness fails or admin rejects  
**Content:**
- Reason for failure
- Instructions to retry
- Support contact

**Template:** `renderKycFailed()`

**Note:** Not currently triggered automatically from code, may be manual/admin-triggered

---

### 19. KYC Validation Failed
**Trigger:** KYC document validation errors  
**Function:** `sendKycValidationFailedEmail()`  
**File:** `services/email.ts:458`  
**Recipient:** User who submitted KYC  
**When:** Document quality issues, OCR failures  
**Content:**
- Validation error details
- Which documents failed
- Instructions to re-upload

**Template:** `renderKycValidationFailed()`

---

### 20. KYC Completion (Generic)
**Trigger:** KYC flow completion (various scenarios)  
**Function:** `sendKycCompletionEmail()`  
**File:** `services/email.ts:128`  
**Recipient:** User who completed KYC  
**When:**
- User completes KYC flow
- All documents uploaded and verified
**Content:**
- KYC status (passed/pending)
- Session details
- Next steps

**Note:** More flexible than `sendKycPassed()`, handles various completion states

---

## Admin Notifications

### 21. New Application Submitted (Admin Alert)
**Trigger:** New application submission  
**Function:** `sendNewApplicationAdmin()`  
**File:** `services/email.ts:171`  
**Recipient:** All admin users (from config.email.adminEmails)  
**When:** Client submits new application  
**Content:**
- Application ID
- User email
- Product name
- Frontend URL to review

**Configuration:** `config.email.adminEmails` array

**Note:** Currently not automatically triggered in workflow, may be manual or commented out

---

### 22. SFTP Export Failure ⚠️ SYSTEM
**Trigger:** SFTP export job fails  
**Function:** `sendSftpExportFailureEmail()`  
**File:** `services/email.ts:269`  
**Recipient:** System admins  
**When:** Scheduled SFTP export fails  
**Content:**
- Export ID
- Configuration name
- Error message
- Timestamp

---

## Special Case Emails

### 23. Password Changed Confirmation
**Trigger:** User successfully changes password  
**Function:** Direct `sendMail()` call  
**File:** `routes/profile.ts:840`  
**Recipient:** User  
**Content:**
- Password changed notification
- Timestamp of change
- Security contact if not authorized

---

### 24. Email Change Verification (New Email)
**Trigger:** User initiates email change  
**Function:** Direct `sendMail()` call  
**File:** `routes/profile.ts:928`  
**Recipient:** New email address  
**Content:**
- Verification link for new email
- Token expires in 24 hours
- Confirmation required to complete change

---

### 25. Email Change Confirmation (Old Email)
**Trigger:** Email change is completed  
**Function:** Direct `sendMail()` call  
**File:** `routes/profile.ts:1015`  
**Recipient:** Old email address  
**Content:**
- Notification that email was changed
- New email address
- Security contact if not authorized
- Timestamp of change

---

### 26. Account Deletion Confirmation
**Trigger:** User account is deleted (soft delete)  
**Function:** Direct `sendMail()` call  
**File:** `routes/dataSubjectRights.ts:364`  
**Recipient:** Deleted user  
**Content:**
- Account deletion confirmation
- Data retention policy
- Restoration window (if applicable)
- Final notice

---

### 27. KYC Flow Completion
**Trigger:** User completes KYC flow  
**Function:** `sendKycCompletionEmail()`  
**File:** `routes/kyc.ts:911`  
**Recipient:** User who completed KYC  
**Content:**
- KYC session ID
- Completion status
- Next steps
- Processing timeline

**Note:** Different from `sendKycPassed()` - sent automatically on flow completion

---

## Summary Tables

### Workflow State → Email Mapping

| Workflow State | Email(s) Sent | Recipient | Count |
|----------------|---------------|-----------|-------|
| DRAFT | None | - | 0 |
| SUBMITTED | Application Submitted | Client | 1 |
| UNDER_REVIEW | Application Under Review | Client | 1 |
| PENDING_CREDIT_APPROVAL | Credit Team Notification | Credit Team | 1 |
| APPROVED | Application Approved + Client Approval | Client | **2** |
| REJECTED | Application Rejected | Client | 1 |
| OFFERED | Loan Offer Made | Client | 1* |
| ACCEPTED | Offer Accepted | Client | 1 |
| DECLINED | Offer Declined | Client | 1 |
| PROCESSING | Application Processing | Client | 1 |
| COMPLETED | Application Completed | Client | 1 |
| ONBOARDED | Application Completed | Client | 1 |

*Agent-initiated applications: Offer auto-accepted, no email sent

### All Email Types by Category

| Category | Email Type | Trigger | Recipient Type |
|----------|-----------|---------|----------------|
| **Workflow** | Application Submitted | State change | Client |
| **Workflow** | Application Under Review | State change | Client |
| **Workflow** | Credit Team Notification | State change | Internal (Credit Team) |
| **Workflow** | Application Approved (x2) | State change | Client |
| **Workflow** | Application Rejected | State change | Client |
| **Workflow** | Loan Offer Made | State change | Client |
| **Workflow** | Offer Accepted | State change | Client |
| **Workflow** | Offer Declined | State change | Client |
| **Workflow** | Application Processing | State change | Client |
| **Workflow** | Application Completed | State change | Client |
| **Auth** | Email Verification | Registration | New User |
| **Auth** | Password Reset | User request | User |
| **Auth** | Account Lockout | Security event | User |
| **Auth** | Account Exists | Duplicate registration | Existing User |
| **Auth** | OTP Verification | 2FA request | User |
| **Auth** | Account Restoration | Admin restore | Restored User |
| **KYC** | KYC Passed | Admin approval | User |
| **KYC** | KYC Failed | Failure event | User |
| **KYC** | KYC Validation Failed | Doc validation | User |
| **KYC** | KYC Completion | Flow complete | User |
| **Admin** | New Application Alert | Submission | Admins |
| **System** | SFTP Export Failure | Job failure | System Admins |

**Total Email Types:** 27

---

## Email Send Patterns

### Immediate (Blocking)
- Email verification
- Password reset
- OTP codes

**Reason:** User needs immediate access to token/code

### Deferred (Non-Blocking via setImmediate)
- All workflow transition emails
- KYC completion emails
- Admin notifications

**Reason:** Don't block critical transaction commits

### Error Handling Strategy
```javascript
setImmediate(async () => {
  try {
    await sendEmail(...);
    console.log('[SUCCESS] Email sent');
  } catch (err) {
    console.error('[ERROR] Email failed:', err);
    // Don't re-throw - email failures don't block workflow
  }
});
```

---

## Typical User Journey Email Sequence

### Standard Loan Application (User-Initiated)

```
Day 1: Registration
  ✉️ Email Verification

Day 1: KYC
  ✉️ KYC Passed (if admin approves)

Day 1: Application Submission
  ✉️ Application Submitted
  ↓
  ✉️ Application Under Review

Day 2-3: Credit Review
  ✉️ Credit Team Notification (internal)
  ↓
  ✉️ Application Approved (x2 emails to client)
  ↓
  ✉️ Loan Offer Made

Day 3-4: Client Decision
  ✉️ Offer Accepted
  ↓
  ✉️ Application Processing
  ↓
  ✉️ Application Completed

Total Client Emails: 9
Total Internal Emails: 1
```

### Agent-Initiated Application

```
Day 1: Agent Creates Client
  ✉️ Email Verification (to client)

Day 1: Agent Completes KYC
  (No email - KYC auto-approved for agents)

Day 1: Agent Submits Application
  ✉️ Application Submitted
  ↓
  ✉️ Application Under Review
  ↓
  ✉️ Credit Team Notification (internal)
  ↓
  ✉️ Application Approved (x2 to client)
  ↓
  (Offer auto-accepted - NO EMAIL)
  ↓
  ✉️ Application Processing
  ↓
  ✉️ Application Completed

Total Client Emails: 7
Total Internal Emails: 1
```

---

## Email Content Details

### Amounts Formatting
All monetary amounts formatted as:
```javascript
`N$ ${amount.toLocaleString('en-NA', { 
  minimumFractionDigits: 2, 
  maximumFractionDigits: 2 
})}`
```
**Example:** `N$ 50,000.00`

### Dates Formatting
```javascript
new Date(date).toLocaleDateString('en-NA', { 
  day: 'numeric', 
  month: 'long', 
  year: 'numeric' 
})
```
**Example:** `15 February 2026`

### Timestamps
```javascript
new Date().toLocaleString('en-NA', { 
  dateStyle: 'medium', 
  timeStyle: 'short' 
})
```
**Example:** `11 Feb 2026, 14:30`

---

## Email Configuration

### SendGrid Settings
**Required Env Vars:**
- `SENDGRID_API_KEY` - SendGrid API key
- `EMAIL_FROM_ADDRESS` - Default sender email
- `FRONTEND_ORIGIN` - Base URL for email links

**Config Override:**
- `config.email.sendgrid.fromEmail` - Override sender per email type

### Admin Email Lists
**Location:** `config.email.adminEmails`  
**Used By:**
- New application notifications
- System failure alerts

**Location:** Product settings `credit_team_emails`  
**Used By:**
- Credit approval notifications

---

## Email Templates

All templates defined in `backend/src/services/emailTemplates.ts`

Each template returns:
```typescript
{
  subject: string;
  text: string;  // Plain text version
  html: string;  // HTML version
}
```

### Template Functions
1. `renderEmailVerification()`
2. `renderPasswordReset()`
3. `renderApplicationSubmitted()`
4. `renderApplicationUnderReview()`
5. `renderApplicationApproved()`
6. `renderApplicationRejected()`
7. `renderApplicationCompleted()`
8. `renderOfferMade()`
9. `renderOfferAccepted()`
10. `renderOfferDeclined()`
11. `renderApplicationProcessing()`
12. `renderKycPassed()`
13. `renderKycFailed()`
14. `renderKycValidationFailed()`
15. `renderNewApplicationAdmin()`
16. `renderAccountLockout()`
17. `renderAccountExists()`
18. `renderOtpVerification()`
19. `renderAccountRestoration()`

---

## Testing Emails

### Test Script
**File:** `backend/src/scripts/send-email-templates.ts`  
**Command:** `yarn test:emails`

Sends all email templates to test address for visual review.

### Manual Testing
```typescript
import { sendApplicationApproved } from './services/email';

await sendApplicationApproved({
  email: 'test@example.com',
  applicationId: 123,
  productName: 'Personal Loan',
  approvedAmount: 'N$ 50,000.00',
  interestRate: '12.5',
  loanTerm: '24',
  monthlyPayment: 'N$ 2,345.67'
});
```

---

## Email Failure Handling

### Workflow Emails
- **Non-blocking:** Sent via `setImmediate()`
- **Logged:** Failures logged to console
- **No retry:** Single attempt only
- **No rollback:** Workflow continues even if email fails

### Auth Emails (Critical)
- **Blocking:** Registration waits for email
- **Logged:** Failures logged and returned to user
- **May retry:** Depending on error type
- **User notified:** Error shown in UI

---

## Monitoring Email Delivery

### Backend Logs
```bash
# Check for email sends
pm2 logs backend-staging | grep -E 'WORKFLOW_EMAIL|CLIENT_APPROVAL|CREDIT_NOTIFICATION'

# Check for email failures
pm2 logs backend-staging --err | grep -i 'email'
```

### Log Patterns
- `[WORKFLOW_EMAIL] Sent {STATE} notification to {email} for app {id}`
- `[CLIENT_APPROVAL] Sent approval email to {email} for app {id}`
- `[CREDIT_NOTIFICATION] Sent email to {email} for application {id}`
- `[WORKFLOW_EMAIL] Failed to send email for app {id} to state {state}: {error}`

---

## Double Email Issue

### ⚠️ APPROVED State Sends TWO Emails

**Why?**
1. Standard workflow transition calls `sendApplicationApproved()`
2. Special logic also calls `sendClientApprovalNotification()`

**Code Locations:**
- workflow.ts:546-566 (first email)
- workflow.ts:319-363 (second email)

**Recommendation:** Consider consolidating to single email template

---

## Email Queue vs Direct Send

**Current Implementation:** Direct SendGrid API calls (no queue)

**Implications:**
- ✅ Immediate delivery
- ✅ Simple implementation
- ❌ No retry mechanism
- ❌ No rate limiting
- ❌ Single point of failure

**Future Enhancement:** Consider email queue system (Bull, BullMQ, etc.)

---

## Rate Limiting

**SendGrid Limits:**
- Free tier: 100 emails/day
- Paid tiers: Higher limits

**Current Protection:** None at application level

**Monitoring:** Check SendGrid dashboard for delivery stats

---

## Debugging Email Issues

### Common Problems

1. **Email not received:**
   - Check spam folder
   - Verify SendGrid API key
   - Check backend logs for send confirmation
   - Check SendGrid activity dashboard

2. **Wrong content:**
   - Check template rendering logic
   - Verify data passed to email function
   - Check database values (amounts, status, etc.)

3. **Duplicate emails:**
   - Check for multiple workflow transitions
   - Review auto-transition logic
   - Check for APPROVED state (sends 2 by design)

### Debug Commands

```bash
# Check recent email logs
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging | grep EMAIL | tail -50"

# Check specific application emails
ssh deployer@nedaccess.today-ww.net "pm2 logs backend-staging | grep 'app 123'"

# Check email configuration
ssh deployer@nedaccess.today-ww.net "cd /var/www/backend-staging/current && cat .env | grep EMAIL"
```

---

## Security Considerations

### Email Enumeration Prevention
- `sendAccountExistsEmail()` prevents email enumeration attacks
- Same response time for existing vs non-existing emails

### PII in Emails
Emails contain:
- ✅ Application ID (non-sensitive)
- ✅ Client name (from database)
- ✅ Amounts (transaction data)
- ❌ Full ID numbers (not included)
- ❌ Passwords (never sent)

### Token Expiry
- Email verification: 24 hours
- Password reset: 1 hour
- OTP codes: 10 minutes

---

## Quick Reference: Email Trigger Locations

| Email | File | Line/Function |
|-------|------|---------------|
| Application Submitted | workflow.ts | sendWorkflowTransitionEmail:527 |
| Application Under Review | workflow.ts | sendWorkflowTransitionEmail:537 |
| Credit Team Notification | workflow.ts | Line 273-316 |
| Application Approved | workflow.ts | sendWorkflowTransitionEmail:546 |
| Client Approval (2nd) | workflow.ts | Line 319-363 |
| Application Rejected | workflow.ts | sendWorkflowTransitionEmail:568 |
| Offer Made | workflow.ts | sendWorkflowTransitionEmail:590 |
| Offer Accepted | workflow.ts | sendWorkflowTransitionEmail:623 |
| Offer Declined | workflow.ts | sendWorkflowTransitionEmail:650 |
| Application Processing | workflow.ts | sendWorkflowTransitionEmail:659 |
| Application Completed | workflow.ts | sendWorkflowTransitionEmail:578 |
| Email Verification | routes/auth.ts | Line 371, 514 |
| Password Reset | routes/auth.ts | Forgot password endpoint |
| Account Lockout | services/accountSecurity.ts | Line 83 |
| OTP Verification | services/otpService.ts | Line 100 |
| KYC Passed | routes/admin.ts | Line 123 |

---

## Recommended Improvements

1. **Consolidate Approval Emails:** Reduce from 2 to 1 for APPROVED state
2. **Add Email Queue:** Implement retry mechanism
3. **Email Preferences:** Allow users to opt out of non-critical emails  
4. **Email Tracking:** Store email send events in database
5. **Rate Limiting:** Protect against email spam
6. **Template Versioning:** Track template changes over time
7. **Unsubscribe Links:** Add to marketing/optional emails
8. **Multi-Language:** Support email localization

---

## Configuration Checklist

Before emails work correctly:
- [ ] `SENDGRID_API_KEY` configured in .env
- [ ] `EMAIL_FROM_ADDRESS` configured
- [ ] `FRONTEND_ORIGIN` set for links in emails
- [ ] `config.email.adminEmails` populated
- [ ] `product_settings.credit_team_emails` configured per product
- [ ] SendGrid sender verified
- [ ] SendGrid domain authentication (optional but recommended)

---

**Last Updated:** 2026-02-11  
**Maintained By:** Development Team
