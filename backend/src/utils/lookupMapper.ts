import { dropdownValues as QDropdownValues } from '../queries';

/**
 * Lookup Mapping Utilities
 * 
 * Provides code ↔ label conversion for dropdown values.
 * Caches results to minimize database queries.
 */

// Cache for lookups: category → (code → label map)
const lookupCache = new Map<string, Map<string, string>>();

// Cache expiry time (10 minutes)
const CACHE_TTL = 10 * 60 * 1000;
const cacheTimestamps = new Map<string, number>();

/**
 * Get code→label map for a category
 * 
 * @param category - Lookup category name
 * @returns Map of codes to labels
 * 
 * @example
 * const genderMap = await getCodeToLabelMap('gender');
 * genderMap.get('M'); // "Male"
 */
export async function getCodeToLabelMap(category: string): Promise<Map<string, string>> {
  const now = Date.now();
  const cached = lookupCache.get(category);
  const timestamp = cacheTimestamps.get(category);
  
  // Return cached if still valid
  if (cached && timestamp && (now - timestamp) < CACHE_TTL) {
    return cached;
  }
  
  // Fetch from database
  const rows = await QDropdownValues.getDropdownValuesByCategory(category);
  
  const map = new Map<string, string>();
  rows.forEach((r: any) => map.set(r.value, r.label));
  
  // Update cache
  lookupCache.set(category, map);
  cacheTimestamps.set(category, now);
  
  return map;
}

/**
 * Get label→code map for a category
 * 
 * @param category - Lookup category name
 * @returns Map of labels to codes
 * 
 * @example
 * const genderMap = await getLabelToCodeMap('gender');
 * genderMap.get('Male'); // "M"
 */
export async function getLabelToCodeMap(category: string): Promise<Map<string, string>> {
  const codeToLabel = await getCodeToLabelMap(category);
  const labelToCode = new Map<string, string>();
  codeToLabel.forEach((label, code) => labelToCode.set(label, code));
  return labelToCode;
}

/**
 * Convert a single code to its label
 * 
 * @param category - Lookup category name
 * @param code - Code value to convert
 * @returns Label for the code, or the code itself if not found
 * 
 * @example
 * await codeToLabel('gender', 'M'); // "Male"
 * await codeToLabel('gender', 'INVALID'); // "INVALID" (returns code if not found)
 */
export async function codeToLabel(category: string, code: string | null | undefined): Promise<string> {
  if (code === null || code === undefined || code === '') return '';
  
  const map = await getCodeToLabelMap(category);
  return map.get(String(code)) || String(code);
}

/**
 * Convert a single label to its code
 * 
 * @param category - Lookup category name
 * @param label - Label value to convert
 * @returns Code for the label, or the label itself if not found
 * 
 * @example
 * await labelToCode('gender', 'Male'); // "M"
 * await labelToCode('gender', 'Invalid'); // "Invalid" (returns label if not found)
 */
export async function labelToCode(category: string, label: string | null | undefined): Promise<string> {
  if (label === null || label === undefined || label === '') return '';
  
  const map = await getLabelToCodeMap(category);
  return map.get(label) || label;
}

/**
 * Convert multiple codes to labels (for arrays)
 * 
 * @param category - Lookup category name
 * @param codes - Array of code values
 * @returns Array of corresponding labels
 * 
 * @example
 * await codesToLabels('gender', ['M', 'F']); // ["Male", "Female"]
 */
export async function codesToLabels(
  category: string, 
  codes: (string | null | undefined)[]
): Promise<string[]> {
  const map = await getCodeToLabelMap(category);
  return codes.map(code =>
    code === null || code === undefined || code === ''
      ? ''
      : (map.get(String(code)) || String(code))
  );
}

/**
 * Convert multiple labels to codes (for arrays)
 * 
 * @param category - Lookup category name
 * @param labels - Array of label values
 * @returns Array of corresponding codes
 * 
 * @example
 * await labelsToCodes('gender', ['Male', 'Female']); // ["M", "F"]
 */
export async function labelsToCodes(
  category: string, 
  labels: (string | null | undefined)[]
): Promise<string[]> {
  const map = await getLabelToCodeMap(category);
  return labels.map(label => label ? (map.get(label) || label) : '');
}

/**
 * Get all valid codes for a category
 * 
 * @param category - Lookup category name
 * @returns Array of all valid codes
 * 
 * @example
 * await getValidCodes('gender'); // ["M", "F"]
 */
export async function getValidCodes(category: string): Promise<string[]> {
  const map = await getCodeToLabelMap(category);
  return Array.from(map.keys());
}

/**
 * Get all valid labels for a category
 * 
 * @param category - Lookup category name
 * @returns Array of all valid labels
 * 
 * @example
 * await getValidLabels('gender'); // ["Male", "Female"]
 */
export async function getValidLabels(category: string): Promise<string[]> {
  const map = await getCodeToLabelMap(category);
  return Array.from(map.values());
}

/**
 * Check if a code is valid for a category
 * 
 * @param category - Lookup category name
 * @param code - Code to validate
 * @returns True if code exists in category
 * 
 * @example
 * await isValidCode('gender', 'M'); // true
 * await isValidCode('gender', 'X'); // false
 */
export async function isValidCode(category: string, code: string): Promise<boolean> {
  const map = await getCodeToLabelMap(category);
  return map.has(code);
}

/**
 * Clear cache for a specific category or all categories
 * Call this after updating lookup values in the database
 * 
 * @param category - Optional category to clear, or undefined to clear all
 * 
 * @example
 * clearLookupCache('gender'); // Clear only gender cache
 * clearLookupCache(); // Clear all caches
 */
export function clearLookupCache(category?: string): void {
  if (category) {
    lookupCache.delete(category);
    cacheTimestamps.delete(category);
  } else {
    lookupCache.clear();
    cacheTimestamps.clear();
  }
}

/**
 * Preload multiple categories into cache
 * Useful for warming cache at application startup
 * 
 * @param categories - Array of category names to preload
 * 
 * @example
 * await preloadCategories(['gender', 'marital_status', 'title']);
 */
export async function preloadCategories(categories: string[]): Promise<void> {
  const promises = categories.map(cat => getCodeToLabelMap(cat));
  await Promise.all(promises);
}

/**
 * Get cache statistics (for debugging/monitoring)
 * 
 * @returns Object with cache stats
 */
export function getCacheStats(): {
  cachedCategories: number;
  categories: string[];
  oldestEntry: Date | null;
  newestEntry: Date | null;
} {
  const categories = Array.from(lookupCache.keys());
  const timestamps = Array.from(cacheTimestamps.values());
  
  return {
    cachedCategories: categories.length,
    categories,
    oldestEntry: timestamps.length > 0 ? new Date(Math.min(...timestamps)) : null,
    newestEntry: timestamps.length > 0 ? new Date(Math.max(...timestamps)) : null,
  };
}

