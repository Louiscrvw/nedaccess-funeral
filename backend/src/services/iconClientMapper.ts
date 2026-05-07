import type {
  IconClientData,
  ClientLookupResult,
  ClientLookupIdentity,
  ClientLookupContact,
  ClientLookupAddress,
  ClientLookupEmployment,
} from '../types/nedbank/funeral.types';

/** Return `undefined` instead of empty/whitespace-only strings. */
function orUndefined(val: string | undefined | null): string | undefined {
  if (!val || !val.trim()) return undefined;
  return val.trim();
}

/**
 * Parse Nedbank ICON date format "M/D/YYYY 12:00:00 AM" into "YYYY-MM-DD".
 * Returns undefined if the input is empty or unparseable.
 */
function parseIconDate(raw: string): string | undefined {
  const s = orUndefined(raw);
  if (!s) return undefined;

  const match = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!match || !match[1] || !match[2] || !match[3]) return undefined;

  const month = match[1]!.padStart(2, '0');
  const day = match[2]!.padStart(2, '0');
  const year = match[3]!;
  return `${year}-${month}-${day}`;
}

/**
 * Strip leading country code (264) from Namibian telephone numbers.
 * "264816222724" -> { countryCode: "+264", number: "816222724" }
 */
function parsePhoneNumber(raw: string): { countryCode?: string; number?: string } {
  const s = orUndefined(raw);
  if (!s) return {};

  const digits = s.replace(/\D/g, '');
  if (digits.startsWith('264') && digits.length > 9) {
    return { countryCode: '+264', number: digits.slice(3) };
  }
  return { number: digits };
}

function mapAddress(
  line1: string,
  line2: string,
  line3: string,
  city: string,
  region: string,
  postalCode: string,
  country: string,
): ClientLookupAddress | undefined {
  const addr: ClientLookupAddress = {};

  const l1 = orUndefined(line1); if (l1) addr.addressLine1 = l1;
  const l2 = orUndefined(line2); if (l2) addr.addressLine2 = l2;
  const l3 = orUndefined(line3); if (l3) addr.addressLine3 = l3;
  const c = orUndefined(city); if (c) addr.city = c;
  const r = orUndefined(region); if (r) addr.region = r;
  const pc = orUndefined(postalCode); if (pc) addr.postalCode = pc;
  const co = orUndefined(country); if (co) addr.country = co;

  const hasAnyValue = Object.keys(addr).length > 0;
  return hasAnyValue ? addr : undefined;
}

/**
 * Transform the raw ICON GetClientDetails data into the NedAccess-normalised shape.
 * Only non-empty fields are included; empty strings from ICON become undefined.
 */
export function mapIconClientToNedAccess(
  data: IconClientData,
): Omit<ClientLookupResult, 'isExistingClient'> {
  const identity: ClientLookupIdentity = {};
  const set = <K extends keyof ClientLookupIdentity>(key: K, val: ClientLookupIdentity[K]) => {
    if (val !== undefined && val !== null && val !== '') {
      identity[key] = val;
    }
  };

  set('cisNumber', orUndefined(data.cisNumber));
  set('title', orUndefined(data.title));
  set('firstName', orUndefined(data.firstName));
  set('middleName', orUndefined(data.middleName));
  set('lastName', orUndefined(data.surname));
  set('idNumber', orUndefined(data.citizenId));
  set('idType', orUndefined(data.idType));
  set('dateOfBirth', parseIconDate(data.dateOfBirth));
  set('gender', orUndefined(data.gender));
  set('nationality', orUndefined(data.nationality));
  set('countryOfCitizenship', orUndefined(data.countryOfCitizenship));
  set('countryOfBirth', orUndefined(data.countryOfBirth));
  set('countryOfResidence', orUndefined(data.countryOfResidence));
  set('maritalStatus', orUndefined(data.maritalStatus));
  if (data.multipleNationality === 'Y') identity.multipleNationality = true;
  else if (data.multipleNationality === 'N') identity.multipleNationality = false;

  const phone = parsePhoneNumber(data.telephone1);
  const contact: ClientLookupContact = {};
  if (phone.countryCode) contact.mobileCountryCode = phone.countryCode;
  if (phone.number) contact.mobileNumber = phone.number;
  const em = orUndefined(data.email); if (em) contact.email = em;

  const residential = mapAddress(
    data.streetAddressLine1,
    data.streetAddressLine2,
    data.streetAddressLine3,
    data.streetCityCode,
    data.streetStateCode,
    data.streetPostalCode,
    data.streetCountryCode,
  );

  const postal = mapAddress(
    data.postalAddressLine1,
    data.postalAddressLine2,
    data.postalAddressLine3,
    data.postalCityCode,
    data.postalStateCode || '',
    data.postalPostCode,
    data.postalCountryCode,
  );

  const employment: ClientLookupEmployment = {};
  const occ = orUndefined(data.occupation); if (occ) employment.occupation = occ;
  const emp = orUndefined(data.nameOfEmployer); if (emp) employment.employerName = emp;
  const sof = orUndefined(data.sourceOfFunds); if (sof) employment.sourceOfFunds = sof;
  const ind = orUndefined(data.industry); if (ind) employment.industry = ind;
  const mi = orUndefined(data.monthlyIncome); if (mi) employment.monthlyIncome = mi;

  const hasContact = Object.keys(contact).length > 0;
  const hasEmployment = Object.keys(employment).length > 0;
  const hasAddresses = residential || postal;

  const result: Omit<ClientLookupResult, 'isExistingClient'> = { identity };
  if (hasContact) result.contact = contact;
  if (hasAddresses) {
    const addrs: NonNullable<ClientLookupResult['addresses']> = {};
    if (residential) addrs.residential = residential;
    if (postal) addrs.postal = postal;
    result.addresses = addrs;
  }
  if (hasEmployment) result.employment = employment;

  return result;
}
