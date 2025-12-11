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

async function checkApps() {
    try {
        await sql.connect(config);
        
        console.log('=== Application Documents for Apps 6-7 ===');
        const docs = await sql.query`
            SELECT ad.id, ad.application_id, ad.doc_key, ad.mime_type, 
                   CASE 
                     WHEN aa.id IS NOT NULL THEN 'agent' 
                     WHEN ua.id IS NOT NULL THEN 'user' 
                   END as source,
                   COALESCE(aa.product_id, ua.product_id) as product_id
            FROM application_documents ad
            LEFT JOIN agent_applications aa ON aa.id = ad.application_id
            LEFT JOIN applications ua ON ua.id = ad.application_id
            WHERE ad.application_id IN (6,7)
        `;
        console.log(JSON.stringify(docs.recordset, null, 2));

        console.log('\n=== Applications table (user apps) ===');
        const userApps = await sql.query`
            SELECT a.id, a.product_id, p.key_slug 
            FROM applications a 
            JOIN products p ON p.id = a.product_id 
            WHERE a.id IN (6,7)
        `;
        console.log(JSON.stringify(userApps.recordset, null, 2));

        console.log('\n=== Form Definition for test_income_verification ===');
        const formDef = await sql.query`
            SELECT key_slug, 
                   SUBSTRING(form_definition, 1, 500) as form_def_preview,
                   LEN(form_definition) as form_def_len
            FROM products 
            WHERE key_slug = 'test_income_verification'
        `;
        console.log(JSON.stringify(formDef.recordset, null, 2));
        
        // Check documents section OCR config
        const fullFormDef = await sql.query`
            SELECT form_definition FROM products WHERE key_slug = 'test_income_verification'
        `;
        if (fullFormDef.recordset[0]) {
            try {
                const fd = JSON.parse(fullFormDef.recordset[0].form_definition);
                console.log('\n=== Document OCR Configuration ===');
                console.log(JSON.stringify(fd.documents, null, 2));
            } catch(e) {
                console.log('Failed to parse form_definition:', e.message);
            }
        }

    } catch (err) {
        console.error('Query failed:', err);
    } finally {
        await sql.close();
    }
}

checkApps();

