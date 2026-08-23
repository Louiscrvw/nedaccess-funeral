export type Primitive = string | number | boolean | null;

export type ConditionOperator =
  | 'eq'
  | 'neq'
  | 'in'
  | 'nin'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'truthy'
  | 'falsy';

export interface ConditionRule {
  fieldKey: string;
  operator: ConditionOperator;
  value?: Primitive | Primitive[];
}

export interface Condition {
  all?: ConditionRule[];
  any?: ConditionRule[];
}

// Simple format (backward compatible)
export interface SimpleWhen {
  field: string;
  equals?: Primitive;
  in?: Primitive[];
}

// API Configuration for orchestrated external API calls
export interface FieldApiConfig {
  // Prefill field value from API
  prefillApi?: {
    orchestrator: string;      // e.g., "nedbank_funeral"
    action: string;            // e.g., "getDemographics"
    mapping: string;           // e.g., "parsed.firstNames"
  };
  
  // Validate field value via API
  validateApi?: {
    orchestrator: string;
    action: string;            // e.g., "validateCoverAmount"
    debounceMs?: number;       // Default: 500
  };
  
  // Trigger API call on field change
  onChangeApi?: {
    orchestrator: string;
    action: string;            // e.g., "updateMaxDependants"
  };
}

// Section-level API configuration
export interface SectionApiConfig {
  // Called when section becomes visible/active
  onEnter?: {
    orchestrator: string;
    action: string;            // e.g., "loadAccounts"
  };
  
  // Called before navigating away from section
  onExit?: {
    orchestrator: string;
    action: string;            // e.g., "acceptQuote"
  };
}

export interface FieldBase {
  key: string;
  label: string;
  /**
   * Short, user-facing guidance copy rendered as MUI helperText under the input.
   * Canonical key going forward. The frontend renderer also accepts the
   * deprecated `helpText` and `help` aliases for backward compatibility while
   * older product JSONs are being migrated.
   */
  helperText?: string;
  /** @deprecated Use `helperText`. Still tolerated by the renderer during the migration window. */
  helpText?: string;
  /** @deprecated Use `helperText`. Still tolerated by the renderer during the migration window. */
  help?: string;
  placeholder?: string;
  type:
    | 'text'
    | 'numeric'
    | 'boolean'
    | 'date'
    | 'dropdown'
    | 'radio'
    | 'alphanumeric'
    | 'signature'
    | 'group'
    | 'repeater';
  required?: boolean;
  requiredWhen?: Condition;
  visibleWhen?: Condition;
  defaultValue?: unknown;
  prefillFromKyc?: string | undefined;
  readonly?: boolean;
  userside?: boolean;
  apiConfig?: FieldApiConfig;
}

export interface TextField extends FieldBase {
  type: 'text';
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  /** Render as a multi-line notes box instead of a single-line input. */
  multiline?: boolean;
  rows?: number;
}

export interface NumericField extends FieldBase {
  type: 'numeric';
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
}

export interface BooleanField extends FieldBase {
  type: 'boolean';
}

export interface DateField extends FieldBase {
  type: 'date';
  minDate?: string; // ISO date string
  maxDate?: string; // ISO date string
  format?: string; // display/parse hint
}

export interface DropdownOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface DropdownField extends FieldBase {
  type: 'dropdown';
  options?: DropdownOption[];
  optionsCategory?: string; // lookup category to fetch options
  multi?: boolean;
  allowCustom?: boolean;
}

/** Same option model as dropdown; rendered as radio buttons in the UI */
export interface RadioField extends FieldBase {
  type: 'radio';
  options?: DropdownOption[];
  optionsCategory?: string;
}

export interface AlphanumericField extends FieldBase {
  type: 'alphanumeric';
  minLength?: number;
  maxLength?: number;
  pattern?: string; // regex string, e.g., ^[A-Z0-9]+$
}

export interface SignatureField extends FieldBase {
  type: 'signature';
}

export interface GroupField extends FieldBase {
  type: 'group';
  fields: Field[];
}

export interface RepeaterField extends FieldBase {
  type: 'repeater';
  itemLabel?: string;
  minItems?: number;
  maxItems?: number;
  fields: Field[];
}

export type Field =
  | TextField
  | NumericField
  | BooleanField
  | DateField
  | DropdownField
  | RadioField
  | AlphanumericField
  | SignatureField
  | GroupField
  | RepeaterField;

export interface BaseSection {
  key: string;
  title: string;
  description?: string;
  visibleWhen?: Condition | SimpleWhen;
  restrictedToRoles?: string[];
  fields: Field[];
  apiConfig?: SectionApiConfig;
}

export interface RepeaterSection {
  key: string;
  title: string;
  type: 'repeater';
  itemLabel?: string;
  visibleWhen?: Condition | SimpleWhen;
  restrictedToRoles?: string[];
  fields: Field[];
}

export interface TermsAndConditionsSection {
  key: string;
  title: string;
  content: string;
  agreementText: string;
  visibleWhen?: Condition | SimpleWhen;
}

export type Section = BaseSection | RepeaterSection | TermsAndConditionsSection;

export interface DocumentRequirement {
  key: string;
  label: string;
  required: boolean;
  accept: string[];
  maxSizeMB?: number;
  multiple?: boolean;
  requiredWhen?: Condition;
  extractText?: boolean;
  ocr?: {
    enabled: boolean;
    mode: 'DETECT_TEXT' | 'ANALYZE_DOCUMENT' | 'ANALYZE_ID' | 'QUERIES';
    triggerState: string;
    queries?: Array<{ alias: string; text: string }>;
  };
}

export interface FormJson {
  version: number;
  productKey: string;
  title: string;
  sections: Section[];
  documents?: DocumentRequirement[];
}
