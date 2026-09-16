import { runQuery } from './base';

export const LIFE_COVER_RESTRICTED_REASON =
  'This client is not eligible for MyCover Life based on their waiting-period / health answers.';

export const LIFE_HEALTH_SCREENING_REQUIRED_MESSAGE =
  'Complete the MyCover Life health questions in client onboarding before starting this product.';

export type YesNo = 'yes' | 'no';

export interface LifeHealthScreeningAnswers {
  cancelledPreviousFuneralPolicy: YesNo;
  bpCholesterolDiabetes: YesNo;
  tbOrHiv: YesNo;
  declinedLifeMedical: YesNo;
  lungsLiverKidneysEpilepsy: YesNo;
  heartStrokeCancerParalysis: YesNo;
}

export interface ClientLifeHealthScreeningRow {
  user_id: string | number;
  id_number?: string | null;
  cancelled_previous_funeral_policy: string;
  bp_cholesterol_diabetes: string;
  tb_or_hiv: string;
  declined_life_medical: string;
  lungs_liver_kidneys_epilepsy: string;
  heart_stroke_cancer_paralysis: string;
  life_cover_restricted: boolean | number;
  restriction_reason: string | null;
  answered_at: Date | string;
  answered_by_agent_id: string | number | null;
  updated_at: Date | string;
}

export interface LifeCoverEligibility {
  /** Screening row exists */
  complete: boolean;
  lifeCoverRestricted: boolean;
  reason: string | null;
  answers: LifeHealthScreeningAnswers | null;
}

function normalizeYesNo(value: string | undefined | null): YesNo | null {
  if (!value) return null;
  const v = String(value).trim().toLowerCase();
  if (v === 'yes' || v === 'no') return v;
  return null;
}

function normalizeIdNumber(idNumber: string | null | undefined): string | null {
  if (!idNumber) return null;
  const v = String(idNumber).trim().toUpperCase();
  return v || null;
}

export function computeLifeCoverRestricted(answers: LifeHealthScreeningAnswers): boolean {
  return (
    answers.cancelledPreviousFuneralPolicy === 'yes' ||
    answers.bpCholesterolDiabetes === 'yes' ||
    answers.tbOrHiv === 'yes' ||
    answers.declinedLifeMedical === 'yes' ||
    answers.lungsLiverKidneysEpilepsy === 'yes' ||
    answers.heartStrokeCancerParalysis === 'yes'
  );
}

export function rowToAnswers(row: ClientLifeHealthScreeningRow): LifeHealthScreeningAnswers {
  return {
    cancelledPreviousFuneralPolicy: normalizeYesNo(row.cancelled_previous_funeral_policy) ?? 'no',
    bpCholesterolDiabetes: normalizeYesNo(row.bp_cholesterol_diabetes) ?? 'no',
    tbOrHiv: normalizeYesNo(row.tb_or_hiv) ?? 'no',
    declinedLifeMedical: normalizeYesNo(row.declined_life_medical) ?? 'no',
    lungsLiverKidneysEpilepsy: normalizeYesNo(row.lungs_liver_kidneys_epilepsy) ?? 'no',
    heartStrokeCancerParalysis: normalizeYesNo(row.heart_stroke_cancer_paralysis) ?? 'no',
  };
}

export function toPublicScreening(row: ClientLifeHealthScreeningRow | null | undefined): LifeCoverEligibility {
  if (!row) {
    return {
      complete: false,
      lifeCoverRestricted: false,
      reason: null,
      answers: null,
    };
  }
  // MSSQL BIT can arrive as boolean, 0/1, or Buffer — never use Boolean(buffer).
  const raw = row.life_cover_restricted as unknown;
  const restricted =
    raw === true ||
    raw === 1 ||
    raw === '1' ||
    (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw) && raw.length > 0 && raw[0] === 1);
  return {
    complete: true,
    lifeCoverRestricted: restricted,
    reason: restricted
      ? row.restriction_reason || LIFE_COVER_RESTRICTED_REASON
      : null,
    answers: rowToAnswers(row),
  };
}

const SELECT_COLS = `user_id, id_number, cancelled_previous_funeral_policy, bp_cholesterol_diabetes, tb_or_hiv,
            declined_life_medical, lungs_liver_kidneys_epilepsy, heart_stroke_cancer_paralysis,
            life_cover_restricted, restriction_reason, answered_at, answered_by_agent_id, updated_at`;

export async function getByUserId(userId: number | string): Promise<ClientLifeHealthScreeningRow | null> {
  const rows = await runQuery<ClientLifeHealthScreeningRow[]>(
    `SELECT ${SELECT_COLS}
     FROM client_life_health_screening
     WHERE user_id = @0`,
    [userId]
  );
  return rows[0] ?? null;
}

