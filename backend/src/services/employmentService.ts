import { QueryRunner } from 'typeorm';
import { employmentDetails as QEmploymentDetails } from '../queries';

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
  incomeSources?: string[];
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

// ---------------------------------------------------------------------------
// Upsert
// ---------------------------------------------------------------------------

/**
 * Create or update employment details for a user.
 */
export async function upsertEmployment(
  userId: string,
  employmentData: EmploymentData,
  queryRunner?: QueryRunner
): Promise<void> {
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

  const data = {
    employmentStatus,
    incomeSources,
    occupation: employmentData.occupation || null,
    designation: employmentData.designation || null,
    employerName: employmentData.employerName || null,
    incomeFrequency: employmentData.incomeFrequency || null,
    totalMonthlyIncome: employmentData.totalMonthlyIncome ?? null,
    marriedInCommunityOfProperty: employmentData.marriedInCommunityOfProperty ? 1 : 0,
    srcfundsSalary,
    srcfundsBusiness,
    srcfundsInvestment,
    srcfundsPension,
    srcfundsOther,
    srcfundsOtherDescription: employmentData.srcfundsOtherDescription || null,
  };

  const existing = await QEmploymentDetails.checkEmploymentDetailsExists(userId, queryRunner);

  if (existing && existing.length > 0) {
    await QEmploymentDetails.updateEmploymentDetails(userId, data, queryRunner);
  } else {
    await QEmploymentDetails.insertEmploymentDetails(userId, data, queryRunner);
  }
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

/**
 * Get employment details by user ID
 */
export async function getEmploymentByUserId(userId: string): Promise<any | null> {
  return QEmploymentDetails.getEmploymentDetailsByUserId(Number(userId));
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
  await QEmploymentDetails.updateSourceOfFunds(userId, sources, queryRunner);
}
