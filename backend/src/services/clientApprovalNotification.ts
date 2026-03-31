import { sendClientApprovalNotification as sendViaNotifications } from './notificationsService';

export interface ClientApprovalEmailData {
  applicationId: number;
  clientEmail: string;
  clientName: string;
  approvedAmount: number;
  requestedAmount: number;
  interestRate: number;
  loanTermMonths: number;
  monthlyPayment: number;
}

export async function sendClientApprovalNotification(
  emailData: ClientApprovalEmailData
): Promise<void> {
  try {
    await sendViaNotifications({
      email: emailData.clientEmail,
      applicationId: emailData.applicationId,
      clientName: emailData.clientName,
      approvedAmount: emailData.approvedAmount,
      requestedAmount: emailData.requestedAmount,
      interestRate: emailData.interestRate,
      loanTermMonths: emailData.loanTermMonths,
      monthlyPayment: emailData.monthlyPayment,
    });
    console.log(`[CLIENT_APPROVAL] Sent approval email to ${emailData.clientEmail} for app ${emailData.applicationId}`);
  } catch (err) {
    console.error(`[CLIENT_APPROVAL] Failed to send approval email:`, err);
    throw err;
  }
}
