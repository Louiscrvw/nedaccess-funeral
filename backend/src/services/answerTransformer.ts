/**
 * Answer Transformer Service
 * 
 * Transforms raw database answers into a simplified, more usable format:
 * - Parses JSON-encoded values
 * - Detects and groups repeating sections into arrays
 * - Flattens remaining fields to underscore format
 */

interface RawAnswer {
  field_key: string;
  field_value: string | number;
}

interface TransformedAnswers {
  [key: string]: any;
}

/**
 * Parse a field value, handling JSON-encoded strings
 */
function parseFieldValue(value: string | number): any {
  if (typeof value === 'number') {
    return value;
  }

  // Try to parse as JSON
  try {
    const parsed = JSON.parse(value);
    // If parsing returns the same string (just unquoted), return parsed
    // If it's a number, boolean, or different structure, return parsed
    return parsed;
  } catch {
    // If JSON parsing fails, return as-is
    return value;
  }
}

/**
 * Detect if a section key represents a repeating section
 * A section is repeating if multiple answers share the same base key
 */
function detectRepeatingSections(answers: RawAnswer[]): Set<string> {
  const sectionCounts = new Map<string, number>();
  
  // Count occurrences of each base section
  for (const answer of answers) {
    const parts = answer.field_key.split('.');
    if (parts.length > 1 && parts[0]) {
      const baseKey = parts[0];
      sectionCounts.set(baseKey, (sectionCounts.get(baseKey) || 0) + 1);
    }
  }
  
  // A section is repeating if it has multiple field keys
  const repeatingSections = new Set<string>();
  const sectionFieldCounts = new Map<string, Set<string>>();
  
  for (const answer of answers) {
    const parts = answer.field_key.split('.');
    if (parts.length > 1 && parts[0]) {
      const baseKey = parts[0];
      const fieldKey = parts.slice(1).join('.');
      
      if (!sectionFieldCounts.has(baseKey)) {
        sectionFieldCounts.set(baseKey, new Set());
      }
      sectionFieldCounts.get(baseKey)!.add(fieldKey);
    }
  }
  
  // Check if we have the same field appearing multiple times (indicating multiple instances)
  const fieldOccurrences = new Map<string, number>();
  for (const answer of answers) {
    fieldOccurrences.set(answer.field_key, (fieldOccurrences.get(answer.field_key) || 0) + 1);
  }
  
  // If a section has any field that appears more than once, it's repeating
  for (const answer of answers) {
    const parts = answer.field_key.split('.');
    if (parts.length > 1 && parts[0]) {
      const baseKey = parts[0];
      if ((fieldOccurrences.get(answer.field_key) || 0) > 1) {
        repeatingSections.add(baseKey);
      }
    }
  }
  
  return repeatingSections;
}

/**
 * Group answers by repeating sections
 */
function groupRepeatingSections(answers: RawAnswer[], repeatingSections: Set<string>): TransformedAnswers {
  const result: TransformedAnswers = {};
  const sectionArrays = new Map<string, any[]>();
  const sectionCurrentItem = new Map<string, any>();
  const processedAnswers = new Set<number>();
  
  // First pass: handle repeating sections
  for (let i = 0; i < answers.length; i++) {
    const answer = answers[i];
    if (!answer) continue;
    
    const parts = answer.field_key.split('.');
    
    if (parts.length > 1 && parts[0]) {
      const baseKey = parts[0];
      const fieldKey = parts.slice(1).join('.');
      
      if (repeatingSections.has(baseKey)) {
        processedAnswers.add(i);
        
        // Initialize array if needed
        if (!sectionArrays.has(baseKey)) {
          sectionArrays.set(baseKey, []);
          sectionCurrentItem.set(baseKey, {});
        }
        
        const currentItem = sectionCurrentItem.get(baseKey)!;
        const parsedValue = parseFieldValue(answer.field_value);
        
        // Check if this field already exists in current item
        // If so, we're starting a new instance
        if (currentItem.hasOwnProperty(fieldKey)) {
          // Push current item and start new one
          sectionArrays.get(baseKey)!.push(currentItem);
          const newItem = { [fieldKey]: parsedValue };
          sectionCurrentItem.set(baseKey, newItem);
        } else {
          // Add to current item
          currentItem[fieldKey] = parsedValue;
        }
      }
    }
  }
  
  // Finalize repeating sections - add last items
  for (const [baseKey, currentItem] of sectionCurrentItem.entries()) {
    if (baseKey && Object.keys(currentItem).length > 0) {
      sectionArrays.get(baseKey)!.push(currentItem);
    }
    if (baseKey) {
      result[baseKey] = sectionArrays.get(baseKey);
    }
  }
  
  // Second pass: handle non-repeating fields
  for (let i = 0; i < answers.length; i++) {
    if (processedAnswers.has(i)) continue;
    
    const answer = answers[i];
    if (!answer) continue;
    
    const flatKey = answer.field_key.replace(/\./g, '_');
    const parsedValue = parseFieldValue(answer.field_value);
    result[flatKey] = parsedValue;
  }
  
  return result;
}

interface SchemaField {
  key: string;
  type: string;
  defaultValue?: any;
}

interface SchemaSection {
  key: string;
  repeater?: boolean;
  fields?: SchemaField[];
}

interface FormSchema {
  sections?: SchemaSection[];
}

/**
 * Backfills missing fields from the form schema into the answers array.
 * Fields that already have an answer are left untouched.
 * Repeater sections are skipped (they produce arrays, not flat fields).
 */
export function backfillAnswersFromSchema(
  answers: RawAnswer[],
  schema: FormSchema
): RawAnswer[] {
  const existingKeys = new Set(answers.map(a => a.field_key));
  const extra: RawAnswer[] = [];

  for (const section of schema.sections ?? []) {
    if (section.repeater) continue;
    for (const field of section.fields ?? []) {
      const fullKey = `${section.key}.${field.key}`;
      if (existingKeys.has(fullKey)) continue;

      let defaultVal: any;
      if (field.defaultValue !== undefined) {
        defaultVal = field.defaultValue;
      } else if (field.type === 'numeric') {
        defaultVal = 0;
      } else if (field.type === 'boolean') {
        defaultVal = false;
      } else {
        defaultVal = '';
      }

      extra.push({ field_key: fullKey, field_value: JSON.stringify(defaultVal) });
    }
  }

  return [...answers, ...extra];
}

/**
 * Transform raw database answers into a simplified format
 */
export function transformAnswers(answers: RawAnswer[]): TransformedAnswers {
  if (!answers || answers.length === 0) {
    return {};
  }
  
  // Detect repeating sections
  const repeatingSections = detectRepeatingSections(answers);
  
  // Group and transform
  return groupRepeatingSections(answers, repeatingSections);
}

