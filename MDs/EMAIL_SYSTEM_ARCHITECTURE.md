# NedAccess — Email System Architecture

## Overview: Why We Moved Away from SendGrid

The original implementation sent emails directly through the **SendGrid SDK** (`@sendgrid/mail`) from inside the backend. That created a hard dependency on SendGrid's API key and delivery infrastructure. The system was migrated to route all email through an **external Notifications API** — a separately-hosted HTTP service that owns the sending credential (whichever provider it uses) and receives pre-rendered HTML/text from NedAccess. NedAccess no longer cares which provider actually delivers the email; it renders the content itself and delegates delivery.

---

## Architecture: Before vs After

### Before (SendGrid direct)

```
Business logic (workflow.ts, auth.ts, ...)
    │
    └─ email.ts
            │
            └─ mailer.ts
                    │
                    └─ @sendgrid/mail SDK ──► SendGrid API ──► Inbox
```

- API key stored in `notification_providers` DB table (provider = `sendgrid`)
- `mailer.ts` loaded key from DB, initialized `sgMail`, sent directly
- Templates rendered in `emailTemplates.ts`, passed as HTML/text to `sendMail()`

### After (Notifications API)

```
Business logic (workflow.ts, auth.ts, ...)
    │
    └─ email.ts  (thin delegation shim — unchanged interface)
            │
            └─ notificationsService.ts
                    │
                    ├─ render*(...)  ←  emailTemplates.ts (Handlebars)
                    │
                    └─ POST {NOTIFICATIONS_API_URL}/email
                            │
                            X-API-Key: <encrypted key from notification_providers>
                            Body: { to, subject, html, text, cc, bcc }
                            │
                            └─ External Notifications API ──► Inbox
```

- `notificationsService.ts` is the **sole sender** of all email
- All email HTML/text is rendered **locally** (NedAccess side) before posting
- The external API receives fully-formed content — it is just a delivery relay
- Provider credential stored in `notification_providers` table with `provider = 'notifications-api'`

---

## Layer-by-Layer Breakdown

### Layer 1: Business Logic Callers

These files call `email.ts` send functions. The interface is **identical** to what it was with SendGrid — callers required no changes.

| File | What triggers email |
|---|---|
| `routes/auth.ts` | Register, login lockout, password reset, OTP, email change |
| `services/workflow.ts` | Every application state transition |
| `services/kyc.ts` | KYC pass, fail, validation failure |
| `services/accountSecurity.ts` | Account lockout |
| `services/sftpRetryWorker.ts` | SFTP export failure / success |
| `services/incomeVerification.ts` | Income verification flagged |
| `services/dataDeletionService.ts` | Account deletion, data export ready |
| `services/userRestorationService.ts` | Account restoration |

### Layer 2: `email.ts` — Delegation Shim

`email.ts` is now a **pure forwarding layer**. It exists so that every existing import (`import { sendApplicationApproved } from './email'`) continues to work without change. All functions in `email.ts` immediately call the matching function in `notificationsService.ts`.

It also retains:
- `generateVerificationToken()` — random 32-byte hex token
- `generateVerificationUrl()` — constructs the frontend verify-email URL
- `generatePasswordResetUrl()` — constructs the frontend reset-password URL

> **Note:** `mailer.ts` (the old SendGrid sender) still exists in the codebase but is no longer called anywhere. It is dead code and can be removed once the migration is confirmed stable on production.

### Layer 3: `notificationsService.ts` — Renderer + Dispatcher

This is the **central email layer**. Every send function follows the same two-step pattern:

```typescript
// Step 1: Render locally
const rendered = await renderApplicationApproved({ email, applicationId, productName });
// rendered = { subject: string, html: string, text: string }

// Step 2: Post to external API
await sendRendered({ to: email }, rendered);
// → POST {baseUrl}/email  with X-API-Key header
```

Key behaviours:
- **Config cache**: The `notification_providers` DB row (base URL + encrypted API key) is cached for 5 minutes. Cache is invalidated when the admin saves a new configuration.
- **Plus-alias stripping**: Recipient addresses with `+TAG` suffixes (e.g. `user+test@domain.com`) are stripped to bare address (`user@domain.com`) before sending.
- **CC/BCC support**: `sendCustomEmail()` accepts optional `cc` and `bcc` arrays.

### Layer 4: `emailTemplates.ts` — Local HTML Rendering

All 31 email templates are rendered **locally** using **Handlebars.js**. This is what eliminates the dependency on provider-side templating.

