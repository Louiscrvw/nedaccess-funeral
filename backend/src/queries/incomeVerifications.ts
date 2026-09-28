/**
 * Income Verifications Queries
 * 
 * Database queries for income verification records.
 */

import { runQuery, SqlParams } from './base';
import type { QueryRunner } from 'typeorm';

export interface IncomeVerificationRow {
  id: number;
  application_id: number | null;
  agent_application_id: number | null;
  document_ocr_id: number | null;
  income_type: string | null;
  declared_income: string | null;
  extracted_average: string | null;
  variance_percent: string | null;
  monthly_credits: string | null;
  detected_bank: string | null;
  name_match_status: string | null;
  declared_name: string | null;
  extracted_name: string | null;
  status: string;
  flags: string | null;
  unpaid_debit_order_count: number | null;
  unpaid_debit_orders: string | null;
  review_notes: string | null;
  reviewed_by: number | null;
  reviewed_at: Date | null;
  /** Routing outcome computed by incomeVerificationRouting.classifyFlags — CLEAR | CONTINUE_FLAGGED | BOUNCE | ERROR. */
  outcome: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Build a SQL fragment + params that scope a query to the OPS user's
 * authorized products. Pass `undefined` for "all products" (admin), `[]`
 * for "no products" (defensive — yields `1=0`), or an array of product IDs.
 *
 * Use the returned `clause` inside an existing WHERE chain. The query MUST
 * already join `applications a` and `agent_applications aa` (or aliases that
 * match) so that `COALESCE(a.product_id, aa.product_id)` resolves.
 */
function buildProductScopeClause(
  authorizedProductIds: string[] | undefined,
  startIndex: number
): { clause: string; params: SqlParams } {
  if (authorizedProductIds === undefined) {
    return { clause: '', params: [] };
  }
  if (authorizedProductIds.length === 0) {
    return { clause: ' AND 1=0', params: [] };
  }
  const placeholders = authorizedProductIds
    .map((_, i) => `@${startIndex + i}`)
    .join(',');
  return {
    clause: ` AND COALESCE(a.product_id, aa.product_id) IN (${placeholders})`,
    params: authorizedProductIds.slice(),
  };
}

/**
 * Get verification by ID
 *
 * If `authorizedProductIds` is provided (OPS), the query joins applications
 * and only returns the row when its underlying application is for one of
 * the authorized products. Admins should pass `undefined` to skip filtering.
 */
export async function getById(
  id: number,
  authorizedProductIds?: string[],
  runner?: QueryRunner
): Promise<IncomeVerificationRow[]> {
  const params: SqlParams = [id];
  const scope = buildProductScopeClause(authorizedProductIds, params.length);
  params.push(...scope.params);
  const sql = `
    SELECT iv.*
    FROM income_verifications iv
    LEFT JOIN applications a ON a.id = iv.application_id
    LEFT JOIN agent_applications aa ON aa.id = iv.agent_application_id
    WHERE iv.id = @0${scope.clause}
  `;
  return runQuery<IncomeVerificationRow[]>(sql, params, runner);
}

/**
 * Get verification by application ID (most recent)
 * Supports both regular applications and agent applications
 *
 * If `authorizedProductIds` is provided (OPS), only returns the row when
 * the underlying application's product is in the authorized list.
 */
export async function getByApplicationId(
  applicationId: number,
  authorizedProductIds?: string[],
  runner?: QueryRunner
): Promise<IncomeVerificationRow[]> {
  const params: SqlParams = [applicationId];
  const scope = buildProductScopeClause(authorizedProductIds, params.length);
  params.push(...scope.params);
  const sql = `
    SELECT TOP 1 iv.*
    FROM income_verifications iv
    LEFT JOIN applications a ON a.id = iv.application_id
    LEFT JOIN agent_applications aa ON aa.id = iv.agent_application_id
    WHERE (iv.application_id = @0 OR iv.agent_application_id = @0)${scope.clause}
    ORDER BY iv.created_at DESC
  `;
  return runQuery<IncomeVerificationRow[]>(sql, params, runner);
}

/**
 * Get all verifications for an application
 * Supports both regular applications and agent applications
 */
export async function getAllByApplicationId(
  applicationId: number,
  runner?: QueryRunner
): Promise<IncomeVerificationRow[]> {
  const sql = `
    SELECT * 
    FROM income_verifications 
    WHERE (application_id = @0 OR agent_application_id = @0)
    ORDER BY created_at DESC
  `;
  const params: SqlParams = [applicationId];
  return runQuery<IncomeVerificationRow[]>(sql, params, runner);
}

/**
 * List verifications with filters
 * Supports both regular applications and agent applications
 *
 * If `authorizedProductIds` is provided (OPS), restricts to rows whose
 * underlying application is for one of the authorized products. Admins
 * should pass `undefined` to skip filtering.
 */
export async function list(
  filters: {
    status?: string;
    fromDate?: Date;
    toDate?: Date;
  },
  limit: number = 50,
  offset: number = 0,
  authorizedProductIds?: string[],
  runner?: QueryRunner
): Promise<IncomeVerificationRow[]> {
  let sql = `
    SELECT 
      iv.*,
      COALESCE(a.user_id, aa.client_id) as user_id,
      COALESCE(u.email, u2.email) as user_email
    FROM income_verifications iv
    LEFT JOIN applications a ON a.id = iv.application_id
    LEFT JOIN agent_applications aa ON aa.id = iv.agent_application_id
    LEFT JOIN users u ON u.id = a.user_id
    LEFT JOIN users u2 ON u2.id = aa.client_id
    WHERE 1=1
  `;
  const params: SqlParams = [];
  let paramIndex = 0;
  
  if (filters.status) {
    sql += ` AND iv.status = @${paramIndex}`;
    params.push(filters.status);
    paramIndex++;
  }
  
  if (filters.fromDate) {
    sql += ` AND iv.created_at >= @${paramIndex}`;
    params.push(filters.fromDate);
    paramIndex++;
  }
  
  if (filters.toDate) {
    sql += ` AND iv.created_at <= @${paramIndex}`;
    params.push(filters.toDate);
    paramIndex++;
  }

  const scope = buildProductScopeClause(authorizedProductIds, paramIndex);
  if (scope.clause) {
    sql += scope.clause;
    params.push(...scope.params);
    paramIndex += scope.params.length;
  }

  sql += ` ORDER BY iv.created_at DESC`;
  sql += ` OFFSET @${paramIndex} ROWS FETCH NEXT @${paramIndex + 1} ROWS ONLY`;
  params.push(offset, limit);
  
  return runQuery<IncomeVerificationRow[]>(sql, params, runner);
}

/**
 * Count verifications with filters
 *
 * If `authorizedProductIds` is provided (OPS), restricts to rows whose
 * underlying application is for one of the authorized products.
 */
export async function count(
  filters: {
    status?: string;
    fromDate?: Date;
    toDate?: Date;
  },
  authorizedProductIds?: string[],
  runner?: QueryRunner
): Promise<{ count: number }[]> {
  let sql = `
    SELECT COUNT(*) as count
    FROM income_verifications iv
    LEFT JOIN applications a ON a.id = iv.application_id
    LEFT JOIN agent_applications aa ON aa.id = iv.agent_application_id
    WHERE 1=1
  `;
  const params: SqlParams = [];
  let paramIndex = 0;
  
  if (filters.status) {
    sql += ` AND iv.status = @${paramIndex}`;
    params.push(filters.status);
    paramIndex++;
  }
  
  if (filters.fromDate) {
    sql += ` AND iv.created_at >= @${paramIndex}`;
    params.push(filters.fromDate);
    paramIndex++;
  }
  
  if (filters.toDate) {
    sql += ` AND iv.created_at <= @${paramIndex}`;
    params.push(filters.toDate);
    paramIndex++;
  }

  const scope = buildProductScopeClause(authorizedProductIds, paramIndex);
  if (scope.clause) {
    sql += scope.clause;
    params.push(...scope.params);
  }

  return runQuery<{ count: number }[]>(sql, params, runner);
}

/**
 * Update verification status after review
 */
export async function updateReview(
  id: number,
  reviewedBy: number,
  status: string,
  reviewNotes: string | null,
  runner?: QueryRunner
): Promise<void> {
  const sql = `
    UPDATE income_verifications 
    SET 
      status = @0,
      review_notes = @1,
      reviewed_by = @2,
      reviewed_at = GETUTCDATE(),
      updated_at = GETUTCDATE()
    WHERE id = @3
  `;
  const params: SqlParams = [status, reviewNotes, reviewedBy, id];
  await runQuery<void>(sql, params, runner);
}

/**
 * Create a new verification record
 */
export async function create(
  data: {
    applicationId: number;
    documentOcrId?: number;
    incomeType?: string;
    declaredIncome?: number;
    extractedAverage?: number;
    variancePercent?: number;
    monthlyCredits?: string;
    detectedBank?: string;
    nameMatchStatus?: string;
    declaredName?: string;
    extractedName?: string;
    status: string;
    flags?: string;
  },
  runner?: QueryRunner
): Promise<{ id: number }[]> {
  const sql = `
    INSERT INTO income_verifications (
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
      created_at,
      updated_at
    )
    OUTPUT INSERTED.id
    VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, GETUTCDATE(), GETUTCDATE())
  `;
  const params: SqlParams = [
    data.applicationId,
    data.documentOcrId ?? null,
    data.incomeType ?? null,
    data.declaredIncome ?? null,
    data.extractedAverage ?? null,
    data.variancePercent ?? null,
    data.monthlyCredits ?? null,
    data.detectedBank ?? null,
    data.nameMatchStatus ?? null,
    data.declaredName ?? null,
    data.extractedName ?? null,
    data.status,
    data.flags ?? null,
  ];
  return runQuery<{ id: number }[]>(sql, params, runner);
}

/**
 * Delete verification by ID
 */
export async function deleteById(
  id: number,
  runner?: QueryRunner
): Promise<void> {
  const sql = `DELETE FROM income_verifications WHERE id = @0`;
  const params: SqlParams = [id];
  await runQuery<void>(sql, params, runner);
}

/**
 * Get flagged verifications count
 */
export async function getFlaggedCount(runner?: QueryRunner): Promise<{ count: number }[]> {
  const sql = `SELECT COUNT(*) as count FROM income_verifications WHERE status = 'FLAGGED'`;
  return runQuery<{ count: number }[]>(sql, [], runner);
}

/**
 * Get transaction data for debugging (all banks)
 * Returns raw Textract blocks and parsed transactions
 * Falls back to document_ocr table if new columns are NULL (existing records)
 * @param verificationId - Income verification ID
 * @param runner - Optional query runner for transactions
 * @returns Transaction data with raw Textract blocks and parsed transactions
 */
/**
 * Get application income data for income verification (declared income, type, account, identity)
 */
export async function getApplicationDataForVerification(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`		 SELECT 
		   aa_income.field_value as declared_income,
		   aa_income_type.field_value as income_type,
		   aa_stream_count.field_value as income_stream_count,
		   COALESCE(aa_account.field_value, aa_facility_account.field_value) as account_number,
		   aa_asset_purchase.field_value as is_asset_purchase,
		   aa_asset_vendor.field_value as asset_vendor,
		   p.key_slug as product_key,
		   i.first_name,
		   i.last_name
		 FROM applications a
		 LEFT JOIN products p ON p.id = a.product_id
		 LEFT JOIN application_answers aa_income ON aa_income.application_id = a.id 
		   AND aa_income.field_key = 'income.net_salary'
		 LEFT JOIN application_answers aa_income_type ON aa_income_type.application_id = a.id 
		   AND aa_income_type.field_key = 'income.income_type'
		 LEFT JOIN application_answers aa_stream_count ON aa_stream_count.application_id = a.id 
		   AND aa_stream_count.field_key = 'income.income_stream_count'
		 LEFT JOIN application_answers aa_account ON aa_account.application_id = a.id 
		   AND aa_account.field_key = 'bank.account_number'
		 LEFT JOIN application_answers aa_facility_account ON aa_facility_account.application_id = a.id 
		   AND aa_facility_account.field_key = 'facility_details.existing_account_number'
		 LEFT JOIN application_answers aa_asset_purchase ON aa_asset_purchase.application_id = a.id
		   AND aa_asset_purchase.field_key = 'loan_details.is_asset_purchase'
		 LEFT JOIN application_answers aa_asset_vendor ON aa_asset_vendor.application_id = a.id
		   AND aa_asset_vendor.field_key = 'asset_details.asset_vendor'
		 LEFT JOIN identities i ON i.user_id = a.user_id
		 WHERE a.id = @0`,
		[applicationId]
	);
}

