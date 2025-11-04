/**
 * Identity Data Normalization Utilities
 * 
 * Standardizes identity data format across AWS and Agent verification sources:
 * - Sex: "M" | "F" | "Other"
 * - Nationality: ISO 3166-1 alpha-2 codes (NA, ZA, etc.)
 * - Names: Title Case with special handling for prefixes
 * - ID Numbers: No spaces or special characters
 */

/**
 * ISO 3166-1 alpha-2 country code mapping
 * Includes country names and adjective forms
 */
const NATIONALITY_MAP: Record<string, string> = {
  // Namibia
  'NAMIBIA': 'NA',
  'NAMIBIAN': 'NA',
  'NA': 'NA',
  
  // South Africa
  'SOUTH AFRICA': 'ZA',
  'SOUTH AFRICAN': 'ZA',
  'SOUTHAFRICAN': 'ZA',
  'RSA': 'ZA',
  'ZA': 'ZA',
  
  // Botswana
  'BOTSWANA': 'BW',
  'MOTSWANA': 'BW',
  'BATSWANA': 'BW',
  'BW': 'BW',
  
  // Zimbabwe
  'ZIMBABWE': 'ZW',
  'ZIMBABWEAN': 'ZW',
  'ZW': 'ZW',
  
  // Angola
  'ANGOLA': 'AO',
  'ANGOLAN': 'AO',
  'AO': 'AO',
  
  // Mozambique
  'MOZAMBIQUE': 'MZ',
  'MOÇAMBIQUE': 'MZ',
  'MOZAMBICAN': 'MZ',
  'MZ': 'MZ',
  
  // Zambia
  'ZAMBIA': 'ZM',
  'ZAMBIAN': 'ZM',
  'ZM': 'ZM',
  
  // Malawi
  'MALAWI': 'MW',
  'MALAWIAN': 'MW',
  'MW': 'MW',
  
  // Tanzania
  'TANZANIA': 'TZ',
  'TANZANIAN': 'TZ',
  'TZ': 'TZ',
  
  // Kenya
  'KENYA': 'KE',
  'KENYAN': 'KE',
  'KE': 'KE',
  
  // Uganda
  'UGANDA': 'UG',
  'UGANDAN': 'UG',
  'UG': 'UG',
  
  // Democratic Republic of Congo
  'DEMOCRATIC REPUBLIC OF CONGO': 'CD',
  'DEMOCRATIC REPUBLIC OF THE CONGO': 'CD',
  'DRC': 'CD',
  'CONGO (DRC)': 'CD',
  'CONGOLESE': 'CD',
  'CD': 'CD',
  
  // Republic of Congo
  'REPUBLIC OF CONGO': 'CG',
  'CONGO': 'CG',
  'CG': 'CG',
  
  // Nigeria
  'NIGERIA': 'NG',
  'NIGERIAN': 'NG',
  'NG': 'NG',
  
  // Ghana
  'GHANA': 'GH',
  'GHANAIAN': 'GH',
  'GH': 'GH',
  
  // United Kingdom
  'UNITED KINGDOM': 'GB',
  'UK': 'GB',
  'BRITAIN': 'GB',
  'BRITISH': 'GB',
  'GB': 'GB',
  
  // United States
  'UNITED STATES': 'US',
  'UNITED STATES OF AMERICA': 'US',
  'USA': 'US',
  'AMERICAN': 'US',
  'US': 'US',
  
  // Germany
  'GERMANY': 'DE',
  'GERMAN': 'DE',
  'DE': 'DE',
  
  // France
  'FRANCE': 'FR',
  'FRENCH': 'FR',
  'FR': 'FR',
  
  // Portugal
  'PORTUGAL': 'PT',
  'PORTUGUESE': 'PT',
  'PT': 'PT',
  
  // Netherlands
  'NETHERLANDS': 'NL',
  'DUTCH': 'NL',
  'NL': 'NL',
  
  // China
  'CHINA': 'CN',
  'CHINESE': 'CN',
  'CN': 'CN',
  
  // India
  'INDIA': 'IN',
  'INDIAN': 'IN',
  'IN': 'IN',
  
  // Pakistan
  'PAKISTAN': 'PK',
  'PAKISTANI': 'PK',
  'PK': 'PK',
};

/**
 * Name prefixes that should remain lowercase (unless first word)
 */
const LOWERCASE_PREFIXES = ['de', 'van', 'von', 'der', 'du', 'le', 'la', 'di', 'da'];

