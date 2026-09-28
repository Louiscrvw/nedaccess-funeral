import { z } from 'zod';
import { calculateTotalPremium, validatePremium as validatePremiumCalc } from '../services/funeralPremiumService';

export const primitiveSchema = z.union([z.string(), z.number(), z.boolean(), z.null()]);

export const conditionOperatorSchema = z.enum([
  'eq',
  'neq',
  'in',
  'nin',
  'gt',
  'lt',
  'gte',
  'lte',
  'truthy',
  'falsy',
]);

export const conditionRuleSchema = z.object({
  fieldKey: z.string().min(1),
  operator: conditionOperatorSchema,
  value: z.union([primitiveSchema, primitiveSchema.array()]).optional(),
});

export const conditionSchema = z
  .object({
    all: z.array(conditionRuleSchema).optional(),
    any: z.array(conditionRuleSchema).optional(),
  })
  .refine((c) => !!(c.all?.length || c.any?.length), {
    message: 'Either all or any must have at least one rule',
    path: ['all'],
  });

// Simple format support: { field, equals? , in? }
export const simpleWhenSchema = z
  .object({
    field: z.string().min(1),
    equals: primitiveSchema.optional(),
    in: z.array(primitiveSchema).optional(),
  })
  .refine((c) => c.equals !== undefined || (Array.isArray(c.in) && c.in.length > 0), {
    message: 'Provide equals or in for condition',
    path: ['equals'],
  });

// API Configuration schemas for orchestration
export const fieldApiConfigSchema = z.object({
  prefillApi: z.object({
    orchestrator: z.string().min(1),
    action: z.string().min(1),
    mapping: z.string().min(1),
  }).optional(),
  validateApi: z.object({
    orchestrator: z.string().min(1),
    action: z.string().min(1),
    debounceMs: z.number().int().positive().optional(),
  }).optional(),
  onChangeApi: z.object({
    orchestrator: z.string().min(1),
    action: z.string().min(1),
  }).optional(),
}).optional();

export const sectionApiConfigSchema = z.object({
  onEnter: z.object({
    orchestrator: z.string().min(1),
    action: z.string().min(1),
  }).optional(),
  onExit: z.object({
    orchestrator: z.string().min(1),
    action: z.string().min(1),
  }).optional(),
}).optional();

const baseField = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  agentLabel: z.string().optional(),
  helpText: z.string().optional(),
  helperText: z.string().optional(),
  placeholder: z.string().optional(),
  required: z.boolean().optional(),
  requiredWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  defaultValue: z.unknown().optional(),
  // Whether this field is visible to end-users. Defaults to true when omitted.
  userside: z.boolean().optional(),
  // Whether this field is readonly
  readonly: z.boolean().optional(),
  // Whether this field's value is stored but never rendered (internal plumbing,
  // e.g. quote tracking ids that reviewers should not see)
  hidden: z.boolean().optional(),
  // Prefill mapping from KYC data
  prefillFromKyc: z.string().optional(),
  // Prefill mapping from agent profile (format: "agent_profile.field_key")
  prefillFrom: z.string().optional(),
  // API orchestration configuration
  apiConfig: fieldApiConfigSchema,
});

export const textFieldSchema = baseField.extend({
  type: z.literal('text'),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().positive().optional(),
  pattern: z.string().optional(),
  // Render as a multi-line notes box instead of a single-line input.
  multiline: z.boolean().optional(),
  rows: z.number().int().positive().optional(),
});

export const numericFieldSchema = baseField.extend({
  type: z.literal('numeric'),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  decimals: z.number().int().nonnegative().optional(),
  format: z.enum(['currency', 'number', 'percentage', 'integer']).optional(),
  formatOptions: z.object({
    currencySymbol: z.string().optional(),
    currencyPosition: z.enum(['prefix', 'suffix']).optional(),
    thousandsSeparator: z.string().optional(),
    decimalSeparator: z.string().optional(),
    decimalPlaces: z.number().int().nonnegative().optional(),
  }).optional(),
});

export const booleanFieldSchema = baseField.extend({
  type: z.literal('boolean'),
});

export const dateFieldSchema = baseField.extend({
  type: z.literal('date'),
  minDate: z.string().optional(),
  maxDate: z.string().optional(),
  format: z.string().optional(),
});

export const dropdownOptionSchema = z.object({
  value: z.string(),
  label: z.string(),
  disabled: z.boolean().optional(),
});

export const dropdownFieldSchema = baseField.extend({
  type: z.literal('dropdown'),
  options: z.array(dropdownOptionSchema).min(1).optional(),
  optionsCategory: z.string().min(1).optional(),
  multi: z.boolean().optional(),
  allowCustom: z.boolean().optional(),
  dependsOn: z.string().optional(), // Parent field path for dependent dropdowns (e.g., 'bank.bank_name')
  autoFillTarget: z.string().optional(), // Target field to auto-fill (e.g., 'bank.branch_name')
  helperText: z.string().optional(), // Helper text displayed below the dropdown
});

