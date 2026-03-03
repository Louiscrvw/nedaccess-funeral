import { AppDataSource } from '../config/typeorm.ops';
import { QueryRunner } from 'typeorm';

export interface EmploymentData {
  employmentStatus?: string;
  occupation?: string;
  designation?: string;
  employerName?: string;
  incomeFrequency?: string;
  totalMonthlyIncome?: number;
  marriedInCommunityOfProperty?: boolean;
  srcfundsSalary?: boolean;
  srcfundsBusiness?: boolean;
  srcfundsInvestment?: boolean;
  srcfundsPension?: boolean;
  srcfundsOther?: boolean;
  srcfundsOtherDescription?: string;
}

/**
 * Create or update employment details for a user
 */
export async function upsertEmployment(
  userId: string,
  employmentData: EmploymentData,
  queryRunner?: QueryRunner
): Promise<void> {
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const now = new Date();

    // Check if employment details exist
    const existing = await qr.query(
      'SELECT TOP 1 id FROM employment_details WHERE user_id=@0',
      [userId]
    );

    if (existing && existing.length > 0) {
      // Update existing employment details
      await qr.query(
        `UPDATE employment_details 
         SET employment_status = @1,
             occupation = @2,
             designation = @3,
             employer_name = @4,
             income_frequency = @5,
             total_monthly_income = @6,
             married_in_community_of_property = @7,
             srcfunds_salary = @8,
             srcfunds_business = @9,
             srcfunds_investment = @10,
             srcfunds_pension = @11,
             srcfunds_other = @12,
             srcfunds_other_description = @13,
             updated_at = @14
         WHERE user_id = @0`,
        [
          userId,
          employmentData.employmentStatus || null,
          employmentData.occupation || null,
          employmentData.designation || null,
          employmentData.employerName || null,
          employmentData.incomeFrequency || null,
          employmentData.totalMonthlyIncome || null,
          employmentData.marriedInCommunityOfProperty ? 1 : 0,
          employmentData.srcfundsSalary ? 1 : 0,
          employmentData.srcfundsBusiness ? 1 : 0,
          employmentData.srcfundsInvestment ? 1 : 0,
          employmentData.srcfundsPension ? 1 : 0,
          employmentData.srcfundsOther ? 1 : 0,
          employmentData.srcfundsOtherDescription || null,
          now
        ]
      );
    } else {
      // Insert new employment details
      await qr.query(
        `INSERT INTO employment_details (
          user_id, employment_status, occupation, designation, employer_name, income_frequency,
          total_monthly_income, married_in_community_of_property,
          srcfunds_salary, srcfunds_business, srcfunds_investment, srcfunds_pension,
          srcfunds_other, srcfunds_other_description, created_at, updated_at
        ) VALUES (
          @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15
        )`,
        [
          userId,
          employmentData.employmentStatus || null,
          employmentData.occupation || null,
          employmentData.designation || null,
          employmentData.employerName || null,
          employmentData.incomeFrequency || null,
          employmentData.totalMonthlyIncome || null,
          employmentData.marriedInCommunityOfProperty ? 1 : 0,
          employmentData.srcfundsSalary ? 1 : 0,
          employmentData.srcfundsBusiness ? 1 : 0,
          employmentData.srcfundsInvestment ? 1 : 0,
          employmentData.srcfundsPension ? 1 : 0,
          employmentData.srcfundsOther ? 1 : 0,
          employmentData.srcfundsOtherDescription || null,
          now,
          now
        ]
      );
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Get employment details by user ID
 */
export async function getEmploymentByUserId(userId: string): Promise<any | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    'SELECT TOP 1 * FROM employment_details WHERE user_id=@0',
    [userId]
  );

  return result && result.length > 0 ? result[0] : null;
}

/**
 * Update source of funds flags only
 */
export async function updateSourceOfFunds(
  userId: string,
  sources: {
    srcfundsSalary?: boolean;
    srcfundsBusiness?: boolean;
    srcfundsInvestment?: boolean;
    srcfundsPension?: boolean;
    srcfundsOther?: boolean;
    srcfundsOtherDescription?: string;
  },
  queryRunner?: QueryRunner
): Promise<void> {
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const updates: string[] = [];
    const params: any[] = [userId];
    let paramIdx = 1;

    if (sources.srcfundsSalary !== undefined) {
      updates.push(`srcfunds_salary = @${paramIdx++}`);
      params.push(sources.srcfundsSalary ? 1 : 0);
    }
    if (sources.srcfundsBusiness !== undefined) {
      updates.push(`srcfunds_business = @${paramIdx++}`);
      params.push(sources.srcfundsBusiness ? 1 : 0);
    }
    if (sources.srcfundsInvestment !== undefined) {
      updates.push(`srcfunds_investment = @${paramIdx++}`);
      params.push(sources.srcfundsInvestment ? 1 : 0);
    }
    if (sources.srcfundsPension !== undefined) {
      updates.push(`srcfunds_pension = @${paramIdx++}`);
      params.push(sources.srcfundsPension ? 1 : 0);
    }
    if (sources.srcfundsOther !== undefined) {
      updates.push(`srcfunds_other = @${paramIdx++}`);
      params.push(sources.srcfundsOther ? 1 : 0);
    }
    if (sources.srcfundsOtherDescription !== undefined) {
      updates.push(`srcfunds_other_description = @${paramIdx++}`);
      params.push(sources.srcfundsOtherDescription || null);
    }

    if (updates.length > 0) {
      updates.push(`updated_at = @${paramIdx}`);
      params.push(new Date());

      await qr.query(
        `UPDATE employment_details SET ${updates.join(', ')} WHERE user_id = @0`,
        params
      );
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