```
emailTemplates.ts
    │
    ├─ Handlebars.compile(content template)
    │       └─ emailservices/emails/{template-name}-content.hbs
    │
    └─ Handlebars.compile(layout)
            └─ emailservices/template.hbs  (shared branded wrapper)
```

Every `render*()` function returns:
```typescript
{ subject: string, html: string, text: string }
```

The content template is injected into the shared layout (`template.hbs`) via a `{{body}}` slot, giving all emails a consistent branded appearance.

### Layer 5: External Notifications API

An independently-hosted HTTP API. NedAccess posts to its `POST /email` endpoint with:

```json
{
  "to": "recipient@example.com",
  "subject": "Application Submitted",
  "html": "<full HTML string>",
  "text": "Plain text fallback",
  "cc": [],
  "bcc": [],
  "attachments": []
}
```

The API key is sent in the `X-API-Key` header. The Notifications API handles the actual SMTP/API delivery using whatever provider it is configured with. NedAccess has no knowledge of or dependency on that choice.

---

## Provider Configuration

The Notifications API connection is configured in the **`notification_providers`** database table and managed via **Admin → Notifications Config**.

| Column | Value |
|---|---|
| `provider` | `notifications-api` |
| `name` | Human label (e.g. `"Production Notifications API"`) |
| `base_url` | Base URL of the Notifications API |
| `api_key` | AES-256-GCM encrypted API key |
| `is_active` | Only one row should be active at a time |

### Admin API
| Route | Description |
|---|---|
| `GET /admin/notifications/config` | List all configured providers |
| `POST /admin/notifications/config` | Upsert a provider (encrypts API key, invalidates cache) |
| `POST /admin/notifications/config/:name/activate` | Switch active provider |
| `POST /admin/notifications/config/:name/test` | Test connectivity |
| `DELETE /admin/notifications/config/:name` | Remove a provider |

Saving a new configuration immediately calls `clearNotificationsCache()` so the next send picks up the new credentials without a restart.

> **Legacy note:** `mailer.ts` still reads `notification_providers` with `provider = 'sendgrid'` for old SendGrid rows. Those rows are ignored by `notificationsService.ts` (which only reads `provider = 'notifications-api'`). Both can coexist without conflict.

---

## Email Templates (31 Total)

### Layout
All emails share `emailservices/template.hbs` — the branded Nedbank/NedAccess wrapper.

### Content Templates (`emailservices/emails/*.hbs`)

| Template file | Render function | Trigger |
|---|---|---|
| `verify-email-content.hbs` | `renderEmailVerification` | Registration |
| `password-reset-content.hbs` | `renderPasswordReset` | Forgot password |
| `otp-verification-content.hbs` | `renderOtpVerification` | 2FA OTP |
| `account-exists-content.hbs` | `renderAccountExists` | Duplicate registration attempt |
| `account-lockout-content.hbs` | `renderAccountLockout` | 5 failed login attempts |
| `account-deleted-content.hbs` | `renderAccountDeleted` | Account deletion (POPIA) |
| `account-restoration-content.hbs` | `renderAccountRestoration` | Admin restores account |
| `profile-password-changed-content.hbs` | `renderProfilePasswordChanged` | Password change confirmation |
| `profile-email-change-initiated-content.hbs` | `renderProfileEmailChangeInitiated` | Email change (to new address) |
| `profile-email-change-confirmed-content.hbs` | `renderProfileEmailChangeConfirmed` | Email change complete (to old address) |
| `kyc-passed-content.hbs` | `renderKycPassed` | KYC passed |
| `kyc-failed-content.hbs` | `renderKycFailed` | KYC failed |
| `kyc-validation-failed.hbs` | `renderKycValidationFailed` | ID vs declared data mismatch |
| `application-submitted-content.hbs` | `renderApplicationSubmitted` | Workflow: SUBMITTED |
| `application-under-review-content.hbs` | `renderApplicationUnderReview` | Workflow: UNDER_REVIEW |
| `application-approved-content.hbs` | `renderApplicationApproved` | Workflow: APPROVED |
| `application-rejected-content.hbs` | `renderApplicationRejected` | Workflow: REJECTED |
| `applications-flagged-for-correction-content.hbs` | `renderApplicationFlaggedForCorrection` | Workflow: PENDING_CORRECTION |
| `application-completed-content.hbs` | `renderApplicationCompleted` | Workflow: COMPLETED |
| `application-processing-content.hbs` | `renderApplicationProcessing` | Workflow: PROCESSING |
| `offer-made-content.hbs` | `renderOfferMade` | Workflow: OFFERED |
| `offer-accepted-content.hbs` | `renderOfferAccepted` | Workflow: ACCEPTED |
| `offer-declined-content.hbs` | `renderOfferDeclined` | Workflow: DECLINED |
| `client-approval-notification-content.hbs` | `renderClientApprovalNotification` | Loan approval detail (to client) |
| `credit-team-notification-content.hbs` | `renderCreditTeamNotification` | Loan application (to credit team) |
| `new-application-admin-content.hbs` | `renderNewApplicationAdmin` | New application (to admins) |
| `income-verification-flagged-content.hbs` | `renderIncomeVerificationFlagged` | Income mismatch flagged |
| `data-export-ready-content.hbs` | `renderDataExportReady` | POPIA data export ready for download |
| `sftp-export-failure-content.hbs` | `renderSftpExportFailure` | SFTP export failed (to ops) |
| `sftp-export-success-content.hbs` | `renderSftpExportSuccess` | SFTP export succeeded (to ops) |

