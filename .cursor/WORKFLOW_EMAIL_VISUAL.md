# Workflow Email Flow - Visual Guide

## Complete Application Journey with Emails

```
┌─────────────────────────────────────────────────────────────────┐
│                    USER REGISTRATION                             │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
                    ✉️ Email Verification
                    (sendEmailVerification)
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                    KYC VERIFICATION                              │
└─────────────────────────────────────────────────────────────────┘
                              │
                     [Upload Documents]
                              │
                     [Face Liveness Check]
                              │
                              ▼
                    ✉️ KYC Flow Completion
                    (sendKycCompletionEmail)
                              │
                     [Admin Reviews KYC]
                              │
                              ▼
                    ✉️ KYC Passed
                    (sendKycPassed)
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                  APPLICATION WORKFLOW                            │
└─────────────────────────────────────────────────────────────────┘

       [User fills application]
                │
                ▼
         ┌─────────────┐
         │    DRAFT    │  (No email)
         └─────────────┘
                │
                ▼
         ┌─────────────┐
         │  SUBMITTED  │────────────► ✉️ Application Submitted
         └─────────────┘              (to: Client)
                │
                ▼
         ┌─────────────┐
         │ UNDER_REVIEW│────────────► ✉️ Application Under Review
         └─────────────┘              (to: Client)
                │
                ▼
    ┌────────────────────────┐
    │ PENDING_CREDIT_APPROVAL│───────► ✉️ Credit Team Notification
    └────────────────────────┘         (to: Credit Team - Multiple)
                │
         [Credit Team Reviews]
                │
          ┌─────┴─────┐
          │           │
          ▼           ▼
    ┌──────────┐  ┌──────────┐
    │ APPROVED │  │ REJECTED │────────► ✉️ Application Rejected
    └──────────┘  └──────────┘          (to: Client)
          │
          ├──────────────────────────► ✉️ Application Approved
          │                            (to: Client)
          │
          └──────────────────────────► ✉️ Client Approval Notification
                                       (to: Client) ** 2nd EMAIL **
                │
         [Offer Generated]
                │
                ▼
         ┌─────────────┐
         │   OFFERED   │────────────► ✉️ Loan Offer Made
         └─────────────┘              (to: Client)
                │                     * Unless agent-initiated
      [User Decides]
                │
          ┌─────┴─────┐
          │           │
          ▼           ▼
    ┌──────────┐  ┌──────────┐
    │ ACCEPTED │  │ DECLINED │────────► ✉️ Offer Declined
    └──────────┘  └──────────┘          (to: Client)
          │
          │─────────────────────────► ✉️ Offer Accepted
                                       (to: Client)
          │
          ▼
    ┌────────────┐
    │ PROCESSING │──────────────────► ✉️ Application Processing
    └────────────┘                     (to: Client)
          │
          ▼
    ┌────────────┐
    │ COMPLETED  │──────────────────► ✉️ Application Completed
    └────────────┘                     (to: Client)
```

---

## Email Count per Path

### ✅ HAPPY PATH (User-Initiated, Approved)
```
Registration         → Email Verification        (1)
KYC Completion       → KYC Flow Completion       (1)
KYC Admin Review     → KYC Passed                (1)
Submitted            → Application Submitted     (1)
Under Review         → Application Under Review  (1)
Credit Approval      → Credit Team Notification  (1 internal)
Approved             → 2x Approval Emails        (2) ← DOUBLE
Offered              → Loan Offer Made           (1)
Accepted             → Offer Accepted            (1)
Processing           → Application Processing    (1)
Completed            → Application Completed     (1)

Total to Client: 11 emails
Total Internal: 1 email
```

### ✅ HAPPY PATH (Agent-Initiated, Approved)
```
Agent Creates Client → Email Verification        (1)
Agent Does KYC       → (auto-approved)           (0)
Submitted            → Application Submitted     (1)
Under Review         → Application Under Review  (1)
Credit Approval      → Credit Team Notification  (1 internal)
Approved             → 2x Approval Emails        (2) ← DOUBLE
Offered              → (auto-accepted)           (0)
Processing           → Application Processing    (1)
Completed            → Application Completed     (1)

Total to Client: 7 emails
Total Internal: 1 email
```

