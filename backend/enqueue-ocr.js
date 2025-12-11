const Bull = require('bull');
const sql = require('mssql');
require('dotenv').config();

(async () => {
  const dbConfig = {
    server: process.env.OPS_DB_HOST,
    port: parseInt(process.env.OPS_DB_PORT || '1433'),
    user: process.env.OPS_DB_USER,
    password: process.env.OPS_DB_PASS,
    database: process.env.OPS_DB_NAME,
    options: { encrypt: false, trustServerCertificate: true }
  };
  
  const pool = await sql.connect(dbConfig);
  
  const pending = await pool.request()
    .query('SELECT id, application_document_id, application_id, doc_key, textract_mode, queries FROM document_ocr WHERE status = \'PENDING\'');
  
  console.log('Found ' + pending.recordset.length + ' PENDING OCR records');
  
  if (pending.recordset.length === 0) {
    await pool.close();
    return;
  }
  
  const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
  const ocrQueue = new Bull('ocr-queue', redisUrl);
  
  for (const ocr of pending.recordset) {
    const priority = ['bank_statement', 'payslip'].includes(ocr.doc_key) ? 1 : 5;
    const queries = ocr.queries ? JSON.parse(ocr.queries) : undefined;
    
    await ocrQueue.add({
      applicationDocumentId: ocr.application_document_id,
      applicationId: ocr.application_id,
      docKey: ocr.doc_key,
      mode: ocr.textract_mode,
      queries: queries,
    }, { priority, jobId: 'ocr-' + ocr.application_document_id });
    
    console.log('Enqueued: ' + ocr.doc_key + ' (doc ' + ocr.application_document_id + ')');
  }
  
  console.log('Done!');
  await ocrQueue.close();
  await pool.close();
})();
