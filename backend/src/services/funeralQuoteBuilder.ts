/**
 * Funeral Quote Payload Builder
 *
 * Builds the OLifE JSON payload for Nedbank Generate Quote API programmatically.
 * This is more maintainable than complex JSON templates with conditional logic.
 */

import { applications as QApplications } from '../queries';
import { getIdentityDetailsByUserId } from '../queries/identities';
import { getContactDetailsForIntegration } from '../queries/contactDetails';
import { buildDependentArrays, mergeDependentArraysIntoPayload, isDomesticWorker } from './payloadTemplateResolver';
import { logger } from '../utils/logger';

// ── Types ──

interface CoverageBlock {
  LifeCovTypeCode: { tc: number; value: string };
  BenefitIndex: number;
  BenefitPeriod: { value?: string };
  CurrentAmt: number;
  LifeParticipant: Array<{ FaceAmt: number; id: string }>;
  id: string;
}

interface PartyBlock {
  id: string;
  GovtID: string;
  GovtIDTC: { tc: number; value: string };
  IDReferenceNo: string[];
  IDReferenceType: Array<{ tc: number; value: string }>;
  PrefComm?: { tc: number; value: string };
  EMailAddress?: Array<{
    EMailType: { tc: number; value: string };
    AddrLine: string;
  }>;
  Phone?: Array<{
    PhoneTypeCode: { tc: number; value: string };
    PhoneValue: string;
  }>;
  Person: {
    FirstName: string;
    LastName: string;
    Initials: string;
    Title: string;
    Gender: { tc: number; value: string };
    BirthDate: string;
    Age: number;
    SmokerStat: { tc: number; value: string };
    HighestEducationLevel: { tc: number; value: string };
    Occupation?: string;
    MarStat: { tc: number; value: string };
    NetIncomeAmt: number;
  };
}


interface QuotePayload {
  oLifE: Array<{
    Holding: Array<{
      Arrangement: Array<{
        ArrType: { tc: number; value: string };
      }>;
      Policy: Array<{
        CarrierAdminSystem: string;
        ProductCode: string;
        PolNumber: string;
        ProductVersionCode: string;
        PaymentMode: { tc: number; value: string };
        Life: { Coverage: any[] };
        RequirementInfo: Array<{ FulfilledDate: string }>;
        ApplicationInfo: {
          PrefLanguage: { tc: number; value: string };
          DistributionChannelCode: string;
          UserCode: string;
        };
      }>;
    }>;
    Party: PartyBlock[];
    Relation: RelationBlock[];
    FormInstance: Array<{
      FormResponse: Array<{
        QuestionNumber: string;
        QuestionText: string;
        ResponseCode: number;
        ResponseData: string;
        ResponseText: string;
      }>;
    }>;
  }>;
}

// ── Enums ──

const OLIF_ENUMS = {
  LifeCovTypeCode: {
    FUNEXP: { tc: 28, value: 'OLI_COVTYPE_FUNEXP' },
    FUNFAMSUP: { tc: 501, value: 'OLI_COVTYPE_FUNFAMSUP' },
    FAMCB: { tc: 502, value: 'OLI_COVTYPE_FAMCB' },
    FAMILYPCK: { tc: 25, value: 'OLI_COVTYPE_FAMILYPCK' },
    WAIVERDEATH: { tc: 40, value: 'OLI_COVTYPE_WAIVERDEATH' },
  },
  PayMode: { tc: 1, value: 'OLI_PAYMODE_MNTHLY' },
  GovtIDTC: { tc: 25, value: 'OLI_GOVTID_IDNUM' },
  IDRefType: { tc: 35, value: 'OLI_IDREFTYPE_CUSTNUM' },
  PrefComm: { tc: 3, value: 'OLI_PREFCOMM_EMAIL' },
  EMailType: { tc: 5, value: 'OLI_EMAIL_PRIMARY' },
  PhoneType: { tc: 26, value: 'OLI_PHONETYPE_PRIMARY' },
  Gender: {
    MALE: { tc: 1, value: 'OLI_GENDER_MALE' },
    FEMALE: { tc: 2, value: 'OLI_GENDER_FEMALE' },
  },
  SmokerStat: { tc: 1, value: 'OLI_TOBACCO_NEVER' },
  Education: { tc: 2, value: 'OLI_EDULEVEL_MATRIC' },
  PrefLang: { tc: 9, value: 'OLI_LANG_ENGLISH' },
  RelDesc: {
    SELF: { tc: 91, value: 'OLI_RELDESC_SELF' },
  },
  RelRole: {
    OWNER: { tc: 8, value: 'OLI_REL_OWNER' },
    DEPENDENTPACKAGE: { tc: 991, value: 'OLI_REL_DEPENDENTPACKAGE' },
  },
};

