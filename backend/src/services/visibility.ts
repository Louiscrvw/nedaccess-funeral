import type { Condition, ConditionRule, ConditionOperator, Primitive as FormPrimitive } from '../types/form';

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
    case 'gt':
      return typeof fieldValue === 'number' && typeof rule.value === 'number' 
        && fieldValue > rule.value;
    case 'lt':
      return typeof fieldValue === 'number' && typeof rule.value === 'number' 
        && fieldValue < rule.value;
    case 'gte':
      return typeof fieldValue === 'number' && typeof rule.value === 'number' 
        && fieldValue >= rule.value;
    case 'lte':
      return typeof fieldValue === 'number' && typeof rule.value === 'number' 
        && fieldValue <= rule.value;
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
