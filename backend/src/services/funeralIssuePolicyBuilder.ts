/**
 * Funeral Issue Policy Payload Builder
 *
 * Builds the OLifE JSON payload for Nedbank Issue Policy API programmatically.
 * Replaces the inline construction in funeral.ts with a structured, typed builder.
 */

import { applications as QApplications } from '../queries';
import { getIdentityDetailsByUserId } from '../queries/identities';
import { getContactDetailsForIntegration } from '../queries/contactDetails';
import { getAddressesByUserId } from '../queries/addresses';
import type { AddressRow } from '../queries/addresses';
import type { IssuePolicyOLifEPayload, IssuePolicyOLifEParty } from '../types/nedbank/funeral.types';

// ── Enums ──

const OLIF_ENUMS = {
  GovtIDTC: { tc: 25, value: 'OLI_GOVTID_IDNUM' },
  IDRefType: { tc: 35, value: 'OLI_IDREFTYPE_CUSTNUM' },
  EMailType: { tc: 5, value: 'OLI_EMAIL_PRIMARY' },
  Gender: {
    MALE: { tc: 1, value: 'OLI_GENDER_MALE' },
    FEMALE: { tc: 2, value: 'OLI_GENDER_FEMALE' },
  },
  PrefComm: {
    EMAIL: { tc: 3, value: 'OLI_PREFCOMM_EMAIL' },
    MAIL:  { tc: 4, value: 'OLI_PREFCOMM_MAIL' },
  },
  AddrType: {
    MAILING: { tc: 17, value: 'OLI_ADTYPE_MAILING' },
    HOME:    { tc: 1,  value: 'OLI_ADTYPE_HOME' },
  },
  RelDesc: {
    SELF:        { tc: 91, value: 'OLI_RELDESC_SELF' },
    BENEFICIARY: { tc: 4,  value: '' },
  },
  RelRole: {
    OWNER:                  { tc: 8,   value: 'OLI_REL_OWNER' },
    BENEFICIARY:            { tc: 34,  value: 'OLI_REL_BENEFICIARY' },
    PAYER:                  { tc: 31,  value: 'OLI_REL_PAYER' },
    DOMESTICWORKER_BEN:     { tc: 990, value: 'OLI_REL_DOMESTICWORKER' },
  },
  BankAcctType: {
    current:      { tc: 2, value: 'OLI_BANKACCT_CHEQUE' },
    savings:      { tc: 1, value: 'OLI_BANKACCT_SAVINGS' },
    transmission: { tc: 3, value: 'OLI_BANKACCT_TRANSMISSION' },
  },
  DistributionChannelCode: 'NEDNAM',
  CarrierAdminSystem: 'TCS_BaNCS',
} as const;

// ── Helpers ──

function getGenderEnum(gender: string | undefined | null): { tc: number; value: string } {
  const g = String(gender ?? '').trim().toUpperCase();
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
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) age--;
  return Math.max(0, age);
}

function getInitials(firstName: string | undefined | null): string {
  if (!firstName) return '';
  return firstName.split(/\s+/).map((n) => n.charAt(0).toUpperCase()).join('');
}

function formatDate(date: Date): string {
  return date.toISOString().split('T')[0]!;
}

function parseDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? String(dateStr) : formatDate(d);
}

/**
 * Returns the plain string enum value for a bank account type.
 * The Issue Policy API expects BankAcctType as a plain string, not a {tc, value} object.
 * Defaults to current/cheque if the value is unrecognised.
 */
function getBankAcctTypeString(accountType: string | undefined | null): string {
  const t = String(accountType ?? '').toLowerCase().trim();
  if (t === 'savings') return OLIF_ENUMS.BankAcctType.savings.value;
  if (t === 'transmission') return OLIF_ENUMS.BankAcctType.transmission.value;
  return OLIF_ENUMS.BankAcctType.current.value;
}

/**
 * Calculates the next calendar date that falls on the given day-of-month.
 * - Pass 0 for "Last Day of Month" (DayOfMonth value sent to Nedbank is 0).
 * - For day 1-31: find the next occurrence from today (inclusive if today matches).
 */
function nextEffectiveDate(deductionDay: number): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Last day of month — use 0 as DayOfMonth per Nedbank spec
  if (deductionDay === 0) {
    // Policy starts on the last day of the current month
    const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0);
    if (lastDay >= today) return formatDate(lastDay);
    // Already past — use last day of next month
    return formatDate(new Date(today.getFullYear(), today.getMonth() + 2, 0));
  }

  // Try this month first
  const thisMonth = new Date(today.getFullYear(), today.getMonth(), deductionDay);
  if (thisMonth >= today) return formatDate(thisMonth);

  // Move to next month
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, deductionDay);
  return formatDate(nextMonth);
}

