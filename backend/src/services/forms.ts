import { forms as QForms } from '../queries';
import { formJsonSchema, type FormJson } from '../validation/formSchema';
import type { Field, GroupField, Section } from '../types/form';

export async function fetchForm(productKey: string, version?: number): Promise<FormJson | null> {
  const rows = await QForms.fetchFormJsonByProductKey(productKey, version);
  if (!rows.length) return null;
  const raw = rows[0].json_schema;
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return formJsonSchema.parse(parsed);
}

export async function fetchFormByProductId(productId: number, version?: number): Promise<FormJson | null> {
  const rows = await QForms.fetchFormJsonByProductId(productId, version);
  if (!rows.length) return null;
  const raw = rows[0].json_schema;
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return formJsonSchema.parse(parsed);
}

const SCALAR_TYPES = new Set(['text', 'numeric', 'boolean', 'date', 'dropdown', 'radio', 'alphanumeric', 'signature']);

function flattenGroupFields(fields: Field[], prefix: string, acc: Map<string, Field>): void {
  for (const f of fields) {
    if (f.type === 'group') {
      flattenGroupFields((f as GroupField).fields, `${prefix}.${f.key}`, acc);
      continue;
    }
    if (f.type === 'repeater') continue;
    if (SCALAR_TYPES.has(f.type)) {
      acc.set(`${prefix}.${f.key}`, f);
    }
  }
}

export function flattenScalarFieldMap(form: FormJson): Map<string, Field> {
  const map = new Map<string, Field>();
  for (const section of form.sections as Section[]) {
    if ((section as any).type === 'repeater' || (section as any).type === 'family_packages') {
      // skip repeater and family_packages sections — data is managed as a JSON blob, not scalar answers
      continue;
    }
    // Skip sections without fields (e.g., TermsAndConditionsSection)
    if (!('fields' in section)) {
      continue;
    }
    flattenGroupFields(section.fields, section.key, map);
  }
  return map;
}


