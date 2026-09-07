import * as fs from 'fs';
import * as path from 'path';
import { AppDataSource } from '../config/typeorm.ops';

const TEMPLATES_DIR = path.resolve(__dirname, '..', '..', 'templates');

const FUNERAL_COVER_TEMPLATE_FROM_FILE = fs.readFileSync(
  path.join(TEMPLATES_DIR, 'signaturedeclaration.html'),
  'utf8'
);

const PERSONAL_LOAN_TEMPLATE_FROM_FILE = fs.readFileSync(
  path.join(TEMPLATES_DIR, 'Personal_Loan_Application_Signature_Document.html'),
  'utf8'
);

const OVERDRAFT_TEMPLATE = fs.readFileSync(
  path.join(TEMPLATES_DIR, 'Overdraft_Application_Signature_Document.html'),
  'utf8'
);

const MYCOVER_LIFE_TEMPLATE = fs.readFileSync(
  path.join(TEMPLATES_DIR, 'mycover_life_signature.html'),
  'utf8'
);

const FUNERAL_COVER_TEMPLATE_LEGACY = `<!DOCTYPE html>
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
    /* CAR-specific styles */
    .car-page {
      page-break-before: always;
      margin-top: 50px;
    }
    .car-logo {
      display: block;
      width: 120px;
      height: auto;
      margin-bottom: 20px;
    }
    .car-header {
      text-align: right;
      font-size: 14px;
      margin-bottom: 25px;
      clear: both;
    }
    .car-section-title {
      font-size: 12px;
      margin-top: 25px;
      border-bottom: 2px solid #000;
      padding-bottom: 4px;
    }
    .car-row {
      display: grid;
      grid-template-columns: 1fr 2fr;
      gap: 10px;
      margin-top: 12px;
    }
    .car-line {
      border-bottom: 1px dotted #000;
      min-height: 16px;
    }
    .car-checkbox-group {
      display: flex;
      gap: 30px;
      margin-top: 12px;
    }
    .car-table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 15px;
    }
    .car-table, .car-table th, .car-table td {
      border: 1px solid #000;
    }
    .car-table th, .car-table td {
      padding: 6px;
      min-height: 30px;
      vertical-align: top;
    }
    .car-signature-line {
      border-bottom: 1px solid #000;
      width: 250px;
      margin-top: 40px;
    }
    .page-break {
      page-break-before: always;
    }
  </style>
</head>
<body>
  <div class="header">
    <h1>{{application.productName}}</h1>
    <h2>Application Declaration & Signature Document</h2>
    <p><strong>Application ID:</strong> {{application.id}}</p>
    <p><strong>Policy Number:</strong> {{application.policyNumber}}</p>
    <p><strong>Submitted:</strong> {{application.submittedAt}}</p>
    <p><strong>Status:</strong> {{application.status}}</p>
  </div>

  <div class="section">
    <h3>Main Insured Information</h3>
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">Full Name</div>
        <div class="info-value">{{applicant.identity_title}} {{applicant.identity_first_name}} {{applicant.identity_last_name}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">ID/Passport Number</div>
        <div class="info-value">{{applicant.identity_id_number}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Date of Birth</div>
        <div class="info-value">{{applicant.identity_date_of_birth}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Gender</div>
        <div class="info-value">{{applicant.identity_sex}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Mobile Number</div>
        <div class="info-value">{{applicant.contact_mobile}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Email Address</div>
        <div class="info-value">{{applicant.contact_email}}</div>
      </div>
    </div>
  </div>

  <div class="section">
    <h3>Coverage Details</h3>
    <table>
      <tr>
        <td>Plan Type:</td>
        <td><strong>{{#applicant.plan_selection_individual_plan}}Individual{{/applicant.plan_selection_individual_plan}}{{#applicant.plan_selection_family_plan}}Family{{/applicant.plan_selection_family_plan}}{{#applicant.plan_selection_parents_plan}}Parents{{/applicant.plan_selection_parents_plan}}{{#applicant.plan_selection_extended_plan}}Extended Family{{/applicant.plan_selection_extended_plan}}</strong></td>
      </tr>
      <tr>
        <td>Cover Amount:</td>
        <td><strong>{{applicant.plan_selection_individual_cover}}{{applicant.plan_selection_family_cover}}{{applicant.plan_selection_parents_cover}}</strong></td>
      </tr>
    </table>
  </div>

  {{#applicant.extended_members_json}}
  <div class="section">
    <h3>Extended Family Members</h3>
    <p style="font-size: 12px; color: #666;">This application includes extended family member coverage.</p>
  </div>
  {{/applicant.extended_members_json}}

  <div class="section">
    <h3>Consultant Details</h3>
    <div class="info-grid">
      <div class="info-item">
        <div class="info-label">Consultant Name</div>
        <div class="info-value">{{applicant.agent_consultant_name}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Staff Code</div>
        <div class="info-value">{{applicant.agent_staff_code}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Phone</div>
        <div class="info-value">{{applicant.agent_consultant_phone}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">Email</div>
        <div class="info-value">{{applicant.agent_consultant_email}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">NAMFISA Registered</div>
        <div class="info-value">{{applicant.agent_namfisa_registered}}</div>
      </div>
      <div class="info-item">
        <div class="info-label">NAMFISA License</div>
        <div class="info-value">{{applicant.agent_namfisa_license}}</div>
      </div>
    </div>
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

  <div class="section">
    <h3>Consultant Signature</h3>
    <div class="signature-box">
      <h4>Nedbank Consultant</h4>
      {{#signatures.consultant_consultant_signature}}
        {{{signatures.consultant_consultant_signature}}}
      {{/signatures.consultant_consultant_signature}}
      {{^signatures.consultant_consultant_signature}}
        <p style="color: #999; font-style: italic;">No consultant signature provided</p>
      {{/signatures.consultant_consultant_signature}}
      <div class="signature-date">
        <strong>Signature Date:</strong> {{applicant.consultant_signature_date}}
      </div>
    </div>
  </div>

  <!-- CLIENT ADVICE RECORD (CAR) - PAGE 1 -->
  <div class="car-page">
    <div style="overflow: auto; margin-bottom: 20px;">
      <img style="float: left;" src="data:image/png;base64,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" class="car-logo" alt="Nedbank Logo">
    </div>
    <div class="car-header">
      <strong>CLIENT RECORD OF ADVICE<br>FOR INDIVIDUALS AND JURISTICS</strong>
    </div>

    <h2 class="car-section-title">CLIENT INFORMATION</h2>

    <div class="car-checkbox-group">
      <label><input type="checkbox" checked> New client</label>
      <label><input type="checkbox"> Existing client</label>
      <label>CIF Number: <span class="car-line" style="display:inline-block;width:120px;"></span></label>
    </div>

    <div class="car-row">
      <div>Client name / Legal entity name:</div>
      <div class="car-line">{{applicant.identity_title}} {{applicant.identity_first_name}} {{applicant.identity_last_name}}</div>
    </div>

    <div class="car-row">
      <div>Email address:</div>
      <div class="car-line">{{applicant.contact_email}}</div>
    </div>

    <h2 class="car-section-title">Individuals</h2>

    <div class="car-row">
      <div>Identity / Passport number:</div>
      <div class="car-line">{{applicant.identity_id_number}}</div>
    </div>

    <div class="car-row">
      <div>Monthly income (N$):</div>
      <div class="car-line">{{applicant.employment_monthly_income}}</div>
    </div>

    <div class="car-row">
      <div>Monthly expenditure (N$):</div>
      <div class="car-line"></div>
    </div>

    <h2 class="car-section-title">Juristic Person</h2>

    <div class="car-row">
      <div>Registration number:</div>
      <div class="car-line"></div>
    </div>

    <div class="car-row">
      <div>Business address:</div>
      <div class="car-line"></div>
    </div>

    <div class="car-row">
      <div>Postal address:</div>
      <div class="car-line">{{applicant.postal_address}}</div>
    </div>

    <div class="car-row">
      <div>Contact person:</div>
      <div class="car-line"></div>
    </div>

    <div class="car-row">
      <div>Tel. no (w):</div>
      <div class="car-line">{{applicant.contact_mobile}}</div>
    </div>

    <h2 class="car-section-title">THE FOLLOWING SECTION MUST BE COMPLETED IN FULL</h2>

    <table class="car-table">
      <tr>
        <th>What are the client's needs?</th>
        <th>Transactional</th>
        <th>Investment & Savings</th>
        <th>Credit</th>
        <th>Digital</th>
        <th>Other</th>
      </tr>
      <tr>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td></td>
        <td style="text-align: center;">☑</td>
      </tr>
      <tr>
        <td colspan="6">Details: Funeral Cover Insurance</td>
      </tr>
      <tr>
        <td colspan="6">Which products were discussed with the client?<br><strong>NNLA Funeral Cover - {{application.productName}}</strong></td>
      </tr>
      <tr>
        <td colspan="6">Which products were chosen by the client?<br><strong>NNLA Funeral Cover - {{application.productName}}</strong></td>
      </tr>
    </table>
  </div>

  <!-- CLIENT ADVICE RECORD (CAR) - PAGE 2 -->
  <div class="page-break">
    <h2 class="car-section-title">DECLARATION BY INTERMEDIARY</h2>

    <p>
      I confirm that I have comprehensively and clearly discussed all appropriate
      products with the client, based on their needs.
    </p>

    <div class="car-row">
      <div>Signed at:</div>
      <div class="car-line">Digital</div>
    </div>

    <div class="car-row">
      <div>Date:</div>
      <div class="car-line">{{applicant.consultant_signature_date}}</div>
    </div>

    <div class="car-row">
      <div>Intermediary name:</div>
      <div class="car-line">{{applicant.agent_consultant_name}}</div>
    </div>

    <div class="car-row">
      <div>Employee number:</div>
      <div class="car-line">{{applicant.agent_staff_code}}</div>
    </div>

    <div class="car-signature-line">
      {{#signatures.consultant_consultant_signature}}
        {{{signatures.consultant_consultant_signature}}}
      {{/signatures.consultant_consultant_signature}}
    </div>
    <div>Signature of Intermediary</div>

    <h2 class="car-section-title">DECLARATION BY CLIENT</h2>

    <ul>
      <li>The advisor showed their licence before rendering financial services.</li>
      <li>I received product information including pricing, costs, features, benefits and terms.</li>
      <li>This information was explained and understood.</li>
      <li>The product(s) chosen meet my financial needs and objectives.</li>
      <li>A complaints process and conflict of interest policy are available.</li>
    </ul>

    <div class="car-signature-line">
      {{{signatures.declaration_signature}}}
    </div>
    <div>Signature of client</div>
  </div>

  <div class="footer">
    <p><strong>Certificate ID:</strong> {{certificateId}}</p>
    <p><strong>Generated:</strong> {{generatedAt}}</p>
    <p>This document was generated automatically by the NedAccess Application System.</p>
  </div>
</body>
</html>`;