export const radioFieldSchema = baseField.extend({
  type: z.literal('radio'),
  options: z.array(dropdownOptionSchema).min(1).optional(),
  optionsCategory: z.string().min(1).optional(),
  agentOptionsCategory: z.string().min(1).optional(),
  dependsOn: z.string().optional(),
  autoFillTarget: z.string().optional(),
  helperText: z.string().optional(),
});

export const alphanumericFieldSchema = baseField.extend({
  type: z.literal('alphanumeric'),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().positive().optional(),
  pattern: z.string().optional(),
});

export const signatureFieldSchema = baseField.extend({
  type: z.literal('signature'),
});

export const infoFieldSchema = baseField.extend({
  type: z.literal('info'),
  content: z.string().min(1),
});

// Forward declarations for recursive structures
export type FieldSchema = z.infer<typeof fieldSchema>;
export type SectionSchema = z.infer<typeof sectionSchema>;

export const groupFieldSchema: z.ZodType<any> = baseField.extend({
  type: z.literal('group'),
  fields: z.lazy(() => z.array(fieldSchema).min(1)),
});

export const repeaterFieldSchema: z.ZodType<any> = baseField.extend({
  type: z.literal('repeater'),
  itemLabel: z.string().optional(),
  minItems: z.number().int().nonnegative().optional(),
  maxItems: z.number().int().positive().optional(),
  fields: z.lazy(() => z.array(fieldSchema).min(1)),
});

// A field that renders as a modal dialog containing a sub-group of fields.
// Used for optional nested data (e.g. domestic-worker beneficiary details).
export const modalGroupFieldSchema: z.ZodType<any> = baseField.extend({
  type: z.literal('modal_group'),
  triggerLabel: z.string().optional(),
  modalTitle: z.string().optional(),
  fields: z.lazy(() => z.array(fieldSchema).min(1)),
});

export const fieldSchema = z.discriminatedUnion('type', [
  textFieldSchema,
  numericFieldSchema,
  booleanFieldSchema,
  dateFieldSchema,
  dropdownFieldSchema,
  radioFieldSchema,
  alphanumericFieldSchema,
  signatureFieldSchema,
  infoFieldSchema,
  groupFieldSchema as any,
  repeaterFieldSchema as any,
  modalGroupFieldSchema as any,
]);

export const sectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  restrictedToRoles: z.array(z.string()).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  fields: z.array(fieldSchema).min(1),
  apiConfig: sectionApiConfigSchema,
});

export const repeaterSectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  type: z.literal('repeater'),
  itemLabel: z.string().optional(),
  required: z.boolean().optional(),
  minItems: z.number().int().nonnegative().optional(),
  maxItems: z.number().int().positive().optional(),
  restrictedToRoles: z.array(z.string()).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  fields: z.array(fieldSchema).min(1),
});

// Family packages section — custom editor, no scalar fields in the schema itself.
export const familyPackagesSectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  type: z.literal('family_packages'),
  restrictedToRoles: z.array(z.string()).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
});

export const termsAndConditionsSectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  content: z.string().min(1),
  agreementText: z.string().min(1),
  restrictedToRoles: z.array(z.string()).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
});

// Group within a multi_group section (e.g. balance-sheet asset/liability categories)
const multiGroupGroupSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  groupType: z.enum(['repeater', 'standard']),
  itemLabel: z.string().optional(),
  maxItems: z.number().int().positive().optional(),
  fields: z.array(fieldSchema).min(1),
});

// Container section that holds multiple grouped sub-sections (e.g. Personal Balance Sheet)
export const multiGroupSectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  type: z.literal('multi_group'),
  restrictedToRoles: z.array(z.string()).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  fields: z.array(fieldSchema).optional().default([]),
  groups: z.array(multiGroupGroupSchema).min(1),
});

// Source descriptor for financial-summary sections
const financialSummarySourceSchema = z.object({
  section: z.string().min(1),
  fields: z.union([z.literal('*'), z.array(z.string())]).optional(),
  valueField: z.string().optional(),
  numericOnly: z.boolean().optional(),
});

const financialSummarySourceGroupSchema = z.object({
  label: z.string().min(1),
  style: z.enum(['positive', 'negative', 'neutral']).optional(),
  sources: z.array(financialSummarySourceSchema).min(1),
});

