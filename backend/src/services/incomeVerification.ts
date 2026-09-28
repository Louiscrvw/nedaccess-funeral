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
  classifyFlags,
  applyVerificationRouting,
  bounceForFailure,
  type ClassifiedFlag,
} from './incomeVerificationRouting';
import {
  parseBankStatementForVerification,
  calculateVariance,
  clampVarianceForStorage,
  compareNames,
  findNameInRawBlocks,
  resolveAccountHolder,
  validateStatementPeriod,
  validateStatementRecency,
  DEFAULT_INCOME_SANITY_CONFIG,
  type MonthlyCredit,
  type BankStatementTransaction,
  type PayCycleConfig,
  type OutlierConfig,
  type CalculationMetadata,
} from './bankStatementParser';

export interface IncomeVerificationResult {
  status: 'PASSED' | 'FLAGGED' | 'ERROR';
  /** Bounce/continue routing outcome — see incomeVerificationRouting.ts. */
  outcome?: 'CLEAR' | 'CONTINUE_FLAGGED' | 'BOUNCE' | 'ERROR';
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
  productKey: string;
  isAssetPurchase: boolean;
  assetVendor: string;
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

  // Personal Loan asset-purchase answers (stored as JSON strings)
  let isAssetPurchase = false;
  try {
    const raw = row.is_asset_purchase;
    if (raw !== null && raw !== undefined && raw !== '') {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      isAssetPurchase = parsed === true || parsed === 'true' || parsed === 1 || parsed === '1';
    }
  } catch {
    isAssetPurchase = false;
  }

