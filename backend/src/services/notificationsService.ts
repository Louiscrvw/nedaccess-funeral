import { notificationProviders as QProviders, users as QUsers } from '../queries';
import { openSecret } from './secrets';
import {
  renderEmailVerification,
  renderPasswordReset,
  renderAccountExists,
  renderAccountLockout,
  renderAccountUnlocked,
  renderOtpVerification,
  renderProfilePasswordChanged,
  renderProfileEmailChangeInitiated,
  renderProfileEmailChangeConfirmed,
  renderKycPassed,
  renderKycFailed,
  renderKycValidationFailed,
  renderApplicationSubmitted,
  renderApplicationUnderReview,
  renderApplicationApproved,
  renderApplicationRejected,
  renderApplicationFlaggedForCorrection,
  renderApplicationCompleted,
  renderApplicationProcessing,
  renderOfferMade,
  renderOfferAccepted,
  renderOfferDeclined,
  renderOfferExpired,
  renderOfferExpiredAgent,
  renderCreditTeamNotification,
  renderClientApprovalNotification,
  renderSftpExportFailure,
  renderSftpExportSuccess,
  renderIncomeVerificationFlagged,
  renderIncomeVerificationPassthrough,
  renderDataExportReady,
  renderAccountDeleted,
  renderAccountRestoration,
  renderNewApplicationAdmin,
  renderNedbankApiAlert,
} from './emailTemplates';

const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedConfig: { baseUrl: string; apiKey: string } | null = null;
let cacheExpiry = 0;

export function clearNotificationsCache(): void {
  cachedConfig = null;
  cacheExpiry = 0;
}

async function loadConfig(): Promise<{ baseUrl: string; apiKey: string }> {
  if (cachedConfig && Date.now() < cacheExpiry) {
    return cachedConfig;
  }

  const rows = await QProviders.getActiveNotificationsApiProvider();
  if (!rows.length || !rows[0]) {
    throw new Error('No active notifications-api provider configured in notification_providers table');
  }

  const row = rows[0];
  const apiKey = openSecret(String(row.api_key));
  const baseUrl = String(row.base_url).replace(/\/$/, '');

  cachedConfig = { baseUrl, apiKey };
  cacheExpiry = Date.now() + CACHE_TTL_MS;
  return cachedConfig;
}

/**
 * @deprecated Use {@link sendCustomEmail} together with the matching `render*`
 * function from `emailTemplates.ts`. The provider-side templated routes under
 * `/email/nedaccess/*` are no longer used because their templates are wrong;
 * NedAccess renders all email HTML/text locally and posts to `/email`.
 *
 * Kept temporarily as a backstop for connectivity testing and any out-of-band
 * scripts. Remove once the `/email` migration is verified in staging.
 */