// ── Helper Functions ──

function getGenderEnum(gender: string | undefined | null): { tc: number; value: string } {
  const g = String(gender).trim().toUpperCase();
  if (g === 'F' || g === 'FEMALE') return OLIF_ENUMS.Gender.FEMALE;
  return OLIF_ENUMS.Gender.MALE;
}

function computeAge(dob: string | undefined | null): number {
  if (!dob) return 0;
  const birthDate = new Date(dob);
  if (Number.isNaN(birthDate.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDiff = today.getMonth() - birthDate.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
    age--;
  }
  return Math.max(0, age);
}

function getInitials(firstName: string | undefined | null): string {
  if (!firstName) return '';
  return firstName
    .split(/\s+/)
    .map((n) => n.charAt(0).toUpperCase())
    .join('');
}

function formatDate(date: Date): string {
  return date.toISOString().split('T')[0]!;
}

function parseDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return formatDate(d);
}

function getArrTypeFromBank(bankName: string | undefined | null): { tc: number; value: string } {
  const bank = String(bankName).toLowerCase();
  if (bank.includes('nedbank')) {
    return { tc: 1, value: 'NEDBANK' };
  }
  return { tc: 2, value: 'NON-NEDBANK' };
}

// ── Builder Functions ──

function buildMainMemberCoverage(coverAmount: number, escalation: number, isFixed: boolean): CoverageBlock {
  return {
    LifeCovTypeCode: OLIF_ENUMS.LifeCovTypeCode.FUNEXP,
    BenefitIndex: escalation,
    BenefitPeriod: isFixed ? {} : { value: '' },
    CurrentAmt: coverAmount,
    LifeParticipant: [],
    id: 'MAINMEMBER',
  };
}

function buildFamilySupporterCoverage(monthlyPayout: number, months: number): CoverageBlock | null {
  if (!monthlyPayout || !months) return null;
  return {
    LifeCovTypeCode: OLIF_ENUMS.LifeCovTypeCode.FUNFAMSUP,
    BenefitIndex: 0,
    BenefitPeriod: { value: String(months) },
    CurrentAmt: monthlyPayout,
    LifeParticipant: [],
    id: 'MAINMEMBER',
  };
}

function buildCashBackCoverage(coverAmount: number): CoverageBlock {
  return {
    LifeCovTypeCode: OLIF_ENUMS.LifeCovTypeCode.FAMCB,
    BenefitIndex: 0,
    BenefitPeriod: { value: '3' },
    CurrentAmt: coverAmount,
    LifeParticipant: [],
    id: 'MAINMEMBER',
  };
}

function buildWaiverCoverage(months: number, coverAmount: number): CoverageBlock | null {
  if (!months) return null;
  return {
    LifeCovTypeCode: OLIF_ENUMS.LifeCovTypeCode.WAIVERDEATH,
    BenefitIndex: 0,
    BenefitPeriod: { value: String(months) },
    CurrentAmt: coverAmount,
    LifeParticipant: [],
    id: 'MAINMEMBER',
  };
}

// ── Family Package Builders ──

interface FamilyPackageCoverageResult {
  coverages: CoverageBlock[];
  // Ordered list of [IMMPCKLIFE index, FAMILYPACKAGE id] for relation building
  memberPackageMap: Array<{ memberIndex: number; packageId: string; member: any }>;
}

/**
 * Builds coverage, party, and relation data for all family packages.
 * Each package gets its own FAMILYPACKAGE{N} coverage block with its own cover amount.
 * IMMPCKLIFE indices are global across all packages.
 */
function buildAllFamilyPackages(
  packages: Array<{ cover_amount: number; members: any[] }>,
  isFixed: boolean,
): FamilyPackageCoverageResult {
  if (!packages || packages.length === 0) {
    return { coverages: [], memberPackageMap: [] };
  }

  const coverages: CoverageBlock[] = [];
  const memberPackageMap: FamilyPackageCoverageResult['memberPackageMap'] = [];
  let globalMemberIndex = 1;

  packages.forEach((pkg, pkgIdx) => {
    const members = pkg.members ?? [];
    if (members.length === 0 || !pkg.cover_amount) return;

    const packageId = `FAMILYPACKAGE${pkgIdx + 1}`;
    const participantIds = members.map((_, i) => ({
      FaceAmt: 0,
      id: `IMMPCKLIFE${globalMemberIndex + i}`,
    }));

    coverages.push({
      LifeCovTypeCode: OLIF_ENUMS.LifeCovTypeCode.FAMILYPCK,
      BenefitIndex: 0,
      BenefitPeriod: isFixed ? {} : { value: '' },
      CurrentAmt: pkg.cover_amount,
      LifeParticipant: participantIds,
      id: packageId,
    } as any);

    members.forEach((member) => {
      memberPackageMap.push({ memberIndex: globalMemberIndex, packageId, member });
      globalMemberIndex++;
    });
  });

  return { coverages, memberPackageMap };
}

