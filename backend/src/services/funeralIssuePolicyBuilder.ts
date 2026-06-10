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
import { isDomesticWorker } from './payloadTemplateResolver';

// ── Enums ──

const OLIF_ENUMS = {
  GovtIDTC: { tc: 25, value: 'OLI_GOVTID_IDNUM' },
  IDRefType: { tc: 35, value: 'OLI_IDREFTYPE_CUSTNUM' },
  EMailType: { tc: 5, value: 'OLI_EMAIL_PRIMARY' },
  PhoneType: { tc: 26, value: 'OLI_PHONETYPE_PRIMARY' },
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
    current:      { tc: 2, value: 'OLI_BANKACCT_CHECKING' },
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
 * Returns the {tc, value} enum object for a bank account type.
 * tc 1 = savings, tc 2 = current/cheque.
 * Defaults to current/cheque if the value is unrecognised.
 */
function getBankAcctType(accountType: string | undefined | null): { tc: number; value: string } {
  const t = String(accountType ?? '').toLowerCase().trim();
  if (t === 'savings') return OLIF_ENUMS.BankAcctType.savings;
  if (t === 'transmission') return OLIF_ENUMS.BankAcctType.transmission;
  return OLIF_ENUMS.BankAcctType.current;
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
  const addressBase = row.address_line_1 || row.street_name || '';
  const line1 = [row.street_number, addressBase].filter(Boolean).join(' ');
  const line2 = [
    row.unit_number ? `Unit ${row.unit_number}` : null,
    row.building_name,
    row.address_line_2,
  ].filter(Boolean).join(', ');
  return {
    AddressTypeCode: type === 'POSTAL' ? OLIF_ENUMS.AddrType.MAILING : OLIF_ENUMS.AddrType.HOME,
    Line1: line1,
    Line2: line2,
    Line3: '',
    Line4: row.suburb || row.city || '',
    AddressState: row.region,
    Zip: row.postal_code || '',
  };
}


// ── Main Builder ──

export async function buildIssuePolicyPayload(params: {
  applicationId: number;
  productCode: string;
  agentUserCode: string;
}): Promise<IssuePolicyOLifEPayload> {
  const { applicationId, productCode } = params;

  // ── Detect fixed-premium product ──
  const isFixed = ['4229', '4232'].includes(productCode);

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

  const phone: string = (contact?.mobile_country_code && contact?.mobile_number)
    ? `${contact.mobile_country_code}${contact.mobile_number}`
    : (contact?.mobile_number ||
      answers['contact_details.cell_phone'] ||
      answers['personal_details.cell_phone'] ||
      answers['contact_details.phone'] || '');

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
    ...(phone ? { Phone: [{ PhoneTypeCode: OLIF_ENUMS.PhoneType, PhoneValue: phone }] } : {}),
    ...(builtAddresses.length > 0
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
    id: 'BENEFICIARYMAINMEMBER',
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
  // RelationKey links each beneficiary back to the corresponding DEPDOMESTICWORKER{N}
  // from the GenQuote payload, using the same index N.
  // Domestic workers are not valid for Fixed products — skip the loop entirely for isFixed.
  const dwBenParties: IssuePolicyOLifEParty[] = [];
  const dwBenRelations: Array<{
    id: string;
    RelationKey: { value: string };
    RelationDescription: { tc: number; value: string };
    RelationRoleCode: { tc: number; value: string };
  }> = [];

  if (!isFixed) {
    let dwBenIndex = 1;
    for (const dep of (depRows as Record<string, unknown>[])) {
      if (!isDomesticWorker(dep)) continue;
      const dwNum = dwBenIndex++;
      const id = `BENEFICIARYDOMESTICWORKER${dwNum}`;
      const dwBenFirstName: string = String(dep.beneficiary_first_name || '');
      const dwBenLastName: string = String(dep.beneficiary_last_name || '');
      const dwBenDob: string = parseDate(String(dep.beneficiary_date_of_birth || ''));
      const dwBenIdNumber: string = String(dep.beneficiary_id_number || '');
      const dwBenTitle: string = String(dep.beneficiary_title || 'Mr');
      const dwBenGender = getGenderEnum(dep.beneficiary_gender != null ? String(dep.beneficiary_gender) : null);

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
        RelationKey: { value: `DEPDOMESTICWORKER${dwNum}` },
        RelationDescription: OLIF_ENUMS.RelDesc.BENEFICIARY,
        RelationRoleCode: OLIF_ENUMS.RelRole.DOMESTICWORKER_BEN,
      });
    }
  }

  // ── Banking — fixed product uses debit_order.* fields; TCS uses payment.* ──
  const rawBankName = isFixed
    ? parseAnswer(answers['debit_order.bank'])
    : parseAnswer(answers['payment.bank']);
  if (isFixed && !rawBankName) {
    const e: any = new Error('debit_order.bank is required for fixed funeral cover');
    e.status = 400;
    e.code = 'debit_order_bank_required';
    throw e;
  }
  const bankName: string = rawBankName || '';
  const rawAccountNumber = isFixed
    ? parseAnswer(answers['debit_order.account_number'])
    : parseAnswer(answers['payment.account_number']);
  if (isFixed && !rawAccountNumber) {
    const e: any = new Error('debit_order.account_number is required for fixed funeral cover');
    e.status = 400;
    e.code = 'debit_order_account_number_required';
    throw e;
  }
  const accountNumber: string = rawAccountNumber || '';
  const rawAccountType = isFixed
    ? parseAnswer(answers['debit_order.account_type'])
    : parseAnswer(answers['payment.account_type']);
  if (isFixed && !rawAccountType) {
    const e: any = new Error('debit_order.account_type is required for fixed funeral cover');
    e.status = 400;
    e.code = 'debit_order_account_type_required';
    throw e;
  }
  const accountType: string = rawAccountType || 'current';
  const rawBranchCode = isFixed
    ? parseAnswer(answers['debit_order.branch'])
    : parseAnswer(answers['payment.branch']);
  if (isFixed && !rawBranchCode) {
    const e: any = new Error('debit_order.branch is required for fixed funeral cover');
    e.status = 400;
    e.code = 'debit_order_branch_required';
    throw e;
  }
  const branchCode: string = rawBranchCode || '';

  // ── Debit order ──
  const rawDeductionDate: string = String(
    isFixed
      ? (parseAnswer(answers['debit_order.deduction_date']) ?? '')
      : (parseAnswer(answers['payment.deduction_date']) ?? '')
  );

  const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const today = formatDate(now);

  // Strict validation: deduction date must be a valid ISO date within today→today+60
  if (!ISO_DATE_RE.test(rawDeductionDate)) {
    const e: any = new Error('Debit order date is required and must be a valid date (YYYY-MM-DD)');
    e.status = 400;
    e.code = 'debit_order_date_required';
    throw e;
  }
  const chosenDate = new Date(rawDeductionDate);
  chosenDate.setHours(0, 0, 0, 0);
  const maxAllowed = new Date(now);
  maxAllowed.setDate(maxAllowed.getDate() + 60);
  if (chosenDate < now || chosenDate > maxAllowed) {
    const e: any = new Error('Debit order date must be between today and 60 days from now');
    e.status = 400;
    e.code = 'debit_order_date_out_of_range';
    throw e;
  }

  const deductionDay = chosenDate.getDate();

  return {
    OLifE: [
      {
        Holding: [
          {
            Banking: {
              BankBranchName: branchCode,
              BankName: bankName,
              AccountNumber: accountNumber,
              BankAcctType: getBankAcctType(accountType),
              id: 'BANKINGDETAILS',
            },
            Arrangement: [{ DayOfMonth: deductionDay }],
            Policy: [
              {
                CarrierAdminSystem: OLIF_ENUMS.CarrierAdminSystem,
                EffDate: today,
                RequirementInfo: [{ FulfilledDate: today }],
                ApplicationInfo: {
                  TrackingID: trackingId,
                  DistributionChannelCode: OLIF_ENUMS.DistributionChannelCode,
                  UserCode: params.agentUserCode,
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
            id: 'BENEFICIARYMAINMEMBER',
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
              { QuestionNumber: '15', QuestionText: 'WaitingPeriod',                 ResponseCode: 0,
                ResponseData: (
                  parseAnswer(answers['previous_policy.has_cancelled_previous_policy']) === true ||
                  parseAnswer(answers['previous_policy_check.cancelled_previous_policy']) === 'yes'
                ) ? '2' : '1',
                ResponseText: (
                  parseAnswer(answers['previous_policy.has_cancelled_previous_policy']) === true ||
                  parseAnswer(answers['previous_policy_check.cancelled_previous_policy']) === 'yes'
                ) ? 'Yes' : 'No' },
            ],
          },
        ],
      },
    ],
  };
}
