/**
 * Income Verification Service
 * 
 * Verifies declared income against bank statement credits extracted via OCR.
 * Compares the average of largest monthly credits to the declared net salary.
 */

import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { audit } from './audit';
import {
  parseBankStatementForVerification,
  calculateVariance,
  compareNames,
  validateStatementPeriod,
  type MonthlyCredit,
  type BankStatementTransaction,
} from './bankStatementParser';

export interface IncomeVerificationResult {
  status: 'PASSED' | 'FLAGGED' | 'ERROR';
  declaredIncome: number;
  extractedAverage: number;
  variancePercent: number;
  monthlyCredits: MonthlyCredit[];
  detectedBank: string;
  nameMatch: {
    declared: string;
    extracted: string;
    match: boolean;
    similarity: number;
  };
  flags: string[];
  rawTransactions: BankStatementTransaction[];
  rawTableBlocks?: any[]; // AWS Textract table blocks
}

/**
 * Get application data needed for verification
 */
async function getApplicationData(applicationId: number): Promise<{
  declaredIncome: number;
  declaredName: string;
  incomeType: 'salary' | 'commission';
} | null> {
  const rows = await AppDataSource.query(
    `SELECT 
       aa_income.field_value as declared_income,
       aa_income_type.field_value as income_type,
       i.first_name,
       i.last_name
     FROM applications a
     LEFT JOIN application_answers aa_income ON aa_income.application_id = a.id 
       AND aa_income.field_key = 'income.net_salary'
     LEFT JOIN application_answers aa_income_type ON aa_income_type.application_id = a.id 
       AND aa_income_type.field_key = 'income.income_type'
     LEFT JOIN identities i ON i.user_id = a.user_id
     WHERE a.id = @0`,
    [applicationId]
  );
  
  if (!rows || rows.length === 0) {
    return null;
  }
  
  const row = rows[0];
  
  // Parse declared income (stored as JSON string)
  let declaredIncome = 0;
  try {
    const incomeStr = row.declared_income;
    if (incomeStr) {
      declaredIncome = parseFloat(JSON.parse(incomeStr));
    }
  } catch {
    // Default to 0 if parsing fails
  }
  
  // Parse income type
  let incomeType: 'salary' | 'commission' = 'salary';
  try {
    const typeStr = row.income_type;
    if (typeStr) {
      const parsed = JSON.parse(typeStr);
      if (parsed === 'commission') {
        incomeType = 'commission';
      }
    }
  } catch {
    // Default to salary
  }
  
  // Build declared name
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const declaredName = `${firstName} ${lastName}`.trim();
  
  return {
    declaredIncome,
    declaredName,
    incomeType,
  };
}

/**
 * Get OCR results for bank statement document
 */
async function getBankStatementOcrResults(applicationId: number): Promise<{
  documentOcrId: number;
  tableBlocks: any[];
  bankName: string;
  accountHolder: string;
  queryResults: Record<string, any>;
} | null> {
  // Get the document_ocr record for bank_statement
  const rows = await AppDataSource.query(
    `SELECT 
       ocr.id as ocr_id,
       ocr.kv_pairs,
       ocr.query_results,
       ad.id as doc_id
     FROM application_documents ad
     JOIN document_ocr ocr ON ocr.application_document_id = ad.id
     WHERE ad.application_id = @0 
       AND ad.doc_key = 'bank_statement'
       AND ocr.status = 'COMPLETED'
     ORDER BY ocr.processed_at DESC`,
    [applicationId]
  );
  
  if (!rows || rows.length === 0) {
    return null;
  }
  
  const row = rows[0];
  
  // Parse kv_pairs which contains table blocks from ANALYZE_DOCUMENT
  let tableBlocks: any[] = [];
  let bankName = '';
  let accountHolder = '';
  let queryResults: Record<string, any> = {};
  
  try {
    if (row.kv_pairs) {
      const kvPairs = typeof row.kv_pairs === 'string' 
        ? JSON.parse(row.kv_pairs) 
        : row.kv_pairs;
      
      // The raw Textract response contains blocks
      if (kvPairs.raw && kvPairs.raw.blocks) {
        tableBlocks = kvPairs.raw.blocks;
      } else if (Array.isArray(kvPairs)) {
        tableBlocks = kvPairs;
      }
    }
    
    // Get query results for bank name and account holder
    if (row.query_results) {
      queryResults = typeof row.query_results === 'string'
        ? JSON.parse(row.query_results)
        : row.query_results;
      
      bankName = queryResults.bank_name?.text || '';
      accountHolder = queryResults.account_holder?.text || '';
    }
  } catch {
    // Parsing failed
  }
  
  return {
    documentOcrId: row.ocr_id,
    tableBlocks,
    bankName,
    accountHolder,
    queryResults,
  };
}

