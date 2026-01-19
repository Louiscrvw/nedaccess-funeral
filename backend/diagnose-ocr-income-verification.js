const { AppDataSource } = require('./dist/config/typeorm.ops');

async function diagnose() {
  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected\n');
    
    // 1. Check for recent personal loan / test income verification applications
    console.log('=== RECENT APPLICATIONS ===');
    const apps = await AppDataSource.query(`
      SELECT TOP 10 
        app.id, 
        app.status, 
        app.submitted_at,
        p.key_slug as product
      FROM applications app 
      JOIN products p ON p.id=app.product_id 
      WHERE p.key_slug IN ('personal_loan', 'test_income_verification')
      ORDER BY app.created_at DESC
    `);
    console.log(JSON.stringify(apps, null, 2));
    
    // 2. Check for uploaded documents
    console.log('\n=== UPLOADED DOCUMENTS ===');
    if (apps.length > 0) {
      const appId = apps[0].id;
      const docs = await AppDataSource.query(`
        SELECT id, application_id, doc_key, created_at, mime_type
        FROM application_documents
        WHERE application_id=@0
      `, [appId]);
      console.log(`Documents for application ${appId}:`, JSON.stringify(docs, null, 2));
    }
    
    // 3. Check OCR records
    console.log('\n=== OCR RECORDS ===');
    const ocr = await AppDataSource.query(`
      SELECT TOP 10
        ocr.id,
        ocr.application_document_id,
        ocr.status,
        ocr.textract_mode,
        ocr.created_at,
        ocr.processed_at,
        ocr.error_message
      FROM document_ocr ocr
      ORDER BY ocr.created_at DESC
    `);
    console.log(JSON.stringify(ocr, null, 2));
    
    // 4. Check income verification records
    console.log('\n=== INCOME VERIFICATION RECORDS ===');
    const income = await AppDataSource.query(`
      SELECT TOP 10
        id,
        application_id,
        status,
        declared_income,
        extracted_average,
        variance_percent,
        created_at
      FROM income_verifications
      ORDER BY created_at DESC
    `);
    console.log(JSON.stringify(income, null, 2));
    
    // 5. Check workflow state for app 219
    console.log('\n=== WORKFLOW STATE FOR APP 219 ===');
    const workflow = await AppDataSource.query(`
      SELECT * FROM workflow_instances WHERE application_id=219
    `);
    console.log(JSON.stringify(workflow, null, 2));
    
    // 6. Check for OCR records for app 219's documents (224, 225, 226)
    console.log('\n=== OCR FOR APP 219 DOCUMENTS ===');
    const ocrFor219 = await AppDataSource.query(`
      SELECT * FROM document_ocr 
      WHERE application_document_id IN (224, 225, 226)
    `);
    console.log(JSON.stringify(ocrFor219, null, 2));
    
    await AppDataSource.destroy();
  } catch (error) {
    console.error('❌ Error:', error.message);
    process.exit(1);
  }
}

diagnose();
