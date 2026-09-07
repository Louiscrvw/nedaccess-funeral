import type { QueryRunner } from 'typeorm';
import type { Condition, ConditionRule, ConditionOperator, Primitive as FormPrimitive, Field, GroupField } from '../types/form';
import type { FormJson } from '../validation/formSchema';

export type Primitive = string | number | boolean | null | undefined;

export type Answers = Record<string, unknown>;

export type SimpleWhen = {
  field: string;
  equals?: Primitive;
  in?: Primitive[];
};

// Union type for all condition formats
export type VisibilityCondition = Condition | SimpleWhen;

export type FieldLike = {
  key: string;
  required?: boolean;
  requiredWhen?: VisibilityCondition;
  visibleWhen?: VisibilityCondition;
};

export type SectionLike = {
  key: string;
  visibleWhen?: VisibilityCondition;
};

function getByPath(obj: unknown, path: string): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const parts = path
    .replace(/\[(\d+)\]/g, '.$1')
    .split('.')
    .filter((p) => p.length > 0);
  let cur: any = obj;
  for (const part of parts) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}

export function getFieldValue(
  answers: Answers,
  path: string,
  sectionJson?: unknown,
): unknown {
  // 1) direct match (flat key)
  if (Object.prototype.hasOwnProperty.call(answers, path)) {
    return (answers as any)[path];
  }
  // 2) nested path within answers object
  const nested = getByPath(answers, path);
  if (nested !== undefined) return nested;
  // 3) optional section/repeater json
  if (sectionJson) {
    const sectionVal = getByPath(sectionJson, path);
    if (sectionVal !== undefined) return sectionVal;
  }
  return undefined;
}

/**
 * Evaluate a single condition rule with all operators
 */
function evaluateConditionRule(
  rule: ConditionRule,
  ctx: { answers: Answers; sectionJson?: unknown },
): boolean {
  const fieldValue = getFieldValue(ctx.answers, rule.fieldKey, ctx.sectionJson);
  
  switch (rule.operator) {
    case 'eq':
      return fieldValue === rule.value;
    case 'neq':
      return fieldValue !== rule.value;
    case 'in':
      return Array.isArray(rule.value) && rule.value.includes(fieldValue as FormPrimitive);
    case 'nin':
      return Array.isArray(rule.value) && !rule.value.includes(fieldValue as FormPrimitive);
    case 'gt': {
      const left = Number(fieldValue);
      const right = Number(rule.value);
      return Number.isFinite(left) && Number.isFinite(right) && left > right;
    }
    case 'lt': {
      const left = Number(fieldValue);
      const right = Number(rule.value);
      return Number.isFinite(left) && Number.isFinite(right) && left < right;
    }
    case 'gte': {
      const left = Number(fieldValue);
      const right = Number(rule.value);
      return Number.isFinite(left) && Number.isFinite(right) && left >= right;
    }
    case 'lte': {
      const left = Number(fieldValue);
      const right = Number(rule.value);
      return Number.isFinite(left) && Number.isFinite(right) && left <= right;
    }
    case 'truthy':
      return !!fieldValue;
    case 'falsy':
      return !fieldValue;
    default:
      return true; // Unknown operator defaults to visible
  }
}

/**
 * Evaluate complex condition with all/any logic
 */
function evaluateComplexCondition(
  condition: Condition,
  ctx: { answers: Answers; sectionJson?: unknown },
): boolean {
  // AND logic: all rules must pass
  if (condition.all && Array.isArray(condition.all)) {
    return condition.all.every(rule => evaluateConditionRule(rule, ctx));
  }
  
  // OR logic: at least one rule must pass
  if (condition.any && Array.isArray(condition.any)) {
    return condition.any.some(rule => evaluateConditionRule(rule, ctx));
  }
  
  return true; // Default to visible if condition is malformed
}

/**
 * Evaluate simple when condition (backward compatible)
 */
function evaluateSimpleWhen(
  when: SimpleWhen,
  ctx: { answers: Answers; sectionJson?: unknown },
): boolean {
  const current = getFieldValue(ctx.answers, when.field, ctx.sectionJson);
  if (when.equals !== undefined) {
    return current === when.equals;
  }
  if (Array.isArray(when.in)) {
    return when.in.some((v) => v === current);
  }
  return true; // default to visible/required if rule is incomplete
}

/**
 * Evaluate any visibility condition (simple or complex)
 * Supports both SimpleWhen (backward compatible) and Condition (complex logic)
 */
export function evaluateWhen(
  when: VisibilityCondition | undefined,
  ctx: { answers: Answers; sectionJson?: unknown },
): boolean {
  if (!when) return true;
  
  // Check if it's a complex condition (has 'all' or 'any')
  if ('all' in when || 'any' in when) {
    return evaluateComplexCondition(when as Condition, ctx);
  }
  
  // Simple condition (backward compatible)
  return evaluateSimpleWhen(when as SimpleWhen, ctx);
}

export function isVisible(
  field: FieldLike,
  ctx: { answers: Answers; sectionJson?: unknown; userRoles?: string[] },
): boolean {
  const userRoles = ctx.userRoles || [];
  const isAgent = userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops');
  
  // Show agent-only fields to agents
  if ((field as any).userside === false) {
    return isAgent;
  }
  
  return evaluateWhen(field.visibleWhen, ctx);
}

export function isRequired(
  field: FieldLike,
  ctx: { answers: Answers; sectionJson?: unknown },
): boolean {
  if (field.required) return true;
  if (field.requiredWhen) return evaluateWhen(field.requiredWhen, ctx);
  return false;
}

/**
 * Check if a section is visible based on role restrictions
 */