/**
 * Parse stored answers (JSON.stringify-encoded) back to their original type.
 */
function parseAnswer(val: any): any {
  if (val === null || val === undefined) return null;
  try { return JSON.parse(String(val)); } catch { return val; }
}

// Auto-generated Nedbank email pattern: info+{userId}@nedbank.com.na
const AUTO_EMAIL_RE = /^info\+\d+@nedbank\.com\.na$/i;

/**
 * Determine the preferred communication method.
 * Auto-generated emails always default to MAIL.
 * Otherwise: EMAIL when allow_email is set, else MAIL.
 */
function getPrefComm(email: string, allowEmail: number | boolean | null | undefined) {
  if (AUTO_EMAIL_RE.test(email)) return OLIF_ENUMS.PrefComm.MAIL;
  if (allowEmail) return OLIF_ENUMS.PrefComm.EMAIL;
  return OLIF_ENUMS.PrefComm.MAIL;
}

/**
 * Build a single OLI Address block from a DB AddressRow.
 */
function buildAddressBlock(row: AddressRow, type: 'POSTAL' | 'RESIDENTIAL') {
  const line1 = row.address_line_1 || [row.street_number, row.street_name].filter(Boolean).join(' ');
  const line2 = row.address_line_2 || row.unit_number || row.building_name || '';
  return {
    AddressTypeCode: type === 'POSTAL' ? OLIF_ENUMS.AddrType.MAILING : OLIF_ENUMS.AddrType.HOME,
    Line1: line1,
    Line2: line2,
    Line3: '',
    Line4: row.suburb || '',
    AddressState: row.region,
    Zip: row.postal_code || '',
  };
}

/**
 * Returns true if a dependant row is a domestic worker.
 */
function isDomesticWorker(dep: any): boolean {
  const rel = String(dep?.relationship_to_you || dep?.relationship || '').toLowerCase();
  return rel === 'domestic_worker' || rel === 'employee';
}

// ── Main Builder ──

