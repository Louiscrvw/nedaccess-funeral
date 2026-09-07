import type { CollectedData, ValidationFailure } from './validation';

export const LIFE_COVER = {
  DEATH_MIN: 100_000,
  DEATH_MAX: 3_000_000,
  FUNERAL_MIN: 10_000,
  FUNERAL_MAX: 75_000,
  GROCERY_MIN: 100,
  GROCERY_MAX: 5_000,
  GROCERY_PCT: 0.1,
  UW_THRESHOLD: 100_000,
  MAX_LIVES: 10,
  ENTRY_MIN: 18,
  DEATH_ENTRY_MAX: 64,
  CHILD_ENTRY_MAX: 18,
  STAFF_DISCOUNT: 0.075,
  NEDBANK_DISCOUNT: 0.05,
} as const;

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
  staffApplication: boolean;
  staffNumber: string;
  bank: string;
  dob: string;
  funeralFamilyMembers: Array<Record<string, unknown>>;
  deathBeneficiaries: Array<Record<string, unknown>>;
};

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function truthy(value: unknown): boolean {
  return value === true || value === 'true' || value === 1;
}

function ageLastBirthday(dateOfBirth: unknown): number {
  if (!dateOfBirth) return 0;
  const dob = new Date(String(dateOfBirth));
  if (Number.isNaN(dob.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();
  const m = today.getMonth() - dob.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < dob.getDate())) age--;
  return Math.max(0, age);
}

export function extractLifeCoverSelections(data: CollectedData): LifeCoverSelections {
  const s = data.scalars;
  const members = Array.isArray(data.sections['funeral_family_members'])
    ? (data.sections['funeral_family_members'] as Array<Record<string, unknown>>)
    : [];
  const beneficiaries = Array.isArray(data.sections['death_beneficiaries'])
    ? (data.sections['death_beneficiaries'] as Array<Record<string, unknown>>)
    : [];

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
    smoker: truthy(s['rating_inputs.smoker_status']),
    staffApplication: truthy(s['discounts.staff_application']),
    staffNumber: String(s['discounts.staff_number'] ?? '').trim(),
    bank: String(s['payment.bank'] ?? ''),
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

  if (sel.deathCover > 0 && (sel.deathCover < LIFE_COVER.DEATH_MIN || sel.deathCover > LIFE_COVER.DEATH_MAX)) {
    failures.push({
      path: 'death_cover.death_cover_amount',
      message: 'death_cover_amount_out_of_range',
    });
  }

  if (sel.deathAdb && sel.deathAdbCover > sel.deathCover) {
    failures.push({
      path: 'death_cover.accidental_death_cover_amount',
      message: 'accidental_death_exceeds_parent_cover',
    });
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
    if (spouses.length > 1) {
      failures.push({ path: 'funeral_family_members', message: 'funeral_family_max_one_spouse' });
    }
    if (children.length > 4) {
      failures.push({ path: 'funeral_family_members', message: 'funeral_family_max_four_children' });
    }

    for (let i = 0; i < sel.funeralFamilyMembers.length; i++) {
      const member = sel.funeralFamilyMembers[i]!;
      const memberAge = ageLastBirthday(member.date_of_birth);
      const rel = String(member.relationship ?? '').toLowerCase();
      if (rel === 'spouse' && (memberAge < LIFE_COVER.ENTRY_MIN || memberAge > LIFE_COVER.DEATH_ENTRY_MAX)) {
        failures.push({
          path: `funeral_family_members.${i}.date_of_birth`,
          message: 'funeral_family_spouse_must_be_18_to_64',
        });
      }
      if (rel === 'child' && memberAge > LIFE_COVER.CHILD_ENTRY_MAX) {
        failures.push({
          path: `funeral_family_members.${i}.date_of_birth`,
          message: 'funeral_family_child_must_be_18_or_younger',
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

  if (sel.staffApplication && !sel.staffNumber) {
    failures.push({ path: 'discounts.staff_number', message: 'staff_number_required' });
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
  if (sel.staffApplication && sel.staffNumber) discountPct += LIFE_COVER.STAFF_DISCOUNT;
  if (sel.bank.toLowerCase() === 'nedbank') discountPct += LIFE_COVER.NEDBANK_DISCOUNT;
  const discountAmount = Math.round(grossPremium * discountPct * 100) / 100;
  const adminFee = 0;
  const netPremium = Math.round((grossPremium - discountAmount + adminFee) * 100) / 100;

  return {
    lines,
    grossPremium,
    discountAmount,
    discountPercentage: Math.round(discountPct * 10000) / 100,
    adminFee,
    netPremium,
  };
}
