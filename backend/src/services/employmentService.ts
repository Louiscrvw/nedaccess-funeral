import { AppDataSource } from '../config/typeorm.ops';
import { QueryRunner } from 'typeorm';

// ---------------------------------------------------------------------------
// Income source constants – single source of truth for keys ↔ labels
// ---------------------------------------------------------------------------

export const INCOME_SOURCE_LABELS: Record<string, string> = {
  COMMISSION_EARNER:  'Commission Earner',
  COURT_ORDER:        'Court Order',
  DIRECTOR_LISTED:    'Director Of A Listed Company',
  DIRECTOR_OWN:       'Director Of Own Small Business Or Unlisted Company',
  MAINTENANCE:        'Maintenance',
  MEMBER_CC:          'Member Of Close Corporation',
  OTHER:              'Other',
  PENSIONER:          'Pensioner',
  PERMANENT_EMPLOYEE: 'Permanent Employee',
  SELF_EMPLOYED:      'Self Employed',
};

export const INCOME_SOURCE_OPTIONS = Object.entries(INCOME_SOURCE_LABELS).map(
  ([value, label]) => ({ value, label })
);

/**
 * Parse a comma-separated income_sources DB string into a structured array
 * suitable for third-party API responses.
 */
export function parseIncomeSources(raw: string | null | undefined): Array<{ value: string; label: string }> {
  if (!raw) return [];
  return raw
    .split(',')
    .map(v => v.trim())
    .filter(Boolean)
    .map(v => ({ value: v, label: INCOME_SOURCE_LABELS[v] ?? v }));
}

// ---------------------------------------------------------------------------
// Derivation helpers – convert income_sources → legacy employment_status/srcfunds
// ---------------------------------------------------------------------------

/**
 * Derive a legacy employment_status value from income_sources keys.
 * Priority: SELF_EMPLOYED > EMPLOYED > RETIRED > UNEMPLOYED
 */
export function deriveEmploymentStatus(sources: string[]): string {
  const selfEmployedTypes = ['SELF_EMPLOYED', 'DIRECTOR_OWN', 'MEMBER_CC'];
  const employedTypes     = ['PERMANENT_EMPLOYEE', 'COMMISSION_EARNER', 'DIRECTOR_LISTED'];

  if (sources.some(s => selfEmployedTypes.includes(s))) return 'SELF_EMPLOYED';
  if (sources.some(s => employedTypes.includes(s)))     return 'EMPLOYED';
  if (sources.includes('PENSIONER'))                    return 'RETIRED';
  return 'UNEMPLOYED';
}

/**
 * Derive legacy srcfunds_* boolean flags from income_sources keys.
 */
export function deriveSrcFunds(sources: string[]) {
  return {
    srcfunds_salary:    sources.some(s => ['PERMANENT_EMPLOYEE', 'COMMISSION_EARNER'].includes(s)),
    srcfunds_business:  sources.some(s => ['SELF_EMPLOYED', 'DIRECTOR_OWN', 'MEMBER_CC', 'DIRECTOR_LISTED'].includes(s)),
    srcfunds_investment: false,
    srcfunds_pension:   sources.includes('PENSIONER'),
    srcfunds_other:     sources.some(s => ['COURT_ORDER', 'MAINTENANCE', 'OTHER'].includes(s)),
  };
}

// ---------------------------------------------------------------------------
// EmploymentData interface
// ---------------------------------------------------------------------------

export interface EmploymentData {
  incomeSources?: string[];        // new field: array of income source keys
  employmentStatus?: string;       // kept for backward compat / manual override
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

// ---------------------------------------------------------------------------
// Upsert
// ---------------------------------------------------------------------------

/**
 * Create or update employment details for a user.
 * When incomeSources is provided, employment_status and srcfunds_* are
 * auto-derived from it. Explicit srcfunds_* overrides are accepted only
 * when incomeSources is NOT supplied.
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

    // Resolve income_sources string and derived fields
    let incomeSources: string | null = null;
    let employmentStatus = employmentData.employmentStatus || null;
    let srcfundsSalary    = employmentData.srcfundsSalary    ? 1 : 0;
    let srcfundsBusiness  = employmentData.srcfundsBusiness  ? 1 : 0;
    let srcfundsInvestment = employmentData.srcfundsInvestment ? 1 : 0;
    let srcfundsPension   = employmentData.srcfundsPension   ? 1 : 0;
    let srcfundsOther     = employmentData.srcfundsOther     ? 1 : 0;

    if (employmentData.incomeSources && employmentData.incomeSources.length > 0) {
      incomeSources   = employmentData.incomeSources.join(',');
      employmentStatus = deriveEmploymentStatus(employmentData.incomeSources);
      const derived   = deriveSrcFunds(employmentData.incomeSources);
      srcfundsSalary    = derived.srcfunds_salary    ? 1 : 0;
      srcfundsBusiness  = derived.srcfunds_business  ? 1 : 0;
      srcfundsInvestment = derived.srcfunds_investment ? 1 : 0;
      srcfundsPension   = derived.srcfunds_pension   ? 1 : 0;
      srcfundsOther     = derived.srcfunds_other     ? 1 : 0;
    }

    const now = new Date();

    const existing = await qr.query(
      'SELECT TOP 1 id FROM employment_details WHERE user_id=@0',
      [userId]
    );

    if (existing && existing.length > 0) {
      await qr.query(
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
          userId,
          employmentStatus,
          incomeSources,
          employmentData.occupation || null,
          employmentData.designation || null,
          employmentData.employerName || null,
          employmentData.incomeFrequency || null,
          employmentData.totalMonthlyIncome ?? null,
          employmentData.marriedInCommunityOfProperty ? 1 : 0,
          srcfundsSalary,
          srcfundsBusiness,
          srcfundsInvestment,
          srcfundsPension,
          srcfundsOther,
          employmentData.srcfundsOtherDescription || null,
          now,
        ]
      );
    } else {
      await qr.query(
        `INSERT INTO employment_details (
          user_id, employment_status, income_sources, occupation, designation, employer_name,
          income_frequency, total_monthly_income, married_in_community_of_property,
          srcfunds_salary, srcfunds_business, srcfunds_investment, srcfunds_pension,
          srcfunds_other, srcfunds_other_description, created_at, updated_at
        ) VALUES (
          @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, @10, @11, @12, @13, @14, @15, @16
        )`,
        [
          userId,
          employmentStatus,
          incomeSources,
          employmentData.occupation || null,
          employmentData.designation || null,
          employmentData.employerName || null,
          employmentData.incomeFrequency || null,
          employmentData.totalMonthlyIncome ?? null,
          employmentData.marriedInCommunityOfProperty ? 1 : 0,
          srcfundsSalary,
          srcfundsBusiness,
          srcfundsInvestment,
          srcfundsPension,
          srcfundsOther,
          employmentData.srcfundsOtherDescription || null,
          now,
          now,
        ]
      );
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Legacy: update srcfunds flags only (kept for backward compat)
// ---------------------------------------------------------------------------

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