export async function buildIssuePolicyPayload(params: {
  applicationId: number;
  productCode: string;
}): Promise<IssuePolicyOLifEPayload> {
  const { applicationId } = params;

  // ── Step 1: Fetch flat answers + metadata ──
  const [answerRows, metaRows] = await Promise.all([
    QApplications.getApplicationAnswers(applicationId),
    QApplications.getApplicationMetadata(applicationId),
  ]);

  const answers: Record<string, any> = {};
  for (const row of answerRows) {
    answers[row.field_key] = row.field_value;
  }

  const apiMetadata = metaRows?.[0]?.api_metadata ? JSON.parse(metaRows[0].api_metadata) : {};
  const userId = metaRows?.[0]?.user_id;

  // Tracking ID — saved during generate-quote-for-application
  const trackingId: string = String(
    apiMetadata.trackingID ||
    apiMetadata.quoteReferenceNumber ||
    parseAnswer(answers['review_quote.tracking_id']) ||
    ''
  );

  if (!trackingId) {
    throw new Error('No tracking ID found in api_metadata. Generate a quote first.');
  }

  // ── Step 2: Fetch identity, contact, addresses, and section data in parallel ──
  const [identityRows, contactRows, addressRows, depRows] = userId
    ? await Promise.all([
        getIdentityDetailsByUserId(userId),
        getContactDetailsForIntegration(userId),
        getAddressesByUserId(userId),
        QApplications.getApplicationSection(applicationId, 'dependants').catch(() => [] as any[]),
      ])
    : [[], [], [], []];

  const identity = (identityRows as any[])[0] ?? {};
  const contact = (contactRows as any[])[0] ?? {};

  // ── Main member derived values ──
  const gender = getGenderEnum(identity.sex || identity.gender);
  const mainAge = computeAge(identity.date_of_birth);
  const mainInitials = getInitials(identity.first_name);
  const mainBirthDate = parseDate(identity.date_of_birth);
  const cisNumber: string | null = identity.cis_number || apiMetadata.cisNumber || null;

  const email: string =
    contact?.email ||
    contact?.email_address ||
    answers['contact_details.email_address'] ||
    answers['personal_details.email'] ||
    '';

  // ── PrefComm + Address ──
  let prefComm = getPrefComm(email, contact?.allow_email);
  const addressRowsTyped = (addressRows as AddressRow[]);
  const postalRow = addressRowsTyped.find((a) => a.address_type === 'POSTAL') ?? null;
  const residentialRow = addressRowsTyped.find((a) => a.address_type === 'RESIDENTIAL') ?? null;
  const builtAddresses = [
    postalRow ? buildAddressBlock(postalRow, 'POSTAL') : null,
    residentialRow ? buildAddressBlock(residentialRow, 'RESIDENTIAL') : null,
  ].filter(Boolean);

  // Fall back to EMAIL if PrefComm is MAIL but no addresses exist
  if (prefComm.tc === OLIF_ENUMS.PrefComm.MAIL.tc && builtAddresses.length === 0) {
    prefComm = OLIF_ENUMS.PrefComm.EMAIL;
  }

  // ── MAINMEMBER Party ──
  const mainMemberParty: IssuePolicyOLifEParty = {
    id: 'MAINMEMBER',
    GovtID: identity.id_number || answers['personal_details.id_number'] || '',
    GovtIDTC: OLIF_ENUMS.GovtIDTC,
    IDReferenceNo: cisNumber ? [cisNumber] : [],
    IDReferenceType: cisNumber ? [OLIF_ENUMS.IDRefType] : [],
    PrefComm: prefComm,
    ...(email ? { EMailAddress: [{ EMailType: OLIF_ENUMS.EMailType, AddrLine: email }] } : {}),
    ...(prefComm.tc === OLIF_ENUMS.PrefComm.MAIL.tc && builtAddresses.length > 0
      ? { Address: builtAddresses as NonNullable<IssuePolicyOLifEParty['Address']> }
      : {}),
    Person: { NetIncomeAmt: 0 },
  };

  // ── BENEFICIARYMAINMEMBER Party (main member's nominated beneficiary) ──
  const benFirstName: string = parseAnswer(answers['beneficiary.beneficiary_first_name']) || '';
  const benLastName: string = parseAnswer(answers['beneficiary.beneficiary_last_name']) || '';
  const benDob: string = parseDate(parseAnswer(answers['beneficiary.beneficiary_date_of_birth']));
  const benIdNumber: string = parseAnswer(answers['beneficiary.beneficiary_id_number']) || '';
  const benTitle: string = parseAnswer(answers['beneficiary.beneficiary_title']) || 'Mr';
  const benGender = getGenderEnum(parseAnswer(answers['beneficiary.beneficiary_gender']));

  const beneficiaryMainMemberParty: IssuePolicyOLifEParty = {
    id: 'BENEFICIARY',
    GovtID: benIdNumber,
    GovtIDTC: OLIF_ENUMS.GovtIDTC,
    IDReferenceNo: [],
    IDReferenceType: [],
    Person: {
      FirstName: benFirstName,
      LastName: benLastName,
      Initials: getInitials(benFirstName),
      Title: benTitle,
      Gender: benGender,
      BirthDate: benDob,
      Age: computeAge(benDob),
      NetIncomeAmt: 0,
    },
  };

  // ── ACCOUNTHOLDER Party (same as main member — per business rule) ──
  const accountHolderParty: IssuePolicyOLifEParty = {
    id: 'ACCOUNTHOLDER',
    GovtID: identity.id_number || answers['personal_details.id_number'] || '',
    GovtIDTC: OLIF_ENUMS.GovtIDTC,
    IDReferenceNo: [],
    IDReferenceType: [],
    Person: {
      FirstName: identity.first_name || '',
      LastName: identity.last_name || '',
      Initials: mainInitials,
      Title: identity.title || '',
      Gender: gender,
      BirthDate: mainBirthDate,
      Age: mainAge,
      NetIncomeAmt: 0,
    },
  };

  // ── BENEFICIARYDOMESTICWORKER{N} Parties — one per domestic worker dependant ──
  const dwBenParties: IssuePolicyOLifEParty[] = [];
  const dwBenRelations: Array<{
    id: string;
    RelationDescription: { tc: number; value: string };
    RelationRoleCode: { tc: number; value: string };
  }> = [];

  let dwBenIndex = 1;
  for (const dep of (depRows as any[])) {
    if (!isDomesticWorker(dep)) continue;
    const id = `BENEFICIARYDOMESTICWORKER${dwBenIndex++}`;
    const dwBenFirstName: string = dep.beneficiary_first_name || '';
    const dwBenLastName: string = dep.beneficiary_last_name || '';
    const dwBenDob: string = parseDate(dep.beneficiary_date_of_birth);
    const dwBenIdNumber: string = dep.beneficiary_id_number || '';
    const dwBenTitle: string = dep.beneficiary_title || 'Mr';
    const dwBenGender = getGenderEnum(dep.beneficiary_gender ?? null);

    dwBenParties.push({
      id,
      GovtID: dwBenIdNumber,
      GovtIDTC: OLIF_ENUMS.GovtIDTC,
      IDReferenceNo: [],
      IDReferenceType: [],
      Person: {
        FirstName: dwBenFirstName,
        LastName: dwBenLastName,
        Initials: getInitials(dwBenFirstName),
        Title: dwBenTitle,
        Gender: dwBenGender,
        BirthDate: dwBenDob,
        Age: computeAge(dwBenDob),
        NetIncomeAmt: 0,
      },
    });

    dwBenRelations.push({
      id,
      RelationDescription: OLIF_ENUMS.RelDesc.BENEFICIARY,
      RelationRoleCode: OLIF_ENUMS.RelRole.DOMESTICWORKER_BEN,
    });
  }

  // ── Banking ──
  const bankName: string = parseAnswer(answers['payment.bank']) || '';
  const accountNumber: string = parseAnswer(answers['payment.account_number']) || '';
  const accountType: string = parseAnswer(answers['payment.account_type']) || 'current';
  const branchCode: string = parseAnswer(answers['payment.branch']) || '';

  // ── Debit order ──
  const rawDeductionDay = parseAnswer(answers['payment.deduction_date']);
  const deductionDay = rawDeductionDay === 'last' || rawDeductionDay === '0'
    ? 0
    : (parseInt(String(rawDeductionDay ?? '1'), 10) || 1);

  // EffDate must always be the first day of the next calendar month — not the deduction day.
  const now = new Date();
  const effDate = formatDate(new Date(now.getFullYear(), now.getMonth() + 1, 1));
  const today = formatDate(now);

  return {
    OLifE: [
      {
        Holding: [
          {
            Banking: {
              BankBranchName: branchCode,
              BankName: bankName,
              AccountNumber: accountNumber,
              BankAcctType: getBankAcctTypeString(accountType),
              id: 'BANKINGDETAILS',
            },
            Arrangement: [{ DayOfMonth: deductionDay }],
            Policy: [
              {
                CarrierAdminSystem: OLIF_ENUMS.CarrierAdminSystem,
                EffDate: effDate,
                RequirementInfo: [{ FulfilledDate: today }],
                ApplicationInfo: {
                  TrackingID: trackingId,
                  DistributionChannelCode: OLIF_ENUMS.DistributionChannelCode,
                },
              },
            ],
          },
        ],
        Party: [mainMemberParty, beneficiaryMainMemberParty, accountHolderParty, ...dwBenParties],
        Relation: [
          {
            id: 'MAINMEMBER',
            RelationDescription: OLIF_ENUMS.RelDesc.SELF,
            RelationRoleCode: OLIF_ENUMS.RelRole.OWNER,
          },
          {
            id: 'BENEFICIARY',
            RelationDescription: OLIF_ENUMS.RelDesc.BENEFICIARY,
            RelationRoleCode: OLIF_ENUMS.RelRole.BENEFICIARY,
          },
          {
            id: 'ACCOUNTHOLDER',
            RelationDescription: OLIF_ENUMS.RelDesc.SELF,
            RelationRoleCode: OLIF_ENUMS.RelRole.PAYER,
          },
          ...dwBenRelations,
        ],
        FormInstance: [
          {
            FormResponse: [
              { QuestionNumber: '1',  QuestionText: 'FnaIdentityDisclosure',         ResponseCode: 0, ResponseData: '2', ResponseText: 'Yes' },
              { QuestionNumber: '2',  QuestionText: 'OtherPolicy',                   ResponseCode: 0, ResponseData: '2', ResponseText: 'Yes' },
              { QuestionNumber: '4',  QuestionText: 'TermUnderstood',                ResponseCode: 0, ResponseData: '2', ResponseText: 'Yes' },
              { QuestionNumber: '5',  QuestionText: 'ProductUnderstood',             ResponseCode: 0, ResponseData: '2', ResponseText: 'Yes' },
              { QuestionNumber: '6',  QuestionText: 'DependantsNeedAssistance',      ResponseCode: 0, ResponseData: '2', ResponseText: 'Yes' },
              { QuestionNumber: '7',  QuestionText: 'InformInternalOffers',          ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '8',  QuestionText: 'InformExternalOffers',          ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '9',  QuestionText: 'ContactbyResearchers',          ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '10', QuestionText: 'PreferredCommunicationMethodId',ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '11', QuestionText: 'OtherCommunicationMethod',      ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '12', QuestionText: 'HasBankAccount',                ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '13', QuestionText: 'InfoNedBankAccount',            ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '14', QuestionText: 'BankID',                        ResponseCode: 0, ResponseData: '0', ResponseText: 'NotAnswered' },
              { QuestionNumber: '15', QuestionText: 'WaitingPeriod',                 ResponseCode: 0, ResponseData: '2', ResponseText: 'Yes' },
            ],
          },
        ],
      },
    ],
  };
}