/**
 * Get bank statement OCR data for income verification
 */
export async function getBankStatementOcrData(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT
		   ocr.id as ocr_id,
		   ocr.kv_pairs,
		   ocr.query_results,
		   ocr.features,
		   ad.id as doc_id
		 FROM application_documents ad
		 JOIN document_ocr ocr ON ocr.application_document_id = ad.id
		 WHERE ad.application_id = @0
		   AND ad.doc_key = 'bank_statement'
		   AND ocr.status = 'COMPLETED'
		 ORDER BY ocr.processed_at DESC`,
		[applicationId]
	);
}

/**
 * Check if income verification exists for application + document OCR
 */
export async function checkIncomeVerificationExists(
	applicationId: number,
	documentOcrId: number
): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id FROM income_verifications 
		 WHERE application_id = @0 
		 AND document_ocr_id = @1`,
		[applicationId, documentOcrId]
	);
}

/**
 * Update existing income verification record
 */
export async function updateIncomeVerification(
	id: number,
	data: {
		incomeType: string;
		declaredIncome: number;
		extractedAverage: number;
		variancePercent: number;
		monthlyCredits: string;
		detectedBank: string | null;
		nameMatchStatus: string;
		declaredName: string;
		extractedName: string;
		status: string;
		flags: string;
		rawTableData: string | null;
		allTransactions: string;
		unpaidDebitOrderCount?: number;
		unpaidDebitOrders?: string;
		calculationMetadata?: string | null;
		outcome?: string | null;
	}
): Promise<void> {
	await runQuery<any>(
		`UPDATE income_verifications SET
		   income_type               = @0,
		   declared_income           = @1,
		   extracted_average         = @2,
		   variance_percent          = @3,
		   monthly_credits           = @4,
		   detected_bank             = @5,
		   name_match_status         = @6,
		   declared_name             = @7,
		   extracted_name            = @8,
		   status                    = @9,
		   flags                     = @10,
		   raw_table_data            = @11,
		   all_transactions          = @12,
		   unpaid_debit_order_count  = @13,
		   unpaid_debit_orders       = @14,
		   calculation_metadata      = @15,
		   outcome                   = @16,
		   updated_at                = GETUTCDATE()
		 WHERE id = @17`,
		[
			data.incomeType, data.declaredIncome, data.extractedAverage,
			data.variancePercent, data.monthlyCredits, data.detectedBank,
			data.nameMatchStatus, data.declaredName, data.extractedName,
			data.status, data.flags, data.rawTableData, data.allTransactions,
			data.unpaidDebitOrderCount ?? 0, data.unpaidDebitOrders ?? '[]',
			data.calculationMetadata ?? null, data.outcome ?? null, id,
		]
	);
}

