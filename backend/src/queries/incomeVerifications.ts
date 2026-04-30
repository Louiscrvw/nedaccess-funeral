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
  review_notes: string | null;
  reviewed_by: number | null;
  reviewed_at: Date | null;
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
      ocr.kv_pairs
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
  
  // Try to get raw table data from new column first, fall back to document_ocr
  let rawTableData: any[] | null = null;
  if (row.raw_table_data) {
    rawTableData = JSON.parse(row.raw_table_data);
  } else if (row.kv_pairs) {
    // Fallback: extract from document_ocr.kv_pairs (for existing records)
    try {
      const kvPairs = typeof row.kv_pairs === 'string' 
        ? JSON.parse(row.kv_pairs) 
        : row.kv_pairs;
      
      if (kvPairs.raw && kvPairs.raw.blocks) {
        rawTableData = kvPairs.raw.blocks;
      } else if (Array.isArray(kvPairs)) {
        rawTableData = kvPairs;
      }
    } catch (err) {
      console.error('[QUERY] Failed to parse kv_pairs for fallback raw table data:', err);
    }
  }
  
  // Parse JSON fields
  return [{
    rawTableData,
    allTransactions: row.all_transactions ? JSON.parse(row.all_transactions) : [],
    monthlyCredits: row.monthly_credits ? JSON.parse(row.monthly_credits) : [],
    detectedBank: row.detected_bank || 'unknown',
    extractedAverage: row.extracted_average || 0,
    declaredIncome: row.declared_income || 0
  }];
}

