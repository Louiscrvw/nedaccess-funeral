import { 
  renderEmailVerification, 
  renderApplicationApproved, 
  renderKycPassed,
  getEmailContext,
  EmailVerificationData,
  ApplicationApprovedData,
  KycPassedData
} from '../services/emailTemplates';

// Example usage in your application routes/services

export class DynamicEmailService {
  
  // Example: Send verification email based on user's loan product
  static async sendVerificationEmail(userEmail: string, verificationToken: string, userProduct?: string) {
    const context = getEmailContext('customer', userProduct);
    
    const data: EmailVerificationData = {
      email: userEmail,
      verificationUrl: `https://verifytoday.com/verify?token=${verificationToken}`,
      ...context
    };

    return await renderEmailVerification(data);
  }

  // Example: Send approval email with admin context
  static async sendAdminApprovalEmail(applicationId: number, productName: string, adminNotes?: string) {
    const context = getEmailContext('admin');
    
    const base: ApplicationApprovedData = {
      email: 'admin@nedbank.com.na',
      applicationId,
      productName,
      ...context
    };
    const data: ApplicationApprovedData = adminNotes ? { ...base, adminNotes } : base;

    return await renderApplicationApproved(data);
  }

  // Example: Send KYC completion with partner branding
  static async sendKycCompletionEmail(userEmail: string, kycSessionId: number, partnerType?: string) {
    const context = getEmailContext('partner', partnerType);
    
    const data: KycPassedData = {
      email: userEmail,
      kycSessionId,
      ...context
    };

    return await renderKycPassed(data);
  }

  // Example: Custom branding for specific campaigns
  static async sendCustomBrandedEmail(userEmail: string, verificationToken: string) {
    const data: EmailVerificationData = {
      email: userEmail,
      verificationUrl: `https://verifytoday.com/verify?token=${verificationToken}`,
      emailType: 'WELCOME TO NEDBANK',
      brandName: 'Nedbank Digital Banking',
      footerText: 'Your trusted banking partner since 1888'
    };

    return await renderEmailVerification(data);
  }
}

// Usage examples in your routes:

/*
// In your auth route:
app.post('/auth/register', async (req, res) => {
  const { email, productType } = req.body;
  
  // Generate verification token
  const token = generateVerificationToken();
  
  // Send dynamic email based on product type
  const emailResult = await DynamicEmailService.sendVerificationEmail(email, token, productType);
  
  // Send via mailer service
  await sendMail({
    to: email,
    subject: emailResult.subject,
    html: emailResult.html,
    text: emailResult.text
  });
  
  res.json({ message: 'Verification email sent' });
});

// In your admin route:
app.post('/admin/applications/:id/approve', async (req, res) => {
  const { id } = req.params;
  const { adminNotes } = req.body;
  
  // Update application status
  await updateApplicationStatus(id, 'approved');
  
  // Send admin notification
  const emailResult = await DynamicEmailService.sendAdminApprovalEmail(id, 'Personal Loan', adminNotes);
  
  // Send to admin team
  await sendMail({
    to: 'admin@nedbank.com.na',
    subject: emailResult.subject,
    html: emailResult.html,
    text: emailResult.text
  });
  
  res.json({ message: 'Application approved and admin notified' });
});
*/
