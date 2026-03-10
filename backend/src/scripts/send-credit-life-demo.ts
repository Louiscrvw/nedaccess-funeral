import { renderCreditLifeLead, CreditLifeLeadData } from '../services/emailTemplates';
import { sendMail } from '../services/mailer';

async function sendDemoEmail() {
  console.log('📧 Sending Credit Life Lead demo email...\n');

  const recipientEmail = process.argv[2];
  if (!recipientEmail) {
    console.error('❌ Recipient email argument is required.');
    console.error('Usage: ts-node send-credit-life-demo.ts <email>');
    process.exit(1);
  }

  const demoData: CreditLifeLeadData = {
    firstName: 'John',
    surname: 'Doe',
    dateOfBirth: '15 June 1985',
    email: 'john.doe@example.com',
    cellPhone: '+264 81 234 5678',
    productName: 'Personal Loan',
    loanValue: 150000,
    loanTerm: 36,
    applicationId: 12345,
    acceptedAt: new Date()
  };

  try {
    console.log(`📬 Recipient: ${recipientEmail}`);
    console.log('🎨 Generating email content...');
    
    const emailContent = await renderCreditLifeLead(demoData);
    
    console.log(`📝 Subject: ${emailContent.subject}`);
    console.log('📤 Sending via SendGrid...\n');
    
    await sendMail({
      to: recipientEmail,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text
    });
    
    console.log('✅ Email sent successfully!\n');
    console.log('─'.repeat(60));
    console.log('📧 Email Details:');
    console.log(`   To: ${recipientEmail}`);
    console.log(`   Subject: ${emailContent.subject}`);
    console.log('─'.repeat(60));
    console.log('\n💡 Check your inbox for the demo Credit Life Lead email!\n');
    
  } catch (error: any) {
    console.error('❌ Error sending email:', error.message);
    if (error.response?.body?.errors) {
      console.error('SendGrid errors:', JSON.stringify(error.response.body.errors, null, 2));
    }
    process.exit(1);
  }
}

sendDemoEmail().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});

