import { productSettings as QProductSettings } from '../queries';
import { renderNewApplicationAdmin } from './emailTemplates';
import { sendCustomEmail } from './notificationsService';

export interface BackofficeSubmissionData {
  applicationId: number;
  userEmail: string;
  productName: string;
}

export async function sendBackofficeSubmissionNotification(
  productId: number,
  data: BackofficeSubmissionData
): Promise<void> {
  const enabledRows = await QProductSettings.getProductSetting(productId, 'backoffice_submission_enabled');
  if (!enabledRows.length || enabledRows[0].setting_value !== 'true') {
    console.log(`[BACKOFFICE_NOTIFICATION] Disabled or not configured for product ${productId}`);
    return;
  }

  const emailRows = await QProductSettings.getProductSetting(productId, 'backoffice_submission_emails');
  if (!emailRows.length) {
    console.warn(`[BACKOFFICE_NOTIFICATION] No emails configured for product ${productId}`);
    return;
  }

  let emails: string[];
  try {
    emails = JSON.parse(emailRows[0].setting_value);
  } catch (err) {
    console.error('[BACKOFFICE_NOTIFICATION] Invalid JSON in backoffice_submission_emails setting:', err);
    return;
  }

  if (!Array.isArray(emails) || emails.length === 0) {
    console.warn(`[BACKOFFICE_NOTIFICATION] Empty email list for product ${productId}`);
    return;
  }

  const rendered = await renderNewApplicationAdmin({
    adminEmails: emails,
    applicationId: data.applicationId,
    userEmail: data.userEmail,
    productName: data.productName,
  });

  for (const email of emails) {
    try {
      await sendCustomEmail({
        to: email,
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      });
      console.log(`[BACKOFFICE_NOTIFICATION] Sent to ${email} for application ${data.applicationId}`);
    } catch (err) {
      console.error(`[BACKOFFICE_NOTIFICATION] Failed to send to ${email}:`, err);
    }
  }
}
