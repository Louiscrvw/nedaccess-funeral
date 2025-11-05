import { AppDataSource } from '../config/typeorm.ops';

const FUNERAL_COVER_TEMPLATE = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body {
      font-family: 'Arial', sans-serif;
      padding: 40px;
      line-height: 1.6;
      color: #333;
    }
    .header {
      text-align: center;
      margin-bottom: 30px;
      border-bottom: 3px solid #2c3e50;
      padding-bottom: 20px;
    }
    .header h1 {
      color: #2c3e50;
      margin: 0 0 10px 0;
    }
    .header p {
      margin: 5px 0;
      color: #7f8c8d;
    }
    .section {
      margin: 30px 0;
    }
    .section h3 {
      background: #ecf0f1;
      padding: 10px 15px;
      margin: 20px 0 15px 0;
      border-left: 4px solid #3498db;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 15px;
      margin: 15px 0;
    }
    .info-item {
      padding: 10px;
      background: #f9f9f9;
      border-radius: 4px;
    }
    .info-label {
      font-weight: 600;
      color: #555;
      font-size: 12px;
      text-transform: uppercase;
    }
    .info-value {
      margin-top: 5px;
      font-size: 14px;
    }
    .signature-box {
      border: 2px solid #bdc3c7;
      padding: 20px;
      margin: 20px 0;
      border-radius: 8px;
      background: #ffffff;
    }
    .signature-box h4 {
      margin: 0 0 15px 0;
      color: #2c3e50;
    }
    .signature-image {
      max-width: 400px;
      border-bottom: 2px solid #2c3e50;
      display: block;
      margin: 10px 0;
    }
    .signature-date {
      margin-top: 10px;
      font-size: 14px;
      color: #7f8c8d;
    }
    .declaration-text {
      background: #f8f9fa;
      padding: 20px;
      border-left: 4px solid #3498db;
      margin: 20px 0;
      font-size: 13px;
      line-height: 1.8;
    }
    .footer {
      margin-top: 50px;
      padding-top: 20px;
      border-top: 1px solid #ddd;
      font-size: 11px;
      color: #95a5a6;
      text-align: center;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 15px 0;
    }
    table td {
      padding: 8px;
      border-bottom: 1px solid #ecf0f1;
    }
    table td:first-child {
      font-weight: 600;
      color: #555;
      width: 40%;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>{{application.productName}}</h1>
    <h2>Application Declaration & Signature Document</h2>
    <p><strong>Application ID:</strong> {{application.id}}</p>
    <p><strong>Submitted:</strong> {{application.submittedAt}}</p>
    <p><strong>Status:</strong> {{application.status}}</p>
  </div>

  <div class="section">
    <h3>Main Insured Information</h3>
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">Full Name</div>
        <div class="info-value">{{applicant.main_insured_title}} {{applicant.main_insured_first_name}} {{applicant.main_insured_surname}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">ID/Passport Number</div>
        <div class="info-value">{{applicant.main_insured_id_passport}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Date of Birth</div>
        <div class="info-value">{{applicant.main_insured_date_of_birth}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Gender</div>
        <div class="info-value">{{applicant.main_insured_gender}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Mobile Number</div>
        <div class="info-value">{{applicant.main_insured_cell}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Email Address</div>
        <div class="info-value">{{applicant.main_insured_email}}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <h3>Coverage Details</h3>
    <table>
      <tr>
        <td>Funeral Cover Amount:</td>
        <td><strong>{{applicant.cover_amount_cover_amount}}</strong></td>
      </tr>
      <tr>
        <td>Premium Amount:</td>
        <td><strong>{{applicant.cover_amount_premium_amount}}</strong></td>
      </tr>
    </table>
  </div>

  <div class="section">
    <h3>Declaration</h3>
    <div class="declaration-text">
      <p>I, the undersigned, hereby declare that:</p>
      <ul>
        <li>All information provided in this application is true, accurate, and complete to the best of my knowledge.</li>
        <li>I understand that any false or misleading information may result in the rejection or cancellation of my policy.</li>
        <li>I have read and understood the terms and conditions of the funeral cover policy.</li>
        <li>I authorize the insurer to verify the information provided and to collect any necessary data for underwriting purposes.</li>
        <li>I consent to the processing of my personal data in accordance with applicable data protection laws.</li>
      </ul>
    </div>
  </div>

  <div class="section">
    <h3>Applicant Signature</h3>
    <div class="signature-box">
      <h4>Main Insured / Applicant</h4>
      {{{signatures.declaration_signature}}}
      <div class="signature-date">
        <strong>Signature Date:</strong> {{applicant.declaration_signature_date}}
      </div>
    </div>
  </div>

  <div class="footer">
    <p><strong>Certificate ID:</strong> {{certificateId}}</p>
    <p><strong>Generated:</strong> {{generatedAt}}</p>
    <p>This document was generated automatically by the NedAccess Application System.</p>
  </div>
</body>
</html>`;

const PERSONAL_LOAN_TEMPLATE = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body {
      font-family: 'Arial', sans-serif;
      padding: 40px;
      line-height: 1.6;
      color: #333;
    }
    .header {
      text-align: center;
      margin-bottom: 30px;
      border-bottom: 3px solid #27ae60;
      padding-bottom: 20px;
    }
    .header h1 {
      color: #27ae60;
      margin: 0 0 10px 0;
    }
    .header p {
      margin: 5px 0;
      color: #7f8c8d;
    }
    .section {
      margin: 30px 0;
    }
    .section h3 {
      background: #ecf0f1;
      padding: 10px 15px;
      margin: 20px 0 15px 0;
      border-left: 4px solid #27ae60;
    }
    .info-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 15px;
      margin: 15px 0;
    }
    .info-item {
      padding: 10px;
      background: #f9f9f9;
      border-radius: 4px;
    }
    .info-label {
      font-weight: 600;
      color: #555;
      font-size: 12px;
      text-transform: uppercase;
    }
    .info-value {
      margin-top: 5px;
      font-size: 14px;
    }
    .loan-summary {
      background: #e8f5e9;
      padding: 20px;
      border-radius: 8px;
      margin: 20px 0;
      border: 2px solid #27ae60;
    }
    .loan-summary h4 {
      margin: 0 0 15px 0;
      color: #27ae60;
    }
    .signature-box {
      border: 2px solid #bdc3c7;
      padding: 20px;
      margin: 20px 0;
      border-radius: 8px;
      background: #ffffff;
    }
    .signature-box h4 {
      margin: 0 0 15px 0;
      color: #2c3e50;
    }
    .signature-image {
      max-width: 400px;
      border-bottom: 2px solid #2c3e50;
      display: block;
      margin: 10px 0;
    }
    .declaration-text {
      background: #f8f9fa;
      padding: 20px;
      border-left: 4px solid #27ae60;
      margin: 20px 0;
      font-size: 13px;
      line-height: 1.8;
    }
    .footer {
      margin-top: 50px;
      padding-top: 20px;
      border-top: 1px solid #ddd;
      font-size: 11px;
      color: #95a5a6;
      text-align: center;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 15px 0;
    }
    table td {
      padding: 8px;
      border-bottom: 1px solid #ecf0f1;
    }
    table td:first-child {
      font-weight: 600;
      color: #555;
      width: 40%;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>{{application.productName}}</h1>
    <h2>Loan Agreement & Signature Document</h2>
    <p><strong>Application ID:</strong> {{application.id}}</p>
    <p><strong>Submitted:</strong> {{application.submittedAt}}</p>
    <p><strong>Status:</strong> {{application.status}}</p>
  </div>

  <div class="section">
    <div class="loan-summary">
      <h4>Loan Summary</h4>
      <table>
        <tr>
          <td>Loan Amount:</td>
          <td><strong>{{applicant.loan_details_loan_amount}}</strong></td>
        </tr>
        <tr>
          <td>Loan Term:</td>
          <td><strong>{{applicant.loan_details_loan_term_in_months}} months</strong></td>
        </tr>
        <tr>
          <td>Purpose:</td>
          <td>{{applicant.loan_details_loan_purpose}}</td>
        </tr>
      </table>
    </div>
  </div>

  <div class="section">
    <h3>Applicant Information</h3>
    <table>
      <tr>
        <td>Employment Type:</td>
        <td>{{applicant.employment_employment_type}}</td>
      </tr>
      <tr>
        <td>Employer:</td>
        <td>{{applicant.employment_present_employer}}</td>
      </tr>
      <tr>
        <td>Gross Monthly Salary:</td>
        <td>{{applicant.income_gross_monthly_salary}}</td>
      </tr>
      <tr>
        <td>Net Salary:</td>
        <td>{{applicant.income_net_salary}}</td>
      </tr>
    </table>
  </div>

  <div class="section">
    <h3>Banking Details</h3>
    <table>
      <tr>
        <td>Bank Name:</td>
        <td>{{applicant.bank_bank_name}}</td>
      </tr>
      <tr>
        <td>Account Number:</td>
        <td>{{applicant.bank_account_number}}</td>
      </tr>
    </table>
  </div>

  <div class="section">
    <h3>Declaration & Agreement</h3>
    <div class="declaration-text">
      <p>I, the undersigned, hereby declare and agree that:</p>
      <ul>
        <li>All information provided in this loan application is true, accurate, and complete.</li>
        <li>I have read and understood the loan agreement terms and conditions.</li>
        <li>I authorize the lender to verify my employment, income, and credit history.</li>
        <li>I understand that the loan is subject to approval and that approval is not guaranteed.</li>
        <li>I agree to repay the loan according to the agreed schedule and terms.</li>
        <li>I consent to debit order deductions from my specified bank account for loan repayments.</li>
        <li>I understand that failure to repay may result in legal action and affect my credit record.</li>
      </ul>
    </div>
  </div>

  <div class="section">
    <h3>Signatures</h3>
    <div class="signature-box">
      <h4>Applicant Signature</h4>
      {{{signatures.declaration_signature}}}
    </div>
  </div>

  <div class="footer">
    <p><strong>Certificate ID:</strong> {{certificateId}}</p>
    <p><strong>Generated:</strong> {{generatedAt}}</p>
    <p>This document was generated automatically by the NedAccess Application System.</p>
  </div>
</body>
</html>`;

async function main() {
  console.log('Starting signature template seeding...');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  try {
    // Seed Funeral Cover template
    console.log('\n1. Seeding Funeral Cover signature template...');
    const funeralExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['funeral_cover', 'applicant_declaration']
    );

    if (funeralExists.length > 0) {
      console.log('   ⚠️  Funeral Cover template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          FUNERAL_COVER_TEMPLATE,
          JSON.stringify(['declaration.signature', 'declaration.signature_date']),
          'funeral_cover',
          'applicant_declaration',
        ]
      );
      console.log('   ✅ Updated Funeral Cover template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'funeral_cover',
          'applicant_declaration',
          'signature_applicant_declaration',
          FUNERAL_COVER_TEMPLATE,
          JSON.stringify(['declaration.signature', 'declaration.signature_date']),
          1,
        ]
      );
      console.log('   ✅ Created Funeral Cover template');
    }

    // Seed Personal Loan template
    console.log('\n2. Seeding Personal Loan signature template...');
    const loanExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['personal_loan', 'loan_agreement']
    );

    if (loanExists.length > 0) {
      console.log('   ⚠️  Personal Loan template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          PERSONAL_LOAN_TEMPLATE,
          JSON.stringify(['declaration.signature']),
          'personal_loan',
          'loan_agreement',
        ]
      );
      console.log('   ✅ Updated Personal Loan template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'personal_loan',
          'loan_agreement',
          'signature_loan_agreement',
          PERSONAL_LOAN_TEMPLATE,
          JSON.stringify(['declaration.signature']),
          1,
        ]
      );
      console.log('   ✅ Created Personal Loan template');
    }

    // Verify templates
    const allTemplates = await AppDataSource.query(
      'SELECT id, product_key, template_key, doc_key, is_active FROM signature_templates ORDER BY product_key, template_key'
    );

    console.log('\n=== All Signature Templates ===');
    for (const tmpl of allTemplates) {
      console.log(
        `  - ${tmpl.product_key} / ${tmpl.template_key} → ${tmpl.doc_key} (${tmpl.is_active ? 'active' : 'inactive'})`
      );
    }

    console.log('\n🎉 Signature template seeding completed successfully!');
  } catch (error: any) {
    console.error('\n❌ Script failed:', error);
    process.exit(1);
  } finally {
    if (AppDataSource.isInitialized) await AppDataSource.destroy();
  }
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Unhandled error in main:', error);
    process.exit(1);
  });
}

export { main as seedSignatureTemplates };

