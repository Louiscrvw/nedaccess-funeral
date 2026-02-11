# NedAccess Email System - Executive Summary

**Generated:** 2026-02-11  
**Last Updated:** 2026-02-11

---

## Quick Stats

- **Total Email Types:** 27
- **Workflow Emails:** 10 unique states
- **Security Emails:** 6 types
- **KYC Emails:** 4 types
- **Account Management:** 5 types
- **Internal Notifications:** 2 types

---

## Email Categories

### 1. Workflow Transition Emails (10)
Automatically sent when application state changes:

| State | Email Name | Recipient |
|-------|-----------|-----------|
| SUBMITTED | Application Submitted | Client |
| UNDER_REVIEW | Application Under Review | Client |
| PENDING_CREDIT_APPROVAL | Credit Team Notification | Credit Team |
| APPROVED | Application Approved **(x2)** | Client |
| REJECTED | Application Rejected | Client |
| OFFERED | Loan Offer Made | Client |
| ACCEPTED | Offer Accepted | Client |
| DECLINED | Offer Declined | Client |
| PROCESSING | Application Processing | Client |
| COMPLETED | Application Completed | Client |

### 2. Authentication & Security (6)
| Email | When Sent |
|-------|-----------|
| Email Verification | User registration |
| Password Reset | Forgot password request |
| Password Changed | After password change |
| Account Lockout | 5 failed login attempts |
| Account Exists | Duplicate registration attempt |
| OTP Verification | 2FA code request |

### 3. KYC Process (4)
| Email | When Sent |
|-------|-----------|
| KYC Flow Completion | User completes KYC documents |
| KYC Passed | Admin approves KYC |
| KYC Failed | KYC verification fails |
| KYC Validation Failed | Document quality issues |

### 4. Account Management (5)
| Email | When Sent |
|-------|-----------|
| Email Change Verification | User changes email (to new) |
| Email Changed Confirmation | Email change complete (to old) |
| Account Restoration | Admin restores deleted account |
| Account Deletion | Account is deleted |
| Account Exists | Security notification |

### 5. Internal Notifications (2)
| Email | Recipient |
|-------|-----------|
| New Application Admin | Admin team |
| SFTP Export Failure | System admins |

---

## Critical Finding: Duplicate Approval Emails ⚠️

### Issue
When application reaches **APPROVED** state, **TWO separate emails** are sent to the client:

1. `sendApplicationApproved()` (workflow.ts:546)
2. `sendClientApprovalNotification()` (workflow.ts:319)

### Impact
- Client receives duplicate notifications
- Wastes email quota
- May cause confusion

### Recommendation
**Consolidate to single email** with comprehensive approval details

---

## Email Volume by User Journey

### Standard User Application (Approved)
```
Registration:        1 email
KYC:                 2 emails
Application Flow:    8 emails
─────────────────────────────
Total:               11 emails
Timeline:            2-4 days
```

### Agent-Initiated Application (Approved)
```
Registration:        1 email
KYC:                 0 emails (auto-approved)
Application Flow:    6 emails
─────────────────────────────
Total:               7 emails
Timeline:            1-2 days
```

### Rejected Application
```
Registration:        1 email
KYC:                 2 emails
Application Flow:    3 emails
─────────────────────────────
Total:               6 emails
Timeline:            1-3 days
```

---

## Email Delivery Methods

### Immediate Delivery ⚡
**Sent synchronously before API response**

- Email Verification
- Password Reset
- OTP Codes
- Account Lockout

**Why:** User needs these to continue their action

### Deferred Delivery ⏰
**Sent asynchronously via setImmediate()**

- All workflow emails
- KYC completion
- Account confirmations

**Why:** Don't block critical transactions

---

## Technical Architecture

### Email Service Provider
**SendGrid** via API integration

### Email Flow
```
User Action
    ↓
Business Logic
    ↓
Email Function Call
    ↓
Template Renderer
    ↓
SendGrid API
    ↓
Email Delivery
```

