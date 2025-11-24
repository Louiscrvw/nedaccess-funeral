import { renderCreditLifeLead, CreditLifeLeadData } from '../services/emailTemplates';
import fs from 'fs';
import path from 'path';

async function generateDemoEmail() {
  console.log('🎨 Generating demo Credit Life Lead email...\n');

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
    const result = await renderCreditLifeLead(demoData);
    
    // Save HTML to file for review
    const outputPath = path.join(__dirname, '../../demo-credit-life-email.html');
    fs.writeFileSync(outputPath, result.html, 'utf8');
    
    console.log('✓ Demo email generated successfully!\n');
    console.log('📧 Email Details:');
    console.log('─'.repeat(60));
    console.log(`Subject: ${result.subject}`);
    console.log(`HTML saved to: ${outputPath}`);
    console.log('─'.repeat(60));
    console.log('\n📄 Text version:');
    console.log('─'.repeat(60));
    console.log(result.text);
    console.log('─'.repeat(60));
    console.log('\n💡 Tip: Open the HTML file in a browser to see the full styled email.\n');
  } catch (error) {
    console.error('❌ Error generating demo email:', error);
    process.exit(1);
  }
}

generateDemoEmail().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});