async function callApi(endpoint: string, payload: Record<string, unknown>): Promise<void> {
  const { baseUrl, apiKey } = await loadConfig();
  const url = `${baseUrl}/email/nedaccess/${endpoint}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json() as Record<string, unknown>;
      detail = JSON.stringify(body);
    } catch {
      detail = await response.text().catch(() => '');
    }
    throw new Error(`Notifications API error ${response.status} for ${endpoint}: ${detail}`);
  }
}
// Suppress "never used" in environments where TS strips dead code analysis
void callApi;

// ─── Custom / raw email — the canonical sender ──────────────────────────────

export async function sendCustomEmail(opts: {
  to: string;
  subject: string;
  html: string;
  text: string;
  cc?: string[];
  bcc?: string[];
}): Promise<{ success: boolean; messageId?: string }> {
  const { baseUrl, apiKey } = await loadConfig();
  const url = `${baseUrl}/email`;

  // Strip plus-alias from recipient: "user+TAG@domain.com" → "user@domain.com"
  const to = opts.to.replace(/\+[^@]+(?=@)/, '');

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-API-Key': apiKey,
    },
    body: JSON.stringify({
      to,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
      cc: opts.cc || [],
      bcc: opts.bcc || [],
      attachments: [],
    }),
  });

  if (!response.ok) {
    let detail = '';
    try {
      detail = JSON.stringify(await response.json());
    } catch {
      detail = await response.text().catch(() => '');
    }
    throw new Error(`Custom email API error ${response.status}: ${detail}`);
  }

  return await response.json() as { success: boolean; messageId?: string };
}

/**
 * Internal helper: take a recipient and a rendered template, post to /email.
 * Keeps every send* function in this file a one-liner.
 */
async function sendRendered(
  recipient: { to: string; cc?: string[]; bcc?: string[] },
  rendered: { subject: string; html: string; text: string },
): Promise<void> {
  await sendCustomEmail({
    to: recipient.to,
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    ...(recipient.cc ? { cc: recipient.cc } : {}),
    ...(recipient.bcc ? { bcc: recipient.bcc } : {}),
  });
}

// ─── Authentication & account ────────────────────────────────────────────────

export async function sendEmailVerification(opts: {
  email: string;
  verificationUrl: string;
}): Promise<void> {
  const rendered = await renderEmailVerification({
    email: opts.email,
    verificationUrl: opts.verificationUrl,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendPasswordReset(opts: {
  email: string;
  resetUrl: string;
  temporaryPassword?: string;
}): Promise<void> {
  const rendered = await renderPasswordReset({
    email: opts.email,
    resetUrl: opts.resetUrl,
    ...(opts.temporaryPassword ? { temporaryPassword: opts.temporaryPassword } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendAccountExists(opts: {
  email: string;
  loginUrl: string;
  resetPasswordUrl: string;
}): Promise<void> {
  const rendered = await renderAccountExists({
    email: opts.email,
    loginUrl: opts.loginUrl,
    resetPasswordUrl: opts.resetPasswordUrl,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendAccountLockout(opts: {
  email: string;
  lockoutMinutes: number;
  lockoutExpiresAt: Date;
  ipAddress: string;
}): Promise<void> {
  const rendered = await renderAccountLockout({
    email: opts.email,
    lockoutExpiresAt: opts.lockoutExpiresAt,
    ipAddress: opts.ipAddress,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendAccountUnlocked(opts: {
  email: string;
}): Promise<void> {
  const rendered = await renderAccountUnlocked({ email: opts.email });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendOtpVerification(opts: {
  email: string;
  otp: string;
  expiryMinutes: number;
}): Promise<void> {
  const rendered = await renderOtpVerification({
    email: opts.email,
    otp: opts.otp,
    expiryMinutes: opts.expiryMinutes,
  });
  await sendRendered({ to: opts.email }, rendered);
}

// ─── Profile self-service ────────────────────────────────────────────────────

export async function sendPasswordChanged(opts: {
  email: string;
  changedAt?: string;
}): Promise<void> {
  const rendered = await renderProfilePasswordChanged({
    email: opts.email,
    ...(opts.changedAt ? { changedAt: opts.changedAt } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendEmailChangeInitiated(opts: {
  email: string;
  newEmail?: string;
  verificationUrl?: string;
}): Promise<void> {
  const rendered = await renderProfileEmailChangeInitiated({
    currentEmail: opts.email,
    ...(opts.newEmail ? { newEmail: opts.newEmail } : {}),
    ...(opts.verificationUrl ? { verificationUrl: opts.verificationUrl } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendEmailChangeConfirmed(opts: {
  email: string;
  newEmail?: string;
  changedAt?: string;
}): Promise<void> {
  const rendered = await renderProfileEmailChangeConfirmed({
    previousEmail: opts.email,
    ...(opts.newEmail ? { newEmail: opts.newEmail } : {}),
    ...(opts.changedAt ? { changedAt: opts.changedAt } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

// ─── KYC ────────────────────────────────────────────────────────────────────

export async function sendKycPassed(opts: {
  email: string;
  kycSessionId: number;
  agentVerified?: boolean;
  agentName?: string;
  agentId?: string;
}): Promise<void> {
  const rendered = await renderKycPassed({
    email: opts.email,
    kycSessionId: opts.kycSessionId,
    ...(opts.agentVerified !== undefined ? { agentVerified: opts.agentVerified } : {}),
    ...(opts.agentName ? { agentName: opts.agentName } : {}),
    ...(opts.agentId ? { agentId: opts.agentId } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendKycFailed(opts: {
  email: string;
  kycSessionId: number;
  reason?: string;
}): Promise<void> {
  const rendered = await renderKycFailed({
    email: opts.email,
    kycSessionId: opts.kycSessionId,
    ...(opts.reason ? { reason: opts.reason } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendKycValidationFailed(opts: {
  email: string;
  kycSessionId: number;
  mismatches: Array<{ field: string; extracted: string; declared: string }>;
}): Promise<void> {
  const rendered = await renderKycValidationFailed({
    email: opts.email,
    kycSessionId: opts.kycSessionId,
    mismatches: opts.mismatches,
  });
  await sendRendered({ to: opts.email }, rendered);
}

// ─── Application workflow ────────────────────────────────────────────────────

export async function sendApplicationSubmitted(opts: {
  email: string;
  applicationId: number;
  productName: string;
  submittedAt?: string;
}): Promise<void> {
  const rendered = await renderApplicationSubmitted({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    submittedAt: opts.submittedAt ?? new Date().toLocaleString('en-NA', { dateStyle: 'medium', timeStyle: 'short' }),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendApplicationUnderReview(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  const rendered = await renderApplicationUnderReview({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendApplicationApproved(opts: {
  email: string;
  applicationId: number;
  productName: string;
  adminNotes?: string;
}): Promise<void> {
  const rendered = await renderApplicationApproved({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    ...(opts.adminNotes ? { adminNotes: opts.adminNotes } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendApplicationRejected(opts: {
  email: string;
  applicationId: number;
  productName: string;
  rejectionReason?: string;
}): Promise<void> {
  const rendered = await renderApplicationRejected({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    rejectionReason: opts.rejectionReason || 'Please contact support for more details.',
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendApplicationFlaggedForCorrection(opts: {
  email: string;
  applicationId: number;
  productName: string;
  correctionNotes?: string;
}): Promise<void> {
  const rendered = await renderApplicationFlaggedForCorrection({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    ...(opts.correctionNotes ? { correctionNotes: opts.correctionNotes } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendApplicationCompleted(opts: {
  email: string;
  applicationId: number;
  productName: string;
  adminNotes?: string;
}): Promise<void> {
  const rendered = await renderApplicationCompleted({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    ...(opts.adminNotes ? { adminNotes: opts.adminNotes } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendApplicationProcessing(opts: {
  email: string;
  applicationId: number;
  productName: string;
  approvedAmount?: string;
}): Promise<void> {
  const rendered = await renderApplicationProcessing({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    ...(opts.approvedAmount ? { approvedAmount: opts.approvedAmount } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendOfferMade(opts: {
  email: string;
  applicationId: number;
  productName: string;
  approvedAmount?: string;
  interestRate?: string;
  loanTerm?: string;
  monthlyPayment?: string;
  expiresAt?: string;
}): Promise<void> {
  const rendered = await renderOfferMade({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    ...(opts.approvedAmount ? { approvedAmount: opts.approvedAmount } : {}),
    ...(opts.interestRate ? { interestRate: opts.interestRate } : {}),
    ...(opts.loanTerm ? { loanTerm: opts.loanTerm } : {}),
    ...(opts.monthlyPayment ? { monthlyPayment: opts.monthlyPayment } : {}),
    ...(opts.expiresAt ? { expiresAt: opts.expiresAt } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendOfferAccepted(opts: {
  email: string;
  applicationId: number;
  productName: string;
  approvedAmount?: string;
  interestRate?: string;
  loanTerm?: string;
  monthlyPayment?: string;
}): Promise<void> {
  const rendered = await renderOfferAccepted({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
    ...(opts.approvedAmount ? { approvedAmount: opts.approvedAmount } : {}),
    ...(opts.interestRate ? { interestRate: opts.interestRate } : {}),
    ...(opts.loanTerm ? { loanTerm: opts.loanTerm } : {}),
    ...(opts.monthlyPayment ? { monthlyPayment: opts.monthlyPayment } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendOfferDeclined(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  const rendered = await renderOfferDeclined({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendOfferExpired(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  const rendered = await renderOfferExpired({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendOfferExpiredAgent(opts: {
  email: string;
  applicationId: number;
  productName: string;
}): Promise<void> {
  const rendered = await renderOfferExpiredAgent({
    email: opts.email,
    applicationId: opts.applicationId,
    productName: opts.productName,
  });
  await sendRendered({ to: opts.email }, rendered);
}

// ─── Internal / ops ──────────────────────────────────────────────────────────

export async function sendCreditTeamNotification(opts: {
  email: string;
  applicationId: number;
  clientName: string;
  requestedAmount: number;
  productName: string;
  cdeDecision?: string;
  cdeRecommendedAmount?: number;
  nedbankReferenceNumber?: string;
  agentName?: string;
  agentBranch?: string;
  incomeVerificationFlags?: string[];
}): Promise<void> {
  const rendered = await renderCreditTeamNotification({
    applicationId: opts.applicationId,
    clientName: opts.clientName,
    requestedAmount: opts.requestedAmount,
    productName: opts.productName,
    ...(opts.cdeDecision ? { cdeDecision: opts.cdeDecision } : {}),
    ...(opts.cdeRecommendedAmount !== undefined ? { cdeRecommendedAmount: opts.cdeRecommendedAmount } : {}),
    nedbankReferenceNumber: opts.nedbankReferenceNumber ?? '',
    ...(opts.agentName ? { agentName: opts.agentName } : {}),
    ...(opts.agentBranch ? { agentBranch: opts.agentBranch } : {}),
    ...(opts.incomeVerificationFlags && opts.incomeVerificationFlags.length > 0 ? { incomeVerificationFlags: opts.incomeVerificationFlags } : {}),
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendClientApprovalNotification(opts: {
  email: string;
  applicationId: number;
  clientName: string;
  approvedAmount: number;
  requestedAmount: number;
  interestRate: number;
  loanTermMonths: number;
  monthlyPayment: number;
}): Promise<void> {
  const rendered = await renderClientApprovalNotification({
    email: opts.email,
    applicationId: opts.applicationId,
    clientName: opts.clientName,
    approvedAmount: opts.approvedAmount,
    requestedAmount: opts.requestedAmount,
    interestRate: opts.interestRate,
    loanTermMonths: opts.loanTermMonths,
    monthlyPayment: opts.monthlyPayment,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendSftpExportFailure(opts: {
  email: string;
  exportId: string;
  applicationId: string;
  productKey: string;
  errorMessage: string;
  attemptCount: number;
  lastAttemptAt: Date;
}): Promise<void> {
  const rendered = await renderSftpExportFailure({
    exportId: opts.exportId,
    applicationId: opts.applicationId,
    productKey: opts.productKey,
    errorMessage: opts.errorMessage,
    attemptCount: opts.attemptCount,
    lastAttemptAt: opts.lastAttemptAt,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendSftpExportSuccess(opts: {
  email: string;
  exportId: string;
  productKey: string;
  fileName: string;
  rowCount: number;
  completedAt: Date;
}): Promise<void> {
  const rendered = await renderSftpExportSuccess({
    exportId: opts.exportId,
    productKey: opts.productKey,
    fileName: opts.fileName,
    rowCount: opts.rowCount,
    completedAt: opts.completedAt,
  });
  await sendRendered({ to: opts.email }, rendered);
}

// ─── Income verification ──────────────────────────────────────────────────────

export async function sendIncomeVerificationFlagged(opts: {
  email: string;
  recipientName: string;
  applicationId: number;
  flagsList: string;
  declaredIncome: number;
  extractedAverage: number;
  variancePercent: number;
  isAgentApplication: boolean;
}): Promise<void> {
  const rendered = await renderIncomeVerificationFlagged({
    recipientName: opts.recipientName,
    applicationId: opts.applicationId,
    flagsList: opts.flagsList,
    declaredIncome: opts.declaredIncome,
    extractedAverage: opts.extractedAverage,
    variancePercent: opts.variancePercent,
    isAgentApplication: opts.isAgentApplication,
  });
  await sendRendered({ to: opts.email }, rendered);
}

/**
 * FYI notification for continue-class (non-bounce) flags. Agent applications
 * only — looks up the originating agent itself since the routing module has
 * no recipient context, unlike the bounce email which is resolved upstream.
 * No-op if the application has no agent (should not happen for agent apps).
 */
export async function sendIncomeVerificationPassthrough(opts: {
  applicationId: number;
  flags: string[];
}): Promise<void> {
  const agentQuery = await QUsers.getAgentContactByApplicationId(opts.applicationId);
  if (agentQuery.length === 0) {
    console.error(`[EMAIL] Cannot send income verification passthrough email: agent not found for application ${opts.applicationId}`);
    return;
  }

  const recipientEmail = agentQuery[0].email;
  const recipientName = [agentQuery[0].first_name, agentQuery[0].last_name].filter(Boolean).join(' ') || recipientEmail;

  const rendered = await renderIncomeVerificationPassthrough({
    recipientName,
    applicationId: opts.applicationId,
    flags: opts.flags,
  });
  await sendRendered({ to: recipientEmail }, rendered);
}

// ─── GDPR / POPIA ─────────────────────────────────────────────────────────────

export async function sendAccountDeleted(opts: { email: string }): Promise<void> {
  const rendered = await renderAccountDeleted();
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendDataExportReady(opts: {
  email: string;
  exportId: string;
  fileSize: string;
  expiresAt: string;
  downloadUrl: string;
}): Promise<void> {
  const rendered = await renderDataExportReady({
    exportId: opts.exportId,
    fileSize: opts.fileSize,
    expiresAt: opts.expiresAt,
    downloadUrl: opts.downloadUrl,
  });
  await sendRendered({ to: opts.email }, rendered);
}

export async function sendAccountRestoration(opts: {
  email: string;
  setupUrl: string;
}): Promise<void> {
  const rendered = await renderAccountRestoration({
    email: opts.email,
    setupUrl: opts.setupUrl,
  });
  await sendRendered({ to: opts.email }, rendered);
}

// ─── New application admin ────────────────────────────────────────────────────

export async function sendNewApplicationAdmin(opts: {
  adminEmail: string;
  applicationId: number;
  userEmail: string;
  productName: string;
}): Promise<void> {
  const rendered = await renderNewApplicationAdmin({
    adminEmails: [opts.adminEmail],
    applicationId: opts.applicationId,
    userEmail: opts.userEmail,
    productName: opts.productName,
  });
  await sendRendered({ to: opts.adminEmail }, rendered);
}

export async function sendNedbankApiAlert(opts: {
  email: string;
  operation: string;
  resultCode: string;
  resultDescription: string;
  correlationId: string;
  environment: string;
  occurredAt: string;
}): Promise<void> {
  const rendered = await renderNedbankApiAlert({
    operation: opts.operation,
    resultCode: opts.resultCode,
    resultDescription: opts.resultDescription,
    correlationId: opts.correlationId,
    environment: opts.environment,
    occurredAt: opts.occurredAt,
  });
  await sendRendered({ to: opts.email }, rendered);
}

// ─── Connection test (admin use) ─────────────────────────────────────────────

export async function testNotificationsConnection(): Promise<{
  ok: boolean;
  templates?: string[];
  error?: string;
}> {
  try {
    const { baseUrl, apiKey } = await loadConfig();
    const response = await fetch(`${baseUrl}/email/nedaccess/templates`, {
      headers: { 'X-API-Key': apiKey },
    });
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}` };
    }
    const data = await response.json() as { templates?: string[] };
    const result: { ok: boolean; templates?: string[]; error?: string } = { ok: true };
    if (data.templates !== undefined) result.templates = data.templates;
    return result;
  } catch (err: any) {
    return { ok: false, error: String(err?.message ?? err) };
  }
}
