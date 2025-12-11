const sql = require('mssql');
const dotenv = require('dotenv');
const path = require('path');
const fs = require('fs');

const envPath = path.resolve(__dirname, '../.env');
if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
} else {
    dotenv.config();
}

const config = {
    user: process.env.OPS_DB_USER,
    password: process.env.OPS_DB_PASS,
    server: process.env.OPS_DB_HOST,
    database: process.env.OPS_DB_NAME,
    options: {
        trustServerCertificate: true
    }
};

async function checkLatestOcr() {
    try {
        await sql.connect(config);
        
        // Get latest OCR records
        console.log('=== Latest Document OCR Records ===');
        const ocrResult = await sql.query`
            SELECT TOP 5
                do.id,
                do.application_document_id,
                do.textract_mode,
                do.doc_key,
                do.application_id,
                do.status,
                do.page_count,
                LEN(do.text) as text_length,
                do.kv_pairs,
                do.query_results,
                LEN(CAST(do.features AS NVARCHAR(MAX))) as features_length,
                do.created_at,
                do.processed_at
            FROM document_ocr do
            ORDER BY do.id DESC
        `;
        console.log(JSON.stringify(ocrResult.recordset, null, 2));

        // Get the latest OCR record's features to check for table blocks
        console.log('\n=== Latest OCR Features (Table Blocks) ===');
        const featuresResult = await sql.query`
            SELECT TOP 1 do.id, do.features
            FROM document_ocr do
            WHERE do.doc_key = 'bank_statement' OR do.textract_mode = 'QUERIES'
            ORDER BY do.id DESC
        `;
        
        if (featuresResult.recordset[0]) {
            const features = featuresResult.recordset[0].features;
            if (features) {
                try {
                    const parsed = JSON.parse(features);
                    const blocks = parsed.blocks || [];
                    const tableBlocks = blocks.filter(b => b.BlockType === 'TABLE');
                    const cellBlocks = blocks.filter(b => b.BlockType === 'CELL');
                    console.log(`Total blocks: ${blocks.length}`);
                    console.log(`TABLE blocks: ${tableBlocks.length}`);
                    console.log(`CELL blocks: ${cellBlocks.length}`);
                    
                    // Show block types distribution
                    const blockTypes = {};
                    blocks.forEach(b => {
                        blockTypes[b.BlockType] = (blockTypes[b.BlockType] || 0) + 1;
                    });
                    console.log('\nBlock types distribution:');
                    console.log(JSON.stringify(blockTypes, null, 2));
                    
                    if (tableBlocks.length > 0) {
                        console.log('\nFirst TABLE block:');
                        console.log(JSON.stringify(tableBlocks[0], null, 2).substring(0, 1000));
                    }
                } catch (e) {
                    console.log('Failed to parse features:', e.message);
                }
            } else {
                console.log('No features stored');
            }
        }

        // Check income verifications
        console.log('\n=== Latest Income Verifications ===');
        const ivResult = await sql.query`
            SELECT TOP 5 
                id, application_id, document_ocr_id, status, 
                declared_income, extracted_average, variance_percent,
                LEN(flags) as flags_length,
                created_at
            FROM income_verifications
            ORDER BY id DESC
        `;
        console.log(JSON.stringify(ivResult.recordset, null, 2));

    } catch (err) {
        console.error('Query failed:', err);
    } finally {
        await sql.close();
    }
}

checkLatestOcr();

