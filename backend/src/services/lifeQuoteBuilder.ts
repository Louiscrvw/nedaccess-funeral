import { collectCurrentAnswers } from './validation';
import { extractLifeCoverSelections, type LifeCoverSelections } from './lifeCoverRules';

export type LifeQuotePayload = {
  productKey: 'life_cover';
  productCode: string;
  applicationId: number;
  rating: {
    dateOfBirth: string;
    smoker: boolean;
    smokerStatus?: string;
    income?: unknown;
    education?: unknown;
    occupation?: unknown;
    distributionChannel: string;
  };
  covers: {
    death: { amount: number };
    deathAccidentalDeath?: { amount: number };
    funeralRider?: { amount: number };
    funeralMain?: { amount: number };
    funeralMainAccidentalDeath?: { amount: number };
    grocery?: { amount: number };
    funeralFamily?: {
      amount: number;
      members: Array<Record<string, unknown>>;
    };
  };
  discounts: {
    digital: boolean;
    nedbankAccountHolder: boolean;
  };
  commission: {
    percent: number;
  };
  cession?: {
    applicable: boolean;
    institution?: string;
    reference?: string;
  };
  underwriting: Record<string, unknown>;
};

export async function buildLifeGenerateQuotePayload(params: {
  applicationId: number;
  productCode: string;
  distributionChannelCode: string;
}): Promise<{ payload: LifeQuotePayload; selections: LifeCoverSelections }> {
  const data = await collectCurrentAnswers(params.applicationId);
  const sel = extractLifeCoverSelections(data);
  const s = data.scalars;

  const covers: LifeQuotePayload['covers'] = {
    death: { amount: sel.deathCover },
  };
  if (sel.deathAdb) covers.deathAccidentalDeath = { amount: sel.deathAdbCover };
  if (sel.funeralRider) covers.funeralRider = { amount: sel.funeralRiderCover };
  if (sel.funeralMain) covers.funeralMain = { amount: sel.funeralMainCover };
  if (sel.funeralMainAdb) covers.funeralMainAccidentalDeath = { amount: sel.funeralMainAdbCover };
  if (sel.grocery) covers.grocery = { amount: sel.groceryCover };
  if (sel.funeralFamily) {
    covers.funeralFamily = {
      amount: sel.funeralFamilyCover,
      members: sel.funeralFamilyMembers,
    };
  }

  const payload: LifeQuotePayload = {
    productKey: 'life_cover',
    productCode: params.productCode,
    applicationId: params.applicationId,
    rating: {
      dateOfBirth: sel.dob,
      smoker: sel.smoker,
      smokerStatus: sel.smokerStatus || undefined,
      income: s['rating_inputs.income'],
      education: s['rating_inputs.education'],
      occupation: s['life_assured.occupation'] ?? s['rating_inputs.occupation'],
      distributionChannel: params.distributionChannelCode,
    },
    covers,
    discounts: {
      digital: sel.digitalDiscount,
      nedbankAccountHolder: sel.bank.toLowerCase().includes('nedbank'),
    },
    commission: {
      percent: Math.min(100, Math.max(0, sel.commissionPercent || 0)),
    },
    underwriting: {
      heart_condition: s['underwriting.heart_condition'] ?? null,
      cancer: s['underwriting.cancer'] ?? null,
      hiv_hepatitis_std: s['underwriting.hiv_hepatitis_std'] ?? null,
      prescribed_medication: s['underwriting.prescribed_medication'] ?? null,
      planned_doctor_visit: s['underwriting.planned_doctor_visit'] ?? null,
    },
  };

  if (sel.cessionApplicable) {
    payload.cession = {
      applicable: true,
      institution: sel.cessionInstitution || undefined,
      reference: sel.cessionReference || undefined,
    };
  }

  return { payload, selections: sel };
}
