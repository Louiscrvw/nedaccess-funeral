# NedAccess — Email Inventory

## Transport

All emails are sent via **SendGrid** (`@sendgrid/mail`) through `sendMail()` in `backend/src/services/mailer.ts`.  
Credentials are loaded at runtime from the `email_credentials` database table.

Every `.hbs` content template is wrapped by the shared layout:  
`backend/src/services/emailservices/template.hbs`

Content templates live in:  
`backend/src/services/emailservices/emails/`

---

## Authentication & Account

| # | Function | HBS Template | Called From | Trigger |
|---|---|---|---|---|
| 1 | `sendEmailVerification` | `verify-email-content.hbs` | `routes/auth.ts` | User self-registers or requests a resend of the verification email |
| 2 | `sendPasswordReset` | `password-reset-content.hbs` | `routes/auth.ts`, `routes/admin.ts`, `scripts/bulkImportAgents.ts` | Forgot password flow, admin resets a user's password, new user creation with temp password, account lockout |
| 3 | `sendAccountExistsEmail` | `account-exists-content.hbs` | `routes/auth.ts` | Registration attempt with an already-registered email (anti-enumeration security measure) |
| 4 | `sendAccountLockoutEmail` | `account-lockout-content.hbs` | `services/accountSecurity.ts` | 5+ failed login attempts within 15 minutes |
| 5 | `sendOtpVerification` | `otp-verification-content.hbs` | `services/otpService.ts` | OTP / MFA login step |

---

## Profile Self-Service

> All three are inline HTML — no `.hbs` template. Called from `routes/profile.ts`.

| # | Trigger |
|---|---|
| 6 | User successfully changes their own password |
| 7 | User initiates an email address change (verification sent to new address) |
| 8 | User confirms new email — notification sent to old address |

---

## KYC

| # | Function | HBS Template | Called From | Trigger |
|---|---|---|---|---|
| 9 | `sendKycPassed` / `sendKycCompletionEmail` (pass) | `kyc-passed-content.hbs` | `services/kycJobProcessor.ts`, `routes/kyc.ts`, `routes/admin.ts`, `services/agentKycService.ts` | Automated KYC pass, admin manual approval, agent-verified KYC |
| 10 | `sendKycCompletionEmail` (fail) | `kyc-failed-content.hbs` | `services/kycJobProcessor.ts`, `routes/kyc.ts` | Automated KYC failure |
| 11 | `sendKycValidationFailedEmail` | `kyc-validation-failed.hbs` | `services/kyc.ts` | Textract-extracted document data does not match user's declared identity fields (name, DOB, ID number, gender) |

---

## Application Workflow

> All triggered by state transitions in `services/workflow.ts`.  
> `sendApplicationApproved` is also called from `routes/integrations.ts` on an external integration callback.

| # | Function | HBS Template | Workflow State Transition |
|---|---|---|---|
| 12 | `sendApplicationSubmitted` | `application-submitted-content.hbs` | → `SUBMITTED` |
| 13 | `sendApplicationUnderReview` | `application-under-review-content.hbs` | → `UNDER_REVIEW` |
| 14 | `sendApplicationApproved` | `application-approved-content.hbs` | → `APPROVED` |
| 15 | `sendApplicationRejected` | `application-rejected-content.hbs` | → `REJECTED` |
| 16 | `sendApplicationCompleted` | `application-completed-content.hbs` | → `COMPLETED` |
| 17 | `sendOfferMade` | `offer-made-content.hbs` | → `OFFERED` |
| 18 | `sendOfferAccepted` | `offer-accepted-content.hbs` | → `ACCEPTED` |
| 19 | `sendOfferDeclined` | `offer-declined-content.hbs` | → `DECLINED` |
| 20 | `sendApplicationProcessing` | `application-processing-content.hbs` | → `PROCESSING` |
| 30 | `sendOfferExpired` | `offer-expired-content.hbs` | → `OFFER_EXPIRED` (USER apps — client) |
| 31 | `sendOfferExpiredAgent` | `offer-expired-agent-content.hbs` | → `OFFER_EXPIRED` (AGENT apps — agent only) |

---

## Internal / Ops Notifications

