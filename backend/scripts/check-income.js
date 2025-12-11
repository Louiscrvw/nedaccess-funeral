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
        encrypt: process.env.NODE_ENV === 'production',
        trustServerCertificate: true
    }
};

async function checkIncomeVerification() {
    console.log('=== Income Verification Status ===');
    try {
        await sql.connect(config);
        
        // Check document_ocr records with doc_key
        console.log('\n=== Document OCR with doc_key ===');
        const ocrResult = await sql.query`
            SELECT 
                do.id, 
                do.application_document_id,
                do.textract_mode,
                do.doc_key,
                do.application_id,
                do.status,
                ad.doc_key as ad_doc_key,
                ad.application_id as ad_application_id
            FROM document_ocr do
            LEFT JOIN application_documents ad ON ad.id = do.application_document_id
            ORDER BY do.id DESC
        `;
        console.log(JSON.stringify(ocrResult.recordset, null, 2));

        // Check income_verifications table
        console.log('\n=== Income Verifications ===');
        const ivResult = await sql.query`
            SELECT id, application_id, document_ocr_id, status, declared_income, extracted_average, variance_percent, created_at
            FROM income_verifications
            ORDER BY id DESC
        `;
        console.log(JSON.stringify(ivResult.recordset, null, 2));

        // Check INCOME_VERIFICATION_ENABLED
        console.log('\n=== Environment ===');
        console.log('INCOME_VERIFICATION_ENABLED:', process.env.INCOME_VERIFICATION_ENABLED || 'not set');
        console.log('INCOME_VERIFICATION_TOLERANCE_PERCENT:', process.env.INCOME_VERIFICATION_TOLERANCE_PERCENT || 'not set');

    } catch (err) {
        console.error('Database query failed:', err);
    } finally {
        await sql.close();
    }
}

checkIncomeVerification();

