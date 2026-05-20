# NedAccess — Email System Architecture (Current)

---

## How It Works

NedAccess renders all email HTML/text locally and posts the finished content to an **external Notifications API** over HTTP. That API handles actual delivery. NedAccess has no knowledge of which SMTP provider that API uses.

```
Business logic
    │
    ▼
email.ts  (public interface — thin shim)
    │
    ▼
notificationsService.ts
    │
    ├─ render*()  ←  emailTemplates.ts  ←  Handlebars .hbs templates
    │
    └─ POST {base_url}/email
            Headers: X-API-Key: <decrypted key>
            Body:    { to, subject, html, text, cc, bcc }
            │
            ▼
        External Notifications API  →  Inbox
```

---

## The Three Active Files

### 1. `email.ts` — Public Interface

Every caller (`workflow.ts`, `auth.ts`, `kyc.ts`, etc.) imports from here. It is a pure forwarding layer — each function immediately delegates to `notificationsService.ts`. It also owns the utility functions for generating verification tokens and URLs.

```typescript
// All callers look like this — unchanged from their perspective
await sendApplicationApproved({ email, applicationId, productName });

// email.ts just delegates:
export async function sendApplicationApproved(data) {
  await notifications.sendApplicationApproved({ ... });
}
```

### 2. `notificationsService.ts` — Renderer + Dispatcher

Every send function in here does exactly two things:

```typescript
// 1. Render locally with Handlebars
const rendered = await renderApplicationApproved({ email, applicationId, productName });
// → { subject: string, html: string, text: string }

// 2. POST to external API
await sendCustomEmail({ to: email, ...rendered });
```

**`sendCustomEmail`** is the single HTTP call that sends all email:

```typescript
POST {base_url}/email
X-API-Key: {api_key}

{
  "to": "recipient@example.com",
  "subject": "...",
  "html": "<full rendered HTML>",
  "text": "plain text fallback",
  "cc": [],
  "bcc": [],
  "attachments": []
}
```

It also strips `+alias` suffixes from recipient addresses (`user+TAG@domain.com` → `user@domain.com`).

**Config loading** reads the active row from the `notification_providers` DB table (provider = `notifications-api`), decrypts the API key with `openSecret()`, and caches the result for 5 minutes. Cache is cleared whenever an admin saves a new configuration.

### 3. `emailTemplates.ts` — Local Rendering

Uses **Handlebars.js** to compile templates from disk. Every `render*()` function loads:

1. A **content template** — `emailservices/emails/{name}-content.hbs` (the email-specific body)
2. The **shared layout** — `emailservices/template.hbs` (the branded wrapper)

The content is injected into the layout via `{{body}}`. Templates are cached in memory after first load.

Every `render*()` returns:
```typescript
{ subject: string, html: string, text: string }
```

---

## Provider Configuration

Stored in the **`notification_providers`** table, managed via **Admin → Notifications Config**.

| Column | What it holds |
|---|---|
| `provider` | `notifications-api` |
| `name` | Human label (e.g. `Production Notifications API`) |
| `base_url` | Base URL of the Notifications API |
| `api_key` | AES-256-GCM encrypted API key |
| `is_active` | Only one row active at a time |

### Admin routes

| Route | Action |
|---|---|
| `GET /admin/notifications/config` | List all configured providers |
| `POST /admin/notifications/config` | Add or update a provider (encrypts key, clears cache) |
| `POST /admin/notifications/config/test-connection` | Test connectivity + stamp `validated_at` |
| `POST /admin/notifications/config/activate` | Switch the active provider |
| `DELETE /admin/notifications/config/:name` | Remove a non-active provider |

---

## All 31 Email Types

### Auth & account security

| Send function | Template | Trigger |
|---|---|---|
| `sendEmailVerification` | `verify-email-content.hbs` | User registers |
| `sendPasswordReset` | `password-reset-content.hbs` | Forgot password |
| `sendOtpVerification` | `otp-verification-content.hbs` | 2FA login |
| `sendAccountExists` | `account-exists-content.hbs` | Duplicate registration attempt |
| `sendAccountLockout` | `account-lockout-content.hbs` | 5 failed login attempts |

### Profile self-service

