import type { CollectedData, ValidationFailure } from './validation';

export const LIFE_COVER = {
  DEATH_MIN: 100_000,
  DEATH_MAX: 3_000_000,
  /** NSRP BaNCS Funeral Ind. / Family cover floor. */
  FUNERAL_MIN: 10_000,
  FUNERAL_MAX: 75_000,
  FUNERAL_ACROSS_PRODUCTS_MAX: 100_000,
  /** NSRP BaNCS Accidental Death minimum on Death. */
  ADB_MIN: 100_000,
  GROCERY_MIN: 100,
  GROCERY_MAX: 5_000,
  GROCERY_PCT: 0.1,
  UW_THRESHOLD: 100_000,
  MAX_LIVES: 10,
  ENTRY_MIN: 18,
  /** NSRP BaNCS entry age last birthday max (18–64). */
  DEATH_ENTRY_MAX: 64,
  /** Child onboarding: age last birthday must be < 18 (0–17y364d). */
  CHILD_ENTRY_MAX_EXCLUSIVE: 18,
  /** Child remain covered until < 21 (20y364d) — documented; entry uses CHILD_ENTRY_MAX_EXCLUSIVE. */
  CHILD_REMAIN_MAX_EXCLUSIVE: 21,
  /** NSRP BaNCS FUN parent max entry age. */
  PARENT_ENTRY_MAX: 84,
  MAX_SPOUSES: 1,
  MAX_CHILDREN: 5,
  MAX_PARENTS: 4,
  NEDBANK_DISCOUNT: 0.05,
  DIGITAL_DISCOUNT: 0.05,
} as const;

/** BaNCS NSRP smoker status values (rating factor; cannot change after issue). */
export const SMOKER_STATUS = {
  NEVER: 'never',
  CURRENTLY: 'currently',
  NOT_IN_6_MONTHS: 'not_in_6_months',
  NOT_IN_18_MONTHS: 'not_in_18_months',
  MORE_THAN_18_MONTHS: 'more_than_18_months',
} as const;

const NON_SMOKER_STATUS = new Set<string>([
  SMOKER_STATUS.NEVER,
  SMOKER_STATUS.MORE_THAN_18_MONTHS,
]);

/** True when status attracts smoker rates (anything except never / quit >18 months). */
export function isSmokerStatusForRating(status: string): boolean {
  const s = String(status ?? '').trim().toLowerCase();
  if (!s) return false;
  // Legacy yes/no from earlier form versions
  if (s === 'yes') return true;
  if (s === 'no') return false;
  return !NON_SMOKER_STATUS.has(s);
}

/** Income bands that do not meet the MyCover Life minimum (N$6,000 / month). */
const INCOME_BELOW_MINIMUM = new Set(['under_6000', '0_5999']);

export function isIncomeBelowLifeCoverMinimum(incomeBand: string): boolean {
  return INCOME_BELOW_MINIMUM.has(String(incomeBand ?? '').trim());
}

const PARENT_RELATIONSHIPS = new Set(['parent', 'father_in_law', 'mother_in_law', 'father', 'mother']);

export type LifeCoverSelections = {
  deathCover: number;
  deathAdb: boolean;
  deathAdbCover: number;
  funeralRider: boolean;
  funeralRiderCover: number;
  grocery: boolean;
  groceryCover: number;
  funeralFamily: boolean;
  funeralFamilyCover: number;
  funeralMain: boolean;
  funeralMainCover: number;
  funeralMainAdb: boolean;
  funeralMainAdbCover: number;
  smoker: boolean;
  smokerAnswered: boolean;
  smokerStatus: string;
  education: string;
  income: string;
  occupation: string;
  digitalDiscount: boolean;
  commissionPercent: number;
  cessionApplicable: boolean;
  cessionInstitution: string;
  cessionReference: string;
  bank: string;
  gender: string;
  dob: string;
  funeralFamilyMembers: Array<Record<string, unknown>>;
  deathBeneficiaries: Array<Record<string, unknown>>;
};

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function truthy(value: unknown): boolean {
  return value === true || value === 'true' || value === 1 || value === 'yes';
}