function buildFamilyPackageMemberParty(member: any, index: number, mainEmail?: string): PartyBlock {
  const gender = getGenderEnum(member.gender || member.sex);
  const age = computeAge(member.date_of_birth);
  const id = `IMMPCKLIFE${index}`;
  return {
    id,
    GovtID: member.id_number || '',
    GovtIDTC: OLIF_ENUMS.GovtIDTC,
    IDReferenceNo: [],
    IDReferenceType: [],
    ...(mainEmail ? { EMailAddress: [{ EMailType: OLIF_ENUMS.EMailType, AddrLine: mainEmail }] } : {}),
    Person: {
      FirstName: member.first_name || member.firstName || '',
      LastName: member.surname || member.lastName || '',
      Initials: getInitials(member.first_name || member.firstName),
      Title: member.title || '',
      Gender: gender,
      BirthDate: parseDate(member.date_of_birth),
      Age: age,
      SmokerStat: OLIF_ENUMS.SmokerStat,
      HighestEducationLevel: OLIF_ENUMS.Education,
      MarStat: { tc: 0, value: '' },
      NetIncomeAmt: 0,
    },
  };
}

interface RelationBlock {
  id: string;
  RelationDescription: { tc: number; value: string };
  RelationRoleCode: { tc: number; value: string };
  RelationKey?: { value: string };
}

function buildFamilyPackageMemberRelation(member: any, index: number, packageId: string): RelationBlock {
  const id = `IMMPCKLIFE${index}`;
  if (!member.relationship_code) {
    logger.warn('Family package member missing relationship_code — RelationDescription will have tc: 0', {
      memberId: member.dependant_id ?? member.id,
      packageId,
      index,
    });
  }
  const tc = member.relationship_code ? Number(member.relationship_code) : 0;
  const relDescValue = member.relationship_description
    ? String(member.relationship_description).toUpperCase()
    : '';
  return {
    id,
    RelationKey: { value: packageId },
    RelationDescription: { tc, value: relDescValue },
    RelationRoleCode: OLIF_ENUMS.RelRole.DEPENDENTPACKAGE,
  };
}

// ── Main Builder ──

