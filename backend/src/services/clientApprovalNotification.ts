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
  const { sendMail } = await import('./mailer');
  
  const subject = `Loan Application Approved - Application ${emailData.applicationId}`;
  
  const amountDiffers = emailData.approvedAmount !== emailData.requestedAmount;
  
  const body = `
Dear ${emailData.clientName},

Good news! Your personal loan application has been approved.

Loan Details:
- Application ID: ${emailData.applicationId}
- Requested Amount: N$ ${emailData.requestedAmount.toFixed(2)}
- Approved Amount: N$ ${emailData.approvedAmount.toFixed(2)}${amountDiffers ? '\n- Note: Approved amount differs from requested amount' : ''}
- Interest Rate: ${emailData.interestRate}%
- Loan Term: ${emailData.loanTermMonths} months
- Estimated Monthly Payment: N$ ${emailData.monthlyPayment.toFixed(2)}

Next Steps:
You will receive a formal loan offer shortly. Please review and accept the offer to proceed with your loan.

Regards,
Nedbank Namibia
NedAccess System
  `.trim();
  
  try {
    await sendMail({
      to: emailData.clientEmail,
      subject,
      text: body,
      html: body.replace(/\n/g, '<br>'),
    });
    console.log(`[CLIENT_APPROVAL] Sent approval email to ${emailData.clientEmail} for app ${emailData.applicationId}`);
  } catch (err) {
    console.error(`[CLIENT_APPROVAL] Failed to send approval email:`, err);
    throw err;
  }
}
