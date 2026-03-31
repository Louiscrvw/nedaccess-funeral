import { productSettings as QProductSettings } from '../queries';
import { sendCreditTeamNotification as sendViaNotifications } from './notificationsService';

export interface CreditTeamEmailData {
  applicationId: number;
  clientName: string;
  requestedAmount: number;
  productName: string;
  cdeDecision?: string;
  cdeRecommendedAmount?: number;
}

export async function sendCreditTeamNotification(
  productId: number,
  emailData: CreditTeamEmailData
): Promise<void> {
  const settingRows = await QProductSettings.getProductSetting(productId, 'credit_team_emails');

  if (!settingRows.length) {
    console.warn(`[CREDIT_NOTIFICATION] No credit team emails configured for product ${productId}`);
    return;
  }

  let emails: string[];
  try {
    emails = JSON.parse(settingRows[0].setting_value);
  } catch (err) {
    console.error('[CREDIT_NOTIFICATION] Invalid JSON in credit_team_emails setting:', err);
    return;
  }

  if (!Array.isArray(emails) || emails.length === 0) {
    console.warn(`[CREDIT_NOTIFICATION] Empty credit team email list for product ${productId}`);
    return;
  }

  for (const email of emails) {
    try {
      await sendViaNotifications({
        email,
        applicationId: emailData.applicationId,
        clientName: emailData.clientName,
        requestedAmount: emailData.requestedAmount,
        productName: emailData.productName,
        ...(emailData.cdeDecision ? { cdeDecision: emailData.cdeDecision } : {}),
        ...(emailData.cdeRecommendedAmount !== undefined ? { cdeRecommendedAmount: emailData.cdeRecommendedAmount } : {}),
      });
      console.log(`[CREDIT_NOTIFICATION] Sent email to ${email} for application ${emailData.applicationId}`);
    } catch (err) {
      console.error(`[CREDIT_NOTIFICATION] Failed to send email to ${email}:`, err);
    }
  }
}
