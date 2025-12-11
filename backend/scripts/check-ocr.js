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

async function checkOcrStatus() {
    console.log('=== Document OCR Status ===');
    try {
        await sql.connect(config);
        
        const countResult = await sql.query`
            SELECT status, COUNT(*) as cnt
            FROM document_ocr
            GROUP BY status
        `;
        console.log('\n=== Count by Status ===');
        console.log(JSON.stringify(countResult.recordset, null, 2));

        const recentResult = await sql.query`
            SELECT TOP 10 id, application_document_id, status, job_id, created_at, processed_at
            FROM document_ocr
            ORDER BY id DESC
        `;
        console.log('\n=== Recent Documents ===');
        console.log(JSON.stringify(recentResult.recordset, null, 2));

    } catch (err) {
        console.error('Database query failed:', err);
    } finally {
        await sql.close();
    }
}

checkOcrStatus();