// Auto-calculated summary section (e.g. Income Statement, Balance Sheet)
export const financialSummarySectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  type: z.literal('financial_summary'),
  summaryType: z.enum(['income_statement', 'balance_sheet']),
  restrictedToRoles: z.array(z.string()).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  fields: z.array(fieldSchema).optional().default([]),
  sourceGroups: z.array(financialSummarySourceGroupSchema).min(1),
});

// OCR configuration for document analysis
export const documentOcrConfigSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(['DETECT_TEXT', 'ANALYZE_DOCUMENT', 'ANALYZE_ID', 'QUERIES']).optional(),
  triggerState: z.string().optional(), // Workflow state that triggers OCR
  queries: z.array(z.object({
    alias: z.string().min(1),
    text: z.string().min(1),
  })).optional(),
}).optional();

export const documentRequirementSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  required: z.boolean(),
  accept: z.array(z.string()).min(1).optional(),
  maxSizeMB: z.number().int().positive().optional(),
  multiple: z.boolean().optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(), // Conditional document visibility
  requiredWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  extractText: z.boolean().optional(), // Enable text extraction for this document
  help: z.string().optional(), // Help text for document upload
  ocr: documentOcrConfigSchema, // OCR configuration
});

// Credit-check trigger configuration (docs/credit info/02-trigger-and-gating.md).
// The worker itself stays product-agnostic; it just reads this block.
export const creditCheckConfigSchema = z.object({
  enabled: z.boolean(),
  triggerState: z.string().optional(),
  inquiryReason: z.string().optional(),
}).optional();

const calculatedFieldSchema = z.object({
  key: z.string().min(1),
  description: z.string().optional(),
  inputs: z.array(z.string()),
  calculation: z.object({
    type: z.string(),
    tiers: z.array(z.object({
      upTo: z.number().nullable(),
      rate: z.number(),
    })).optional(),
  }),
});

export const formJsonSchema = z.object({
  version: z.number().int().positive(),
  productKey: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  shortDescription: z.string().optional(),
  targetAudience: z.string().optional(),
  visibility: z.object({
    user: z.boolean().optional(),
    agent: z.boolean().optional(),
    admin: z.boolean().optional(),
  }).optional(),
  workflow: z.any().optional(), // Workflow schema can be added later if needed
  // Prefer matching repeater and special sections first so their types are preserved
  sections: z.array(z.union([
    repeaterSectionSchema,
    familyPackagesSectionSchema,
    termsAndConditionsSectionSchema,
    multiGroupSectionSchema,
    financialSummarySectionSchema,
    sectionSchema,
  ])).min(1),
  documents: z.array(documentRequirementSchema).optional(),
  termsAndConditions: termsAndConditionsSectionSchema.optional(),
  calculatedFields: z.array(calculatedFieldSchema).optional(),
  creditCheck: creditCheckConfigSchema,
});

export type FormJson = z.infer<typeof formJsonSchema>;

/**
 * Convert flat dot-notation answers to nested form data structure
 * @param answers - Flat answers object with dot notation keys
 * @returns Nested object structure for premium calculation
 */
function convertAnswersToFormData(answers: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  
  for (const [key, value] of Object.entries(answers)) {
    const parts = key.split('.');
    let current = result;
    
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i];
      if (part && !current[part]) {
        current[part] = {};
      }
      if (part) {
        current = current[part] as Record<string, unknown>;
      }
    }
    
    const lastPart = parts[parts.length - 1];
    if (lastPart) {
      current[lastPart] = value;
    }
  }
  
  return result;
}

/**
 * Validate funeral cover specific rules
 * @param answers - Form answers to validate
 * @param productKey - Product key to check if validation should be applied
 * @returns Array of error messages (empty if valid)
 */
