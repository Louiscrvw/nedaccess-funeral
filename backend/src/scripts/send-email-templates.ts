import { sendEmailVerification, sendPasswordReset, sendApplicationApproved, sendApplicationRejected, sendKycPassed, sendNewApplicationAdmin, generateVerificationToken, generateVerificationUrl } from '../services/email';
import { config } from '../config/config';

async function sendAllEmailTemplates() {
  console.log('📧 Sending all email templates...\n');

  const testEmail = config.email.testEmailTo;
  if (!testEmail) {
    console.error('❌ TEST_EMAIL_TO is not configured. Set it in your .env file.');
    process.exit(1);
  }
  const frontendUrl = config.urls.frontend || config.urls.nextPublicApi || 'http://localhost:3000';

  if (!config.email.apiKey && !config.email.sendgrid.apiKey) {
    console.error('❌ EMAIL_API_KEY (or SENDGRID_API_KEY) not configured. Please set it in your .env file.');
    process.exit(1);
  }

  try {
    // 1. Email Verification
    console.log('📧 Sending Email Verification...');
    const verificationToken = generateVerificationToken();
    const verificationUrl = generateVerificationUrl(verificationToken, frontendUrl);
    
    await sendEmailVerification({
      email: testEmail,
      verificationUrl: verificationUrl
    });
    console.log('✅ Email verification sent\n');

    // 2. Password Reset
    console.log('🔐 Sending Password Reset...');
    const resetToken = generateVerificationToken();
    const resetUrl = `${frontendUrl}/reset-password?token=${resetToken}`;
    
    await sendPasswordReset({
      email: testEmail,
      resetUrl: resetUrl
    });
    console.log('✅ Password reset sent\n');

    // 3. Application Approved
    console.log('✅ Sending Application Approved...');
    await sendApplicationApproved({
      email: testEmail,
      applicationId: 12345,
      productName: 'Personal Loan Application',
      frontendUrl: frontendUrl
    });
    console.log('✅ Application approved sent\n');

    // 4. Application Rejected
    console.log('❌ Sending Application Rejected...');
    await sendApplicationRejected({
      email: testEmail,
      applicationId: 12346,
      productName: 'Credit Card Application',
      rejectionReason: 'Insufficient income documentation provided. Please submit your latest payslip or bank statements.',
      frontendUrl: frontendUrl
    });
    console.log('✅ Application rejected sent\n');

    // 5. KYC Passed
    console.log('🆔 Sending KYC Passed...');
    await sendKycPassed({
      email: testEmail,
      kycSessionId: 78901,
      frontendUrl: frontendUrl
    });
    console.log('✅ KYC passed sent\n');

    // 6. New Application Admin Notification
    console.log('👨‍💼 Sending New Application Admin Notification...');
    const adminEmails = config.email.adminEmails.length > 0 
      ? config.email.adminEmails 
      : [testEmail]; // Fallback to test email if no admin emails configured
    
    await sendNewApplicationAdmin({
      adminEmails: adminEmails,
      applicationId: 12347,
      userEmail: testEmail,
      productName: 'Mortgage Application',
      frontendUrl: frontendUrl
    });
    console.log('✅ New application admin notification sent\n');

    console.log('🎉 All email templates sent successfully!');
    console.log(`📬 Emails sent to: ${testEmail}`);
    if (config.email.adminEmails.length > 0) {
      console.log(`👨‍💼 Admin emails: ${config.email.adminEmails.join(', ')}`);
    }

  } catch (error) {
    console.error('❌ Error sending email templates:', error);
    process.exit(1);
  }
}

// Run the test
if (require.main === module) {
  sendAllEmailTemplates()
    .then(() => {
      console.log('\n✨ Email sending completed!');
      process.exit(0);
    })
    .catch((error) => {
      console.error('💥 Send failed:', error);
      process.exit(1);
    });
}

export { sendAllEmailTemplates };
