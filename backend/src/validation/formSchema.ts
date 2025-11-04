import { z } from 'zod';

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

const baseField = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  helpText: z.string().optional(),
  placeholder: z.string().optional(),
  required: z.boolean().optional(),
  requiredWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  defaultValue: z.unknown().optional(),
  // Whether this field is visible to end-users. Defaults to true when omitted.
  userside: z.boolean().optional(),
  // Whether this field is readonly
  readonly: z.boolean().optional(),
  // Prefill mapping from KYC data
  prefillFromKyc: z.string().optional(),
});

export const textFieldSchema = baseField.extend({
  type: z.literal('text'),
  minLength: z.number().int().nonnegative().optional(),
  maxLength: z.number().int().positive().optional(),
  pattern: z.string().optional(),
});

export const numericFieldSchema = baseField.extend({
  type: z.literal('numeric'),
  min: z.number().optional(),
  max: z.number().optional(),
  step: z.number().positive().optional(),
  decimals: z.number().int().nonnegative().optional(),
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

export const fieldSchema = z.discriminatedUnion('type', [
  textFieldSchema,
  numericFieldSchema,
  booleanFieldSchema,
  dateFieldSchema,
  dropdownFieldSchema,
  alphanumericFieldSchema,
  signatureFieldSchema,
  groupFieldSchema as any,
  repeaterFieldSchema as any,
]);

export const sectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  description: z.string().optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  fields: z.array(fieldSchema).min(1),
});

export const repeaterSectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  type: z.literal('repeater'),
  itemLabel: z.string().optional(),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
  fields: z.array(fieldSchema).min(1),
});

export const termsAndConditionsSectionSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  content: z.string().min(1),
  agreementText: z.string().min(1),
  visibleWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
});

export const documentRequirementSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  required: z.boolean(),
  accept: z.array(z.string()).min(1).optional(),
  maxSizeMB: z.number().int().positive().optional(),
  multiple: z.boolean().optional(),
  requiredWhen: z.union([conditionSchema, simpleWhenSchema]).optional(),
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
  sections: z.array(z.union([repeaterSectionSchema, termsAndConditionsSectionSchema, sectionSchema])).min(1),
  documents: z.array(documentRequirementSchema).optional(),
  termsAndConditions: termsAndConditionsSectionSchema.optional(),
});

export type FormJson = z.infer<typeof formJsonSchema>;