export function validateFuneralCover(
  answers: Record<string, unknown>,
  productKey: string
): string[] {
  const errors: string[] = [];
  
  // Only validate for funeral_cover product
  if (productKey !== 'funeral_cover') {
    return errors;
  }
  
  const MAX_TOTAL = 75000;
  const MAX_PER_POLICY_STANDARD = 30000;
  const MAX_PER_POLICY_EXTENDED = 20000;
  const VALID_STANDARD_AMOUNTS = [5000, 10000, 15000, 20000, 30000];
  const VALID_EXTENDED_AMOUNTS = [5000, 10000, 15000, 20000];
  
  // Check individual plan cover amount
  const individualPlan = answers['plan_selection.individual_plan'];
  const individualCover = answers['plan_selection.individual_cover'];
  if (individualPlan === true && individualCover) {
    const amount = Number(individualCover);
    if (!VALID_STANDARD_AMOUNTS.includes(amount)) {
      errors.push(`Individual plan cover amount must be one of: ${VALID_STANDARD_AMOUNTS.map(a => `N$${a}`).join(', ')}`);
    }
  }
  
  // Check family plan cover amount
  const familyPlan = answers['plan_selection.family_plan'];
  const familyCover = answers['plan_selection.family_cover'];
  if (familyPlan === true && familyCover) {
    const amount = Number(familyCover);
    if (!VALID_STANDARD_AMOUNTS.includes(amount)) {
      errors.push(`Family plan cover amount must be one of: ${VALID_STANDARD_AMOUNTS.map(a => `N$${a}`).join(', ')}`);
    }
  }
  
  // Check parents plan cover amounts
  const parentsPlan = answers['plan_selection.parents_plan'];
  if (parentsPlan === true) {
    const parentTypes = ['father', 'mother', 'father_in_law', 'mother_in_law'];
    const parentLabels: Record<string, string> = {
      father: 'Father',
      mother: 'Mother',
      father_in_law: 'Father-in-Law',
      mother_in_law: 'Mother-in-Law',
    };
    
    for (const parent of parentTypes) {
      const include = answers[`parents_details.include_${parent}`];
      if (include === true) {
        const cover = answers[`parents_details.${parent}_cover_amount`];
        if (cover) {
          const amount = Number(cover);
          if (!VALID_STANDARD_AMOUNTS.includes(amount)) {
            errors.push(`${parentLabels[parent]} cover amount must be one of: ${VALID_STANDARD_AMOUNTS.map(a => `N$${a}`).join(', ')}`);
          }
        }
        
        // Check age limit (max 74)
        const dob = answers[`parents_details.${parent}_date_of_birth`];
        if (dob && typeof dob === 'string') {
          const birthDate = new Date(dob);
          const today = new Date();
          let age = today.getFullYear() - birthDate.getFullYear();
          const monthDiff = today.getMonth() - birthDate.getMonth();
          if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
            age--;
          }
          if (age > 74) {
            errors.push(`${parentLabels[parent]} age (${age}) exceeds maximum of 74 years for Parents plan`);
          }
        }
      }
    }
  }
  
  // Check extended members cover amounts and ages
  const extendedPlan = answers['plan_selection.extended_plan'];
  if (extendedPlan === true) {
    const extendedMembers = answers['extended_members'] as Array<Record<string, unknown>> | undefined;
    if (extendedMembers && Array.isArray(extendedMembers)) {
      for (let i = 0; i < extendedMembers.length; i++) {
        const member = extendedMembers[i];
        if (!member) continue;
        
        const cover = member.cover_amount;
        if (cover) {
          const amount = Number(cover);
          if (!VALID_EXTENDED_AMOUNTS.includes(amount)) {
            errors.push(`Extended member ${i + 1} cover amount must be one of: ${VALID_EXTENDED_AMOUNTS.map(a => `N$${a}`).join(', ')}`);
          }
        }
        
        const dob = member.date_of_birth;
        if (dob && typeof dob === 'string') {
          const birthDate = new Date(dob);
          const today = new Date();
          let age = today.getFullYear() - birthDate.getFullYear();
          const monthDiff = today.getMonth() - birthDate.getMonth();
          if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
            age--;
          }
          if (age > 74) {
            const memberName = member.first_name || `Member ${i + 1}`;
            errors.push(`Extended family member ${memberName} age (${age}) exceeds maximum of 74 years`);
          }
        }
      }
    }
  }
  
  return errors;
}

/**
 * Validate funeral cover premium calculation
 * @param answers - Form answers with premium values
 * @param productKey - Product key to check if validation should be applied
 * @returns Validation result with calculated premium and errors
 */
export function validateFuneralPremium(
  answers: Record<string, unknown>,
  productKey: string
): { valid: boolean; calculatedPremium: number; providedPremium: number; errors: string[] } {
  // Only validate for funeral_cover product
  if (productKey !== 'funeral_cover') {
    return { valid: true, calculatedPremium: 0, providedPremium: 0, errors: [] };
  }
  
  // Convert flat answers to nested structure
  const formData = convertAnswersToFormData(answers);
  
  // Get provided premium from form
  const providedPremium = Number(answers['payment.premium'] || answers['premium_summary.total_monthly_premium'] || 0);
  
  // Calculate expected premium
  const breakdown = calculateTotalPremium(formData);
  
  const errors = [...breakdown.errors];
  
  // Allow small tolerance for rounding
  const diff = Math.abs(breakdown.totalMonthlyPremium - providedPremium);
  if (providedPremium > 0 && diff > 0.10) {
    errors.push(
      `Premium mismatch: form shows N$${providedPremium.toFixed(2)}, calculated N$${breakdown.totalMonthlyPremium.toFixed(2)}`
    );
  }
  
  return {
    valid: errors.length === 0,
    calculatedPremium: breakdown.totalMonthlyPremium,
    providedPremium,
    errors,
  };
}
