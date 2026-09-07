import { collectCurrentAnswers } from './validation';
import { extractLifeCoverSelections, type LifeCoverSelections } from './lifeCoverRules';

export type LifeQuotePayload = {
  productKey: 'life_cover';
  productCode: string;
  applicationId: number;
  rating: {
    dateOfBirth: string;
    smoker: boolean;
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
    staff: boolean;
    staffNumber: string;
    nedbankAccountHolder: boolean;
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
      income: s['rating_inputs.income'],
      education: s['rating_inputs.education'],
      occupation: s['rating_inputs.occupation'],
      distributionChannel: params.distributionChannelCode,
    },
    covers,
    discounts: {
      staff: sel.staffApplication,
      staffNumber: sel.staffNumber,
      nedbankAccountHolder: sel.bank.toLowerCase() === 'nedbank',
    },
    underwriting: {
      heart_condition: s['underwriting.heart_condition'] ?? null,
      cancer: s['underwriting.cancer'] ?? null,
      hiv_hepatitis_std: s['underwriting.hiv_hepatitis_std'] ?? null,
      prescribed_medication: s['underwriting.prescribed_medication'] ?? null,
      planned_doctor_visit: s['underwriting.planned_doctor_visit'] ?? null,
    },
  };

  return { payload, selections: sel };
}