/**
 * Insert new income verification record
 */
export async function insertIncomeVerification(
	applicationId: number,
	documentOcrId: number | null,
	data: {
		incomeType: string;
		declaredIncome: number;
		extractedAverage: number;
		variancePercent: number;
		monthlyCredits: string;
		detectedBank: string | null;
		nameMatchStatus: string;
		declaredName: string;
		extractedName: string;
		status: string;
		flags: string;
		rawTableData: string | null;
		allTransactions: string;
		unpaidDebitOrderCount?: number;
		unpaidDebitOrders?: string;
		calculationMetadata?: string | null;
		outcome?: string | null;
	}
): Promise<any[]> {
	return runQuery<any[]>(
		`INSERT INTO income_verifications (
		   application_id, document_ocr_id, income_type, declared_income, extracted_average,
		   variance_percent, monthly_credits, detected_bank, name_match_status, declared_name,
		   extracted_name, status, flags, raw_table_data, all_transactions,
		   unpaid_debit_order_count, unpaid_debit_orders, calculation_metadata, outcome,
		   created_at, updated_at
		 ) OUTPUT INSERTED.id
		 VALUES (@0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15, @16, @17, @18, GETUTCDATE(), GETUTCDATE())`,
		[
			applicationId, documentOcrId, data.incomeType, data.declaredIncome, data.extractedAverage,
			data.variancePercent, data.monthlyCredits, data.detectedBank, data.nameMatchStatus,
			data.declaredName, data.extractedName, data.status, data.flags, data.rawTableData, data.allTransactions,
			data.unpaidDebitOrderCount ?? 0, data.unpaidDebitOrders ?? '[]', data.calculationMetadata ?? null,
			data.outcome ?? null,
		]
	);
}

