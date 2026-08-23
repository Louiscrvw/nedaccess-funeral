import { z } from 'zod';

// Basic condition schemas used by visibleWhen / requiredWhen / transition.when
const singleConditionSchema = z.object({
  fieldKey: z.string().min(1),
  operator: z.enum(['eq', 'neq', 'in', 'nin', 'gt', 'gte', 'lt', 'lte']),
  value: z.any()
});

const conditionSchema: z.ZodType<any> = z.object({
  all: z.array(z.lazy(() => singleConditionSchema)).optional(),
  any: z.array(z.lazy(() => singleConditionSchema)).optional(),
}).refine(v => v.all !== undefined || v.any !== undefined, {
  message: 'Condition must specify all or any'
});

// Extended validators for fields
const fieldValidatorSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('email'), message: z.string().optional() }),
  z.object({ type: z.literal('regex'), pattern: z.string(), message: z.string().optional() }),
  z.object({ type: z.literal('minLength'), value: z.number().int().nonnegative(), message: z.string().optional() }),
  z.object({ type: z.literal('maxLength'), value: z.number().int().nonnegative(), message: z.string().optional() }),
  z.object({ type: z.literal('requiredWhen'), field: z.string(), in: z.array(z.any()), message: z.string().optional() }),
]);

// Format options schema for field formatting
const formatOptionsSchema = z.object({
  currencySymbol: z.string().optional(),
  currencyPosition: z.enum(['prefix', 'suffix']).optional(),
  thousandsSeparator: z.string().optional(),
  decimalSeparator: z.string().optional(),
  decimalPlaces: z.number().int().nonnegative().optional(),
  dateFormat: z.string().optional(),
}).optional();

// Field schema
export const fieldSchema: z.ZodType<any> = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: z.union([
    z.literal('text'),
    z.literal('numeric'),
    z.literal('boolean'),
    z.literal('dropdown'),
    z.literal('radio'),
    z.literal('alphanumeric'),
    z.literal('date'),
    z.literal('signature'),
    z.literal('info'), // Informational display field (non-interactive)
    z.record(z.string(), z.any()) // support custom/complex in future
  ]),
  description: z.string().optional(),
  required: z.boolean().optional(),
  userside: z.boolean().optional(),
  content: z.string().optional(), // For info field type
  options: z.array(z.object({ value: z.any(), label: z.string() })).optional(),
  optionsCategory: z.string().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().nonnegative().optional(),
  multiline: z.boolean().optional(),
  rows: z.number().int().positive().optional(),
  decimals: z.number().int().nonnegative().optional(),
  format: z.enum([
    'email','currency','alphanumeric','phone','date','url','number','integer',
    'date-short','date-long','date-numeric','percentage'
  ]).optional(),
  formatOptions: formatOptionsSchema,
  pattern: z.string().optional(),
  transform: z.array(z.enum(['trim','uppercase','capitalizeWords','stripNonAlnum'])).optional(),
  display: z.object({
    prefix: z.string().optional(),
    suffix: z.string().optional(),
    thousandsSeparator: z.string().optional(),
    decimalSeparator: z.string().optional(),
  }).optional(),
  visibleWhen: conditionSchema.optional(),
  requiredWhen: conditionSchema.optional(),
  validators: z.array(fieldValidatorSchema).optional(),
  prefillFromKyc: z.string().optional(),
  signatureWidth: z.number().optional(),
  signatureHeight: z.number().optional(),
  fields: z.array(z.lazy(() => fieldSchema)).optional(),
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

// Section schema (supports repeater, multi_group, and financial_summary section types)
export const sectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  type: z.enum(['repeater', 'multi_group', 'financial_summary', 'family_packages']).optional(),
  summaryType: z.enum(['income_statement', 'balance_sheet']).optional(),
  itemLabel: z.string().optional(),
  maxItems: z.number().int().positive().optional(), // Max number of repeater items
  visibleWhen: conditionSchema.optional(), // Conditional section visibility
  restrictedToRoles: z.array(z.string()).optional(), // Role-based access control
  fields: z.array(fieldSchema).optional(),
  groups: z.array(multiGroupGroupSchema).optional(), // For multi_group sections
  sourceGroups: z.array(financialSummarySourceGroupSchema).optional(), // For financial_summary sections
}).refine(
  (s) => {
    if (s.type === 'multi_group') return Array.isArray(s.groups) && s.groups.length > 0;
    if (s.type === 'financial_summary') return Array.isArray(s.sourceGroups) && s.sourceGroups.length > 0;
    return true;
  },
  {
    message:
      'multi_group sections require non-empty groups[]; financial_summary sections require non-empty sourceGroups[]',
  }
);

// Documents schema
export const documentSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  required: z.boolean().optional(),
  accept: z.array(z.string()).optional(),
  maxSizeMB: z.number().optional(),
  multiple: z.boolean().optional(),
  requiredWhen: conditionSchema.optional(),
});

// Workflow schema
const transitionSchema = z.object({
  to: z.string().min(1),
  action: z.string().min(1).optional(),
  when: conditionSchema.optional(),
});

