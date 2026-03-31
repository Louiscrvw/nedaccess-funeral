/**
 * Employment Details Queries
 * 
 * Database queries for user employment information.
 */

import { runQuery, SqlParams } from './base';
import type { QueryRunner } from 'typeorm';

export interface EmploymentDetailsRow {
  id: number;
  user_id: number;
  employment_status: string | null;
  income_sources: string | null;
  occupation: string | null;
  designation: string | null;
  employer_name: string | null;
  income_frequency: string | null;
  total_monthly_income: string | null; // DECIMAL as string
  married_in_community_of_property: boolean;
  srcfunds_salary: boolean;
  srcfunds_business: boolean;
  srcfunds_investment: boolean;
  srcfunds_pension: boolean;
  srcfunds_other: boolean;
  srcfunds_other_description: string | null;
  created_at: Date;
  updated_at: Date;
}

/**
 * Get employment details for a user (most recent)
 */
export async function getEmploymentDetailsByUserId(
  userId: number,
  runner?: QueryRunner
): Promise<EmploymentDetailsRow | null> {
  const sql = `
    SELECT TOP 1 * FROM employment_details
    WHERE user_id = @0
    ORDER BY created_at DESC
  `;
  const params: SqlParams = [userId];
  const rows = await runQuery<EmploymentDetailsRow[]>(sql, params, runner);
  return rows[0] || null;
}

