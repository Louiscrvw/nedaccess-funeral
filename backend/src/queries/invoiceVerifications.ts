/**
 * Invoice Verifications Queries
 *
 * Database queries for invoice (vehicle quote) verification records.
 */

import { runQuery, SqlParams } from './base';
import type { QueryRunner } from 'typeorm';

export interface InvoiceVerificationRow {
  id: number;
  application_id: number;
  document_ocr_id: number | null;
  declared_make: string | null;
  declared_model: string | null;
  declared_year: number | null;
  declared_price: string | null;
  declared_supplier: string | null;
  extracted_make: string | null;
  extracted_model: string | null;
  extracted_year: number | null;
  extracted_price: string | null;
  extracted_supplier: string | null;
  extracted_invoice_number: string | null;
  extracted_invoice_date: string | null;
  extracted_vin: string | null;
  price_variance_percent: string | null;
  make_match_status: string | null;
  model_match_status: string | null;
  year_match_status: string | null;
  supplier_match_status: string | null;
  flags: string | null;
  status: string;
  raw_ocr_results: string | null;
  review_notes: string | null;
  reviewed_by: number | null;
  reviewed_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Get the most recent invoice verification for an application
 */
export async function getByApplicationId(
  applicationId: number,
  runner?: QueryRunner
): Promise<InvoiceVerificationRow[]> {
  const sql = `
    SELECT TOP 1 *
    FROM invoice_verifications
    WHERE application_id = @0
    ORDER BY created_at DESC
  `;
  const params: SqlParams = [applicationId];
  return runQuery<InvoiceVerificationRow[]>(sql, params, runner);
}

/**
 * Get all invoice verifications for an application
 */
export async function getAllByApplicationId(
  applicationId: number,
  runner?: QueryRunner
): Promise<InvoiceVerificationRow[]> {
  const sql = `
    SELECT *
    FROM invoice_verifications
    WHERE application_id = @0
    ORDER BY created_at DESC
  `;
  const params: SqlParams = [applicationId];
  return runQuery<InvoiceVerificationRow[]>(sql, params, runner);
}

/**
 * Get invoice verification by ID
 */
export async function getById(
  id: number,
  runner?: QueryRunner
): Promise<InvoiceVerificationRow[]> {
  const sql = `SELECT * FROM invoice_verifications WHERE id = @0`;
  const params: SqlParams = [id];
  return runQuery<InvoiceVerificationRow[]>(sql, params, runner);
}

/**
 * Create a new invoice verification record
 */
export async function create(
  data: {
    applicationId: number;
    documentOcrId?: number | null;
    declaredMake?: string | null;
    declaredModel?: string | null;
    declaredYear?: number | null;
    declaredPrice?: number | null;
    declaredSupplier?: string | null;
    extractedMake?: string | null;
    extractedModel?: string | null;
    extractedYear?: number | null;
    extractedPrice?: number | null;
    extractedSupplier?: string | null;
    extractedInvoiceNumber?: string | null;
    extractedInvoiceDate?: string | null;
    extractedVin?: string | null;
    priceVariancePercent?: number | null;
    makeMatchStatus?: string | null;
    modelMatchStatus?: string | null;
    yearMatchStatus?: string | null;
    supplierMatchStatus?: string | null;
    flags?: string | null;
    status: string;
    rawOcrResults?: string | null;
  },
  runner?: QueryRunner
): Promise<{ id: number }[]> {
  const sql = `
    INSERT INTO invoice_verifications (
      application_id,
      document_ocr_id,
      declared_make,
      declared_model,
      declared_year,
      declared_price,
      declared_supplier,
      extracted_make,
      extracted_model,
      extracted_year,
      extracted_price,
      extracted_supplier,
      extracted_invoice_number,
      extracted_invoice_date,
      extracted_vin,
      price_variance_percent,
      make_match_status,
      model_match_status,
      year_match_status,
      supplier_match_status,
      flags,
      status,
      raw_ocr_results,
      created_at,
      updated_at
    )
    OUTPUT INSERTED.id
    VALUES (
      @0, @1, @2, @3, @4, @5, @6, @7, @8, @9,
      @10, @11, @12, @13, @14, @15, @16, @17, @18, @19,
      @20, @21, @22, GETUTCDATE(), GETUTCDATE()
    )
  `;
  const params: SqlParams = [
    data.applicationId,
    data.documentOcrId ?? null,
    data.declaredMake ?? null,
    data.declaredModel ?? null,
    data.declaredYear ?? null,
    data.declaredPrice ?? null,
    data.declaredSupplier ?? null,
    data.extractedMake ?? null,
    data.extractedModel ?? null,
    data.extractedYear ?? null,
    data.extractedPrice ?? null,
    data.extractedSupplier ?? null,
    data.extractedInvoiceNumber ?? null,
    data.extractedInvoiceDate ?? null,
    data.extractedVin ?? null,
    data.priceVariancePercent ?? null,
    data.makeMatchStatus ?? null,
    data.modelMatchStatus ?? null,
    data.yearMatchStatus ?? null,
    data.supplierMatchStatus ?? null,
    data.flags ?? null,
    data.status,
    data.rawOcrResults ?? null,
  ];
  return runQuery<{ id: number }[]>(sql, params, runner);
}

/**
 * Update verification status after manual review
 */
export async function updateReview(
  id: number,
  reviewedBy: number,
  status: string,
  reviewNotes: string | null,
  runner?: QueryRunner
): Promise<void> {
  const sql = `
    UPDATE invoice_verifications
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
 * Update extracted values and match results after a manual correction.
 * Called by the correction API to re-run comparison without creating a new record.
 */
export async function updateMatchResults(
  id: number,
  data: {
    extractedMake?: string | null;
    extractedModel?: string | null;
    extractedYear?: number | null;
    extractedPrice?: number | null;
    extractedSupplier?: string | null;
    priceVariancePercent?: number | null;
    makeMatchStatus: string;
    modelMatchStatus: string;
    yearMatchStatus: string;
    supplierMatchStatus: string;
    flags: string | null;
    status: string;
    reviewedBy: number;
    reviewNotes?: string | null;
  },
  runner?: QueryRunner
): Promise<void> {
  const sql = `
    UPDATE invoice_verifications
    SET
      extracted_make          = @0,
      extracted_model         = @1,
      extracted_year          = @2,
      extracted_price         = @3,
      extracted_supplier      = @4,
      price_variance_percent  = @5,
      make_match_status       = @6,
      model_match_status      = @7,
      year_match_status       = @8,
      supplier_match_status   = @9,
      flags                   = @10,
      status                  = @11,
      review_notes            = @12,
      reviewed_by             = @13,
      reviewed_at             = GETUTCDATE(),
      updated_at              = GETUTCDATE()
    WHERE id = @14
  `;
  const params: SqlParams = [
    data.extractedMake ?? null,
    data.extractedModel ?? null,
    data.extractedYear ?? null,
    data.extractedPrice ?? null,
    data.extractedSupplier ?? null,
    data.priceVariancePercent ?? null,
    data.makeMatchStatus,
    data.modelMatchStatus,
    data.yearMatchStatus,
    data.supplierMatchStatus,
    data.flags,
    data.status,
    data.reviewNotes ?? null,
    data.reviewedBy,
    id,
  ];
  await runQuery<void>(sql, params, runner);
}

/**
 * Get count of flagged invoice verifications
 */
export async function getFlaggedCount(runner?: QueryRunner): Promise<{ count: number }[]> {
  const sql = `SELECT COUNT(*) as count FROM invoice_verifications WHERE status = 'FLAGGED'`;
  return runQuery<{ count: number }[]>(sql, [], runner);
}

/**
 * Delete all invoice verifications for an application (used when clearing OCR results)
 */
export async function deleteInvoiceVerificationsByApplicationId(applicationId: number | string): Promise<void> {
  await runQuery<any>('DELETE FROM invoice_verifications WHERE application_id = @0', [applicationId]);
}
