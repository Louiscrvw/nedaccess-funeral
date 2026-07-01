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
 * Partial update of employment_details fields using dynamic SET clause
 */
export async function updateEmploymentDetailsPartialFields(
	userId: string | number,
	setClause: string,
	params: any[],
	runner?: QueryRunner
): Promise<void> {
	await runQuery<any>(`UPDATE employment_details SET ${setClause} WHERE user_id = @0`, params, runner);
}

/**
 * Check if employment details exist for a user
 */
export async function checkEmploymentDetailsExists(userId: string | number, runner?: QueryRunner): Promise<any[]> {
	return runQuery<any[]>('SELECT TOP 1 id FROM employment_details WHERE user_id=@0', [userId], runner);
}

export interface UpsertEmploymentData {
	employmentStatus: string | null;
	incomeSources: string | null;
	occupation: string | null;
	designation: string | null;
	employerName: string | null;
	incomeFrequency: string | null;
	totalMonthlyIncome: number | null;
	marriedInCommunityOfProperty: number;
	srcfundsSalary: number;
	srcfundsBusiness: number;
	srcfundsInvestment: number;
	srcfundsPension: number;
	srcfundsOther: number;
	srcfundsOtherDescription: string | null;
}

/**
 * Update employment details for a user
 */
export async function updateEmploymentDetails(userId: string | number, data: UpsertEmploymentData, runner?: QueryRunner): Promise<void> {
	const now = new Date();
	await runQuery<any>(
		`UPDATE employment_details
		 SET employment_status = @1,
		     income_sources = @2,
		     occupation = @3,
		     designation = @4,
		     employer_name = @5,
		     income_frequency = @6,
		     total_monthly_income = @7,
		     married_in_community_of_property = @8,
		     srcfunds_salary = @9,
		     srcfunds_business = @10,
		     srcfunds_investment = @11,
		     srcfunds_pension = @12,
		     srcfunds_other = @13,
		     srcfunds_other_description = @14,
		     updated_at = @15
		 WHERE user_id = @0`,
		[
			userId, data.employmentStatus, data.incomeSources,
			data.occupation, data.designation, data.employerName,
			data.incomeFrequency, data.totalMonthlyIncome,
			data.marriedInCommunityOfProperty,
			data.srcfundsSalary, data.srcfundsBusiness, data.srcfundsInvestment,
			data.srcfundsPension, data.srcfundsOther, data.srcfundsOtherDescription,
			now,
		],
		runner
	);
}

/**
 * Insert employment details for a user
 */
export async function insertEmploymentDetails(userId: string | number, data: UpsertEmploymentData, runner?: QueryRunner): Promise<void> {
	const now = new Date();
	await runQuery<any>(
		`INSERT INTO employment_details (
		   user_id, employment_status, income_sources, occupation, designation, employer_name,
		   income_frequency, total_monthly_income, married_in_community_of_property,
		   srcfunds_salary, srcfunds_business, srcfunds_investment, srcfunds_pension,
		   srcfunds_other, srcfunds_other_description, created_at, updated_at
		 ) VALUES (
		   @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15, @16
		 )`,
		[
			userId, data.employmentStatus, data.incomeSources,
			data.occupation, data.designation, data.employerName,
			data.incomeFrequency, data.totalMonthlyIncome,
			data.marriedInCommunityOfProperty,
			data.srcfundsSalary, data.srcfundsBusiness, data.srcfundsInvestment,
			data.srcfundsPension, data.srcfundsOther, data.srcfundsOtherDescription,
			now, now,
		],
		runner
	);
}

/**
 * Update source of funds fields (dynamic partial update)
 */
export async function updateSourceOfFunds(
	userId: string | number,
	sources: {
		srcfundsSalary?: boolean;
		srcfundsBusiness?: boolean;
		srcfundsInvestment?: boolean;
		srcfundsPension?: boolean;
		srcfundsOther?: boolean;
		srcfundsOtherDescription?: string;
	},
	runner?: QueryRunner
): Promise<void> {
	const updates: string[] = [];
	const params: any[] = [userId];
	let paramIdx = 1;

	if (sources.srcfundsSalary !== undefined) { updates.push(`srcfunds_salary = @${paramIdx++}`); params.push(sources.srcfundsSalary ? 1 : 0); }
	if (sources.srcfundsBusiness !== undefined) { updates.push(`srcfunds_business = @${paramIdx++}`); params.push(sources.srcfundsBusiness ? 1 : 0); }
	if (sources.srcfundsInvestment !== undefined) { updates.push(`srcfunds_investment = @${paramIdx++}`); params.push(sources.srcfundsInvestment ? 1 : 0); }
	if (sources.srcfundsPension !== undefined) { updates.push(`srcfunds_pension = @${paramIdx++}`); params.push(sources.srcfundsPension ? 1 : 0); }
	if (sources.srcfundsOther !== undefined) { updates.push(`srcfunds_other = @${paramIdx++}`); params.push(sources.srcfundsOther ? 1 : 0); }
	if (sources.srcfundsOtherDescription !== undefined) { updates.push(`srcfunds_other_description = @${paramIdx++}`); params.push(sources.srcfundsOtherDescription || null); }

	if (updates.length > 0) {
		updates.push(`updated_at = @${paramIdx}`);
		params.push(new Date());
		await runQuery<any>(`UPDATE employment_details SET ${updates.join(', ')} WHERE user_id = @0`, params, runner);
	}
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