export async function buildGenerateQuotePayload(params: {
  applicationId: number;
  productCode: string;
  agentUserCode: string;
  distributionChannelCode?: string;
}): Promise<QuotePayload> {
  const { applicationId, productCode } = params;

  // Fetch application data (dependants + family packages in parallel)
  const [answerRows, metaRows, depRows, familyPackagesRaw] = await Promise.all([
    QApplications.getApplicationAnswers(applicationId),
    QApplications.getApplicationMetadata(applicationId),
    QApplications.getApplicationSection(applicationId, 'dependants')
      .then((r: any[]) => (r && r.length > 0 ? r : QApplications.getApplicationSection(applicationId, 'children'))),
    QApplications.getApplicationSection(applicationId, 'family_packages'),
  ]);

  // Parse answers
  const answers: Record<string, any> = {};
  for (const row of answerRows) {
    answers[row.field_key] = row.field_value;
  }

  const apiMetadata = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
  const userId = metaRows?.[0]?.user_id;

  // Fetch user data in parallel
  const [identityRows, contactRows] = userId
    ? await Promise.all([
        getIdentityDetailsByUserId(userId),
        getContactDetailsForIntegration(userId),
      ])
    : [[], []];

  const identity = (identityRows as any[])[0] ?? {};
  const contact = (contactRows as any[])[0] ?? {};
  const userCode = params.agentUserCode;

  // Answers are stored as JSON.stringify(value) — parse them back before comparing.
  const parseAnswer = (val: any): any => {
    if (val === null || val === undefined) return null;
    try { return JSON.parse(String(val)); } catch { return val; }
  };
  // Period dropdown values are e.g. "12_months" — extract the leading number.
  const parsePeriodMonths = (val: any): number =>
    parseInt(String(parseAnswer(val) ?? '0'), 10) || 0;

  // ── Detect fixed-premium product ──
  const isFixed = ['4229', '4232'].includes(productCode);
  const isFixedFamily = productCode === '4229';

  // Main member cover amount and escalation
  const mainCoverAmount = isFixed
    ? 30000
    : Number(
        answers['setup_plan.self_cover_amount'] ||
        answers['plan_selection.individual_cover'] ||
        answers['plan_selection.family_cover'] || 0
      );
  const mainEscalation = isFixed ? 0 : Number(parseAnswer(answers['setup_plan.cover_escalation']) || 0);

  // Contact info with fallbacks
  const email = contact?.email ||
    answers['contact_details.email_address'] ||
    answers['email_confirmation.email_address'] ||
    answers['personal_details.email'] || '';

  const phone = (contact?.mobile_country_code && contact?.mobile_number)
    ? `${contact.mobile_country_code}${contact.mobile_number}`
    : (contact?.mobile_number ||
      answers['contact_details.cell_phone'] ||
      answers['personal_details.cell_phone'] ||
      answers['contact_details.phone'] || '');

  // Bank type for arrangement — fixed product is always Nedbank; TCS uses payment.*
  const bankName = isFixed
    ? 'Nedbank'
    : (answers['payment.bank'] || answers['debit_order.bank'] || '');
  const arrType = getArrTypeFromBank(bankName);

  // ── Family packages — computed before coverage blocks (needed for hasAnyFamilyMembers guard) ──
  // familyPackagesRaw is stored as an array of { cover_amount, members[] } objects.
  // getApplicationSection parses the JSON blob and returns it as an array.
  // For family_packages the blob is Array<{ cover_amount, members[] }> — returned directly.
  // For funeral_fixed (family_package): single fixed package at 30 000 with flat members.
  let familyPackages: Array<{ cover_amount: number; members: any[] }> = [];
  if (isFixedFamily) {
    const rawMembers: any[] = (familyPackagesRaw ?? []).flatMap((p: any) =>
      Array.isArray(p?.members) ? p.members : (Array.isArray(p) ? p : [p])
    ).filter(Boolean);
    if (rawMembers.length > 0) {
      familyPackages = [{ cover_amount: 30000, members: rawMembers }];
    }
  } else {
    familyPackages = (familyPackagesRaw ?? []).filter(
      (p: any) => p && typeof p === 'object' && Number(p.cover_amount) > 0 && Array.isArray(p.members) && p.members.length > 0,
    );
  }

  // Family Supporter and Waiver of Premium require at least one dependent or family package.
  const hasAnyFamilyMembers = (depRows && depRows.length > 0) || familyPackages.length > 0;

  // ── Coverage blocks — enforced order per spec ──
  const coverages: any[] = [];

  // 1. Main member funeral expense (always required)
  coverages.push(buildMainMemberCoverage(mainCoverAmount, mainEscalation, isFixed));

  if (!isFixed) {
    // 2. Family supporter (optional — TCS only)
    // Requires at least one dependent or family package to be present.
    const familySupporterEnabled = parseAnswer(answers['optional_benefits.main_family_supporter']) === true;
    if (familySupporterEnabled && hasAnyFamilyMembers) {
      const monthlyAmount = Number(parseAnswer(answers['optional_benefits.main_family_supporter_amount']) || 0);
      const months = parsePeriodMonths(answers['optional_benefits.main_family_supporter_period']);
      const familySupporter = buildFamilySupporterCoverage(monthlyAmount, months);
      if (familySupporter) coverages.push(familySupporter);
    }

    // 3. Cash back (optional — TCS only)
    const cashBackEnabled = parseAnswer(answers['optional_benefits.main_cashback']) === true;
    if (cashBackEnabled) {
      coverages.push(buildCashBackCoverage(mainCoverAmount));
    }
  }

  // 4. Family package coverages — one FAMILYPACKAGE block per package, each with its own cover amount
  const { coverages: fpCoverages, memberPackageMap } = buildAllFamilyPackages(familyPackages, isFixed);
  coverages.push(...fpCoverages);

  if (!isFixed) {
    // 5. Waiver of premium (optional — TCS only) — CurrentAmt = main cover amount
    // Requires at least one dependent or family package to be present.
    const waiverEnabled = parseAnswer(answers['optional_benefits.main_premium_waiver']) === true;
    if (waiverEnabled && hasAnyFamilyMembers) {
      const waiverMonths = parsePeriodMonths(answers['optional_benefits.main_premium_waiver_period']);
      const waiver = buildWaiverCoverage(waiverMonths, mainCoverAmount);
      if (waiver) coverages.push(waiver);
    }
  }

  // ── Main member party ──
  const gender = getGenderEnum(identity.sex || identity.gender);
  const mainMemberAge = computeAge(identity.date_of_birth);
  const initials = getInitials(identity.first_name);
  const birthDate = parseDate(identity.date_of_birth);

  const mainMemberParty: PartyBlock = {
    id: 'MAINMEMBER',
    GovtID: identity.id_number || '',
    GovtIDTC: OLIF_ENUMS.GovtIDTC,
    IDReferenceNo: (identity.cis_number || apiMetadata.cisNumber) ? [identity.cis_number || apiMetadata.cisNumber] : [],
    IDReferenceType: (identity.cis_number || apiMetadata.cisNumber) ? [OLIF_ENUMS.IDRefType] : [],
    PrefComm: OLIF_ENUMS.PrefComm,
    ...(email ? { EMailAddress: [{ EMailType: OLIF_ENUMS.EMailType, AddrLine: email }] } : {}),
    ...(phone ? { Phone: [{ PhoneTypeCode: OLIF_ENUMS.PhoneType, PhoneValue: phone }] } : {}),
    Person: {
      FirstName: identity.first_name || '',
      LastName: identity.last_name || '',
      Initials: initials,
      Title: identity.title || '',
      Gender: gender,
      BirthDate: birthDate,
      Age: mainMemberAge,
      SmokerStat: OLIF_ENUMS.SmokerStat,
      HighestEducationLevel: OLIF_ENUMS.Education,
      Occupation: answers['employment_details.occupation'] || '',
      MarStat: { tc: 0, value: answers['personal_details.marital_status'] || 'SINGLE' },
      NetIncomeAmt: 0,
    },
  };

  // ── Main member relation ──
  const mainMemberRelation: RelationBlock = {
    id: 'MAINMEMBER',
    RelationDescription: OLIF_ENUMS.RelDesc.SELF,
    RelationRoleCode: OLIF_ENUMS.RelRole.OWNER,
  };

  // ── Build payload skeleton ──
  const payload: QuotePayload = {
    oLifE: [
      {
        Holding: [
          {
            Arrangement: [{ ArrType: arrType }],
            Policy: [
              {
                CarrierAdminSystem: 'TCS_BaNCS',
                ProductCode: productCode,
                PolNumber: '',
                ProductVersionCode: '1',
                PaymentMode: OLIF_ENUMS.PayMode,
                Life: { Coverage: coverages },
                RequirementInfo: [{ FulfilledDate: formatDate(new Date()) }],
                ApplicationInfo: {
                  PrefLanguage: OLIF_ENUMS.PrefLang,
                  DistributionChannelCode: params.distributionChannelCode || 'NEDNAM',
                  UserCode: userCode,
                },
              },
            ],
          },
        ],
        Party: [mainMemberParty],
        Relation: [mainMemberRelation],
        FormInstance: [
          {
            FormResponse: [
              {
                QuestionNumber: '15',
                QuestionText: 'WaitingPeriod',
                ResponseCode: 0,
                // ResponseData 2 = "Yes" (has cancelled previous policy — waiting period waived)
                // ResponseData 1 = "No"  (no previous policy — full waiting period applies)
                ResponseData: (
                  parseAnswer(answers['previous_policy.has_cancelled_previous_policy']) === true ||
                  parseAnswer(answers['previous_policy_check.cancelled_previous_policy']) === 'yes'
                ) ? '2' : '1',
                ResponseText: (
                  parseAnswer(answers['previous_policy.has_cancelled_previous_policy']) === true ||
                  parseAnswer(answers['previous_policy_check.cancelled_previous_policy']) === 'yes'
                ) ? 'Yes' : 'No',
              },
            ],
          },
        ],
      },
    ],
  };

  // ── 6. Dependent Coverage, Party, Relation blocks (DEPENDENT* / DEPDOMESTICWORKER*) ──
  // Domestic workers are not valid for Fixed products — filter them out defensively.
  const eligibleDeps = isFixed
    ? (depRows ?? []).filter((d: Record<string, unknown>) => !isDomesticWorker(d))
    : (depRows ?? []);
  if (eligibleDeps.length > 0) {
    const deps = buildDependentArrays(eligibleDeps, email || undefined);
    mergeDependentArraysIntoPayload(payload, deps);
  }

  // ── Family package member Party and Relation blocks (IMMPCKLIFE*) ──
  if (memberPackageMap.length > 0) {
    const oLifE = payload.oLifE[0]!;
    for (const { memberIndex, packageId, member } of memberPackageMap) {
      if (!member) continue;
      oLifE.Party.push(buildFamilyPackageMemberParty(member, memberIndex, email || undefined));
      oLifE.Relation.push(buildFamilyPackageMemberRelation(member, memberIndex, packageId));
    }
  }

  return payload;
}

export default buildGenerateQuotePayload;