### ❌ REJECTION PATH
```
Registration         → Email Verification        (1)
KYC                  → KYC Flow Completion       (1)
KYC Admin            → KYC Passed                (1)
Submitted            → Application Submitted     (1)
Under Review         → Application Under Review  (1)
Credit Approval      → Credit Team Notification  (1 internal)
Rejected             → Application Rejected      (1)

Total to Client: 6 emails
Total Internal: 1 email
```

### 👎 OFFER DECLINED PATH
```
... (same as approved until OFFERED)
Offered              → Loan Offer Made           (1)
Declined             → Offer Declined            (1)

Additional emails: 2
```

---

## Security & Account Emails (Non-Workflow)

```
┌─────────────────┐
│ Failed Login x5 │────────► ✉️ Account Lockout Email
└─────────────────┘          (Security alert)

┌─────────────────┐
│ Forgot Password │────────► ✉️ Password Reset Link
└─────────────────┘          (Token expires: 1hr)

┌─────────────────┐
│ Change Password │────────► ✉️ Password Changed Confirmation
└─────────────────┘          (Security notification)

┌─────────────────┐
│  Change Email   │────────► ✉️ Verify New Email
│                 │          (to: new email)
│                 │────────► ✉️ Email Changed Notice
│                 │          (to: old email)
└─────────────────┘

┌─────────────────┐
│ Request OTP     │────────► ✉️ OTP Verification Code
└─────────────────┘          (6 digits, expires: 10min)

┌─────────────────┐
│ Delete Account  │────────► ✉️ Account Deletion Confirmation
└─────────────────┘          (Final notice)

┌─────────────────┐
│ Restore Account │────────► ✉️ Account Restoration
└─────────────────┘          (by admin)

┌─────────────────┐
│ Register with   │────────► ✉️ Account Exists Email
│ Existing Email  │          (Security notification)
└─────────────────┘
```

---

## Email Timing & Delivery

### Immediate Delivery (Blocking)
⏱️ **Sent before API response**

- ✅ Email Verification (registration waits)
- ✅ Password Reset (user needs link immediately)
- ✅ OTP Codes (needed for login/verification)
- ✅ Account Lockout (security alert)

**Why:** User needs these to proceed with their action

### Deferred Delivery (Non-Blocking)
⏱️ **Sent after transaction commits via setImmediate()**

- ✅ All workflow transition emails
- ✅ KYC completion emails
- ✅ Password/email change confirmations
- ✅ Account deletion confirmations

**Why:** Don't delay workflow transitions or API responses

---

## Email Frequency Analysis

### High Volume Emails (Per Application)
1. **Workflow transitions:** 8-11 emails per application
2. **Approval state:** 2 emails (duplicate)
3. **KYC process:** 2-3 emails per user

### Medium Volume Emails
- Password resets (as needed)
- Email changes (occasional)
- OTP codes (per 2FA action)

### Low Volume Emails
- Account lockouts (security events)
- Account restoration (rare)
- SFTP failures (system alerts)

### Internal Emails Only
- Credit team notifications (per application)
- SFTP export failures (system events)
- Admin application alerts (if enabled)

---

## Email Duplication Issues

### ⚠️ APPROVED State Sends 2 Emails

**Location:**
1. `workflow.ts:546-566` → `sendApplicationApproved()`
2. `workflow.ts:319-363` → `sendClientApprovalNotification()`

**Both emails:**
- Go to same recipient (client)
- Contain similar information
- Triggered by same state transition

**Impact:**
- Client receives duplicate approval notifications
- May cause confusion
- Wastes email quota

**Recommendation:**
```javascript
// Option 1: Remove duplicate
// Comment out lines 319-363 in workflow.ts

// Option 2: Different timing
// Send immediate approval, then offer details later

// Option 3: Merge templates
// Combine both into single comprehensive template
```

---

## Email Content Patterns

### Greeting
```
Dear [Client Name],
```

### Closing
```
Regards,
Nedbank Namibia
NedAccess System
```