/**
 * Get verification result for an application
 */
export async function getVerificationResultByApplicationId(applicationId: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT * FROM income_verifications 
		 WHERE application_id = @0 
		 ORDER BY created_at DESC`,
		[applicationId]
	);
}

export async function getTransactionData(
  verificationId: number,
  authorizedProductIds?: string[],
  runner?: QueryRunner
): Promise<{
  rawTableData: any[] | null;
  allTransactions: any[];
  monthlyCredits: any[];
  detectedBank: string;
  extractedAverage: number;
  declaredIncome: number;
  unpaidDebitOrderCount: number;
  unpaidDebitOrders: Array<{ date: string; description: string; month: string }>;
  calculationMetadata: any | null;
}[]> {
  const params: SqlParams = [verificationId];
  const scope = buildProductScopeClause(authorizedProductIds, params.length);
  params.push(...scope.params);

  const sql = `
    SELECT 
      iv.raw_table_data,
      iv.all_transactions,
      iv.monthly_credits,
      iv.extracted_average,
      iv.declared_income,
      iv.detected_bank,
      iv.document_ocr_id,
      iv.unpaid_debit_order_count,
      iv.unpaid_debit_orders,
      iv.calculation_metadata,
      ocr.features
    FROM income_verifications iv
    LEFT JOIN applications a ON a.id = iv.application_id
    LEFT JOIN agent_applications aa ON aa.id = iv.agent_application_id
    LEFT JOIN document_ocr ocr ON ocr.id = iv.document_ocr_id
    WHERE iv.id = @0${scope.clause}
  `;
  
  const rows = await runQuery<any[]>(sql, params, runner);
  
  if (!rows || rows.length === 0) {
    return [];
  }
  
  const row = rows[0];
  
  // Try to get raw table data from new column first, fall back to document_ocr.features
  let rawTableData: any[] | null = null;
  if (row.raw_table_data) {
    rawTableData = JSON.parse(row.raw_table_data);
  } else if (row.features) {
    // Fallback: raw Textract blocks are stored in document_ocr.features as { blocks: [...] }
    try {
      const feat = typeof row.features === 'string'
        ? JSON.parse(row.features)
        : row.features;

      if (feat && Array.isArray(feat.blocks)) {
        rawTableData = feat.blocks;
      }
    } catch (err) {
      console.error('[QUERY] Failed to parse features for fallback raw table data:', err);
    }
  }
  
  // Parse JSON fields
  return [{
    rawTableData,
    allTransactions: row.all_transactions ? JSON.parse(row.all_transactions) : [],
    monthlyCredits: row.monthly_credits ? JSON.parse(row.monthly_credits) : [],
    detectedBank: row.detected_bank || 'unknown',
    extractedAverage: row.extracted_average || 0,
    declaredIncome: row.declared_income || 0,
    unpaidDebitOrderCount: row.unpaid_debit_order_count ?? 0,
    unpaidDebitOrders: row.unpaid_debit_orders ? JSON.parse(row.unpaid_debit_orders) : [],
    calculationMetadata: row.calculation_metadata ? JSON.parse(row.calculation_metadata) : null,
  }];
}