> All inline HTML — no `.hbs` template.

| # | Function | Called From | Trigger |
|---|---|---|---|
| 21 | `sendCreditTeamNotification` | `services/workflow.ts` | Application enters credit review — sent to all addresses in the product's `credit_team_emails` setting |
| 22 | `sendClientApprovalNotification` | `services/workflow.ts` | Credit team formally approves an application |
| 23 | `sendSftpExportFailureEmail` | `workers/sftpRetryWorker.ts` | SFTP export for an application exhausts all retry attempts |

---

## Income Verification

| # | Function | HBS Template | Called From | Trigger |
|---|---|---|---|---|
| 24 | `sendIncomeVerificationFlaggedEmail` | `income-verification-flagged-content.hbs` | `services/incomeVerification.ts` | Bank statement analysis detects a discrepancy between declared and extracted income — sent to the agent (agent applications) or directly to the user (self-service applications) |

---

## GDPR / POPIA Data Subject Rights

| # | Function | HBS Template | Called From | Trigger |
|---|---|---|---|---|
| 25 | `renderAccountDeleted` + `sendMail` | `account-deleted-content.hbs` | `services/dataDeletionService.ts`, `routes/dataSubjectRights.ts` | User requests account deletion |
| 26 | `renderDataExportReady` + `sendMail` | `data-export-ready-content.hbs` | `routes/dataSubjectRights.ts` | Personal data export package is ready for download |
| 27 | `sendAccountRestoration` | `account-restoration-content.hbs`<br>*(in `backend/src/services/emails/`)* | `services/userRestorationService.ts` | Admin restores a previously deleted user account |

---

## Unwired / Demo Only

> These are defined but not called from any live route or workflow.

| # | Function | HBS Template | Notes |
|---|---|---|---|
| 28 | `sendNewApplicationAdmin` | `new-application-admin-content.hbs` | Only invoked from `scripts/send-email-templates.ts` (test script) |
| 29 | `renderCreditLifeLead` | `credit-life-lead-content.hbs` | Only invoked from demo scripts (`scripts/send-credit-life-demo.ts`, `scripts/demo-credit-life-email.ts`) |

---

## Template File Reference

| Template File | Email # |
|---|---|
| `emailservices/template.hbs` | Shared layout wrapper — used by all `.hbs` emails |
| `emailservices/emails/account-exists-content.hbs` | #3 |
| `emailservices/emails/account-lockout-content.hbs` | #4 |
| `emailservices/emails/verify-email-content.hbs` | #1 |
| `emailservices/emails/password-reset-content.hbs` | #2 |
| `emailservices/emails/otp-verification-content.hbs` | #5 |
| `emailservices/emails/kyc-passed-content.hbs` | #9 |
| `emailservices/emails/kyc-failed-content.hbs` | #10 |
| `emailservices/emails/kyc-validation-failed.hbs` | #11 |
| `emailservices/emails/application-submitted-content.hbs` | #12 |
| `emailservices/emails/application-under-review-content.hbs` | #13 |
| `emailservices/emails/application-approved-content.hbs` | #14 |
| `emailservices/emails/application-rejected-content.hbs` | #15 |
| `emailservices/emails/application-completed-content.hbs` | #16 |
| `emailservices/emails/offer-made-content.hbs` | #17 |
| `emailservices/emails/offer-accepted-content.hbs` | #18 |
| `emailservices/emails/offer-declined-content.hbs` | #19 |
| `emailservices/emails/offer-expired-content.hbs` | #30 |
| `emailservices/emails/offer-expired-agent-content.hbs` | #31 |
| `emailservices/emails/application-processing-content.hbs` | #20 |
| `emailservices/emails/income-verification-flagged-content.hbs` | #24 |
| `emailservices/emails/account-deleted-content.hbs` | #25 |
| `emailservices/emails/data-export-ready-content.hbs` | #26 |
| `services/emails/account-restoration-content.hbs` | #27 |
| `emailservices/emails/new-application-admin-content.hbs` | #28 — unwired |
| `emailservices/emails/credit-life-lead-content.hbs` | #29 — demo only |

---

**Total: 27 production emails** — 20 using named `.hbs` content templates, 7 using inline HTML.