| Send function | Template | Trigger |
|---|---|---|
| `sendPasswordChanged` | `profile-password-changed-content.hbs` | Password changed |
| `sendEmailChangeInitiated` | `profile-email-change-initiated-content.hbs` | Email change (sent to new address) |
| `sendEmailChangeConfirmed` | `profile-email-change-confirmed-content.hbs` | Email change complete (sent to old address) |

### KYC

| Send function | Template | Trigger |
|---|---|---|
| `sendKycPassed` | `kyc-passed-content.hbs` | KYC session passed |
| `sendKycFailed` | `kyc-failed-content.hbs` | KYC session failed |
| `sendKycValidationFailed` | `kyc-validation-failed.hbs` | ID vs declared data mismatch |

### Application workflow (client-facing)

| Send function | Template | Workflow state |
|---|---|---|
| `sendApplicationSubmitted` | `application-submitted-content.hbs` | SUBMITTED |
| `sendApplicationUnderReview` | `application-under-review-content.hbs` | UNDER_REVIEW |
| `sendApplicationApproved` | `application-approved-content.hbs` | APPROVED |
| `sendApplicationRejected` | `application-rejected-content.hbs` | REJECTED |
| `sendApplicationFlaggedForCorrection` | `applications-flagged-for-correction-content.hbs` | PENDING_CORRECTION |
| `sendApplicationCompleted` | `application-completed-content.hbs` | COMPLETED |
| `sendApplicationProcessing` | `application-processing-content.hbs` | PROCESSING |
| `sendOfferMade` | `offer-made-content.hbs` | OFFERED |
| `sendOfferAccepted` | `offer-accepted-content.hbs` | ACCEPTED |
| `sendOfferDeclined` | `offer-declined-content.hbs` | DECLINED |
| `sendClientApprovalNotification` | `client-approval-notification-content.hbs` | APPROVED (loan detail) |

### Internal / ops

| Send function | Template | Trigger |
|---|---|---|
| `sendNewApplicationAdmin` | `new-application-admin-content.hbs` | New application submitted (to admins) |
| `sendCreditTeamNotification` | `credit-team-notification-content.hbs` | Application reaches credit review (to credit team) |
| `sendIncomeVerificationFlagged` | `income-verification-flagged-content.hbs` | Income mismatch detected |
| `sendSftpExportFailure` | `sftp-export-failure-content.hbs` | SFTP export failed (to ops) |
| `sendSftpExportSuccess` | `sftp-export-success-content.hbs` | SFTP export succeeded (to ops) |

### POPIA / data rights

| Send function | Template | Trigger |
|---|---|---|
| `sendAccountDeleted` | `account-deleted-content.hbs` | Account deleted |
| `sendAccountRestoration` | `account-restoration-content.hbs` | Account restored by admin |
| `sendDataExportReady` | `data-export-ready-content.hbs` | POPIA data export download ready |

---

## Blocking vs Non-blocking Sends

**Blocking** — awaited before the HTTP response goes back to the user:
- Email verification, password reset, OTP (user cannot continue without these)

**Non-blocking** — dispatched async (`setImmediate` / `.catch` swallowed):
- All workflow transition emails, KYC result emails, SFTP alerts, income verification flags

---

## Error Handling

| Scenario | Result |
|---|---|
| Notifications API returns non-2xx | `sendCustomEmail` throws |
| Auth emails (verify, reset, OTP) | Error propagates → HTTP 500 to client |
| Workflow / KYC emails | Caught and logged — never break the state transition |
| No active provider row in DB | `loadConfig()` throws `'No active notifications-api provider configured'` |

---

## File Map

| File | Purpose |
|---|---|
| `services/email.ts` | Public interface — all callers import from here |
| `services/notificationsService.ts` | Local rendering + HTTP POST to Notifications API |
| `services/emailTemplates.ts` | All 31 Handlebars `render*()` functions |
| `services/emailservices/template.hbs` | Shared branded email layout |
| `services/emailservices/emails/*.hbs` | 31 per-email content templates |
| `routes/admin.notificationsConfig.ts` | Admin CRUD for provider config |
| `routes/admin.emailTests.ts` | Admin email test page backend |
