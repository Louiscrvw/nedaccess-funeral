const { AppDataSource } = require('./dist/config/typeorm.ops');

async function checkRecentTest() {
  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected\n');
    
    // Get most recent test_income_verification application
    console.log('=== MOST RECENT TEST INCOME VERIFICATION ===');
    const apps = await AppDataSource.query(`
      SELECT TOP 1 
        app.id, 
        app.status, 
        app.submitted_at,
        app.created_at,
        app.updated_at,
        p.key_slug as product
      FROM applications app 
      JOIN products p ON p.id=app.product_id 
      WHERE p.key_slug='test_income_verification'
      ORDER BY app.created_at DESC
    `);
    console.log(JSON.stringify(apps, null, 2));
    
    if (apps.length === 0) {
      console.log('No test_income_verification applications found!');
      await AppDataSource.destroy();
      return;
    }
    
    const appId = apps[0].id;
    console.log(`\nChecking application ${appId}...\n`);
    
    // Check documents
    console.log('=== DOCUMENTS ===');
    const docs = await AppDataSource.query(`
      SELECT id, doc_key, created_at, mime_type
      FROM application_documents
      WHERE application_id=@0
      ORDER BY created_at DESC
    `, [appId]);
    console.log(JSON.stringify(docs, null, 2));
    
    // Check workflow state
    console.log('\n=== WORKFLOW STATE ===');
    const workflow = await AppDataSource.query(`
      SELECT *
      FROM workflow_instances
      WHERE application_id=@0
    `, [appId]);
    console.log(JSON.stringify(workflow, null, 2));
    
    // Check OCR records
    console.log('\n=== OCR RECORDS ===');
    if (docs.length > 0) {
      const docIds = docs.map(d => d.id);
      const placeholders = docIds.map((_, i) => `@${i}`).join(',');
      const ocr = await AppDataSource.query(`
        SELECT *
        FROM document_ocr
        WHERE application_document_id IN (${placeholders})
      `, docIds);
      console.log(JSON.stringify(ocr, null, 2));
      
      if (ocr.length === 0) {
        console.log('⚠️  NO OCR RECORDS FOUND!');
      }
    } else {
      console.log('No documents uploaded');
    }
    
    // Check workflow events
    console.log('\n=== WORKFLOW EVENTS (Last 5) ===');
    if (workflow.length > 0) {
      const events = await AppDataSource.query(`
        SELECT TOP 5 *
        FROM workflow_events
        WHERE instance_id=@0
        ORDER BY created_at DESC
      `, [workflow[0].id]);
      console.log(JSON.stringify(events, null, 2));
    }
    
    await AppDataSource.destroy();
  } catch (error) {
    console.error('❌ Error:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

checkRecentTest();