const stateSchema = z.object({
  key: z.string().min(1),
  label: z.string().optional(),
  editableBy: z.array(z.string()).optional(),
  terminal: z.boolean().optional(),
  transitions: z.array(transitionSchema).optional(),
});

const workflowSchema = z.object({
  initial: z.string().min(1),
  states: z.array(stateSchema).min(1),
});

// Full form schema (compatible with funeralcoverv2.json)
export const formJsonSchema = z.object({
  version: z.number().int().positive(),
  productKey: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  targetAudience: z.string().optional(),
  visibility: z.record(z.string(), z.boolean()).optional(),
  workflow: workflowSchema,
  sections: z.array(sectionSchema).optional(),
  documents: z.array(documentSchema).optional(),
  optionsCategories: z.record(z.string(), z.array(z.object({ value: z.any(), label: z.string() }))).optional(),
  termsAndConditions: z.object({
    key: z.string(),
    title: z.string(),
    content: z.string(),
    agreementText: z.string()
  }).optional(),
});

export type FormJson = z.infer<typeof formJsonSchema>;

export function validateFormJson(json: unknown) {
  const res = formJsonSchema.safeParse(json);
  if (!res.success) return { valid: false, issues: res.error.format() };
  // Additional semantic checks
  const wf = res.data.workflow;
  const stateKeys = new Set(wf.states.map(s => s.key));
  const hasInitial = stateKeys.has(wf.initial);
  if (!hasInitial) return { valid: false, issues: { workflow: { initial: { _errors: ['initial not found in states'] } } } } as any;
  for (const st of wf.states) {
    if (st.transitions) {
      for (const t of st.transitions) {
        if (!stateKeys.has(t.to)) {
          return { valid: false, issues: { workflow: { state: st.key, transition: t, _errors: [`unknown target state: ${t.to}`] } } } as any;
        }
      }
    }
  }
  // Strengthen: ensure all editableBy roles are valid strings and non-empty
  for (const st of wf.states) {
    if (st.editableBy && st.editableBy.some((r) => typeof r !== 'string' || r.trim().length === 0)) {
      return { valid: false, issues: { workflow: { state: st.key, editableBy: { _errors: ['editableBy must contain non-empty role strings'] } } } } as any;
    }
  }
  // Strengthen: ensure restrictedToRoles contains only valid role values
  const validRoles = ['user', 'agent', 'admin', 'ops'];
  if (res.data.sections) {
    for (const section of res.data.sections) {
      if ('restrictedToRoles' in section && section.restrictedToRoles) {
        const invalidRoles = section.restrictedToRoles.filter(
          (r: string) => !validRoles.includes(r)
        );
        if (invalidRoles.length > 0) {
          return {
            valid: false,
            issues: {
              sections: {
                [section.key]: {
                  restrictedToRoles: {
                    _errors: [`Invalid roles: ${invalidRoles.join(', ')}. Valid roles are: ${validRoles.join(', ')}`]
                  }
                }
              }
            }
          } as any;
        }
      }
    }
  }
  // Strengthen: ensure each field key is unique across sections
  const seenFieldKeys = new Set<string>();
  if (res.data.sections) {
    for (const section of res.data.sections) {
      if (section.fields) {
        for (const f of section.fields) {
          if (seenFieldKeys.has(f.key)) {
            return { valid: false, issues: { sections: { section: section.key, field: f.key, _errors: ['duplicate field key across sections'] } } } as any;
          }
          seenFieldKeys.add(f.key);
        }
      }
    }
  }
  // Strengthen: options resolution (dropdown/radio must define either options or optionsCategory)
  if (res.data.sections) {
    for (const section of res.data.sections) {
      if (section.fields) {
        for (const f of section.fields) {
          if (f.type === 'dropdown' || f.type === 'radio') {
            const hasInline = Array.isArray(f.options) && f.options.length > 0;
            const hasCategory = typeof f.optionsCategory === 'string' && f.optionsCategory.length > 0;
            if (!hasInline && !hasCategory) {
              return { valid: false, issues: { sections: { section: section.key, field: f.key, _errors: ['dropdown_or_radio requires options or optionsCategory'] } } } as any;
            }
          }
        }
      }
    }
  }
  // Strengthen: condition field references must point to existing field keys
  const allFieldKeys = Array.from(seenFieldKeys);
  function checkCondition(cond?: { field?: string }) {
    if (!cond || !cond.field) return true;
    return allFieldKeys.includes(cond.field);
  }
  if (res.data.sections) {
    for (const section of res.data.sections) {
      if (section.fields) {
        for (const f of section.fields) {
          if (f.visibleWhen && !checkCondition(f.visibleWhen as any)) {
            return { valid: false, issues: { sections: { section: section.key, field: f.key, _errors: ['visibleWhen.field references unknown key'] } } } as any;
          }
          if (f.requiredWhen && !checkCondition(f.requiredWhen as any)) {
            return { valid: false, issues: { sections: { section: section.key, field: f.key, _errors: ['requiredWhen.field references unknown key'] } } } as any;
          }
        }
      }
    }
  }
  return { valid: true, data: res.data };
}


