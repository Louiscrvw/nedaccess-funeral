import { AppDataSource } from '../config/typeorm.ops';

/**
 * Dropdown Validation Service
 * 
 * Validates values against the dropdown_values table to ensure
 * data integrity for fields like country, nationality, etc.
 */

const cache = new Map<string, { values: Set<string>; expiresAt: number }>();
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

/**
 * Validate a value against a specific dropdown category
 * @param category - The dropdown category (e.g., 'country', 'bank_name')
 * @param value - The value to validate
 * @returns true if valid, false otherwise
 */
export async function validateDropdownValue(
  category: string,
  value: string
): Promise<boolean> {
  if (!value || !category) return false;

  const cacheKey = `${category}`;
  const now = Date.now();

  // Check cache first
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return cached.values.has(value);
  }

  // Fetch from database
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const rows = await AppDataSource.query(
      'SELECT value FROM dropdown_values WHERE category=@0 AND is_active=1',
      [category]
    );

    const validValues = new Set<string>(rows.map((r: any) => String(r.value || '')));

    // Cache the results
    cache.set(cacheKey, {
      values: validValues,
      expiresAt: now + CACHE_TTL,
    });

    return validValues.has(value);
  } catch (error) {
    console.error(`[Dropdown Validation] Error validating ${category}:`, error);
    return false;
  }
}

/**
 * Validate a country code
 * @param countryCode - The country code to validate (e.g., 'NA', 'ZA')
 * @returns true if valid, false otherwise
 */
export async function validateCountry(countryCode: string): Promise<boolean> {
  return validateDropdownValue('country', countryCode);
}

/**
 * Validate a nationality
 * @param nationality - The nationality to validate
 * @returns true if valid, false otherwise
 */
export async function validateNationality(nationality: string): Promise<boolean> {
  return validateDropdownValue('country', nationality);
}

/**
 * Clear the validation cache (useful for testing or after dropdown updates)
 */
export function clearValidationCache(): void {
  cache.clear();
}

/**
 * Get all valid values for a category (with caching)
 * @param category - The dropdown category
 * @returns Array of valid values
 */
export async function getValidDropdownValues(category: string): Promise<string[]> {
  const cacheKey = `${category}`;
  const now = Date.now();

  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return Array.from(cached.values);
  }

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const rows = await AppDataSource.query(
      'SELECT value FROM dropdown_values WHERE category=@0 AND is_active=1 ORDER BY sort_order',
      [category]
    );

    const validValues = new Set<string>(rows.map((r: any) => String(r.value || '')));

    cache.set(cacheKey, {
      values: validValues,
      expiresAt: now + CACHE_TTL,
    });

    return Array.from(validValues);
  } catch (error) {
    console.error(`[Dropdown Validation] Error getting values for ${category}:`, error);
    return [];
  }
}

