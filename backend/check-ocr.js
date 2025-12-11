const sql = require('mssql');
require('dotenv').config();

// Script to reset and re-trigger OCR for application 4

(async () => {
  const config = {
    server: process.env.OPS_DB_HOST,
    port: parseInt(process.env.OPS_DB_PORT || '1433'),
    user: process.env.OPS_DB_USER,
    password: process.env.OPS_DB_PASS,
    database: process.env.OPS_DB_NAME,
    options: { encrypt: false, trustServerCertificate: true }
  };
  const pool = await sql.connect(config);
  
  const appId = 4;
  
  console.log('\n=== Resetting OCR for Application #4 ===\n');
  
  // 1. Get current OCR records
  const docs = await pool.request()
    .input('appId', appId)
    .query(`
      SELECT ad.id, ad.doc_key, 
             do.id as ocr_id, do.status, do.textract_mode
      FROM application_documents ad 
      LEFT JOIN document_ocr do ON do.application_document_id = ad.id 
      WHERE ad.application_id = @appId
    `);
  
  console.log('Current OCR records:');
  for (const d of docs.recordset) {
    console.log(`  - ${d.doc_key}: OCR ID ${d.ocr_id || 'None'}, Mode: ${d.textract_mode || 'N/A'}`);
  }
  
  // 2. Delete income_verifications (FK constraint)
  console.log('\nDeleting income_verifications...');
  await pool.request()
    .input('appId', appId)
    .query(`DELETE FROM income_verifications WHERE application_id = @appId`);
  
  // 3. Delete OCR records
  console.log('Deleting document_ocr records...');
  for (const d of docs.recordset) {
    if (d.ocr_id) {
      await pool.request()
        .input('ocrId', d.ocr_id)
        .query(`DELETE FROM document_ocr WHERE id = @ocrId`);
      console.log(`  Deleted OCR record ${d.ocr_id} for ${d.doc_key}`);
    }
  }
  
  // 4. Create new PENDING OCR records with correct QUERIES mode
  console.log('\nCreating new PENDING OCR records with QUERIES mode...');
  
  const ocrConfigs = {
    bank_statement: {
      mode: 'QUERIES',
      queries: [
        { alias: 'bank_name', text: 'What is the bank name on this statement?' },
        { alias: 'account_holder', text: 'What is the account holder name?' },
        { alias: 'account_number', text: 'What is the account number?' }
      ]
    },
    payslip: {
      mode: 'QUERIES',
      queries: [
        { alias: 'gross_salary', text: 'What is the gross salary amount?' },
        { alias: 'net_salary', text: 'What is the net salary amount?' },
        { alias: 'employer_name', text: 'What is the employer name?' },
        { alias: 'employee_name', text: 'What is the employee name?' },
        { alias: 'pay_period', text: 'What is the pay period or pay date?' }
      ]
    }
  };
  
  for (const d of docs.recordset) {
    const ocrConfig = ocrConfigs[d.doc_key];
    if (ocrConfig) {
      await pool.request()
        .input('docId', d.id)
        .input('mode', ocrConfig.mode)
        .input('queries', JSON.stringify(ocrConfig.queries))
        .input('docKey', d.doc_key)
        .input('appId', appId)
        .query(`
          INSERT INTO document_ocr 
          (application_document_id, textract_mode, status, queries, doc_key, application_id, created_at, updated_at)
          VALUES (@docId, @mode, 'PENDING', @queries, @docKey, @appId, GETUTCDATE(), GETUTCDATE())
        `);
      console.log(`  Created PENDING OCR for ${d.doc_key} with QUERIES mode`);
    }
  }
  
  console.log('\n=== OCR Reset Complete ===');
  console.log('The OCR worker will pick up these PENDING records and process them.');
  console.log('Check PM2 logs: pm2 logs ocr-worker-staging');
  
  await pool.close();
})();
