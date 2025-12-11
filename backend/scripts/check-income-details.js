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

async function checkIncomeDetails() {
    try {
        await sql.connect(config);
        
        // Get full income verification record
        console.log('=== Latest Income Verification Details ===');
        const ivResult = await sql.query`
            SELECT TOP 1 *
            FROM income_verifications
            ORDER BY id DESC
        `;
        
        if (ivResult.recordset[0]) {
            const iv = ivResult.recordset[0];
            console.log('ID:', iv.id);
            console.log('Application ID:', iv.application_id);
            console.log('Status:', iv.status);
            console.log('Declared Income:', iv.declared_income);
            console.log('Extracted Average:', iv.extracted_average);
            console.log('Variance %:', iv.variance_percent);
            console.log('Detected Bank:', iv.detected_bank);
            console.log('\nFlags:');
            console.log(iv.flags);
            console.log('\nName Match:');
            console.log(iv.name_match);
            console.log('\nMonthly Credits:');
            console.log(iv.monthly_credits);
            console.log('\nRaw Transactions (first 2000 chars):');
            console.log(iv.raw_transactions ? iv.raw_transactions.substring(0, 2000) : 'null');
        }

        // Check what table cells contain
        console.log('\n\n=== Sample CELL blocks from latest OCR ===');
        const ocrResult = await sql.query`
            SELECT TOP 1 do.features
            FROM document_ocr do
            WHERE do.doc_key = 'bank_statement'
            ORDER BY do.id DESC
        `;
        
        if (ocrResult.recordset[0] && ocrResult.recordset[0].features) {
            try {
                const features = JSON.parse(ocrResult.recordset[0].features);
                const blocks = features.blocks || [];
                const cellBlocks = blocks.filter(b => b.BlockType === 'CELL');
                
                console.log(`\nTotal CELL blocks: ${cellBlocks.length}`);
                console.log('\nFirst 20 CELL texts:');
                
                // Get text from cells (need to look up WORD blocks)
                const wordMap = new Map();
                blocks.filter(b => b.BlockType === 'WORD').forEach(w => {
                    wordMap.set(w.Id, w.Text);
                });
                
                let count = 0;
                for (const cell of cellBlocks.slice(0, 30)) {
                    let cellText = '';
                    if (cell.Relationships) {
                        for (const rel of cell.Relationships) {
                            if (rel.Type === 'CHILD') {
                                for (const childId of rel.Ids || []) {
                                    const word = wordMap.get(childId);
                                    if (word) cellText += word + ' ';
                                }
                            }
                        }
                    }
                    if (cellText.trim()) {
                        console.log(`  Cell ${count++}: "${cellText.trim()}" (Row: ${cell.RowIndex}, Col: ${cell.ColumnIndex})`);
                    }
                }
            } catch (e) {
                console.log('Failed to parse features:', e.message);
            }
        }

    } catch (err) {
        console.error('Query failed:', err);
    } finally {
        await sql.close();
    }
}

checkIncomeDetails();