---

## Send Delivery Model

### Immediate / blocking sends
These are awaited before the HTTP response is returned to the user because the user cannot continue without them:

| Email | Why blocking |
|---|---|
| Email verification | User needs the link to activate their account |
| Password reset | User is waiting for the link |
| OTP verification | User needs the code to log in |
| Account lockout | Informs user immediately |

### Deferred / non-blocking sends
These are dispatched with `setImmediate()` or in a `.catch()`-swallowed fire-and-forget pattern so they don't delay the API response:

| Email | Why deferred |
|---|---|
| All workflow transition emails | Application state already committed; email is notification only |
| KYC result emails | KYC session already saved; email is follow-up |
| SFTP export alerts | Export already logged; email is operational notification |
| Income verification flagged | Already persisted; email is async alert |

---

## Error Handling

| Scenario | Behaviour |
|---|---|
| Notifications API returns non-2xx | `sendCustomEmail` throws; caller decides whether to propagate |
| Auth emails (verify, reset, OTP) | Error propagates back to the route → HTTP 500 to the client |
| Workflow emails | Wrapped in `.catch(err => console.error(...))` — never break the transition |
| No active provider configured | `loadConfig()` throws `'No active notifications-api provider configured'` |
| Decryption failure | `openSecret` throws — caught by route layer |

---

## Security

| Concern | How handled |
|---|---|
| API key storage | AES-256-GCM encrypted in `notification_providers.api_key` using `SECRETS_ENC_KEY` |
| API key in transit | Sent in `X-API-Key` header over HTTPS only |
| Plus-alias stripping | Prevents `+TAG` tricks from bypassing recipient validation |
| No PII in subject lines | Subjects contain product names and application IDs, not names or ID numbers |
| Token expiry | Verification: 24h, Password reset: 1h, OTP: 10 min |
| Email enumeration prevention | "Account exists" email sent instead of error, preventing username discovery |

---

## Admin Email Testing

Admin portal page **Admin → Email Testing** (`/admin/email-testing`):
- Calls `POST /admin/email-tests/send` with a template name and test recipient
- Runs through the same `notificationsService` → external API path
- Tests both connectivity and template rendering end-to-end

Connection test:
```
POST /admin/notifications/config/{name}/test
    → testNotificationsConnection()
    → GET {baseUrl}/email/nedaccess/templates  (connectivity probe)
    → { ok: true, templates: [...] }
```

---

## File Map

| File | Role |
|---|---|
| `services/email.ts` | Public interface shim — all callers import from here |
| `services/notificationsService.ts` | Renderer + HTTP dispatcher to Notifications API |
| `services/emailTemplates.ts` | Handlebars render functions for all 31 email types |
| `services/emailservices/template.hbs` | Shared branded email layout |
| `services/emailservices/emails/*.hbs` | Per-email content templates (31 files) |
| `services/mailer.ts` | **Legacy** — old SendGrid sender, no longer called, pending removal |
| `routes/admin.notificationsConfig.ts` | Admin CRUD for Notifications API provider config |
| `routes/admin.emailTests.ts` | Admin email test sending UI backend |
| `queries/notificationProviders.ts` | DB queries for `notification_providers` table |

---

## Migration Notes

The old `mailer.ts` + SendGrid path is fully disconnected. The `@sendgrid/mail` package may still be in `node_modules` but is not imported by any active code path. It can be removed from `package.json` once the team confirms the Notifications API is stable in production.

The `callApi()` function in `notificationsService.ts` (marked `@deprecated`) was the intermediate step that posted to provider-side templates at `/email/nedaccess/{endpoint}`. Those provider-side templates turned out to have wrong content, so the approach was abandoned in favour of local rendering. `callApi` is kept temporarily as a connectivity fallback but will be deleted once local rendering is confirmed end-to-end.