export function isSectionVisibleToRole(
  section: SectionLike & { restrictedToRoles?: string[] },
  userRoles: string[],
): boolean {
  // If no role restriction, visible to all
  if (!section.restrictedToRoles || section.restrictedToRoles.length === 0) {
    return true;
  }
  
  // Check if user has at least one of the required roles
  return userRoles.some(role => section.restrictedToRoles!.includes(role));
}

/**
 * Check if a section is visible based on form data and user roles
 */
export function isSectionVisible(
  section: SectionLike & { restrictedToRoles?: string[] },
  ctx: { answers: Answers; sectionJson?: unknown; userRoles?: string[] },
): boolean {
  // Layer 1: Check visibleWhen condition
  const conditionMet = evaluateWhen(section.visibleWhen, ctx);
  
  // Layer 2: Check role restrictions
  const roleAllowed = isSectionVisibleToRole(section, ctx.userRoles || []);
  
  return conditionMet && roleAllowed;
}

// ---------------------------------------------------------------------------
// Hidden-field cleanup
// ---------------------------------------------------------------------------

const SCALAR_FIELD_TYPES = new Set([
  'text', 'numeric', 'boolean', 'date', 'dropdown', 'radio', 'alphanumeric', 'signature',
]);

/**
 * Collect all fully-qualified scalar field keys under a section/group prefix
 * without evaluating visibility — used when the entire section is hidden.
 */
function collectScalarKeys(fields: Field[], prefix: string, acc: string[]): void {
  for (const f of fields) {
    if (f.type === 'group') {
      collectScalarKeys((f as GroupField).fields, `${prefix}.${f.key}`, acc);
    } else if (SCALAR_FIELD_TYPES.has(f.type)) {
      acc.push(`${prefix}.${f.key}`);
    }
    // 'repeater' fields inside a section are skipped — their data is owned by
    // the section-level repeater row, not individual scalar answer rows.
  }
}

/**
 * Recursively walk fields in a visible section and delete any that are hidden.
 * Recurses into `group` fields.
 */
async function cleanupFieldsRecursive(
  fields: Field[],
  prefix: string,
  ctx: { answers: Answers; userRoles?: string[] },
  applicationId: number | string,
  qr: QueryRunner,
  removed: string[],
): Promise<void> {
  const { applications: QApplications } = await import('../queries');
  for (const f of fields) {
    if (f.type === 'group') {
      const groupVisible = isVisible(f, ctx);
      if (!groupVisible) {
        // Collect and delete all scalars under this group
        const keysToDelete: string[] = [];
        collectScalarKeys((f as GroupField).fields, `${prefix}.${f.key}`, keysToDelete);
        for (const key of keysToDelete) {
          await QApplications.deleteScalarAnswer(applicationId, key, qr);
        }
        removed.push(...keysToDelete);
      } else {
        await cleanupFieldsRecursive(
          (f as GroupField).fields,
          `${prefix}.${f.key}`,
          ctx,
          applicationId,
          qr,
          removed,
        );
      }
    } else if (SCALAR_FIELD_TYPES.has(f.type)) {
      if (!isVisible(f, ctx)) {
        const key = `${prefix}.${f.key}`;
        await QApplications.deleteScalarAnswer(applicationId, key, qr);
        removed.push(key);
      }
    }
    // 'repeater' fields inside a section are left alone — they are managed
    // as a unit via the section-level repeater row.
  }
}

export type CleanupResult = {
  scalarKeys: string[];
  sectionKeys: string[];
};

/**
 * After form updates are applied, evaluate visibility for the entire form and
 * delete any scalar answers or repeater section rows that are now hidden.
 *
 * All deletes run inside the supplied QueryRunner so they share the
 * surrounding transaction with the answer updates.
 *
 * @param form         - Parsed form definition for this product
 * @param answers      - Final merged answer state (existing DB answers + in-request updates)
 * @param applicationId
 * @param qr           - Active QueryRunner (transaction in progress)
 * @param userRoles    - Roles of the caller (affects agent-only field visibility)
 */
export async function cleanupHiddenFields(
  form: FormJson,
  answers: Answers,
  applicationId: number | string,
  qr: QueryRunner,
  userRoles: string[],
): Promise<CleanupResult> {
  const { applicationSections: QSections } = await import('../queries');
  const ctx = { answers, userRoles };
  const removedScalars: string[] = [];
  const removedSections: string[] = [];

  for (const section of form.sections) {
    const sectionVisible = isSectionVisible(section as any, ctx);

    if (!sectionVisible) {
      // Hidden repeater or family_packages section → delete the section row
      if ((section as any).type === 'repeater' || (section as any).type === 'family_packages') {
        await QSections.deleteSectionAnswer(applicationId, section.key, qr);
        removedSections.push(section.key);
      }
      // Delete all scalar fields that belong to this section
      if ('fields' in section) {
        const keysToDelete: string[] = [];
        collectScalarKeys((section as any).fields, section.key, keysToDelete);
        const { applications: QApplications } = await import('../queries');
        for (const key of keysToDelete) {
          await QApplications.deleteScalarAnswer(applicationId, key, qr);
        }
        removedScalars.push(...keysToDelete);
      }
      continue;
    }

    // Section is visible — check individual fields (scalars only; repeaters are
    // owned as a blob and skipped).
    if ('fields' in section && (section as any).type !== 'repeater') {
      await cleanupFieldsRecursive(
        (section as any).fields,
        section.key,
        ctx,
        applicationId,
        qr,
        removedScalars,
      );
    }
  }

  return { scalarKeys: removedScalars, sectionKeys: removedSections };
}
