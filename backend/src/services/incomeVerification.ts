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
  unpaidDebitOrders?: {
    count: number;
    transactions: Array<{ date: Date; description: string; month: string }>;
  };
}

/**
 * Get application data needed for verification
 */
async function getApplicationData(applicationId: number): Promise<{
  declaredIncome: number;
  declaredName: string;
  incomeType: 'salary' | 'commission';
} | null> {
  // Check which table this application is in
  const { lookupApplication } = await import('../utils/applicationLookup');
  const appLookup = await lookupApplication(applicationId, 'id');
  
  if (!appLookup) {
    return null;
  }
  
  const answersTable = appLookup.isAgentApplication ? 'agent_application_answers' : 'application_answers';
  const applicationsTable = appLookup.isAgentApplication ? 'agent_applications' : 'applications';
  const userIdColumn = appLookup.isAgentApplication ? 'client_id' : 'user_id';
  
  const rows = await AppDataSource.query(
    `SELECT 
       aa_income.field_value as declared_income,
       aa_income_type.field_value as income_type,
       i.first_name,
       i.last_name
     FROM ${applicationsTable} a
     LEFT JOIN ${answersTable} aa_income ON aa_income.application_id = a.id 
       AND aa_income.field_key = 'income.net_salary'
     LEFT JOIN ${answersTable} aa_income_type ON aa_income_type.application_id = a.id 
       AND aa_income_type.field_key = 'income.income_type'
     LEFT JOIN identities i ON i.user_id = a.${userIdColumn}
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
  // Check which table this application is in
  const { lookupApplication } = await import('../utils/applicationLookup');
  const appLookup = await lookupApplication(applicationId, 'id');
  
  if (!appLookup) {
    return null;
  }
  
  const documentsTable = appLookup.isAgentApplication 
    ? 'agent_application_documents' 
    : 'application_documents';
  const fkColumn = appLookup.isAgentApplication 
    ? 'agent_application_document_id' 
    : 'application_document_id';
  
  // Get the document_ocr record for bank_statement
  const rows = await AppDataSource.query(
    `SELECT 
       ocr.id as ocr_id,
       ocr.kv_pairs,
       ocr.query_results,
       ad.id as doc_id
     FROM ${documentsTable} ad
     JOIN document_ocr ocr ON ocr.${fkColumn} = ad.id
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
 * Detect unpaid/dishonored debit orders in transactions
 * Counts unique descriptions per month
 */
function detectUnpaidDebitOrders(transactions: BankStatementTransaction[]): {
  count: number;
  transactions: Array<{ date: Date; description: string; month: string }>;
} {
  const unpaidPatterns = [
    /ENDO collection unsuccessful/i,
    /unpaid/i,
    /debit order not provided for/i,
    /dishono?u?red/i,  // Handles dishonoured/dishonored
    /failed debit order/i,
    /unsuccessful collection/i,
    /return(?:ed)? debit order/i,
    /bounced/i,
    /insufficient funds/i,
    /debit order reversed/i,
  ];

  const unpaidDebits = transactions.filter(t => {
    // Only check debit transactions
    if (t.type !== 'debit') return false;
    
    // Check if description matches any unpaid pattern
    return unpaidPatterns.some(pattern => pattern.test(t.description));
  });

  // Group by month and description (unique per month)
  const uniquePerMonth = new Map<string, Set<string>>();
  const unpaidTransactions: Array<{ date: Date; description: string; month: string }> = [];

  for (const transaction of unpaidDebits) {
    const monthKey = `${transaction.date.getFullYear()}-${String(transaction.date.getMonth() + 1).padStart(2, '0')}`;
    const descriptionKey = transaction.description.trim().toLowerCase();
    
    if (!uniquePerMonth.has(monthKey)) {
      uniquePerMonth.set(monthKey, new Set());
    }
    
    const monthSet = uniquePerMonth.get(monthKey)!;
    if (!monthSet.has(descriptionKey)) {
      monthSet.add(descriptionKey);
      unpaidTransactions.push({
        date: transaction.date,
        description: transaction.description,
        month: monthKey,
      });
    }
  }

  // Count total unique unpaid debit orders across all months
  const totalCount = unpaidTransactions.length;

  return { count: totalCount, transactions: unpaidTransactions };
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
  // Check for existing verification to prevent duplicates
  if (documentOcrId) {
    const existing = await AppDataSource.query(
      `SELECT id FROM income_verifications 
       WHERE (application_id = @0 OR agent_application_id = @0) 
       AND document_ocr_id = @1`,
      [applicationId, documentOcrId]
    );
    
    if (existing && existing.length > 0) {
      console.log(`[INCOME_VERIFY] Verification already exists for app ${applicationId}, doc ${documentOcrId} (id=${existing[0].id})`);
      return existing[0].id;
    }
  }
  
  // Determine if this is an agent application
  const { lookupApplication } = await import('../utils/applicationLookup');
  const appLookup = await lookupApplication(applicationId, 'id');
  
  if (!appLookup) {
    throw new Error(`Application ${applicationId} not found`);
  }
  
  const isAgentApp = appLookup.isAgentApplication;
  const appIdColumn = isAgentApp ? 'agent_application_id' : 'application_id';
  
  const insertResult = await AppDataSource.query(
    `INSERT INTO income_verifications (
       ${appIdColumn},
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
    
    // Check for unpaid debit orders
    const unpaidDebitCheck = detectUnpaidDebitOrders(parsed.transactions);
    if (unpaidDebitCheck.count > 3) {
      flags.push(`${unpaidDebitCheck.count} unpaid/dishonored debit orders detected (max allowed: 3)`);
      console.log(`[INCOME_VERIFY] Unpaid debit orders:`, unpaidDebitCheck.transactions);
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
      unpaidDebitOrders: unpaidDebitCheck.count > 0 ? unpaidDebitCheck : undefined,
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
    
    // Check for unpaid debit orders
    const unpaidDebitCheck = detectUnpaidDebitOrders(parsed.transactions);
    if (unpaidDebitCheck.count > 3) {
      flags.push(`${unpaidDebitCheck.count} unpaid/dishonored debit orders detected (max allowed: 3)`);
      console.log(`[INCOME_VERIFY] Unpaid debit orders:`, unpaidDebitCheck.transactions);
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
      unpaidDebitOrders: unpaidDebitCheck.count > 0 ? unpaidDebitCheck : undefined,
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
 * Supports both regular applications and agent applications
 */
export async function getVerificationResult(applicationId: number): Promise<any | null> {
  const rows = await AppDataSource.query(
    `SELECT * FROM income_verifications 
     WHERE (application_id = @0 OR agent_application_id = @0) 
     ORDER BY created_at DESC`,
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