/**
 * Normalize sex/gender to single letter code
 * @param input - Any variation of sex/gender value
 * @returns 'M' | 'F' | 'Other' | null
 */
export function normalizeSex(input: string | null | undefined): 'M' | 'F' | 'Other' | null {
  if (!input) return null;
  
  const normalized = input.trim().toUpperCase();
  
  if (normalized === 'M' || normalized === 'MALE' || normalized === 'MAN') {
    return 'M';
  }
  
  if (normalized === 'F' || normalized === 'FEMALE' || normalized === 'WOMAN') {
    return 'F';
  }
  
  if (normalized === 'OTHER' || normalized === 'X' || normalized === 'NON-BINARY' || normalized === 'NONBINARY') {
    return 'Other';
  }
  
  // If unrecognized, return as-is but log warning
  console.warn(`[normalizeIdentity] Unrecognized sex value: "${input}"`);
  return 'Other';
}

/**
 * Normalize nationality to ISO 3166-1 alpha-2 code
 * @param input - Country name, adjective, or ISO code
 * @returns ISO 3166-1 alpha-2 code or original value if not found
 */
export function normalizeNationality(input: string | null | undefined): string | null {
  if (!input) return null;
  
  const normalized = input.trim().toUpperCase().replace(/[.,]/g, '');
  
  // Check if it's in our mapping
  if (NATIONALITY_MAP[normalized]) {
    return NATIONALITY_MAP[normalized];
  }
  
  // If it's already a 2-letter code, return as-is
  if (/^[A-Z]{2}$/.test(normalized)) {
    return normalized;
  }
  
  // Not found in mapping, log warning and return original
  console.warn(`[normalizeIdentity] Unknown nationality: "${input}" - keeping as-is`);
  return input.trim();
}

/**
 * Convert name to Title Case with special handling for prefixes
 * @param name - Name in any casing
 * @returns Name in Title Case
 */
export function normalizeNameToTitleCase(name: string | null | undefined): string | null {
  if (!name) return null;
  
  const trimmed = name.trim();
  if (!trimmed) return null;
  
  // Split on spaces and process each word
  const words = trimmed.split(/\s+/);
  const titleCased = words.map((word, index) => {
    const lower = word.toLowerCase();
    
    // Keep prefixes lowercase unless it's the first word
    if (index > 0 && LOWERCASE_PREFIXES.includes(lower)) {
      return lower;
    }
    
    // Title case: capitalize first letter, lowercase rest
    return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
  });
  
  return titleCased.join(' ');
}

/**
 * Normalize ID number by removing spaces and special characters
 * @param idNumber - ID number in any format
 * @returns ID number with no spaces or special characters
 */
export function normalizeIdNumber(idNumber: string | null | undefined): string | null {
  if (!idNumber) return null;
  
  // Remove spaces, hyphens, and other common separators
  return idNumber.replace(/[\s\-_.]/g, '').trim();
}

/**
 * Normalize a complete identity data object
 * @param data - Identity data with any format
 * @returns Normalized identity data
 */
export function normalizeIdentityData<T extends {
  firstName?: string | null | undefined;
  middleName?: string | null | undefined;
  lastName?: string | null | undefined;
  sex?: string | null | undefined;
  nationality?: string | null | undefined;
  idNumber?: string | null | undefined;
  [key: string]: any;
}>(data: T): T {
  return {
    ...data,
    firstName: data.firstName !== undefined && data.firstName !== null 
      ? normalizeNameToTitleCase(data.firstName) ?? data.firstName 
      : data.firstName,
    middleName: data.middleName !== undefined && data.middleName !== null 
      ? normalizeNameToTitleCase(data.middleName) ?? data.middleName 
      : data.middleName,
    lastName: data.lastName !== undefined && data.lastName !== null 
      ? normalizeNameToTitleCase(data.lastName) ?? data.lastName 
      : data.lastName,
    sex: data.sex !== undefined && data.sex !== null 
      ? normalizeSex(data.sex) ?? data.sex 
      : data.sex,
    nationality: data.nationality !== undefined && data.nationality !== null 
      ? normalizeNationality(data.nationality) ?? data.nationality 
      : data.nationality,
    idNumber: data.idNumber !== undefined && data.idNumber !== null 
      ? normalizeIdNumber(data.idNumber) ?? data.idNumber 
      : data.idNumber,
  } as T;
}

