/**
 * Income Verification Service
 * 
 * Verifies declared income against bank statement credits extracted via OCR.
 * Compares the average of largest monthly credits to the declared net salary.
 */

import { incomeVerifications as QIncomeVerifications, products as QProducts } from '../queries';
import { env } from '../config/env';
import { getIntegrationConfig } from './integrationConfig';
import { audit } from './audit';
import {
  parseBankStatementForVerification,
  calculateVariance,
  clampVarianceForStorage,
  calculateCommissionIncome,
  compareNames,
  findNameInRawBlocks,
  validateStatementPeriod,
  validateStatementRecency,
  type MonthlyCredit,
  type BankStatementTransaction,
  type PayCycleConfig,
  type OutlierConfig,
  type CalculationMetadata,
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
  calculationMetadata?: CalculationMetadata;
}

/**
 * Get application data needed for verification
 */
async function getApplicationData(applicationId: number): Promise<{
  declaredIncome: number;
  declaredName: string;
  incomeType: 'salary' | 'commission';
  incomeStreamCount: number;
  accountNumber: string;
} | null> {
  const rows = await QIncomeVerifications.getApplicationDataForVerification(applicationId);
  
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

  // Parse declared income-stream count (stored as JSON string; only meaningful for salaried
  // applicants — commission earners keep the single-series calculation regardless)
  let incomeStreamCount = 1;
  try {
    const streamCountStr = row.income_stream_count;
    if (streamCountStr) {
      const parsed = Number(JSON.parse(streamCountStr));
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 3) {
        incomeStreamCount = parsed;
      }
    }
  } catch {
    // Default to 1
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
    incomeStreamCount,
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
  
  const rows = await QIncomeVerifications.getBankStatementOcrData(applicationId);
  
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
    // Raw Textract blocks are stored in document_ocr.features as { blocks: [...] }
    if (row.features) {
      const feat = typeof row.features === 'string'
        ? JSON.parse(row.features)
        : row.features;

      if (feat && Array.isArray(feat.blocks)) {
        tableBlocks = feat.blocks;
      }
    }

    // Get query results for bank name, account holder, and account number
    if (row.query_results) {
      queryResults = typeof row.query_results === 'string'
        ? JSON.parse(row.query_results)
        : row.query_results;
      
      // Support both V2 shape { winner: { text } } and legacy { text } shape
      const pickText = (field: any): string => field?.winner?.text || field?.text || '';
      bankName = pickText(queryResults.bank_name);
      accountHolder = pickText(queryResults.account_holder);
      accountNumber = pickText(queryResults.account_number);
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
  
  // Normalize: remove spaces/dashes, strip any leading non-digit prefix
  // (e.g. Bank Windhoek prints "CHK-8009075203" where CHK is the account-type code)
  const normalize = (num: string) =>
    num.replace(/[\s\-]/g, '').replace(/^[^\d]+/, '').toUpperCase();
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
 * Exported so backfill scripts can reuse the exact matching logic.
 */
export function detectUnpaidDebitOrders(transactions: BankStatementTransaction[]): {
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
  const verificationData = {
    incomeType,
    declaredIncome: result.declaredIncome,
    extractedAverage: result.extractedAverage,
    variancePercent: result.variancePercent,
    monthlyCredits: JSON.stringify(result.monthlyCredits),
    detectedBank: result.detectedBank,
    nameMatchStatus: result.nameMatch.match ? 'MATCH' : 'MISMATCH',
    declaredName: result.nameMatch.declared,
    extractedName: result.nameMatch.extracted,
    status: result.status,
    flags: JSON.stringify(result.flags),
    rawTableData: result.rawTableBlocks ? JSON.stringify(result.rawTableBlocks) : null,
    allTransactions: JSON.stringify(result.rawTransactions),
    unpaidDebitOrderCount: result.unpaidDebitOrders?.count ?? 0,
    unpaidDebitOrders: JSON.stringify(result.unpaidDebitOrders?.transactions ?? []),
    calculationMetadata: result.calculationMetadata ? JSON.stringify(result.calculationMetadata) : null,
  };

  if (documentOcrId) {
    const existing = await QIncomeVerifications.checkIncomeVerificationExists(applicationId, documentOcrId);
    
    if (existing && existing.length > 0) {
      console.log(`[INCOME_VERIFY] Updating existing verification for app ${applicationId}, doc ${documentOcrId} (id=${existing[0].id})`);
      await QIncomeVerifications.updateIncomeVerification(existing[0].id, verificationData);
      return existing[0].id;
    }
  }
  
  const insertResult = await QIncomeVerifications.insertIncomeVerification(applicationId, documentOcrId, verificationData);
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
    
    // Fetch pay-cycle and outlier thresholds (configurable via system_settings)
    const [
      normalGapMaxDays,
      missedIncomeGapDays,
      minCycleGapDays,
      softOutlierPercent,
      hardExcludePercent,
      minMonthsAfterExclusion,
    ] = await Promise.all([
      getIntegrationConfig('income_verification_normal_gap_max_days', env.INCOME_VERIFICATION_NORMAL_GAP_MAX_DAYS),
      getIntegrationConfig('income_verification_missed_income_gap_days', env.INCOME_VERIFICATION_MISSED_INCOME_GAP_DAYS),
      getIntegrationConfig('income_verification_min_cycle_gap_days', env.INCOME_VERIFICATION_MIN_CYCLE_GAP_DAYS),
      getIntegrationConfig('income_verification_soft_outlier_percent', env.INCOME_VERIFICATION_SOFT_OUTLIER_PERCENT),
      getIntegrationConfig('income_verification_hard_exclude_percent', env.INCOME_VERIFICATION_HARD_EXCLUDE_PERCENT),
      getIntegrationConfig('income_verification_min_months_after_exclusion', env.INCOME_VERIFICATION_MIN_MONTHS_AFTER_EXCLUSION),
    ]);

    const payCycleConfig: PayCycleConfig = { normalGapMaxDays, missedIncomeGapDays, minCycleGapDays };
    const outlierConfig: OutlierConfig = { softOutlierPercent, hardExcludePercent, minMonthsAfterExclusion };

    // Multi-income-stream detection is salaried-only; commission earners always use the
    // single-series calculateCommissionIncome path regardless of the declared stream count.
    const declaredStreamCount = appData.incomeType === 'salary' ? appData.incomeStreamCount : 1;

    // Parse bank statement
    const parsed = parseBankStatementForVerification(
      ocrData.tableBlocks,
      ocrData.bankName,
      ocrData.queryResults,
      payCycleConfig,
      outlierConfig,
      declaredStreamCount,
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
    
    // Compare names — with raw-text fallback when the Textract QUERY returned no answer
    let nameComparison = compareNames(appData.declaredName, ocrData.accountHolder);
    let resolvedAccountHolder = ocrData.accountHolder;
    const flags: string[] = [];

    if (!ocrData.accountHolder && !nameComparison.match) {
      const fallback = findNameInRawBlocks(ocrData.tableBlocks, appData.declaredName);
      if (fallback) {
        nameComparison = { match: true, similarity: fallback.similarity };
        resolvedAccountHolder = fallback.text;
        flags.push(`INFO: Name matched via fallback text scan (Textract query returned no answer) - matched "${fallback.text}"`);
        console.log(`[INCOME_VERIFY] Name fallback matched "${fallback.text}" (similarity=${fallback.similarity}) for app ${applicationId}`);
      }
    }

    if (parsed.partialMonths && parsed.partialMonths.length > 0) {
      const months = parsed.partialMonths.map(m => m.month).join(', ');
      flags.push(`INFO: Partial month(s) excluded from income average (statement cut mid-month): ${months}`);
      console.log(`[INCOME_VERIFY] Partial months excluded for app ${applicationId}: ${months}`);
    }

    // Pay-cycle gap flags (INFO-only, non-blocking)
    for (const gapFlag of parsed.gapFlags) {
      flags.push(gapFlag);
    }

    // Bonus/outlier exclusion flags — salaried applicants only
    // (commission earners already strip highest/lowest via calculateCommissionIncome)
    if (appData.incomeType !== 'commission') {
      for (const bonusFlag of parsed.bonusExclusionFlags) {
        flags.push(bonusFlag);
      }
    }

    // Compare account numbers
    const accountComparison = compareAccountNumbers(appData.accountNumber, ocrData.accountNumber);
    
    // Calculate variance against the effective average
    const variance = calculateVariance(appData.declaredIncome, effectiveAverage);
    const { value: storableVariance, wasClamped } = clampVarianceForStorage(variance);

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

    if (wasClamped) {
      flags.push('Extracted income variance exceeds displayable range (likely a parsing/data issue) - review raw statement manually');
      console.warn(`[INCOME_VERIFY] variance_percent clamped for app ${applicationId}: raw=${variance}`);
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
    
    // INFO:-prefixed entries are informational only and do not affect status
    let status: 'PASSED' | 'FLAGGED' | 'ERROR' = 'PASSED';
    if (flags.some(f => !f.startsWith('INFO:'))) {
      status = 'FLAGGED';
    }
    
    const result: any = {
      status,
      declaredIncome: appData.declaredIncome,
      extractedAverage: Math.round(effectiveAverage * 100) / 100,
      variancePercent: storableVariance,
      monthlyCredits: parsed.largestCreditsPerMonth,
      detectedBank: parsed.bankType,
      nameMatch: {
        declared: appData.declaredName,
        extracted: resolvedAccountHolder,
        match: nameComparison.match,
        similarity: nameComparison.similarity,
      },
      flags,
      rawTransactions: parsed.transactions,
      rawTableBlocks: ocrData.tableBlocks,
      unpaidDebitOrders: unpaidDebitCheck,
      calculationMetadata: parsed.calculationMetadata,
    };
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
    
    // Fetch pay-cycle and outlier thresholds (configurable via system_settings)
    const [
      normalGapMaxDays2,
      missedIncomeGapDays2,
      minCycleGapDays2,
      softOutlierPercent2,
      hardExcludePercent2,
      minMonthsAfterExclusion2,
    ] = await Promise.all([
      getIntegrationConfig('income_verification_normal_gap_max_days', env.INCOME_VERIFICATION_NORMAL_GAP_MAX_DAYS),
      getIntegrationConfig('income_verification_missed_income_gap_days', env.INCOME_VERIFICATION_MISSED_INCOME_GAP_DAYS),
      getIntegrationConfig('income_verification_min_cycle_gap_days', env.INCOME_VERIFICATION_MIN_CYCLE_GAP_DAYS),
      getIntegrationConfig('income_verification_soft_outlier_percent', env.INCOME_VERIFICATION_SOFT_OUTLIER_PERCENT),
      getIntegrationConfig('income_verification_hard_exclude_percent', env.INCOME_VERIFICATION_HARD_EXCLUDE_PERCENT),
      getIntegrationConfig('income_verification_min_months_after_exclusion', env.INCOME_VERIFICATION_MIN_MONTHS_AFTER_EXCLUSION),
    ]);

    const payCycleConfig2: PayCycleConfig = { normalGapMaxDays: normalGapMaxDays2, missedIncomeGapDays: missedIncomeGapDays2, minCycleGapDays: minCycleGapDays2 };
    const outlierConfig2: OutlierConfig = { softOutlierPercent: softOutlierPercent2, hardExcludePercent: hardExcludePercent2, minMonthsAfterExclusion: minMonthsAfterExclusion2 };

    // Multi-income-stream detection is salaried-only; commission earners always use the
    // single-series calculateCommissionIncome path regardless of the declared stream count.
    const declaredStreamCount2 = appData.incomeType === 'salary' ? appData.incomeStreamCount : 1;

    // Parse bank statement using the table blocks
    const parsed = parseBankStatementForVerification(tableBlocks, bankName, queryResults, payCycleConfig2, outlierConfig2, declaredStreamCount2);
    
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
    
    // Compare names — with raw-text fallback when the Textract QUERY returned no answer
    let nameComparison = compareNames(appData.declaredName, accountHolder);
    let resolvedAccountHolder = accountHolder;
    const flags: string[] = [];

    if (!accountHolder && !nameComparison.match) {
      const fallback = findNameInRawBlocks(tableBlocks, appData.declaredName);
      if (fallback) {
        nameComparison = { match: true, similarity: fallback.similarity };
        resolvedAccountHolder = fallback.text;
        flags.push(`INFO: Name matched via fallback text scan (Textract query returned no answer) - matched "${fallback.text}"`);
        console.log(`[INCOME_VERIFY] Name fallback matched "${fallback.text}" (similarity=${fallback.similarity}) for app ${applicationId}`);
      }
    }

    if (parsed.partialMonths && parsed.partialMonths.length > 0) {
      const months = parsed.partialMonths.map(m => m.month).join(', ');
      flags.push(`INFO: Partial month(s) excluded from income average (statement cut mid-month): ${months}`);
      console.log(`[INCOME_VERIFY] Partial months excluded for app ${applicationId}: ${months}`);
    }

    // Pay-cycle gap flags (INFO-only, non-blocking)
    for (const gapFlag of parsed.gapFlags) {
      flags.push(gapFlag);
    }

    // Bonus/outlier exclusion flags — salaried applicants only
    // (commission earners already strip highest/lowest via calculateCommissionIncome)
    if (appData.incomeType !== 'commission') {
      for (const bonusFlag of parsed.bonusExclusionFlags) {
        flags.push(bonusFlag);
      }
    }

    // Compare account numbers
    const accountComparison = compareAccountNumbers(appData.accountNumber, accountNumber);
    
    // Calculate variance against the effective average
    const variance = calculateVariance(appData.declaredIncome, effectiveAverage);
    const { value: storableVariance, wasClamped } = clampVarianceForStorage(variance);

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

    if (wasClamped) {
      flags.push('Extracted income variance exceeds displayable range (likely a parsing/data issue) - review raw statement manually');
      console.warn(`[INCOME_VERIFY] variance_percent clamped for app ${applicationId}: raw=${variance}`);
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
    
    // INFO:-prefixed entries are informational only and do not affect status
    let status: 'PASSED' | 'FLAGGED' | 'ERROR' = 'PASSED';
    if (flags.some(f => !f.startsWith('INFO:'))) {
      status = 'FLAGGED';
    }
    
    console.log(`[INCOME_VERIFY] Creating result with ${tableBlocks.length} table blocks and ${parsed.transactions.length} transactions`);
    
    const result: any = {
      status,
      declaredIncome: appData.declaredIncome,
      extractedAverage: Math.round(effectiveAverage * 100) / 100,
      variancePercent: storableVariance,
      monthlyCredits: parsed.largestCreditsPerMonth,
      detectedBank: parsed.bankType,
      nameMatch: {
        declared: appData.declaredName,
        extracted: resolvedAccountHolder,
        match: nameComparison.match,
        similarity: nameComparison.similarity,
      },
      flags,
      rawTransactions: parsed.transactions,
      rawTableBlocks: tableBlocks,
      unpaidDebitOrders: unpaidDebitCheck,
      calculationMetadata: parsed.calculationMetadata,
    };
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
        ? await QProducts.getProductKeyById(productId)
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
  const rows = await QIncomeVerifications.getVerificationResultByApplicationId(applicationId);
  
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
    unpaidDebitOrderCount: row.unpaid_debit_order_count ?? 0,
    unpaidDebitOrders: row.unpaid_debit_orders ? JSON.parse(row.unpaid_debit_orders) : [],
    reviewNotes: row.review_notes,
    reviewedBy: row.reviewed_by,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