// Use the file-based template as the source of truth; fall back to the inline
// legacy string only if the file cannot be read.
const FUNERAL_COVER_TEMPLATE = FUNERAL_COVER_TEMPLATE_FROM_FILE || FUNERAL_COVER_TEMPLATE_LEGACY;

const PERSONAL_LOAN_TEMPLATE_LEGACY = `<!DOCTYPE html>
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

const PERSONAL_LOAN_TEMPLATE = PERSONAL_LOAN_TEMPLATE_FROM_FILE || PERSONAL_LOAN_TEMPLATE_LEGACY;

const VAF_TEMPLATE = fs.readFileSync(
  path.join(TEMPLATES_DIR, 'loanApplicationForm_VAF.html'),
  'utf8'
);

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
          JSON.stringify(['consent.information_consent', 'consent.credit_bureau_consent']),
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
          JSON.stringify(['consent.information_consent', 'consent.credit_bureau_consent']),
          1,
        ]
      );
      console.log('   ✅ Created Personal Loan template');
    }

    // Seed Overdraft template
    console.log('\n2b. Seeding Overdraft signature template...');
    const overdraftRequiredFields = JSON.stringify(['consent.information_consent', 'consent.credit_bureau_consent']);
    const overdraftExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['overdraft', 'overdraft_agreement']
    );

    if (overdraftExists.length > 0) {
      console.log('   ⚠️  Overdraft template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, is_active=1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          OVERDRAFT_TEMPLATE,
          overdraftRequiredFields,
          'overdraft',
          'overdraft_agreement',
        ]
      );
      console.log('   ✅ Updated Overdraft template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'overdraft',
          'overdraft_agreement',
          'signature_overdraft_agreement',
          OVERDRAFT_TEMPLATE,
          overdraftRequiredFields,
          1,
        ]
      );
      console.log('   ✅ Created Overdraft template');
    }

    // Seed Vehicle Asset Finance (VAF) template
    console.log('\n3. Seeding Vehicle Asset Finance (VAF) signature template...');
    const vafExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['vehicle_finance', 'vaf_application']
    );

    if (vafExists.length > 0) {
      console.log('   ⚠️  VAF template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          VAF_TEMPLATE,
          JSON.stringify(['signatures.applicant_signature', 'signatures.applicant_signature_date']),
          'vehicle_finance',
          'vaf_application',
        ]
      );
      console.log('   ✅ Updated VAF template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'vehicle_finance',
          'vaf_application',
          'signature_vaf_application',
          VAF_TEMPLATE,
          JSON.stringify(['signatures.applicant_signature', 'signatures.applicant_signature_date']),
          1,
        ]
      );
      console.log('   ✅ Created VAF template');
    }

    // Seed MyCover Life template (same declaration pattern as Funeral Cover)
    console.log('\n4. Seeding MyCover Life signature template...');
    const lifeCoverExists = await AppDataSource.query(
      'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
      ['life_cover', 'applicant_declaration']
    );

    if (lifeCoverExists.length > 0) {
      console.log('   ⚠️  MyCover Life template already exists, updating...');
      await AppDataSource.query(
        'UPDATE signature_templates SET template_html=@0, required_fields=@1, updated_at=GETUTCDATE() WHERE product_key=@2 AND template_key=@3',
        [
          MYCOVER_LIFE_TEMPLATE,
          JSON.stringify(['declaration.signature', 'declaration.signature_date']),
          'life_cover',
          'applicant_declaration',
        ]
      );
      console.log('   ✅ Updated MyCover Life template');
    } else {
      await AppDataSource.query(
        'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [
          'life_cover',
          'applicant_declaration',
          'signature_applicant_declaration',
          MYCOVER_LIFE_TEMPLATE,
          JSON.stringify(['declaration.signature', 'declaration.signature_date']),
          1,
        ]
      );
      console.log('   ✅ Created MyCover Life template');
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