/**
 * Save verification result to database
 */
async function saveVerificationResult(
  applicationId: number,
  documentOcrId: number | null,
  result: IncomeVerificationResult,
  incomeType: string
): Promise<number> {
  const insertResult = await AppDataSource.query(
    `INSERT INTO income_verifications (
       application_id,
       document_ocr_id,
       income_type,
       declared_income,
       extracted_average,
       variance_percent,
       monthly_credits,
       detected_bank,
       name_match_status,
       declared_name,
       extracted_name,
       status,
       flags,
       raw_table_data,
       all_transactions,
       created_at,
       updated_at
     )
     OUTPUT INSERTED.id
     VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, GETUTCDATE(), GETUTCDATE())`,
    [
      applicationId,
      documentOcrId,
      incomeType,
      result.declaredIncome,
      result.extractedAverage,
      result.variancePercent,
      JSON.stringify(result.monthlyCredits),
      result.detectedBank,
      result.nameMatch.match ? 'MATCH' : 'MISMATCH',
      result.nameMatch.declared,
      result.nameMatch.extracted,
      result.status,
      JSON.stringify(result.flags),
      result.rawTableBlocks ? JSON.stringify(result.rawTableBlocks) : null,
      JSON.stringify(result.rawTransactions),
    ]
  );
  
  return insertResult[0]?.id ?? 0;
}

/**
 * Main income verification function
 * Called after bank statement OCR completes
 */
export async function verifyIncome(applicationId: number): Promise<IncomeVerificationResult> {
  console.log(`[INCOME_VERIFY] Starting verification for application ${applicationId}`);
  
  // Check if verification is enabled
  if (!env.INCOME_VERIFICATION_ENABLED) {
    console.log(`[INCOME_VERIFY] Verification disabled, skipping`);
    return {
      status: 'PASSED',
      declaredIncome: 0,
      extractedAverage: 0,
      variancePercent: 0,
      monthlyCredits: [],
      detectedBank: '',
      nameMatch: { declared: '', extracted: '', match: true, similarity: 1 },
      flags: ['Verification disabled'],
      rawTransactions: [],
      rawTableBlocks: [],
    };
  }
  
  try {
    // Get application data
    const appData = await getApplicationData(applicationId);
    if (!appData) {
      console.log(`[INCOME_VERIFY] Application ${applicationId} not found`);
      return {
        status: 'ERROR',
        declaredIncome: 0,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: '',
        nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
        flags: ['Application not found'],
        rawTransactions: [],
      };
    }
    
    // Get OCR results
    const ocrData = await getBankStatementOcrResults(applicationId);
    if (!ocrData || ocrData.tableBlocks.length === 0) {
      console.log(`[INCOME_VERIFY] No OCR data found for application ${applicationId}`);
      return {
        status: 'ERROR',
        declaredIncome: appData.declaredIncome,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: '',
        nameMatch: { declared: appData.declaredName, extracted: '', match: false, similarity: 0 },
        flags: ['No OCR data available'],
        rawTransactions: [],
      };
    }
    
    // Parse bank statement
    const parsed = parseBankStatementForVerification(
      ocrData.tableBlocks,
      ocrData.bankName,
      ocrData.queryResults
    );
    
    // Determine required months based on income type
    const requiredMonths = appData.incomeType === 'commission' ? 6 : 3;
    
    // Validate statement period
    const periodValidation = validateStatementPeriod(parsed.transactions, requiredMonths);
    
    // Compare names
    const nameComparison = compareNames(appData.declaredName, ocrData.accountHolder);
    
    // Calculate variance
    const variance = calculateVariance(appData.declaredIncome, parsed.averageIncome);
    
    // Determine flags
    const flags: string[] = [];
    
    if (!periodValidation.valid && periodValidation.message) {
      flags.push(periodValidation.message);
    }
    
    if (!nameComparison.match) {
      flags.push(`Name mismatch: declared "${appData.declaredName}" vs statement "${ocrData.accountHolder}"`);
    }
    
    const tolerancePercent = env.INCOME_VERIFICATION_TOLERANCE_PERCENT;
    if (variance > tolerancePercent) {
      flags.push(`Income variance ${variance.toFixed(1)}% exceeds tolerance ${tolerancePercent}%`);
    }
    
    if (parsed.largestCreditsPerMonth.length === 0) {
      flags.push('No credit transactions found in statement');
    }
    
    // Determine status
    let status: 'PASSED' | 'FLAGGED' | 'ERROR' = 'PASSED';
    if (flags.length > 0) {
      status = 'FLAGGED';
    }
    
    const result: IncomeVerificationResult = {
      status,
      declaredIncome: appData.declaredIncome,
      extractedAverage: Math.round(parsed.averageIncome * 100) / 100,
      variancePercent: variance,
      monthlyCredits: parsed.largestCreditsPerMonth,
      detectedBank: parsed.bankType,
      nameMatch: {
        declared: appData.declaredName,
        extracted: ocrData.accountHolder,
        match: nameComparison.match,
        similarity: nameComparison.similarity,
      },
      flags,
      rawTransactions: parsed.transactions,
      rawTableBlocks: ocrData.tableBlocks,
    };
    
    // Save to database
    const verificationId = await saveVerificationResult(
      applicationId,
      ocrData.documentOcrId,
      result,
      appData.incomeType
    );
    
    console.log(`[INCOME_VERIFY] Completed for application ${applicationId}: ${status}, variance=${variance.toFixed(1)}%, verificationId=${verificationId}`);
    
    // Audit log
    await audit({
      actorId: 'system',
      action: 'income.verification.completed',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      meta: {
        status,
        declaredIncome: appData.declaredIncome,
        extractedAverage: parsed.averageIncome,
        variancePercent: variance,
        flagCount: flags.length,
      },
    });
    
    return result;
    
  } catch (error: any) {
    console.error(`[INCOME_VERIFY] Error for application ${applicationId}:`, error);
    
    return {
      status: 'ERROR',
      declaredIncome: 0,
      extractedAverage: 0,
      variancePercent: 0,
      monthlyCredits: [],
      detectedBank: '',
      nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
      flags: [`Verification error: ${error.message}`],
      rawTransactions: [],
    };
  }
}

