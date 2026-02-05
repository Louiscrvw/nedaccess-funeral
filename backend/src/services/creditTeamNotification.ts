import { productSettings as QProductSettings } from '../queries';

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
  
  const subject = `Credit Review Required: Application ${emailData.applicationId}`;
  
  let cdeInfo = '';
  if (emailData.cdeDecision) {
    cdeInfo = `\n- CDE Decision: ${emailData.cdeDecision}`;
  }
  if (emailData.cdeRecommendedAmount) {
    cdeInfo += `\n- CDE Recommended Amount: N$ ${emailData.cdeRecommendedAmount.toFixed(2)}`;
    if (emailData.cdeRecommendedAmount !== emailData.requestedAmount) {
      cdeInfo += ' (differs from requested)';
    }
  }
  
  const body = `
Dear Credit Team,

A new personal loan application requires your review.

Application Details:
- Application ID: ${emailData.applicationId}
- Client Name: ${emailData.clientName}
- Requested Amount: N$ ${emailData.requestedAmount.toFixed(2)}${cdeInfo}
- Product: ${emailData.productName}

Please review and approve/reject/refer this application in NedAccess.

Regards,
NedAccess System
  `.trim();
  
  const { sendMail } = await import('./mailer');
  
  for (const email of emails) {
    try {
      await sendMail({
        to: email,
        subject,
        text: body,
        html: body.replace(/\n/g, '<br>'),
      });
      console.log(`[CREDIT_NOTIFICATION] Sent email to ${email} for application ${emailData.applicationId}`);
    } catch (err) {
      console.error(`[CREDIT_NOTIFICATION] Failed to send email to ${email}:`, err);
    }
  }
}