  let assetVendor = '';
  try {
    const raw = row.asset_vendor;
    if (raw !== null && raw !== undefined && raw !== '') {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      assetVendor = String(parsed ?? '').trim().toLowerCase();
    }
  } catch {
    assetVendor = '';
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
    productKey: String(row.product_key || ''),
    isAssetPurchase,
    assetVendor,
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

const NEDBANK_STATEMENT_BANK_TYPES = new Set(['nedbank', 'nedbank_otc']);

/** True when OCR identified a Nedbank (or Nedbank OTC) statement layout. */
export function isNedbankStatementBank(bankType: string | undefined | null): boolean {
  return !!bankType && NEDBANK_STATEMENT_BANK_TYPES.has(bankType);
}

/**
 * Overdraft facilities sit on Nedbank accounts only. Non-Nedbank layouts are
 * CONTINUE so ops can review without bouncing the applicant solely for parser ID.
 */
export function overdraftNonNedbankStatementFlag(
  productKey: string | undefined | null,
  bankType: string | undefined | null
): ClassifiedFlag | null {
  if (productKey !== 'overdraft' || isNedbankStatementBank(bankType)) {
    return null;
  }
  return {
    code: 'not_nedbank_statement',
    class: 'CONTINUE',
    message: `Statement bank is not Nedbank (detected "${bankType || 'unknown'}") — overdraft requires a Nedbank statement for the facility account`,
  };
}

/**
 * Personal Loan: CONTINUE-flag when the statement is not Nedbank and either
 * asset purchase is off, or asset purchase is on with Approved Vendor = N/A.
 * Does not bounce — credit can still review continue-flagged apps.
 */
export function personalLoanNonNedbankVendorFlag(
  productKey: string | undefined | null,
  bankType: string | undefined | null,
  isAssetPurchase: boolean,
  assetVendor: string | undefined | null
): ClassifiedFlag | null {
  if (productKey !== 'personal_loan' || isNedbankStatementBank(bankType)) {
    return null;
  }
  const vendor = String(assetVendor ?? '').trim().toLowerCase();
  const shouldFlag = !isAssetPurchase || vendor === 'n/a';
  if (!shouldFlag) {
    return null;
  }
  return {
    code: 'pl_non_nedbank_unapproved_vendor',
    class: 'CONTINUE',
    message:
      'Client is not a Nedbank client and the approved vendor is not one approved by Nedbank.',
  };
}

/**
 * Compare account numbers between declared and extracted values
 * Normalizes both numbers before comparison
 */
export function compareAccountNumbers(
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
// Outcome tokens: signals that a payment event failed/reversed.
const UNPAID_OUTCOME_TOKENS = [
  'unpaid',
  'unsuccessful',
  'returned',
  'return',
  'dishonoured',
  'dishonored',
  'reversed',
  'reversal',
  'failed',
  'bounced',
  'insufficient funds',
  'not provided for',
  'not paid',
];

// Instrument tokens: signals the payment was a debit-order type instrument.
const UNPAID_INSTRUMENT_TOKENS = [
  'debit order',
  'debit ord',
  'collection',
  'endo',
  ' do ',
  'stop order',
  'naedo',
  'aedo',
];

/**
 * Returns true when the description contains at least one outcome token AND
 * at least one instrument token (case-insensitive substring match).
 * This is the token-pair matcher that replaces the old literal-pattern list.
 */
function isUnpaidDebitOrderDescription(description: string): boolean {
  const lower = ` ${description.toLowerCase()} `;
  const hasOutcome = UNPAID_OUTCOME_TOKENS.some(t => lower.includes(t));
  if (!hasOutcome) return false;
  return UNPAID_INSTRUMENT_TOKENS.some(t => lower.includes(t));
}

export function detectUnpaidDebitOrders(transactions: BankStatementTransaction[]): {
  count: number;
  transactions: Array<{ date: Date; description: string; month: string }>;
} {
  const unpaidDebits = transactions.filter(t => {
    if (t.type !== 'debit') return false;
    return isUnpaidDebitOrderDescription(t.description);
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
    outcome: result.outcome ?? null,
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
 * Bounce an application after an ERROR-status verification result (no OCR
 * data, no table data, or an uncaught exception during verification).
 * These never go through classifyFlags — they short-circuit before any
 * flags are built — so they're routed as BOUNCE directly here. No-ops when
 * the application can't be resolved (e.g. "Application not found").
 */
async function bounceOnVerificationFailure(applicationId: number, reason: string): Promise<void> {
  const { applications: QApps } = await import('../queries');
  const productId = await QApps.getApplicationProductIdOnly(applicationId);

  if (!productId) {
    console.warn(`[INCOME_VERIFY] Skipping bounce-on-failure routing for app ${applicationId}: application not found`);
    return;
  }

  const productQuery = await QProducts.getProductKeyById(productId);
  const productKey = productQuery[0]?.key_slug || 'personal_loan';
  const { isAgentInitiatedApplication } = await import('../queries/applications');
  const isAgentApplication = await isAgentInitiatedApplication(applicationId);

  await bounceForFailure({ applicationId, productKey, isAgentApplication, reason });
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
  
  // Captured once ocrData is available so the catch block can also reference it
  let latestDocumentOcrId: number | null = null;
  let latestIncomeType: string = 'unknown';

  try {
    // Get application data
    const appData = await getApplicationData(applicationId);
    if (!appData) {
      console.log(`[INCOME_VERIFY] Application ${applicationId} not found`);
      const errorResult = {
        status: 'ERROR' as const,
        outcome: 'ERROR' as const,
        declaredIncome: 0,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: '',
        nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
        flags: ['Application not found'],
        rawTransactions: [],
      };
      await saveVerificationResult(applicationId, null, errorResult, 'unknown').catch(e =>
        console.error(`[INCOME_VERIFY] Failed to persist error result for app ${applicationId}:`, e)
      );
      return errorResult;
    }

    latestIncomeType = appData.incomeType || 'unknown';

    // Get OCR results
    const ocrData = await getBankStatementOcrResults(applicationId);
    if (!ocrData || ocrData.tableBlocks.length === 0) {
      console.log(`[INCOME_VERIFY] No OCR data found for application ${applicationId}`);
      const errorResult = {
        status: 'ERROR' as const,
        outcome: 'ERROR' as const,
        declaredIncome: appData.declaredIncome,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: '',
        nameMatch: { declared: appData.declaredName, extracted: '', match: false, similarity: 0 },
        flags: ['No OCR data available'],
        rawTransactions: [],
      };
      await saveVerificationResult(applicationId, ocrData?.documentOcrId ?? null, errorResult, latestIncomeType).catch(e =>
        console.error(`[INCOME_VERIFY] Failed to persist error result for app ${applicationId}:`, e)
      );
      return errorResult;
    }

    latestDocumentOcrId = ocrData.documentOcrId;
    
    // Fetch pay-cycle and outlier thresholds (configurable via system_settings)
    const [
      normalGapMaxDays,
      missedIncomeGapDays,
      minCycleGapDays,
      softOutlierPercent,
      hardExcludePercent,
      minMonthsAfterExclusion,
      unpaidDebitOrderThreshold,
    ] = await Promise.all([
      getIntegrationConfig('income_verification_normal_gap_max_days', env.INCOME_VERIFICATION_NORMAL_GAP_MAX_DAYS),
      getIntegrationConfig('income_verification_missed_income_gap_days', env.INCOME_VERIFICATION_MISSED_INCOME_GAP_DAYS),
      getIntegrationConfig('income_verification_min_cycle_gap_days', env.INCOME_VERIFICATION_MIN_CYCLE_GAP_DAYS),
      getIntegrationConfig('income_verification_soft_outlier_percent', env.INCOME_VERIFICATION_SOFT_OUTLIER_PERCENT),
      getIntegrationConfig('income_verification_hard_exclude_percent', env.INCOME_VERIFICATION_HARD_EXCLUDE_PERCENT),
      getIntegrationConfig('income_verification_min_months_after_exclusion', env.INCOME_VERIFICATION_MIN_MONTHS_AFTER_EXCLUSION),
      getIntegrationConfig('income_verification_unpaid_debit_order_threshold', env.INCOME_VERIFICATION_UNPAID_DEBIT_ORDER_THRESHOLD),
    ]);

    const payCycleConfig: PayCycleConfig = { normalGapMaxDays, missedIncomeGapDays, minCycleGapDays };
    const outlierConfig: OutlierConfig = { softOutlierPercent, hardExcludePercent, minMonthsAfterExclusion };

    // Multi-income-stream detection is salaried-only; commission earners always use the
    // single-series calculateCommissionIncome path regardless of the declared stream count.
    const declaredStreamCount = appData.incomeType === 'salary' ? appData.incomeStreamCount : 1;

    // Parse bank statement.  incomeType routes commission earners to
    // calculateCommissionIncome inside parseBankStatementForVerification so
    // the stored metadata always reflects the calculation that happened.
    const parsed = parseBankStatementForVerification(
      ocrData.tableBlocks,
      ocrData.bankName,
      ocrData.queryResults,
      payCycleConfig,
      outlierConfig,
      declaredStreamCount,
      { ...DEFAULT_INCOME_SANITY_CONFIG, declaredIncome: appData.declaredIncome },
      appData.incomeType,
    );

    // Determine required months based on income type
    const requiredMonths = appData.incomeType === 'commission' ? 6 : 3;

    // effectiveAverage is already commission-adjusted when incomeType='commission'.
    const effectiveAverage = parsed.averageIncome;
    
    // Validate statement period
    const periodValidation = validateStatementPeriod(parsed.transactions, requiredMonths);
    
    // Validate statement recency
    const recencyValidation = validateStatementRecency(parsed.transactions);
    
    // Resolve account holder: treats Textract answer as one candidate among
    // many, filters issuer names, and always checks the header-region LINE blocks.
    const resolved = resolveAccountHolder({
      queryAnswer:      ocrData.accountHolder,
      blocks:           ocrData.tableBlocks,
      declaredName:     appData.declaredName,
      detectedBankName: parsed.bankType ?? '',
    });
    const nameComparison      = { match: resolved.match, similarity: resolved.similarity };
    const resolvedAccountHolder = resolved.name;
    const classifiedFlags: ClassifiedFlag[] = [];

    if (resolved.source === 'header_scan' && resolved.match) {
      classifiedFlags.push({
        code: 'name_header_scan_match',
        class: 'INFO',
        message:
          `INFO: Name matched via header scan (Textract query returned "${ocrData.accountHolder || 'nothing'}") ` +
          `— resolved "${resolved.name}" (similarity=${resolved.similarity})`,
      });
      console.log(`[INCOME_VERIFY] Name resolved via header scan "${resolved.name}" for app ${applicationId}`);
    }
    if (resolved.rejected.length > 0) {
      console.log(`[INCOME_VERIFY] Rejected issuer candidates for app ${applicationId}: ${resolved.rejected.join(', ')}`);
    }

    if (parsed.partialMonths && parsed.partialMonths.length > 0) {
      const months = parsed.partialMonths.map(m => m.month).join(', ');
      classifiedFlags.push({
        code: 'partial_months_excluded',
        class: 'INFO',
        message: `INFO: Partial month(s) excluded from income average (statement cut mid-month): ${months}`,
      });
      console.log(`[INCOME_VERIFY] Partial months excluded for app ${applicationId}: ${months}`);
    }

    // Pay-cycle gap flags (INFO-only, non-blocking)
    for (const gapFlag of parsed.gapFlags) {
      classifiedFlags.push({ code: 'pay_cycle_gap', class: 'INFO', message: gapFlag });
    }

    // Bonus/outlier exclusion flags — salaried applicants only
    // (commission earners already strip highest/lowest via calculateCommissionIncome)
    if (appData.incomeType !== 'commission') {
      for (const bonusFlag of parsed.bonusExclusionFlags) {
        classifiedFlags.push({ code: 'bonus_exclusion', class: 'INFO', message: bonusFlag });
      }
    }

    // Non-INFO by design: an impossible credit means the statement was mis-parsed,
    // so the application must be reviewed rather than passed on the remainder — but it
    // can still proceed to RPA/credit flagged rather than bouncing back to the client.
    for (const parseQualityFlag of parsed.parseQualityFlags) {
      classifiedFlags.push({ code: 'parse_quality', class: 'CONTINUE', message: parseQualityFlag });
    }

    // Bank layout could not be identified — parsed using the generic fallback layout.
    // Continue-class: the parse may be less reliable, but there's nothing for the
    // client to correct, so it flows on to RPA/credit rather than bouncing.
    if (parsed.bankType === 'generic') {
      classifiedFlags.push({
        code: 'generic_bank_parse',
        class: 'CONTINUE',
        message: 'Statement bank layout not recognized — parsed using generic fallback layout',
      });
    }

    const variance = calculateVariance(appData.declaredIncome, effectiveAverage);
    const { value: storableVariance, wasClamped } = clampVarianceForStorage(variance);

    if (!periodValidation.valid && periodValidation.message) {
      classifiedFlags.push({ code: 'period_too_short', class: 'BOUNCE', message: periodValidation.message });
    }

    if (!recencyValidation.valid && recencyValidation.message) {
      classifiedFlags.push({ code: 'period_too_old', class: 'BOUNCE', message: recencyValidation.message });
    }

    if (!nameComparison.match) {
      classifiedFlags.push({
        code: 'name_mismatch',
        class: 'CONTINUE',
        message: `Name mismatch: declared "${appData.declaredName}" vs statement "${resolvedAccountHolder || ocrData.accountHolder || '(none)'}"`,
      });
    }

    const accountComparison = compareAccountNumbers(appData.accountNumber, ocrData.accountNumber);
    if (!accountComparison.match && accountComparison.message) {
      classifiedFlags.push({ code: 'account_mismatch', class: 'CONTINUE', message: accountComparison.message });
    }

    const nedbankFlag = overdraftNonNedbankStatementFlag(appData.productKey, parsed.bankType);
    if (nedbankFlag) {
      classifiedFlags.push(nedbankFlag);
    }

    const plVendorFlag = personalLoanNonNedbankVendorFlag(
      appData.productKey,
      parsed.bankType,
      appData.isAssetPurchase,
      appData.assetVendor
    );
    if (plVendorFlag) {
      classifiedFlags.push(plVendorFlag);
    }

    if (wasClamped) {
      classifiedFlags.push({
        code: 'variance_clamped',
        class: 'CONTINUE',
        message: 'Extracted income variance exceeds displayable range (likely a parsing/data issue) - review raw statement manually',
      });
      console.warn(`[INCOME_VERIFY] variance_percent clamped for app ${applicationId}: raw=${variance}`);
    }
    
    const tolerancePercent = await getIntegrationConfig('income_verification_tolerance_percent', env.INCOME_VERIFICATION_TOLERANCE_PERCENT) as number;
    const bounceVariancePercent = await getIntegrationConfig('income_verification_bounce_variance_percent', env.INCOME_VERIFICATION_BOUNCE_VARIANCE_PERCENT) as number;
    if (variance > bounceVariancePercent) {
      const calcNote = appData.incomeType === 'commission' ? ' (commission: stripped highest/lowest, 80% applied)' : '';
      classifiedFlags.push({
        code: 'variance_exceeds_bounce_threshold',
        class: 'BOUNCE',
        message: `Income variance ${variance.toFixed(1)}% exceeds bounce threshold ${bounceVariancePercent}%${calcNote}`,
      });
    } else if (variance > tolerancePercent) {
      const calcNote = appData.incomeType === 'commission' ? ' (commission: stripped highest/lowest, 80% applied)' : '';
      classifiedFlags.push({
        code: 'variance_exceeds_tolerance',
        class: 'CONTINUE',
        message: `Income variance ${variance.toFixed(1)}% exceeds tolerance ${tolerancePercent}%${calcNote}`,
      });
    }
    
    if (parsed.largestCreditsPerMonth.length === 0) {
      classifiedFlags.push({
        code: parsed.bankType === 'generic' ? 'no_credits_generic_bank' : 'no_credits_known_bank',
        class: parsed.bankType === 'generic' ? 'CONTINUE' : 'BOUNCE',
        message: 'No credit transactions found in statement',
      });
    }
    
    // Check for unpaid debit orders
    const unpaidDebitCheck = detectUnpaidDebitOrders(parsed.transactions);
    if (unpaidDebitCheck.count >= unpaidDebitOrderThreshold) {
      classifiedFlags.push({
        code: 'unpaid_debit_orders',
        class: 'CONTINUE',
        message: `${unpaidDebitCheck.count} unpaid/dishonored debit orders detected (flag threshold: ${unpaidDebitOrderThreshold})`,
      });
      console.log(`[INCOME_VERIFY] Unpaid debit orders:`, unpaidDebitCheck.transactions);
    }
    
    const flags: string[] = classifiedFlags.map(f => f.message);
    const { outcome } = classifyFlags(classifiedFlags);
    const status: 'PASSED' | 'FLAGGED' | 'ERROR' = outcome === 'CLEAR' ? 'PASSED' : 'FLAGGED';
    
    const result: any = {
      status,
      outcome,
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
    
    // Save to database
    const verificationId = await saveVerificationResult(
      applicationId,
      ocrData.documentOcrId,
      result,
      appData.incomeType
    );
    
    console.log(`[INCOME_VERIFY] Completed for application ${applicationId}: ${status}/${outcome}, variance=${variance.toFixed(1)}%, verificationId=${verificationId}`);
    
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
    const errorResult = {
      status: 'ERROR' as const,
      outcome: 'ERROR' as const,
      declaredIncome: 0,
      extractedAverage: 0,
      variancePercent: 0,
      monthlyCredits: [],
      detectedBank: '',
      nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
      flags: [`Verification error: ${error.message}`],
      rawTransactions: [],
    };
    await saveVerificationResult(applicationId, latestDocumentOcrId, errorResult, latestIncomeType).catch(e =>
      console.error(`[INCOME_VERIFY] Failed to persist error result for app ${applicationId}:`, e)
    );
    return errorResult;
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
  
  let latestIncomeType2: string = 'unknown';

  try {
    // Get application data
    const appData = await getApplicationData(applicationId);
    if (!appData) {
      console.log(`[INCOME_VERIFY] Application ${applicationId} not found`);
      const errorResult = {
        status: 'ERROR' as const,
        outcome: 'ERROR' as const,
        declaredIncome: 0,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: '',
        nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
        flags: ['Application not found'],
        rawTransactions: [],
      };
      await saveVerificationResult(applicationId, documentOcrId, errorResult, 'unknown').catch(e =>
        console.error(`[INCOME_VERIFY] Failed to persist error result for app ${applicationId}:`, e)
      );
      return errorResult;
    }

    latestIncomeType2 = appData.incomeType || 'unknown';

    // Extract data from query results
    const bankName = queryResults.bank_name?.text || '';
    const accountHolder = queryResults.account_holder?.text || '';
    const accountNumber = queryResults.account_number?.text || '';
    
    if (tableBlocks.length === 0) {
      console.log(`[INCOME_VERIFY] No table blocks found for application ${applicationId}`);
      const errorResult = {
        status: 'ERROR' as const,
        outcome: 'ERROR' as const,
        declaredIncome: appData.declaredIncome,
        extractedAverage: 0,
        variancePercent: 0,
        monthlyCredits: [],
        detectedBank: bankName,
        nameMatch: { declared: appData.declaredName, extracted: accountHolder, match: false, similarity: 0 },
        flags: ['No table data available for parsing'],
        rawTransactions: [],
      };
      await saveVerificationResult(applicationId, documentOcrId, errorResult, latestIncomeType2).catch(e =>
        console.error(`[INCOME_VERIFY] Failed to persist error result for app ${applicationId}:`, e)
      );
      await bounceOnVerificationFailure(applicationId, 'No table data available for parsing').catch(e =>
        console.error(`[INCOME_VERIFY] Bounce-on-failure routing failed for app ${applicationId}:`, e)
      );
      return errorResult;
    }
    
    // Fetch pay-cycle and outlier thresholds (configurable via system_settings)
    const [
      normalGapMaxDays2,
      missedIncomeGapDays2,
      minCycleGapDays2,
      softOutlierPercent2,
      hardExcludePercent2,
      minMonthsAfterExclusion2,
      unpaidDebitOrderThreshold2,
    ] = await Promise.all([
      getIntegrationConfig('income_verification_normal_gap_max_days', env.INCOME_VERIFICATION_NORMAL_GAP_MAX_DAYS),
      getIntegrationConfig('income_verification_missed_income_gap_days', env.INCOME_VERIFICATION_MISSED_INCOME_GAP_DAYS),
      getIntegrationConfig('income_verification_min_cycle_gap_days', env.INCOME_VERIFICATION_MIN_CYCLE_GAP_DAYS),
      getIntegrationConfig('income_verification_soft_outlier_percent', env.INCOME_VERIFICATION_SOFT_OUTLIER_PERCENT),
      getIntegrationConfig('income_verification_hard_exclude_percent', env.INCOME_VERIFICATION_HARD_EXCLUDE_PERCENT),
      getIntegrationConfig('income_verification_min_months_after_exclusion', env.INCOME_VERIFICATION_MIN_MONTHS_AFTER_EXCLUSION),
      getIntegrationConfig('income_verification_unpaid_debit_order_threshold', env.INCOME_VERIFICATION_UNPAID_DEBIT_ORDER_THRESHOLD),
    ]);

    const payCycleConfig2: PayCycleConfig = { normalGapMaxDays: normalGapMaxDays2, missedIncomeGapDays: missedIncomeGapDays2, minCycleGapDays: minCycleGapDays2 };
    const outlierConfig2: OutlierConfig = { softOutlierPercent: softOutlierPercent2, hardExcludePercent: hardExcludePercent2, minMonthsAfterExclusion: minMonthsAfterExclusion2 };

    // Multi-income-stream detection is salaried-only; commission earners always use the
    // single-series calculateCommissionIncome path regardless of the declared stream count.
    const declaredStreamCount2 = appData.incomeType === 'salary' ? appData.incomeStreamCount : 1;

    // Parse bank statement using the table blocks.
    // incomeType routes commission earners to calculateCommissionIncome inside
    // parseBankStatementForVerification so the stored metadata always reflects
    // the calculation that actually happened.
    const parsed = parseBankStatementForVerification(
      tableBlocks,
      bankName,
      queryResults,
      payCycleConfig2,
      outlierConfig2,
      declaredStreamCount2,
      { ...DEFAULT_INCOME_SANITY_CONFIG, declaredIncome: appData.declaredIncome },
      appData.incomeType,
    );
    
    // Determine required months based on income type
    const requiredMonths = appData.incomeType === 'commission' ? 6 : 3;

    // effectiveAverage is already commission-adjusted when incomeType='commission'
    // (calculateCommissionIncome ran inside parseBankStatementForVerification).
    const effectiveAverage = parsed.averageIncome;
    
    // Validate statement period
    const periodValidation = validateStatementPeriod(parsed.transactions, requiredMonths);
    
    // Validate statement recency
    const recencyValidation = validateStatementRecency(parsed.transactions);
    
    // Resolve account holder: treats Textract answer as one candidate among
    // many, filters issuer names, and always checks the header-region LINE blocks.
    const resolved2 = resolveAccountHolder({
      queryAnswer:      accountHolder,
      blocks:           tableBlocks,
      declaredName:     appData.declaredName,
      detectedBankName: parsed.bankType ?? '',
    });
    const nameComparison        = { match: resolved2.match, similarity: resolved2.similarity };
    const resolvedAccountHolder = resolved2.name;
    const classifiedFlags: ClassifiedFlag[] = [];

    if (resolved2.source === 'header_scan' && resolved2.match) {
      classifiedFlags.push({
        code: 'name_header_scan_match',
        class: 'INFO',
        message:
          `INFO: Name matched via header scan (Textract query returned "${accountHolder || 'nothing'}") ` +
          `— resolved "${resolved2.name}" (similarity=${resolved2.similarity})`,
      });
      console.log(`[INCOME_VERIFY] Name resolved via header scan "${resolved2.name}" for app ${applicationId}`);
    }
    if (resolved2.rejected.length > 0) {
      console.log(`[INCOME_VERIFY] Rejected issuer candidates for app ${applicationId}: ${resolved2.rejected.join(', ')}`);
    }

    if (parsed.partialMonths && parsed.partialMonths.length > 0) {
      const months = parsed.partialMonths.map(m => m.month).join(', ');
      classifiedFlags.push({
        code: 'partial_months_excluded',
        class: 'INFO',
        message: `INFO: Partial month(s) excluded from income average (statement cut mid-month): ${months}`,
      });
      console.log(`[INCOME_VERIFY] Partial months excluded for app ${applicationId}: ${months}`);
    }

    // Pay-cycle gap flags (INFO-only, non-blocking)
    for (const gapFlag of parsed.gapFlags) {
      classifiedFlags.push({ code: 'pay_cycle_gap', class: 'INFO', message: gapFlag });
    }

    // Bonus/outlier exclusion flags — salaried applicants only
    // (commission earners already strip highest/lowest via calculateCommissionIncome)
    if (appData.incomeType !== 'commission') {
      for (const bonusFlag of parsed.bonusExclusionFlags) {
        classifiedFlags.push({ code: 'bonus_exclusion', class: 'INFO', message: bonusFlag });
      }
    }

    // Non-INFO by design: an impossible credit means the statement was mis-parsed,
    // so the application must be reviewed rather than passed on the remainder — but it
    // can still proceed to RPA/credit flagged rather than bouncing back to the client.
    for (const parseQualityFlag of parsed.parseQualityFlags) {
      classifiedFlags.push({ code: 'parse_quality', class: 'CONTINUE', message: parseQualityFlag });
    }

    // Bank layout could not be identified — parsed using the generic fallback layout.
    // Continue-class: the parse may be less reliable, but there's nothing for the
    // client to correct, so it flows on to RPA/credit rather than bouncing.
    if (parsed.bankType === 'generic') {
      classifiedFlags.push({
        code: 'generic_bank_parse',
        class: 'CONTINUE',
        message: 'Statement bank layout not recognized — parsed using generic fallback layout',
      });
    }

    const variance = calculateVariance(appData.declaredIncome, effectiveAverage);
    const { value: storableVariance, wasClamped } = clampVarianceForStorage(variance);

    if (!periodValidation.valid && periodValidation.message) {
      classifiedFlags.push({ code: 'period_too_short', class: 'BOUNCE', message: periodValidation.message });
    }

    if (!recencyValidation.valid && recencyValidation.message) {
      classifiedFlags.push({ code: 'period_too_old', class: 'BOUNCE', message: recencyValidation.message });
    }

    if (!nameComparison.match) {
      classifiedFlags.push({
        code: 'name_mismatch',
        class: 'CONTINUE',
        message: `Name mismatch: declared "${appData.declaredName}" vs statement "${resolvedAccountHolder || accountHolder || '(none)'}"`,
      });
    }

    const accountComparison2 = compareAccountNumbers(appData.accountNumber, accountNumber);
    if (!accountComparison2.match && accountComparison2.message) {
      classifiedFlags.push({ code: 'account_mismatch', class: 'CONTINUE', message: accountComparison2.message });
    }

    const nedbankFlag2 = overdraftNonNedbankStatementFlag(appData.productKey, parsed.bankType);
    if (nedbankFlag2) {
      classifiedFlags.push(nedbankFlag2);
    }

    const plVendorFlag2 = personalLoanNonNedbankVendorFlag(
      appData.productKey,
      parsed.bankType,
      appData.isAssetPurchase,
      appData.assetVendor
    );
    if (plVendorFlag2) {
      classifiedFlags.push(plVendorFlag2);
    }

    if (wasClamped) {
      classifiedFlags.push({
        code: 'variance_clamped',
        class: 'CONTINUE',
        message: 'Extracted income variance exceeds displayable range (likely a parsing/data issue) - review raw statement manually',
      });
      console.warn(`[INCOME_VERIFY] variance_percent clamped for app ${applicationId}: raw=${variance}`);
    }
    
    const tolerancePercent = await getIntegrationConfig('income_verification_tolerance_percent', env.INCOME_VERIFICATION_TOLERANCE_PERCENT) as number;
    const bounceVariancePercent2 = await getIntegrationConfig('income_verification_bounce_variance_percent', env.INCOME_VERIFICATION_BOUNCE_VARIANCE_PERCENT) as number;
    if (variance > bounceVariancePercent2) {
      const calcNote = appData.incomeType === 'commission' ? ' (commission: stripped highest/lowest, 80% applied)' : '';
      classifiedFlags.push({
        code: 'variance_exceeds_bounce_threshold',
        class: 'BOUNCE',
        message: `Income variance ${variance.toFixed(1)}% exceeds bounce threshold ${bounceVariancePercent2}%${calcNote}`,
      });
    } else if (variance > tolerancePercent) {
      const calcNote = appData.incomeType === 'commission' ? ' (commission: stripped highest/lowest, 80% applied)' : '';
      classifiedFlags.push({
        code: 'variance_exceeds_tolerance',
        class: 'CONTINUE',
        message: `Income variance ${variance.toFixed(1)}% exceeds tolerance ${tolerancePercent}%${calcNote}`,
      });
    }
    
    if (parsed.largestCreditsPerMonth.length === 0) {
      classifiedFlags.push({
        code: parsed.bankType === 'generic' ? 'no_credits_generic_bank' : 'no_credits_known_bank',
        class: parsed.bankType === 'generic' ? 'CONTINUE' : 'BOUNCE',
        message: 'No credit transactions found in statement',
      });
    }
    
    // Check for unpaid debit orders
    const unpaidDebitCheck = detectUnpaidDebitOrders(parsed.transactions);
    if (unpaidDebitCheck.count >= unpaidDebitOrderThreshold2) {
      classifiedFlags.push({
        code: 'unpaid_debit_orders',
        class: 'CONTINUE',
        message: `${unpaidDebitCheck.count} unpaid/dishonored debit orders detected (flag threshold: ${unpaidDebitOrderThreshold2})`,
      });
      console.log(`[INCOME_VERIFY] Unpaid debit orders:`, unpaidDebitCheck.transactions);
    }
    
    const flags: string[] = classifiedFlags.map(f => f.message);
    const { outcome, continueReasons } = classifyFlags(classifiedFlags);
    const status: 'PASSED' | 'FLAGGED' | 'ERROR' = outcome === 'CLEAR' ? 'PASSED' : 'FLAGGED';
    
    console.log(`[INCOME_VERIFY] Creating result with ${tableBlocks.length} table blocks and ${parsed.transactions.length} transactions`);
    
    const result: any = {
      status,
      outcome,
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
    
    console.log(`[INCOME_VERIFY] Result object has rawTableBlocks:`, !!result.rawTableBlocks, 'length:', result.rawTableBlocks?.length);
    
    // Save to database
    const verificationId = await saveVerificationResult(
      applicationId,
      documentOcrId,
      result,
      appData.incomeType
    );
    
    console.log(`[INCOME_VERIFY] Completed for application ${applicationId}: ${status}/${outcome}, variance=${variance.toFixed(1)}%, verificationId=${verificationId}`);
    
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

    if (outcome === 'BOUNCE' || outcome === 'CONTINUE_FLAGGED') {
      const { applications: QApps } = await import('../queries');

      const productId = await QApps.getApplicationProductIdOnly(applicationId);
      const productQuery = productId
        ? await QProducts.getProductKeyById(productId)
        : [];
      const productKey = productQuery[0]?.key_slug || 'personal_loan';
      const isAgentApp = await import('../queries/applications').then(m => m.isAgentInitiatedApplication(applicationId));

      await applyVerificationRouting({
        applicationId,
        productKey,
        outcome,
        allFlags: flags,
        continueFlags: continueReasons,
        isAgentApplication: isAgentApp,
        declaredIncome: appData.declaredIncome,
        extractedAverage: Math.round(parsed.averageIncome * 100) / 100,
        variancePercent: variance,
      });
    }
    
    return result;
    
  } catch (error: any) {
    console.error(`[INCOME_VERIFY] Error for application ${applicationId}:`, error);
    const errorResult = {
      status: 'ERROR' as const,
      outcome: 'ERROR' as const,
      declaredIncome: 0,
      extractedAverage: 0,
      variancePercent: 0,
      monthlyCredits: [],
      detectedBank: '',
      nameMatch: { declared: '', extracted: '', match: false, similarity: 0 },
      flags: [`Verification error: ${error.message}`],
      rawTransactions: [],
    };
    await saveVerificationResult(applicationId, documentOcrId, errorResult, latestIncomeType2).catch(e =>
      console.error(`[INCOME_VERIFY] Failed to persist error result for app ${applicationId}:`, e)
    );
    await bounceOnVerificationFailure(applicationId, `Verification error: ${error.message}`).catch(e =>
      console.error(`[INCOME_VERIFY] Bounce-on-failure routing failed for app ${applicationId}:`, e)
    );
    return errorResult;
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