### Action URLs
All use `env.FRONTEND_ORIGIN` or `config.urls.frontend`:
- Email verification: `{baseUrl}/verify-email?token=xxx`
- Password reset: `{baseUrl}/reset-password?token=xxx`  
- Application review: `{baseUrl}/applications/{id}`

### Amount Display
```
Requested: N$ 50,000.00
Approved:  N$ 45,000.00
Monthly:   N$ 2,345.67
```

### Loan Terms Summary
```
- Interest Rate: 12.5%
- Loan Term: 24 months
- Monthly Payment: N$ 2,345.67
```

---

## Client Email Journey Examples

### Example 1: Personal Loan Application (Approved)

```
Monday 09:00    ✉️ Email Verification
Monday 09:05    ✉️ KYC Flow Completion
Monday 14:00    ✉️ KYC Passed (admin approved)
Monday 14:15    ✉️ Application Submitted
Monday 14:16    ✉️ Application Under Review
Tuesday 10:00   ✉️ Application Approved (email 1)
Tuesday 10:00   ✉️ Client Approval Notification (email 2)
Tuesday 10:01   ✉️ Loan Offer Made
Tuesday 16:30   ✉️ Offer Accepted
Wednesday 09:00 ✉️ Application Processing
Thursday 14:00  ✉️ Application Completed

Total: 11 emails over 4 days
```

### Example 2: Funeral Cover (Agent-Initiated)

```
Monday 09:00    ✉️ Email Verification (client)
Monday 09:05    (KYC auto-approved, no email)
Monday 09:15    ✉️ Application Submitted
Monday 09:16    ✉️ Application Under Review
Monday 10:00    ✉️ Application Approved (email 1)
Monday 10:00    ✉️ Client Approval Notification (email 2)
Monday 10:01    (Offer auto-accepted, no email)
Monday 11:00    ✉️ Application Processing
Tuesday 09:00   ✉️ Application Completed

Total: 7 emails over 2 days
```

### Example 3: Rejected Application

```
Monday 09:00    ✉️ Email Verification
Monday 09:05    ✉️ KYC Flow Completion
Monday 14:00    ✉️ KYC Passed
Monday 14:15    ✉️ Application Submitted
Monday 14:16    ✉️ Application Under Review
Tuesday 10:00   ✉️ Application Rejected

Total: 6 emails over 2 days
```

---

## Email Trigger Matrix

| User Action | Immediate Email | Deferred Email(s) |
|-------------|-----------------|-------------------|
| Register account | Email Verification | - |
| Complete KYC | - | KYC Flow Completion |
| Submit application | - | Submitted + Under Review |
| Admin approves app | - | Approved (x2) + Offered |
| User accepts offer | - | Accepted |
| Admin processes | - | Processing |
| Loan disbursed | - | Completed |
| Forgot password | Password Reset | - |
| Change password | - | Password Changed |
| Change email | Email Verification (new) | Email Changed (old) |
| Failed login x5 | Account Lockout | - |
| Request OTP | OTP Code | - |
| Delete account | - | Deletion Confirmation |

---

## Email Dependencies

### Data Required for Each Email Type

**Application Emails Need:**
- Application ID ✓
- User email ✓
- Product name ✓
- Offer details (for APPROVED, OFFERED, ACCEPTED, PROCESSING)
- Admin notes (optional)

**KYC Emails Need:**
- KYC session ID ✓
- User email ✓
- Frontend URL ✓

**Auth Emails Need:**
- User email ✓
- Verification/reset token ✓
- Frontend URL ✓
- Expiry time ✓

---

## Auto-Transitions That Trigger Emails

Some state changes happen automatically and trigger emails:

### APPROVED → OFFERED
**Condition:** `has_offer` is true  
**Auto-transition:** Yes  
**Emails:**
1. Application Approved (x2) - from APPROVED state
2. Loan Offer Made - from OFFERED state

**Total:** 3 emails automatically sent

### OFFERED → ACCEPTED (Agent Apps Only)
**Condition:** `isAgentInitiatedApplication()` returns true  
**Auto-action:** `saveOfferDecision('ACCEPT')`  
**Email:** NONE (skipped for agent apps)

---