### Error Handling
- Workflow emails: **Non-blocking** (logged, don't throw)
- Auth emails: **Blocking** (errors returned to user)

---

## Configuration Requirements

### Environment Variables
```bash
SENDGRID_API_KEY=SG.xxxxx
EMAIL_FROM_ADDRESS=noreply@nedaccess.today.com.na
FRONTEND_ORIGIN=https://nedaccess.today-ww.net
```

### Database Configuration
```sql
-- Credit team emails
product_settings.credit_team_emails = ["email1@bank.com", "email2@bank.com"]
```

### App Configuration
```typescript
config.email.adminEmails = ['admin@bank.com']
config.email.sendgrid.fromEmail = 'noreply@...'
```

---

## Common Email Patterns

### Amount Formatting
```
N$ 50,000.00
```

### Date Formatting
```
15 February 2026
```

### Loan Terms Summary
```
- Interest Rate: 12.5%
- Loan Term: 24 months
- Monthly Payment: N$ 2,345.67
```

---

## File Locations

### Main Implementation Files

| File | Purpose |
|------|---------|
| `backend/src/services/workflow.ts` | Workflow email triggers |
| `backend/src/services/email.ts` | Email sending functions |
| `backend/src/services/emailTemplates.ts` | HTML/text templates |
| `backend/src/services/mailer.ts` | SendGrid integration |
| `backend/src/services/creditTeamNotification.ts` | Credit team emails |
| `backend/src/services/clientApprovalNotification.ts` | Client approval emails |

### Template Rendering
All templates in `emailTemplates.ts` return:
```typescript
{
  subject: string,
  text: string,    // Plain text version
  html: string     // HTML version
}
```

---

## Auto-Triggered Email Sequences

### APPROVED → OFFERED Auto-Transition
When application is approved and offer exists:
1. **APPROVED** state triggered
   - ✉️ Application Approved
   - ✉️ Client Approval Notification
2. **Auto-transition** to OFFERED
   - ✉️ Loan Offer Made

**Result:** 3 emails sent automatically

### OFFERED → ACCEPTED (Agent Apps)
Agent-initiated applications:
1. **OFFERED** state triggered
2. **Auto-accept** offer (no email)
3. Proceed to PROCESSING

**Result:** Skips offer emails

---

## Key Metrics to Monitor

### Email Delivery
- Send success rate
- Failure reasons
- Average delivery time
- Bounce rate

### User Engagement
- Email verification rate
- Offer acceptance after email
- Password reset completion rate

### System Health
- Emails sent per day
- Failed email types
- SendGrid quota usage

---

## Monitoring Commands

```bash
# Check email send count
pm2 logs backend-staging | grep "Sent.*email" | wc -l

# Find failed emails
pm2 logs backend-staging --err | grep -i "email"

# Check specific application
pm2 logs backend-staging | grep "app 123"

# Credit team notifications
pm2 logs backend-staging | grep "CREDIT_NOTIFICATION"
```

---

## Known Issues

### 1. Duplicate Approval Emails
**Status:** Known  
**Impact:** Medium  
**Fix:** Consolidate to single template

### 2. No Email Queue
**Status:** Design limitation  
**Impact:** No retry on failure  
**Fix:** Implement email queue (Bull/BullMQ)

### 3. No Email Preferences
**Status:** Feature gap  
**Impact:** Users can't opt-out  
**Fix:** Add preference system

### 4. No Delivery Tracking
**Status:** Limited visibility  
**Impact:** Can't confirm receipt  
**Fix:** Log email sends to database

---

## Recommended Improvements

### High Priority
1. ✅ **Fix duplicate approval emails** (consolidate templates)
2. ✅ **Add email queue** (retry mechanism)
3. ✅ **Log email sends** (database tracking)

### Medium Priority
4. ✅ **Email preferences** (opt-out system)
5. ✅ **Delivery tracking** (SendGrid webhook integration)
6. ✅ **Rate limiting** (prevent email spam)

### Low Priority
7. ✅ **A/B testing** (template optimization)
8. ✅ **Rich templates** (better HTML design)
9. ✅ **Multi-language** (i18n support)

---

## Testing

### Manual Testing
```bash
# Send all email templates
cd backend
yarn test:emails
```

### Test Specific Email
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

## Documentation Files

For detailed information, see:

1. **[WORKFLOW_EMAIL_MAPPING.md](.cursor/WORKFLOW_EMAIL_MAPPING.md)**  
   Detailed workflow email specifications

2. **[COMPLETE_EMAIL_REFERENCE.md](.cursor/COMPLETE_EMAIL_REFERENCE.md)**  
   All 27 email types documented

3. **[WORKFLOW_EMAIL_VISUAL.md](.cursor/WORKFLOW_EMAIL_VISUAL.md)**  
   Visual flowcharts and examples

---

## Quick Reference Table

| Need | Email Type | Triggered By | File:Line |
|------|-----------|--------------|-----------|
| User registers | Email Verification | POST /auth/register | routes/auth.ts:371 |
| User forgets password | Password Reset | POST /auth/forgot-password | routes/auth.ts:1270 |
| User locked out | Account Lockout | 5 failed logins | services/accountSecurity.ts:83 |
| Application submitted | Application Submitted | State → SUBMITTED | workflow.ts:527 |
| Credit review needed | Credit Team Alert | State → PENDING_CREDIT | workflow.ts:273 |
| Application approved | Approval (x2) | State → APPROVED | workflow.ts:319,546 |
| Offer made | Loan Offer | State → OFFERED | workflow.ts:590 |
| User accepts offer | Offer Accepted | State → ACCEPTED | workflow.ts:623 |
| Loan processing | Processing | State → PROCESSING | workflow.ts:659 |
| Loan disbursed | Completed | State → COMPLETED | workflow.ts:578 |

---

## Email Content Guidelines

### Do's ✅
- Use client's name
- Include application/reference ID
- Format amounts clearly (N$ X,XXX.XX)
- Provide next steps
- Include contact info
- Use professional tone

### Don'ts ❌
- Include sensitive data (ID numbers, passwords)
- Use jargon or acronyms
- Send duplicate information
- Omit important deadlines
- Forget unsubscribe links (for marketing)

---

## Security Considerations

### Token Expiry Times
- Email verification: **24 hours**
- Password reset: **1 hour**
- OTP codes: **10 minutes**

### PII Handling
- ✅ Client name (needed for personalization)
- ✅ Email address (recipient)
- ✅ Application ID (reference)
- ✅ Loan amounts (transaction data)
- ❌ ID numbers (never included)
- ❌ Account numbers (never included)
- ❌ Passwords (never sent)

### Email Enumeration Prevention
- Account exists emails prevent enumeration attacks
- Consistent response times for existing/non-existing accounts

---

## Support & Troubleshooting

### Email Not Received?
1. Check spam/junk folder
2. Verify email address in database
3. Check backend logs for send confirmation
4. Check SendGrid activity dashboard
5. Verify sender domain authentication

### Wrong Email Content?
1. Check database values (amounts, status)
2. Verify template rendering
3. Check offer generation logic
4. Review data formatting functions

### Duplicate Emails?
1. Check for APPROVED state (sends 2 by design)
2. Review auto-transition logic
3. Check for manual admin triggers
4. Verify workflow state machine

---

## Contact & Maintenance

**Email System Owner:** Development Team  
**SendGrid Account:** [Account Details]  
**Last Review:** 2026-02-11  
**Next Review:** Quarterly

---

## Summary

NedAccess sends **27 different types of emails** across 5 categories:
- 10 workflow transition emails
- 6 security/auth emails
- 4 KYC emails
- 5 account management emails
- 2 internal notifications

**Average client receives 7-11 emails** per application journey.

**Key improvement needed:** Consolidate duplicate approval emails.

**Email system is:** Functional but could benefit from queue system and delivery tracking.

---

**For detailed documentation, refer to the comprehensive reference files.**
