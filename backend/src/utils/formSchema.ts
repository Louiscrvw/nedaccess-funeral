/**
 * Form-schema introspection helpers used by the scheduled SFTP batch export
 * to derive the dynamic answer-column header for a given product.
 *
 * The shape of `form_definitions.json_schema` looks like:
 *
 *   {
 *     "sections": [
 *       {
 *         "key": "loan_details",
 *         "title": "Loan Details",
 *         "type": "section" | "repeater" | undefined,
 *         "fields": [
 *           { "key": "loan_amount", "label": "Loan Amount", "type": "numeric", ... },
 *           ...
 *         ]
 *       },
 *       ...
 *     ]
 *   }
 *
 * For a flat section, each field becomes one CSV column (id = field.key).
 * For a `repeater` section (variable-length child arrays), we emit a single
 * column carrying the entire array as a JSON string, since the per-row column
 * count is unbounded.
 *
 * After walking the schema we union with DISTINCT field_keys actually present
 * in `application_answers` for that product so historical/legacy keys still
 * appear in the export.
 */

import { runQuery } from '../queries/base';

export interface ExportFieldDescriptor {
  /** CSV column id (also used for object key in record builder). */
  key: string;
  /** Friendly label - currently rendered as the column id, kept for future use. */
  label: string;
  /** When true the value is the raw section_data JSON for a repeater. */
  isRepeater: boolean;
  /** Section key the field belongs to (null for repeater section-level columns). */
  sectionKey: string | null;
}

interface FieldNode {
  key?: string;
  label?: string;
  title?: string;
  type?: string;
  fields?: FieldNode[];
}

interface SectionNode extends FieldNode {
  key?: string;
  type?: string;
  fields?: FieldNode[];
}

interface FormSchema {
  sections?: SectionNode[];
}

const cache = new Map<string, ExportFieldDescriptor[]>();

/**
 * Resolve the active form schema for a product. Tries `form_definitions`
 * first (consumer-side schema is the canonical source for stored
 * `application_answers` keys) and falls back to `agent_form_definitions`
 * when the consumer form does not exist for the product.
 *
 * Returns the parsed JSON schema or null if neither table has an active row.
 */
async function loadActiveSchemaForProduct(productId: number | string): Promise<FormSchema | null> {
  const consumerRows = await runQuery<Array<{ json_schema: string }>>(
    `SELECT TOP 1 json_schema FROM form_definitions
     WHERE product_id = @0 AND is_active = 1
     ORDER BY version DESC`,
    [productId]
  );

  let raw: string | null = consumerRows?.[0]?.json_schema ?? null;

  if (!raw) {
    const agentRows = await runQuery<Array<{ json_schema: string }>>(
      `SELECT TOP 1 json_schema FROM agent_form_definitions
       WHERE product_id = @0 AND is_active = 1
       ORDER BY version DESC`,
      [productId]
    );
    raw = agentRows?.[0]?.json_schema ?? null;
  }

  if (!raw) return null;

  try {
    return JSON.parse(raw) as FormSchema;
  } catch {
    return null;
  }
}

/**
 * Walk the schema and emit one descriptor per leaf field. Repeater
 * sections collapse into a single descriptor whose value will be the
 * stringified JSON for the whole section.
 */
function walkSchema(schema: FormSchema): ExportFieldDescriptor[] {
  const out: ExportFieldDescriptor[] = [];
  const seen = new Set<string>();

  const push = (desc: ExportFieldDescriptor) => {
    if (seen.has(desc.key)) return;
    seen.add(desc.key);
    out.push(desc);
  };

  for (const section of schema.sections ?? []) {
    const sectionKey = (section.key || '').toString();
    if (!sectionKey) continue;

    if (section.type === 'repeater') {
      // Variable cardinality - emit the whole array as a single JSON column.
      push({
        key: `${sectionKey}_items`,
        label: section.title || sectionKey,
        isRepeater: true,
        sectionKey,
      });
      continue;
    }

    for (const field of section.fields ?? []) {
      const fieldKey = (field.key || '').toString();
      if (!fieldKey) continue;
      push({
        key: fieldKey,
        label: field.label || field.title || fieldKey,
        isRepeater: false,
        sectionKey,
      });
    }
  }

  return out;
}

/**
 * Compute the ordered list of dynamic answer columns for a scheduled batch
 * export of `productId`. Result is memoized per-process for the lifetime
 * of the worker (cheap to re-compute, but we run a lot of rows per file).
 *
 * - `productId` drives the schema lookup.
 * - `productKey` (for legacy-key UNION) is currently unused at the SQL level
 *   because `application_answers` is product-scoped via `applications`, so
 *   we pull legacy keys via JOIN on application -> product. It is accepted
 *   here so callers don't need to pass two ids.
 */
export async function getProductFieldKeys(
  productId: number | string,
  productKey: string
): Promise<ExportFieldDescriptor[]> {
  const cacheKey = `${productId}::${productKey}`;
  const hit = cache.get(cacheKey);
  if (hit) return hit;

  const schema = await loadActiveSchemaForProduct(productId);
  const fromSchema: ExportFieldDescriptor[] = schema ? walkSchema(schema) : [];

  // Union legacy/observed keys from application_answers for that product so
  // any field that was ever stored - even after the schema removed it - still
  // appears in the export. Append after schema-defined keys to keep the
  // declared order stable.
  const declaredSet = new Set(fromSchema.map((d) => d.key));
  const legacyRows = await runQuery<Array<{ field_key: string }>>(
    `SELECT DISTINCT aa.field_key
     FROM application_answers aa
     INNER JOIN applications a ON a.id = aa.application_id
     WHERE a.product_id = @0`,
    [productId]
  );

  const result = [...fromSchema];
  for (const row of legacyRows || []) {
    const k = (row.field_key || '').toString();
    if (!k || declaredSet.has(k)) continue;
    declaredSet.add(k);
    result.push({ key: k, label: k, isRepeater: false, sectionKey: null });
  }

  cache.set(cacheKey, result);
  return result;
}

/** Test/admin hook to invalidate the in-process cache. */
export function clearFormSchemaCache(): void {
  cache.clear();
}
