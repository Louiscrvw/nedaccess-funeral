/**
 * Income Verification Service
 * 
 * Verifies declared income against bank statement credits extracted via OCR.
 * Compares the average of largest monthly credits to the declared net salary.
 */

import { AppDataSource } from '../config/typeorm.ops';
import { env } from '../config/env';
import { getIntegrationConfig } from './integrationConfig';
import { audit } from './audit';
import {
  parseBankStatementForVerification,
  calculateVariance,
  calculateCommissionIncome,
  compareNames,
  validateStatementPeriod,
  validateStatementRecency,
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
  accountNumber: string;
} | null> {
  // Use unified tables (post-migration)
  const rows = await AppDataSource.query(
    `SELECT 
       aa_income.field_value as declared_income,
       aa_income_type.field_value as income_type,
       aa_account.field_value as account_number,
       i.first_name,
       i.last_name
     FROM applications a
     LEFT JOIN application_answers aa_income ON aa_income.application_id = a.id 
       AND aa_income.field_key = 'income.net_salary'
     LEFT JOIN application_answers aa_income_type ON aa_income_type.application_id = a.id 
       AND aa_income_type.field_key = 'income.income_type'
     LEFT JOIN application_answers aa_account ON aa_account.application_id = a.id 
       AND aa_account.field_key = 'bank.account_number'
     LEFT JOIN identities i ON i.user_id = a.user_id
     WHERE a.id = @0`,
    [applicationId]
  );
  
  console.log(`[INCOME_VERIFY] getApplicationData for app ${applicationId}:`, JSON.stringify(rows, null, 2));
  
  if (!rows || rows.length === 0) {
    console.log(`[INCOME_VERIFY] No application data found for ${applicationId}`);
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
  
  // Parse account number (stored as JSON string)
  let accountNumber = '';
  try {
    const accountStr = row.account_number;
    if (accountStr) {
      accountNumber = String(JSON.parse(accountStr));
    }
  } catch {
    // Default to empty string
  }
  
  // Build declared name
  const firstName = row.first_name || '';
  const lastName = row.last_name || '';
  const declaredName = `${firstName} ${lastName}`.trim();
  
  return {
    declaredIncome,
    declaredName,
    incomeType,
    accountNumber,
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
  accountNumber: string;
  queryResults: Record<string, any>;
} | null> {
  // Check application exists
  const { applications: QApps } = await import('../queries');
  const exists = await QApps.applicationExists(applicationId);
  
  if (!exists) {
    return null;
  }
  
  // After SQL migration, all documents are in unified table
  const documentsTable = 'application_documents';
  const fkColumn = 'application_document_id';
  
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
  let accountNumber = '';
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
    
    // Get query results for bank name, account holder, and account number
    if (row.query_results) {
      queryResults = typeof row.query_results === 'string'
        ? JSON.parse(row.query_results)
        : row.query_results;
      
      bankName = queryResults.bank_name?.text || '';
      accountHolder = queryResults.account_holder?.text || '';
      accountNumber = queryResults.account_number?.text || '';
    }
  } catch {
    // Parsing failed
  }
  
  return {
    documentOcrId: row.ocr_id,
    tableBlocks,
    bankName,
    accountHolder,
    accountNumber,
    queryResults,
  };
}

/**
 * Compare account numbers between declared and extracted values
 * Normalizes both numbers before comparison
 */
function compareAccountNumbers(
  declared: string, 
  extracted: string
): { match: boolean; message?: string } {
  if (!declared || !extracted) {
    return { 
      match: false, 
      message: 'Account number missing from application or statement' 
    };
  }
  
  // Normalize: remove spaces, dashes, convert to uppercase
  const normalize = (num: string) => num.replace(/[\s\-]/g, '').toUpperCase();
  const normalizedDeclared = normalize(declared);
  const normalizedExtracted = normalize(extracted);
  
  const match = normalizedDeclared === normalizedExtracted;
  
  return {
    match,
    ...(match ? {} : { 
      message: `Account number mismatch: declared "${declared}" vs statement "${extracted}"` 
    })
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
  // Check for existing verification — UPDATE it on resubmission rather than leaving stale data
  if (documentOcrId) {
    const existing = await AppDataSource.query(
      `SELECT id FROM income_verifications 
       WHERE application_id = @0 
       AND document_ocr_id = @1`,
      [applicationId, documentOcrId]
    );
    
    if (existing && existing.length > 0) {
      console.log(`[INCOME_VERIFY] Updating existing verification for app ${applicationId}, doc ${documentOcrId} (id=${existing[0].id})`);
      await AppDataSource.query(
        `UPDATE income_verifications SET
           income_type        = @0,
           declared_income    = @1,
           extracted_average  = @2,
           variance_percent   = @3,
           monthly_credits    = @4,
           detected_bank      = @5,
           name_match_status  = @6,
           declared_name      = @7,
           extracted_name     = @8,
           status             = @9,
           flags              = @10,
           raw_table_data     = @11,
           all_transactions   = @12,
           updated_at         = GETUTCDATE()
         WHERE id = @13`,
        [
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
          existing[0].id,
        ]
      );
      return existing[0].id;
    }
  }
  
  // After SQL migration, all applications use unified application_id column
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
  const incomeEnabled = await getIntegrationConfig('income_verification_enabled', env.INCOME_VERIFICATION_ENABLED);
  if (!incomeEnabled) {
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

    // For commission earners: strip highest/lowest month, apply 80% to remainder
    let effectiveAverage = parsed.averageIncome;
    let commissionCalcMeta: ReturnType<typeof calculateCommissionIncome> | undefined;

    if (appData.incomeType === 'commission') {
      commissionCalcMeta = calculateCommissionIncome(parsed.largestCreditsPerMonth);
      effectiveAverage = commissionCalcMeta.average;
      console.log(
        `[INCOME_VERIFY] Commission calc: removed lowest=${commissionCalcMeta.removedLowest?.amount}, ` +
        `highest=${commissionCalcMeta.removedHighest?.amount}, ` +
        `adjusted average=${effectiveAverage}`
      );
    }
    
    // Validate statement period
    const periodValidation = validateStatementPeriod(parsed.transactions, requiredMonths);
    
    // Validate statement recency
    const recencyValidation = validateStatementRecency(parsed.transactions);
    
    // Compare names
    const nameComparison = compareNames(appData.declaredName, ocrData.accountHolder);
    
    // Compare account numbers
    const accountComparison = compareAccountNumbers(appData.accountNumber, ocrData.accountNumber);
    
    // Calculate variance against the effective average
    const variance = calculateVariance(appData.declaredIncome, effectiveAverage);
    
    // Determine flags
    const flags: string[] = [];
    
    if (!periodValidation.valid && periodValidation.message) {
      flags.push(periodValidation.message);
    }
    
    if (!recencyValidation.valid && recencyValidation.message) {
      flags.push(recencyValidation.message);
    }
    
    if (!nameComparison.match) {
      flags.push(`Name mismatch: declared "${appData.declaredName}" vs statement "${ocrData.accountHolder}"`);
    }
    
    if (!accountComparison.match && accountComparison.message) {
      flags.push(accountComparison.message);
    }
    
    const tolerancePercent = await getIntegrationConfig('income_verification_tolerance_percent', env.INCOME_VERIFICATION_TOLERANCE_PERCENT) as number;
    if (variance > tolerancePercent) {
      const calcNote = appData.incomeType === 'commission' ? ' (commission: stripped highest/lowest, 80% applied)' : '';
      flags.push(`Income variance ${variance.toFixed(1)}% exceeds tolerance ${tolerancePercent}%${calcNote}`);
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
    
    const result: any = {
      status,
      declaredIncome: appData.declaredIncome,
      extractedAverage: Math.round(effectiveAverage * 100) / 100,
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
    if (unpaidDebitCheck.count > 0) {
      result.unpaidDebitOrders = unpaidDebitCheck;
    }
    if (commissionCalcMeta) {
      result.commissionCalc = commissionCalcMeta;
    }
    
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
        extractedAverage: effectiveAverage,
        variancePercent: variance,
        flagCount: flags.length,
        incomeType: appData.incomeType,
      },
    });

    // Run form-defined calculated fields so they are always populated after OCR,
    // catching any applications that were submitted before the submission-time trigger was live.
    setImmediate(async () => {
      try {
        const { fetchFormByProductId } = await import('./forms');
        const { collectCurrentAnswers } = await import('./validation');
        const { computeCalculatedFields } = await import('./calculatedFields');
        const { applications: QAppsCalc } = await import('../queries');
        const productIdCalc = await QAppsCalc.getApplicationProductIdOnly(applicationId);
        if (productIdCalc) {
          const formCalc = await fetchFormByProductId(Number(productIdCalc));
          if (formCalc) {
            const dataCalc = await collectCurrentAnswers(applicationId);
            await computeCalculatedFields(applicationId, formCalc, dataCalc.scalars);
          }
        }
      } catch (calcErr: any) {
        console.warn(`[INCOME_VERIFY] Calculated fields post-verification failed for app ${applicationId}:`, calcErr?.message);
      }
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
  const incomeEnabled2 = await getIntegrationConfig('income_verification_enabled', env.INCOME_VERIFICATION_ENABLED);
  if (!incomeEnabled2) {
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
    const accountNumber = queryResults.account_number?.text || '';
    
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

    // For commission earners: strip highest/lowest month, apply 80% to remainder
    let effectiveAverage = parsed.averageIncome;
    let commissionCalcMeta: ReturnType<typeof calculateCommissionIncome> | undefined;

    if (appData.incomeType === 'commission') {
      commissionCalcMeta = calculateCommissionIncome(parsed.largestCreditsPerMonth);
      effectiveAverage = commissionCalcMeta.average;
      console.log(
        `[INCOME_VERIFY] Commission calc: removed lowest=${commissionCalcMeta.removedLowest?.amount}, ` +
        `highest=${commissionCalcMeta.removedHighest?.amount}, ` +
        `adjusted average=${effectiveAverage}`
      );
    }
    
    // Validate statement period
    const periodValidation = validateStatementPeriod(parsed.transactions, requiredMonths);
    
    // Validate statement recency
    const recencyValidation = validateStatementRecency(parsed.transactions);
    
    // Compare names
    const nameComparison = compareNames(appData.declaredName, accountHolder);
    
    // Compare account numbers
    const accountComparison = compareAccountNumbers(appData.accountNumber, accountNumber);
    
    // Calculate variance against the effective average
    const variance = calculateVariance(appData.declaredIncome, effectiveAverage);
    
    // Determine flags
    const flags: string[] = [];
    
    if (!periodValidation.valid && periodValidation.message) {
      flags.push(periodValidation.message);
    }
    
    if (!recencyValidation.valid && recencyValidation.message) {
      flags.push(recencyValidation.message);
    }
    
    if (!nameComparison.match) {
      flags.push(`Name mismatch: declared "${appData.declaredName}" vs statement "${accountHolder}"`);
    }
    
    if (!accountComparison.match && accountComparison.message) {
      flags.push(accountComparison.message);
    }
    
    const tolerancePercent = await getIntegrationConfig('income_verification_tolerance_percent', env.INCOME_VERIFICATION_TOLERANCE_PERCENT) as number;
    if (variance > tolerancePercent) {
      const calcNote = appData.incomeType === 'commission' ? ' (commission: stripped highest/lowest, 80% applied)' : '';
      flags.push(`Income variance ${variance.toFixed(1)}% exceeds tolerance ${tolerancePercent}%${calcNote}`);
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
    
    const result: any = {
      status,
      declaredIncome: appData.declaredIncome,
      extractedAverage: Math.round(effectiveAverage * 100) / 100,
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
      rawTableBlocks: tableBlocks,
    };
    if (unpaidDebitCheck.count > 0) {
      result.unpaidDebitOrders = unpaidDebitCheck;
    }
    if (commissionCalcMeta) {
      result.commissionCalc = commissionCalcMeta;
    }
    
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
        extractedAverage: effectiveAverage,
        variancePercent: variance,
        flagCount: flags.length,
        incomeType: appData.incomeType,
      },
    });
    
    // Store verification status in application answers for workflow auto-transition
    const { upsertApplicationAnswer } = await import('../queries/applicationAnswers');
    await upsertApplicationAnswer(applicationId, 'verification.status', status);

    // Always sync flags answer so that a resubmission that passes clears old flags
    await upsertApplicationAnswer(applicationId, 'verification.flags', JSON.stringify(flags));

    // Run form-defined calculated fields so they are always populated after OCR,
    // catching any applications that were submitted before the submission-time trigger was live.
    setImmediate(async () => {
      try {
        const { fetchFormByProductId } = await import('./forms');
        const { collectCurrentAnswers } = await import('./validation');
        const { computeCalculatedFields } = await import('./calculatedFields');
        const { applications: QAppsCalc } = await import('../queries');
        const productIdCalc = await QAppsCalc.getApplicationProductIdOnly(applicationId);
        if (productIdCalc) {
          const formCalc = await fetchFormByProductId(Number(productIdCalc));
          if (formCalc) {
            const dataCalc = await collectCurrentAnswers(applicationId);
            await computeCalculatedFields(applicationId, formCalc, dataCalc.scalars);
          }
        }
      } catch (calcErr: any) {
        console.warn(`[INCOME_VERIFY] Calculated fields post-verification failed for app ${applicationId}:`, calcErr?.message);
      }
    });

    if (status === 'FLAGGED') {

      // Determine product key — some products are flag-only and must not be pushed back
      const { transitionWorkflow } = await import('./workflow');
      const { applications: QApps } = await import('../queries');

      const productId = await QApps.getApplicationProductIdOnly(applicationId);
      const productQuery = productId
        ? await AppDataSource.query('SELECT key_slug FROM products WHERE id = @0', [productId])
        : [];
      const productKey = productQuery[0]?.key_slug || 'personal_loan';

      // Products that should NOT be pushed to PENDING_CORRECTION on income verification flags
      // (ops team reviews these manually via the verifications panel)
      const FLAG_ONLY_PRODUCTS = ['vehicle_finance'];

      if (FLAG_ONLY_PRODUCTS.includes(productKey)) {
        console.log(
          `[INCOME_VERIFY] Application ${applicationId} (${productKey}) income flagged with ${flags.length} issue(s) — flag-only product, no status change`
        );
      } else {
        // Pre-check the corrections limit so that hitting it doesn't surface
        // as an error in the income verification flow — the verification
        // record itself must still save (FLAGGED) so ops can review it.
        const { getIntegrationConfig } = await import('./integrationConfig');
        const limitRaw = await getIntegrationConfig('max_correction_cycles', 3);
        const limit = Number.isFinite(Number(limitRaw)) && Number(limitRaw) > 0 ? Number(limitRaw) : 3;
        const count = await QApps.getCorrectionCount(applicationId);

        if (count >= limit) {
          console.warn(
            `[INCOME_VERIFY] Application ${applicationId} already at corrections limit (${count}/${limit}) — flag recorded, no PENDING_CORRECTION transition`
          );
        } else {
          console.log(`[INCOME_VERIFY] Application ${applicationId} flagged with ${flags.length} issues - transitioning to PENDING_CORRECTION`);

          try {
            await transitionWorkflow({
              productKey,
              applicationId,
              actorId: 'system',
              actorRoles: ['admin', 'ops'],
              action: 'flag_for_correction'
            });
            console.log(`[INCOME_VERIFY] Application ${applicationId} successfully transitioned to PENDING_CORRECTION`);
          } catch (transitionErr) {
            console.error(`[INCOME_VERIFY] Failed to transition application ${applicationId} to PENDING_CORRECTION:`, transitionErr);
          }
        }
      }
      
      // Send notification email to agent or user
      try {
        const { sendIncomeVerificationFlaggedEmail } = await import('./emailTemplates');
        const { isAgentInitiatedApplication } = await import('../queries/applications');
        
        const isAgentApp = await isAgentInitiatedApplication(applicationId);
        
        await sendIncomeVerificationFlaggedEmail({
          applicationId,
          isAgentApplication: isAgentApp,
          flags,
          declaredIncome: appData.declaredIncome,
          extractedAverage: Math.round(parsed.averageIncome * 100) / 100,
          variancePercent: variance
        });
        
        console.log(`[INCOME_VERIFY] Notification email sent for application ${applicationId}`);
      } catch (emailErr) {
        console.error(`[INCOME_VERIFY] Failed to send notification email for application ${applicationId}:`, emailErr);
        // Don't throw - email failure shouldn't block the verification
      }
    }
    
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
     WHERE application_id = @0 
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