/** Any restricted screening for this national ID (any user row). */
export async function getRestrictedByIdNumber(
  idNumber: string
): Promise<ClientLifeHealthScreeningRow | null> {
  const normalized = normalizeIdNumber(idNumber);
  if (!normalized) return null;
  const rows = await runQuery<ClientLifeHealthScreeningRow[]>(
    `SELECT TOP 1 ${SELECT_COLS}
     FROM client_life_health_screening
     WHERE id_number = @0 AND life_cover_restricted = 1
     ORDER BY updated_at DESC`,
    [normalized]
  );
  return rows[0] ?? null;
}

export async function getIdNumberForUser(userId: number | string): Promise<string | null> {
  const rows = await runQuery<Array<{ id_number: string | null }>>(
    `SELECT TOP 1 id_number FROM identities WHERE user_id = @0`,
    [userId]
  );
  return normalizeIdNumber(rows[0]?.id_number);
}

/**
 * Eligibility for Life: user's own screening, plus Gateway-aligned ID block —
 * if any prior screening for the same national ID restricted Life, block.
 */
export async function getLifeCoverEligibility(userId: number | string): Promise<LifeCoverEligibility> {
  const row = await getByUserId(userId);
  const own = toPublicScreening(row);
  if (own.complete && own.lifeCoverRestricted) return own;

  const idNumber = normalizeIdNumber(row?.id_number) || (await getIdNumberForUser(userId));
  if (idNumber) {
    const byId = await getRestrictedByIdNumber(idNumber);
    if (byId && String(byId.user_id) !== String(userId)) {
      return {
        complete: true,
        lifeCoverRestricted: true,
        reason: byId.restriction_reason || LIFE_COVER_RESTRICTED_REASON,
        answers: own.answers,
      };
    }
  }

  return own;
}

/**
 * Hard-block only when screening exists and life_cover was restricted (any Yes),
 * including a restricted screening for the same national ID under another user.
 */
export async function isLifeCoverAllowed(userId: number | string): Promise<{
  allowed: boolean;
  error?: 'life_health_screening_required' | 'life_cover_restricted';
  message?: string;
}> {
  const eligibility = await getLifeCoverEligibility(userId);
  if (eligibility.complete && eligibility.lifeCoverRestricted) {
    return {
      allowed: false,
      error: 'life_cover_restricted',
      message: eligibility.reason || LIFE_COVER_RESTRICTED_REASON,
    };
  }
  return { allowed: true };
}

export async function upsertScreening(
  userId: number | string,
  answers: LifeHealthScreeningAnswers,
  answeredByAgentId: number | string | null
): Promise<ClientLifeHealthScreeningRow> {
  const restricted = computeLifeCoverRestricted(answers);
  const reason = restricted ? LIFE_COVER_RESTRICTED_REASON : null;
  const idNumber = await getIdNumberForUser(userId);

  // Same-application Yes→No is allowed (this MERGE). Cross-user / new-application
  // bypass is blocked in getLifeCoverEligibility via id_number lookup — do not
  // force-copy restricted=1 onto a second user row.

  await runQuery(
    `MERGE client_life_health_screening AS target
     USING (SELECT @0 AS user_id) AS source
     ON target.user_id = source.user_id
     WHEN MATCHED THEN
       UPDATE SET
         cancelled_previous_funeral_policy = @1,
         bp_cholesterol_diabetes = @2,
         tb_or_hiv = @3,
         declined_life_medical = @4,
         lungs_liver_kidneys_epilepsy = @5,
         heart_stroke_cancer_paralysis = @6,
         life_cover_restricted = @7,
         restriction_reason = @8,
         id_number = @9,
         answered_at = GETUTCDATE(),
         answered_by_agent_id = @10,
         updated_at = GETUTCDATE()
     WHEN NOT MATCHED THEN
       INSERT (
         user_id, cancelled_previous_funeral_policy, bp_cholesterol_diabetes, tb_or_hiv,
         declined_life_medical, lungs_liver_kidneys_epilepsy, heart_stroke_cancer_paralysis,
         life_cover_restricted, restriction_reason, id_number, answered_at, answered_by_agent_id, updated_at
       ) VALUES (
         @0, @1, @2, @3, @4, @5, @6, @7, @8, @9, GETUTCDATE(), @10, GETUTCDATE()
       );`,
    [
      userId,
      answers.cancelledPreviousFuneralPolicy,
      answers.bpCholesterolDiabetes,
      answers.tbOrHiv,
      answers.declinedLifeMedical,
      answers.lungsLiverKidneysEpilepsy,
      answers.heartStrokeCancerParalysis,
      restricted ? 1 : 0,
      reason,
      idNumber,
      answeredByAgentId,
    ]
  );

  const row = await getByUserId(userId);
  if (!row) {
    throw new Error('Failed to upsert client_life_health_screening');
  }
  return row;
}
