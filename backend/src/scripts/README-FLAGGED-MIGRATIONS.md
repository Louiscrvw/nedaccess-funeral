.# Flagged Income Verification Migration

## Overview

These scripts help you migrate existing applications that have flagged income verifications to the new `PENDING_CORRECTION` workflow state.

## Background

Applications that were flagged by income verification **before** the PENDING_CORRECTION workflow was implemented are stuck in the `SUBMITTED` state with `verification.status = 'FLAGGED'` in their answers. These applications need to be transitioned to the new `PENDING_CORRECTION` state so users/agents can see the correction banners and edit their applications.

## Available Scripts

### 1. Check Flagged Applications (Read-Only)

**Command:**
```bash
yarn check:flagged
```

**What it does:**
- Shows all applications that have flagged income verifications
- Displays detailed information for each application
- Shows who will be notified (user or agent)
- Lists all verification flags
- **Does NOT make any changes** to the database

**Use this first** to see what will be affected.

### 2. Migrate Flagged Applications

**Command:**
```bash
yarn migrate:flagged
```

**What it does:**
- Finds all applications with `verification.status = 'FLAGGED'`
- Transitions them to `PENDING_CORRECTION` workflow state
- **Does NOT send email notifications** (dry run mode)

**Use this** to migrate applications without spamming users with emails.

### 3. Migrate with Email Notifications

**Command:**
```bash
yarn migrate:flagged:emails
```

**What it does:**
- Same as above, but **sends email notifications** to users/agents
- Emails explain what needs to be corrected
- Includes specific verification flags
- Different messaging for agents vs users

**Use this** when you're ready to notify users/agents about the corrections needed.

## Recommended Workflow

### Step 1: Check What Will Be Migrated
```bash
yarn check:flagged
```

**Review the output:**
- How many applications are flagged?
- Are they user-initiated or agent-initiated?
- What are the specific flags?
- Who will be notified?

### Step 2: Migrate Without Emails (Safe)
```bash
yarn migrate:flagged
```

**This will:**
- ✅ Transition applications to PENDING_CORRECTION state
- ✅ Users/agents will see correction banners on the frontend
- ✅ Applications become editable again
- ❌ No emails sent (you can test the UI first)

### Step 3: (Optional) Send Emails Later
```bash
yarn migrate:flagged:emails
```

**If you ran Step 2 without emails**, applications are already in the correct state. Running this again will:
- Skip applications already in PENDING_CORRECTION
- Send emails to any that were missed
- Safe to run multiple times

## What Happens After Migration?

### For Users:
1. They see a **warning banner** on their application detail page
2. Banner shows the specific issues that need fixing
3. They can click **"Edit Application"** to make corrections
4. Upon resubmission, OCR and verification run again

### For Agents:
1. Same warning banner on the agent application detail page
2. Agent-specific messaging about reviewing with client
3. Can edit the application on behalf of the client
4. Upon resubmission, verification runs again

### For Admins:
1. Can see applications in PENDING_CORRECTION status
2. Can use the **override endpoint** to bypass flags:
   ```
   POST /api/admin/applications/:id/override-verification
   ```
3. Override transitions application directly to UNDER_REVIEW

## Example Output

### Check Script Output:
```
📋 Found 3 flagged application(s):

1. Application #245
   Product:        Personal Loan Application (personal_loan)
   Current Status: SUBMITTED → Will transition to: PENDING_CORRECTION
   Type:           👥 User-initiated
   Recipient:      John Doe (john@example.com)
   
   Income Details:
     Declared:     N$ 15,000.00
     Extracted:    N$ 12,500.00
     Variance:     20.0%
   
   Flags (3):
     1. Income variance 20.0% exceeds tolerance 15%
     2. Name mismatch: declared "John Doe" vs statement "J Doe"
     3. Bank statement is older than 3 months
```

### Migration Script Output:
```
⏳ Starting migration...

   Processing application #245...
   ✅ Transitioned #245 to PENDING_CORRECTION
   📧 Email sent for #245

📊 Migration Summary:
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Total applications found:    3
Successfully migrated:       3
Errors:                      0
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

✅ Migration completed successfully!
```

## Filters Applied

The migration **only affects**:
- ✅ Applications with `verification.status = 'FLAGGED'`
- ✅ Personal Loan applications only (`product_key = 'personal_loan'`)
- ✅ Applications NOT already in `PENDING_CORRECTION` state

**Excluded:**
- ❌ Applications already in PENDING_CORRECTION
- ❌ Non-Personal Loan products (e.g., Funeral Cover)
- ❌ Applications with PASSED verification
- ❌ Applications with ERROR verification status

## Safety Features

1. **Idempotent**: Safe to run multiple times
2. **Transaction-based**: Each application migrated in a transaction
3. **Error handling**: Continues on error, reports at the end
4. **Dry run available**: Can migrate without sending emails first
5. **Detailed logging**: Full audit trail of what was changed

## Troubleshooting

### No Applications Found
If `check:flagged` shows 0 applications:
- All verifications are passing ✅
- Applications were already migrated ✅
- Only applies to Personal Loan product

### Migration Fails for Some Applications
Check the error output at the end:
- May be workflow state issues
- May be missing product data
- Individual failures don't stop the entire migration

### Emails Not Sending
If `migrate:flagged:emails` doesn't send emails:
- Check email service configuration
- Check SendGrid credentials in `.env`
- Email failures are logged but don't fail the migration

## Support

If you encounter issues:
1. Check the migration output for specific error messages
2. Review the application in the admin panel
3. Check PM2 logs: `pm2 logs backend-staging --err --lines 100`
4. Manually check the database:
   ```sql
   SELECT a.id, a.status, aa.field_value as verification_status
   FROM applications a
   JOIN application_answers aa ON aa.application_id = a.id
   WHERE aa.field_key = 'verification.status'
   AND aa.field_value = 'FLAGGED'
   ```
