import { AppDataSource } from '../config/typeorm.ops';
import { formJsonSchema, type FormJson } from '../validation/formSchema';
import type { Field, GroupField, Section } from '../types/form';

export async function fetchForm(productKey: string, version?: number): Promise<FormJson | null> {
  const params: any[] = [productKey];
  let sql = `
    SELECT TOP 1 fd.json_schema
    FROM form_definitions fd
    JOIN products p ON p.id = fd.product_id
    WHERE p.key_slug = @0`;
  if (typeof version === 'number') {
    sql += ' AND fd.version = @1';
    params.push(version);
  } else {
    sql += ' AND fd.is_active = 1';
  }
  sql += ' ORDER BY fd.version DESC';

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const rows = await AppDataSource.query(sql, params);
  if (!rows.length) return null;
  const raw = rows[0].json_schema;
  // Parse JSON string from SQL Server
  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  return formJsonSchema.parse(parsed);
}

export async function fetchFormByProductId(productId: number, version?: number): Promise<FormJson | null> {
  const params: any[] = [productId];
  let sql = `
    SELECT TOP 1 json_schema
    FROM form_definitions
    WHERE product_id = @0`;
  if (typeof version === 'number') {
    sql += ' AND version = @1';
    params.push(version);
  } else {
    sql += ' AND is_active = 1';
  }
  sql += ' ORDER BY version DESC';

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }
  const rows = await AppDataSource.query(sql, params);
  if (!rows.length) return null;
  const raw = rows[0].json_schema;
  // Parse JSON string from SQL Server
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