export function ageLastBirthday(dateOfBirth: unknown): number {
  if (!dateOfBirth) return 0;
  const dob = new Date(String(dateOfBirth));
  if (Number.isNaN(dob.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
  return Math.max(0, age);
}

function isParentRelationship(rel: string): boolean {
  return PARENT_RELATIONSHIPS.has(rel);
}

export function extractLifeCoverSelections(data: CollectedData): LifeCoverSelections {
  const s = data.scalars;
  const members = Array.isArray(data.sections['funeral_family_members'])
    ? (data.sections['funeral_family_members'] as Array<Record<string, unknown>>)
    : [];
  const beneficiaries = Array.isArray(data.sections['death_beneficiaries'])
    ? (data.sections['death_beneficiaries'] as Array<Record<string, unknown>>)
    : [];

  const smokerRaw = s['rating_inputs.smoker_status'];
  const smokerStatus = String(smokerRaw ?? '').trim().toLowerCase();
  const smokerAnswered = smokerStatus !== '';

  return {
    deathCover: num(s['death_cover.death_cover_amount']),
    deathAdb: truthy(s['death_cover.add_accidental_death']),
    deathAdbCover: num(s['death_cover.accidental_death_cover_amount']),
    funeralRider: truthy(s['death_cover.add_funeral_rider']),
    funeralRiderCover: num(s['death_cover.funeral_rider_cover_amount']),
    grocery: truthy(s['death_cover.add_grocery']),
    groceryCover: num(s['death_cover.grocery_cover_amount']),
    funeralFamily: truthy(s['death_cover.add_funeral_family']),
    funeralFamilyCover: num(s['funeral_family_cover.cover_amount']),
    funeralMain: truthy(s['funeral_main.include_funeral_main']),
    funeralMainCover: num(s['funeral_main.cover_amount']),
    funeralMainAdb: truthy(s['funeral_main.add_accidental_death']),
    funeralMainAdbCover: num(s['funeral_main.accidental_death_cover_amount']),
    smoker: isSmokerStatusForRating(smokerStatus),
    smokerAnswered,
    smokerStatus,
    education: String(s['rating_inputs.education'] ?? '').trim(),
    income: String(s['rating_inputs.income'] ?? '').trim(),
    occupation: String(
      s['life_assured.occupation'] ?? s['rating_inputs.occupation'] ?? ''
    ).trim(),
    digitalDiscount: truthy(s['discounts.digital_discount']),
    commissionPercent: num(s['consultant.commission_percent']),
    cessionApplicable: truthy(s['cession.cession_applicable']),
    cessionInstitution: String(s['cession.cession_institution'] ?? '').trim(),
    cessionReference: String(s['cession.cession_reference'] ?? '').trim(),
    bank: String(s['payment.bank'] ?? ''),
    gender: String(s['life_assured.gender'] ?? '').trim().toUpperCase(),
    dob: String(s['life_assured.date_of_birth'] ?? ''),
    funeralFamilyMembers: members,
    deathBeneficiaries: beneficiaries,
  };
}

export function parentFuneralCover(sel: LifeCoverSelections): number {
  if (sel.funeralRider) return sel.funeralRiderCover;
  if (sel.funeralMain) return sel.funeralMainCover;
  return 0;
}

export function countLivesAssured(sel: LifeCoverSelections): number {
  return 1 + sel.funeralFamilyMembers.length;
}

/**
 * Aggregate cover checks for Life (N$3M) and Funeral across products (N$100k).
 * existingLifeCover / existingFuneralCover are sums from other policies.
 *
 * Funeral aggregate (UID10924): MyCover Life funeral rider/main + MyCover Funeral BYO only.
 * MyCover Funeral Fixed (R30k / Fixed Family) must NOT be included in existingFuneralCover.
 */
export function validateCoverOverMax(params: {
  proposedLifeCover: number;
  proposedFuneralCover: number;
  existingLifeCover?: number;
  existingFuneralCover?: number;
}): ValidationFailure[] {
  const failures: ValidationFailure[] = [];
  const lifeTotal = (params.existingLifeCover ?? 0) + params.proposedLifeCover;
  const funeralTotal = (params.existingFuneralCover ?? 0) + params.proposedFuneralCover;

  if (lifeTotal > LIFE_COVER.DEATH_MAX) {
    failures.push({
      path: 'death_cover.death_cover_amount',
      message: 'life_cover_exceeds_max_across_policies',
    });
  }
  if (funeralTotal > LIFE_COVER.FUNERAL_ACROSS_PRODUCTS_MAX) {
    failures.push({
      path: 'funeral_main.cover_amount',
      message: 'funeral_cover_exceeds_max_across_products',
    });
  }
  return failures;
}

export function validateLifeCoverRules(data: CollectedData): ValidationFailure[] {
  const failures: ValidationFailure[] = [];
  const sel = extractLifeCoverSelections(data);
  const age = ageLastBirthday(sel.dob);

  if (sel.dob && (age < LIFE_COVER.ENTRY_MIN || age > LIFE_COVER.DEATH_ENTRY_MAX)) {
    failures.push({
      path: 'life_assured.date_of_birth',
      message: 'life_assured_must_be_18_to_64',
    });
  }

  if (!sel.smokerAnswered) {
    failures.push({ path: 'rating_inputs.smoker_status', message: 'smoker_status_required' });
  }
  if (!sel.education) {
    failures.push({ path: 'rating_inputs.education', message: 'education_required' });
  }
  if (!sel.income) {
    failures.push({ path: 'rating_inputs.income', message: 'income_band_required' });
  } else if (isIncomeBelowLifeCoverMinimum(sel.income)) {
    failures.push({ path: 'rating_inputs.income', message: 'income_band_below_minimum' });
  }
  if (!sel.occupation) {
    failures.push({ path: 'life_assured.occupation', message: 'occupation_required' });
  }

  if (sel.deathCover > 0 && (sel.deathCover < LIFE_COVER.DEATH_MIN || sel.deathCover > LIFE_COVER.DEATH_MAX)) {
    failures.push({
      path: 'death_cover.death_cover_amount',
      message: 'death_cover_amount_out_of_range',
    });
  }

  if (sel.deathAdb) {
    if (sel.deathAdbCover < LIFE_COVER.ADB_MIN) {
      failures.push({
        path: 'death_cover.accidental_death_cover_amount',
        message: 'accidental_death_below_minimum',
      });
    }
    if (sel.deathAdbCover > sel.deathCover) {
      failures.push({
        path: 'death_cover.accidental_death_cover_amount',
        message: 'accidental_death_exceeds_parent_cover',
      });
    }
  }

  if (sel.funeralRider && sel.funeralMain) {
    failures.push({
      path: 'funeral_main.include_funeral_main',
      message: 'funeral_cannot_be_both_rider_and_main',
    });
  }

  if (sel.funeralRider && (sel.funeralRiderCover < LIFE_COVER.FUNERAL_MIN || sel.funeralRiderCover > LIFE_COVER.FUNERAL_MAX)) {
    failures.push({
      path: 'death_cover.funeral_rider_cover_amount',
      message: 'funeral_cover_amount_out_of_range',
    });
  }

  if (sel.funeralMain && sel.funeralMainCover > 0 && (sel.funeralMainCover < LIFE_COVER.FUNERAL_MIN || sel.funeralMainCover > LIFE_COVER.FUNERAL_MAX)) {
    failures.push({
      path: 'funeral_main.cover_amount',
      message: 'funeral_cover_amount_out_of_range',
    });
  }

  if (sel.funeralMainAdb && sel.funeralMainAdbCover > sel.funeralMainCover) {
    failures.push({
      path: 'funeral_main.accidental_death_cover_amount',
      message: 'accidental_death_exceeds_parent_cover',
    });
  }

  if (sel.grocery) {
    const cap = Math.min(LIFE_COVER.GROCERY_MAX, sel.deathCover * LIFE_COVER.GROCERY_PCT);
    if (sel.groceryCover < LIFE_COVER.GROCERY_MIN || sel.groceryCover > cap) {
      failures.push({
        path: 'death_cover.grocery_cover_amount',
        message: 'grocery_cover_exceeds_cap',
      });
    }
  }

  if (sel.funeralFamily) {
    if (sel.funeralFamilyCover < LIFE_COVER.FUNERAL_MIN || sel.funeralFamilyCover > LIFE_COVER.FUNERAL_MAX) {
      failures.push({
        path: 'funeral_family_cover.cover_amount',
        message: 'funeral_family_cover_amount_out_of_range',
      });
    }
    const parent = parentFuneralCover(sel) || sel.deathCover;
    if (parent > 0 && sel.funeralFamilyCover > parent) {
      failures.push({
        path: 'funeral_family_cover.cover_amount',
        message: 'funeral_family_exceeds_parent_cover',
      });
    }

    const spouses = sel.funeralFamilyMembers.filter((m) => String(m.relationship ?? '').toLowerCase() === 'spouse');
    const children = sel.funeralFamilyMembers.filter((m) => String(m.relationship ?? '').toLowerCase() === 'child');
    const parents = sel.funeralFamilyMembers.filter((m) =>
      isParentRelationship(String(m.relationship ?? '').toLowerCase())
    );

    if (spouses.length > LIFE_COVER.MAX_SPOUSES) {
      failures.push({ path: 'funeral_family_members', message: 'funeral_family_max_one_spouse' });
    }
    if (children.length > LIFE_COVER.MAX_CHILDREN) {
      failures.push({ path: 'funeral_family_members', message: 'funeral_family_max_five_children' });
    }
    if (parents.length > LIFE_COVER.MAX_PARENTS) {
      failures.push({ path: 'funeral_family_members', message: 'funeral_family_max_four_parents' });
    }

    for (let i = 0; i < sel.funeralFamilyMembers.length; i++) {
      const member = sel.funeralFamilyMembers[i]!;
      const memberAge = ageLastBirthday(member.date_of_birth);
      const rel = String(member.relationship ?? '').toLowerCase();
      const memberGender = String(member.gender ?? '').trim().toUpperCase();

      if (rel === 'spouse' && (memberAge < LIFE_COVER.ENTRY_MIN || memberAge > LIFE_COVER.DEATH_ENTRY_MAX)) {
        failures.push({
          path: `funeral_family_members.${i}.date_of_birth`,
          message: 'funeral_family_spouse_must_be_18_to_64',
        });
      }
      if (rel === 'child' && memberAge >= LIFE_COVER.CHILD_ENTRY_MAX_EXCLUSIVE) {
        failures.push({
          path: `funeral_family_members.${i}.date_of_birth`,
          message: 'funeral_family_child_must_be_under_18',
        });
      }
      if (isParentRelationship(rel) && (memberAge < LIFE_COVER.ENTRY_MIN || memberAge > LIFE_COVER.PARENT_ENTRY_MAX)) {
        failures.push({
          path: `funeral_family_members.${i}.date_of_birth`,
          message: 'funeral_family_parent_must_be_18_to_84',
        });
      }

      // Relation / gender alignment (basic local checks)
      if (rel === 'spouse' && sel.gender && memberGender && memberGender === sel.gender) {
        failures.push({
          path: `funeral_family_members.${i}.gender`,
          message: 'funeral_family_spouse_gender_must_differ',
        });
      }
      if (rel === 'father_in_law' && memberGender && memberGender !== 'M') {
        failures.push({
          path: `funeral_family_members.${i}.gender`,
          message: 'funeral_family_relation_gender_mismatch',
        });
      }
      if (rel === 'mother_in_law' && memberGender && memberGender !== 'F') {
        failures.push({
          path: `funeral_family_members.${i}.gender`,
          message: 'funeral_family_relation_gender_mismatch',
        });
      }
    }
  }

  if (countLivesAssured(sel) > LIFE_COVER.MAX_LIVES) {
    failures.push({ path: 'funeral_family_members', message: 'max_ten_lives_assured' });
  }

  if (sel.deathCover > LIFE_COVER.UW_THRESHOLD) {
    const keys = [
      'underwriting.heart_condition',
      'underwriting.cancer',
      'underwriting.hiv_hepatitis_std',
      'underwriting.prescribed_medication',
      'underwriting.planned_doctor_visit',
    ];
    for (const key of keys) {
      const value = String(data.scalars[key] ?? '').trim();
      if (!value) {
        failures.push({ path: key, message: 'underwriting_required_above_threshold' });
      }
    }
  }

  // Staff discount is not allowed on MyCover Life digital
  if (truthy(data.scalars['discounts.staff_application'])) {
    failures.push({ path: 'discounts.staff_application', message: 'staff_discount_not_allowed' });
  }

  if (sel.commissionPercent < 0 || sel.commissionPercent > 100) {
    failures.push({
      path: 'consultant.commission_percent',
      message: 'commission_percent_must_be_0_to_100',
    });
  }

  if (sel.deathBeneficiaries.length > 0) {
    const sum = sel.deathBeneficiaries.reduce((acc, b) => acc + num(b.percentage_of_proceeds), 0);
    if (Math.abs(sum - 100) > 0.01) {
      failures.push({
        path: 'death_beneficiaries',
        message: 'beneficiary_percentages_must_sum_to_100',
      });
    }
  }

  const funeralSelected = sel.funeralRider || sel.funeralMain;
  if (funeralSelected) {
    const benDob = data.scalars['funeral_beneficiary.beneficiary_date_of_birth'];
    if (benDob && ageLastBirthday(benDob) < LIFE_COVER.ENTRY_MIN) {
      failures.push({
        path: 'funeral_beneficiary.beneficiary_date_of_birth',
        message: 'beneficiary_must_be_18_or_older',
      });
    }
  }

  return failures;
}

export function mockLifePremiumBreakdown(sel: LifeCoverSelections): {
  lines: Array<{ id: string; label: string; cover: number; premium: number }>;
  grossPremium: number;
  discountAmount: number;
  discountPercentage: number;
  adminFee: number;
  netPremium: number;
  commissionPercent: number;
  commissionPayable: boolean;
} {
  const lines: Array<{ id: string; label: string; cover: number; premium: number }> = [];
  const ratePerThousand = (cover: number, rate: number) => Math.round((cover / 1000) * rate * 100) / 100;

  if (sel.deathCover > 0) {
    lines.push({
      id: 'death',
      label: 'Death',
      cover: sel.deathCover,
      premium: ratePerThousand(sel.deathCover, sel.smoker ? 0.22 : 0.165),
    });
  }
  if (sel.deathAdb && sel.deathAdbCover > 0) {
    lines.push({
      id: 'death_adb',
      label: 'Accidental Death (Death)',
      cover: sel.deathAdbCover,
      premium: ratePerThousand(sel.deathAdbCover, 0.04),
    });
  }
  const funeralCover = parentFuneralCover(sel);
  if (funeralCover > 0) {
    lines.push({
      id: 'funeral',
      label: sel.funeralMain ? 'Funeral (main)' : 'Funeral (rider)',
      cover: funeralCover,
      premium: ratePerThousand(funeralCover, 0.85),
    });
  }
  if (sel.funeralMainAdb && sel.funeralMainAdbCover > 0) {
    lines.push({
      id: 'funeral_adb',
      label: 'Accidental Death (Funeral)',
      cover: sel.funeralMainAdbCover,
      premium: ratePerThousand(sel.funeralMainAdbCover, 0.04),
    });
  }
  if (sel.funeralFamily && sel.funeralFamilyCover > 0) {
    const memberLoad = 1 + sel.funeralFamilyMembers.length * 0.15;
    lines.push({
      id: 'funeral_family',
      label: 'Funeral Family',
      cover: sel.funeralFamilyCover,
      premium: Math.round(ratePerThousand(sel.funeralFamilyCover, 0.7) * memberLoad * 100) / 100,
    });
  }
  if (sel.grocery && sel.groceryCover > 0) {
    lines.push({
      id: 'grocery',
      label: 'Grocery',
      cover: sel.groceryCover,
      premium: Math.round(sel.groceryCover * 0.08 * 100) / 100,
    });
  }

  const grossPremium = Math.round(lines.reduce((acc, l) => acc + l.premium, 0) * 100) / 100;
  let discountPct = 0;
  if (sel.digitalDiscount) discountPct += LIFE_COVER.DIGITAL_DISCOUNT;
  if (sel.bank.toLowerCase().includes('nedbank')) discountPct += LIFE_COVER.NEDBANK_DISCOUNT;
  const discountAmount = Math.round(grossPremium * discountPct * 100) / 100;
  const adminFee = 0;
  const netPremium = Math.round((grossPremium - discountAmount + adminFee) * 100) / 100;
  const commissionPercent = Math.min(100, Math.max(0, sel.commissionPercent || 0));

  return {
    lines,
    grossPremium,
    discountAmount,
    discountPercentage: Math.round(discountPct * 10000) / 100,
    adminFee,
    netPremium,
    commissionPercent,
    commissionPayable: commissionPercent > 0,
  };
}