/**
 * Verify income using OCR results passed directly (avoids extra DB fetch)
 * Called from documentOcrService after QUERIES mode completes synchronously
 */
export async function verifyIncomeFromOcrResults(
  applicationId: number,
  documentOcrId: number,
  queryResults: Record<string, { text: string; confidence?: number }>,
  tableBlocks: any[]
): Promise<IncomeVerificationResult> {
  console.log(`[INCOME_VERIFY] Starting verification with direct OCR results for application ${applicationId}`);
  
  // Check if verification is enabled
  if (!env.INCOME_VERIFICATION_ENABLED) {
    console.log(`[INCOME_VERIFY] Verification disabled, skipping`);
    return {
      status: 'PASSED',
      declaredIncome: 0,
      extractedAverage: 0,
      variancePercent: 0,
      monthlyCredits: [],
      detectedBank: '',
      nameMatch: { declared: '', extracted: '', match: true, similarity: 1 },
      flags: ['Verification disabled'],
      rawTransactions: [],
    };
  }
  
  try {
    // Get application data
    const appData = await getApplicationData(applicationId);
    if (!appData) {
      console.log(`[INCOME_VERIFY] Application ${applicationId} not found`);
      return {
        status: 'ERROR',
        declaredIncome: 0,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: '',
        nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
        flags: ['Application not found'],
        rawTransactions: [],
      };
    }
    
    // Extract data from query results
    const bankName = queryResults.bank_name?.text || '';
    const accountHolder = queryResults.account_holder?.text || '';
    
    if (tableBlocks.length === 0) {
      console.log(`[INCOME_VERIFY] No table blocks found for application ${applicationId}`);
      return {
        status: 'ERROR',
        declaredIncome: appData.declaredIncome,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: bankName,
        nameMatch: { declared: appData.declaredName, extracted: accountHolder, match: false, similarity: 0 },
        flags: ['No table data available for parsing'],
        rawTransactions: [],
      };
    }
    
    // Parse bank statement using the table blocks
    const parsed = parseBankStatementForVerification(tableBlocks, bankName, queryResults);
    
    // Determine required months based on income type
    const requiredMonths = appData.incomeType === 'commission' ? 6 : 3;
    
    // Validate statement period
    const periodValidation = validateStatementPeriod(parsed.transactions, requiredMonths);
    
    // Compare names
    const nameComparison = compareNames(appData.declaredName, accountHolder);
    
    // Calculate variance
    const variance = calculateVariance(appData.declaredIncome, parsed.averageIncome);
    
    // Determine flags
    const flags: string[] = [];
    
    if (!periodValidation.valid && periodValidation.message) {
      flags.push(periodValidation.message);
    }
    
    if (!nameComparison.match) {
      flags.push(`Name mismatch: declared "${appData.declaredName}" vs statement "${accountHolder}"`);
    }
    
    const tolerancePercent = env.INCOME_VERIFICATION_TOLERANCE_PERCENT;
    if (variance > tolerancePercent) {
      flags.push(`Income variance ${variance.toFixed(1)}% exceeds tolerance ${tolerancePercent}%`);
    }
    
    if (parsed.largestCreditsPerMonth.length === 0) {
      flags.push('No credit transactions found in statement');
    }
    
    // Determine status
    let status: 'PASSED' | 'FLAGGED' | 'ERROR' = 'PASSED';
    if (flags.length > 0) {
      status = 'FLAGGED';
    }
    
    console.log(`[INCOME_VERIFY] Creating result with ${tableBlocks.length} table blocks and ${parsed.transactions.length} transactions`);
    
    const result: IncomeVerificationResult = {
      status,
      declaredIncome: appData.declaredIncome,
      extractedAverage: Math.round(parsed.averageIncome * 100) / 100,
      variancePercent: variance,
      monthlyCredits: parsed.largestCreditsPerMonth,
      detectedBank: parsed.bankType,
      nameMatch: {
        declared: appData.declaredName,
        extracted: accountHolder,
        match: nameComparison.match,
        similarity: nameComparison.similarity,
      },
      flags,
      rawTransactions: parsed.transactions,
      rawTableBlocks: tableBlocks, // Include raw Textract blocks
    };
    
    console.log(`[INCOME_VERIFY] Result object has rawTableBlocks:`, !!result.rawTableBlocks, 'length:', result.rawTableBlocks?.length);
    
    // Save to database
    const verificationId = await saveVerificationResult(
      applicationId,
      documentOcrId,
      result,
      appData.incomeType
    );
    
    console.log(`[INCOME_VERIFY] Completed for application ${applicationId}: ${status}, variance=${variance.toFixed(1)}%, verificationId=${verificationId}`);
    
    // Audit log
    await audit({
      actorId: 'system',
      action: 'income.verification.completed',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      meta: {
        status,
        declaredIncome: appData.declaredIncome,
        extractedAverage: parsed.averageIncome,
        variancePercent: variance,
        flagCount: flags.length,
      },
    });
    
    return result;
    
  } catch (error: any) {
    console.error(`[INCOME_VERIFY] Error for application ${applicationId}:`, error);
    
    return {
      status: 'ERROR',
      declaredIncome: 0,
      extractedAverage: 0,
      variancePercent: 0,
      monthlyCredits: [],
      detectedBank: '',
      nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
      flags: [`Verification error: ${error.message}`],
      rawTransactions: [],
    };
  }
}

/**
 * Get existing verification result for an application
 */
export async function getVerificationResult(applicationId: number): Promise<any | null> {
  const rows = await AppDataSource.query(
    `SELECT * FROM income_verifications WHERE application_id = @0 ORDER BY created_at DESC`,
    [applicationId]
  );
  
  if (!rows || rows.length === 0) {
    return null;
  }
  
  const row = rows[0];
  
  return {
    id: row.id,
    applicationId: row.application_id,
    documentOcrId: row.document_ocr_id,
    incomeType: row.income_type,
    declaredIncome: parseFloat(row.declared_income),
    extractedAverage: parseFloat(row.extracted_average),
    variancePercent: parseFloat(row.variance_percent),
    monthlyCredits: row.monthly_credits ? JSON.parse(row.monthly_credits) : [],
    detectedBank: row.detected_bank,
    nameMatchStatus: row.name_match_status,
    declaredName: row.declared_name,
    extractedName: row.extracted_name,
    status: row.status,
    flags: row.flags ? JSON.parse(row.flags) : [],
    reviewNotes: row.review_notes,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