## Email Configuration Quick Reference

### Required Environment Variables
```bash
SENDGRID_API_KEY=SG.xxx
EMAIL_FROM_ADDRESS=noreply@nedaccess.today.com.na
FRONTEND_ORIGIN=https://nedaccess.today-ww.net
```

### Product Settings (Database)
```sql
-- Credit team emails for loan products
INSERT INTO product_settings (product_id, setting_key, setting_value)
VALUES (1, 'credit_team_emails', '["credit@nedbank.com.na","loans@nedbank.com.na"]');
```

### Config File (config.ts)
```typescript
email: {
  adminEmails: ['admin@nedbank.com.na'],
  sendgrid: {
    fromEmail: 'noreply@nedaccess.today.com.na',
    fromName: 'NedAccess'
  }
}
```

---

## Monitoring & Analytics

### Key Metrics to Track

1. **Email Delivery Rate**
   - Successful sends vs failures
   - Per email type

2. **User Response Rate**
   - Email verification click-through
   - Offer acceptance after email
   - Password reset usage

3. **Timing**
   - Time from SUBMITTED → UNDER_REVIEW email
   - Time from APPROVED → OFFERED email
   - Average email delivery time

4. **Failure Patterns**
   - Which email types fail most
   - Common error messages
   - Retry success rate

### Log Queries

```bash
# Count emails sent today
pm2 logs backend-staging | grep "WORKFLOW_EMAIL.*Sent" | wc -l

# Count by email type
pm2 logs backend-staging | grep "WORKFLOW_EMAIL" | grep "APPROVED" | wc -l

# Find failed emails
pm2 logs backend-staging --err | grep "EMAIL.*Failed"

# Check specific application emails
pm2 logs backend-staging | grep "app 123"
```

---

## Troubleshooting Guide

### Problem: Client didn't receive email

**Check:**
1. ✅ SendGrid dashboard - was email sent?
2. ✅ Backend logs - was email triggered?
3. ✅ Spam folder
4. ✅ Email address correct in database
5. ✅ SendGrid sender verification

**Log Check:**
```bash
pm2 logs backend-staging | grep "email_address@domain.com"
```

### Problem: Duplicate emails

**Possible Causes:**
1. APPROVED state sends 2 emails by design
2. Multiple workflow transitions
3. Auto-transition triggered
4. Admin manually triggered

**Fix:** Review workflow transition logic

### Problem: Wrong content in email

**Check:**
1. Database values (amounts, status)
2. Offer generation logic
3. Template rendering
4. Data formatting functions

---

## Future Enhancements

### Recommended Additions

1. **Email Preferences**
   ```sql
   CREATE TABLE email_preferences (
     user_id INT,
     email_type VARCHAR(50),
     enabled BIT DEFAULT 1
   );
   ```

2. **Email Tracking**
   ```sql
   CREATE TABLE email_logs (
     id INT IDENTITY(1,1),
     user_id INT,
     email_type VARCHAR(50),
     sent_at DATETIME2,
     status VARCHAR(20),
     sendgrid_message_id VARCHAR(100)
   );
   ```

3. **Email Queue**
   - Use Bull/BullMQ for retry logic
   - Rate limiting
   - Scheduled sends

4. **A/B Testing**
   - Template variants
   - Subject line testing
   - Send time optimization

5. **Rich Templates**
   - HTML with branding
   - Responsive design
   - Inline CSS

---

## SendGrid Integration Details

### API Endpoint
```
POST https://api.sendgrid.com/v3/mail/send
Authorization: Bearer {SENDGRID_API_KEY}
```

### Payload Structure
```json
{
  "personalizations": [{
    "to": [{"email": "client@example.com"}]
  }],
  "from": {"email": "noreply@nedaccess.today.com.na"},
  "subject": "Application Approved",
  "content": [
    {"type": "text/plain", "value": "..."},
    {"type": "text/html", "value": "..."}
  ]
}
```

### Response Codes
- `202` - Accepted for delivery
- `400` - Bad request (validation error)
- `401` - Unauthorized (bad API key)
- `429` - Rate limit exceeded

---

**📧 Complete email notification reference for NedAccess system**
