/**
 * Form Type Definitions
 * Centralized type definitions for form schemas, fields, sections, and conditional logic
 */

// Primitive types used in form values and conditions
export type Primitive = string | number | boolean | null | undefined;

// Operators for conditional logic
export type ConditionOperator =
  | 'eq'      // equals (===)
  | 'neq'     // not equals (!==)
  | 'gt'      // greater than (>)
  | 'lt'      // less than (<)
  | 'gte'     // greater than or equal (>=)
  | 'lte'     // less than or equal (<=)
  | 'in'      // value is in array
  | 'nin'     // value is not in array
  | 'truthy'  // value is truthy (!!value)
  | 'falsy';  // value is falsy (!value)

/**
 * A single condition rule that evaluates a field against a value
 */
export interface ConditionRule {
  fieldKey: string;                    // Field path to check (supports dot notation)
  operator: ConditionOperator;         // Comparison operator
  value?: Primitive | Primitive[];     // Value(s) to compare against
}

/**
 * Complex condition with AND/OR logic
 */
export interface Condition {
  all?: ConditionRule[];  // AND logic: all rules must pass
  any?: ConditionRule[];  // OR logic: at least one rule must pass
}

/**
 * Simple condition format (backward compatible)
 */
export interface SimpleWhen {
  field: string;
  equals?: Primitive;
  in?: Primitive[];
}

/**
 * Union type for all visibility conditions
 */
export type VisibilityCondition = Condition | SimpleWhen;

/**
 * Field-level API configuration for orchestrated external API calls
 */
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

/**
 * Section-level API configuration
 */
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

/**
 * Date format options
 */
export type DateFormat = 'date-short' | 'date-long' | 'date-numeric';

/**
 * Number/Currency format options
 */
export type NumberFormat = 'currency' | 'number' | 'percentage' | 'integer';

/**
 * All available format types
 */
export type FieldFormat = DateFormat | NumberFormat;

/**
 * Format options for configuring field display/input formatting
 */
export interface FormatOptions {
  // Currency options
  currencySymbol?: string;                        // e.g., "N$", "$", """
  currencyPosition?: 'prefix' | 'suffix';         // Position of currency symbol
  
  // Number options
  thousandsSeparator?: string;                    // Default: ","
  decimalSeparator?: string;                      // Default: "."
  decimalPlaces?: number;                         // Default: 2 for currency, 0 for integer
  
  // Date options
  dateFormat?: string;                            // Custom date format string (if needed)
}

/**
 * Base field definition with conditional logic support
 */
export interface FieldBase {
  key: string;                                    // Unique field identifier within section
  label: string;                                  // Display label (shown to regular users)
  agentLabel?: string;                            // Alternative label shown to agents/admins instead of label
  type: 'text' | 'alphanumeric' | 'numeric' | 'boolean' | 'dropdown' | 'date' | 'signature' | 'radio' | 'modal_group';
  required?: boolean;                             // Explicitly required
  visibleWhen?: VisibilityCondition;              // Condition for field visibility
  requiredWhen?: VisibilityCondition;             // Condition for field being required
  optionsCategory?: string;                       // For dropdown/radio fields - lookup category
  options?: Array<{ value: string; label: string }>;  // Static options for dropdown/radio fields
  prefillFromKyc?: string;                        // KYC field to prefill from
  signatureWidth?: number;                        // For signature fields
  signatureHeight?: number;                       // For signature fields
  userside?: boolean;                             // If false, only visible to agents/admins
  hidden?: boolean;                               // If true, value is stored but never rendered (internal plumbing, e.g. quote tracking ids)
  fields?: FieldBase[];                           // For group fields and modal_group (nested fields)
  /** For modal_group: label on the trigger button when no data is set yet */
  triggerLabel?: string;
  /** For modal_group: title shown in the Dialog header */
  modalTitle?: string;
  format?: FieldFormat;                           // Display/input format specification
  formatOptions?: FormatOptions;                  // Configuration for the specified format
  apiConfig?: FieldApiConfig;                     // API orchestration configuration
  maxAge?: number;                                // For date fields: max allowed age in years (blocks repeater save if exceeded)
  maxLength?: number;                             // For text fields: maximum character length (enforced via HTML maxlength)
  minLength?: number;                             // For text fields: minimum character length
  pattern?: string;                               // Regex pattern for text/alphanumeric validation
  multiline?: boolean;                            // For text fields: render as a multi-line notes box
  rows?: number;                                  // For multiline text fields: visible row count
  /**
   * Short, user-facing guidance copy rendered as MUI helperText under the input.
   * This is the canonical key going forward. The renderer also accepts the
   * deprecated `helpText` and `help` aliases for backward compatibility.
   */
  helperText?: string;
  /** @deprecated Use `helperText`. Still tolerated by the renderer during the migration window. */
  helpText?: string;
  /** @deprecated Use `helperText`. Still tolerated by the renderer during the migration window. */
  help?: string;
}

/**
 * Source definition for financial_summary sections
 */
export interface FinancialSource {
  section: string;
  fields?: string[] | '*';
  numericOnly?: boolean;
  valueField?: string;
}

export interface FinancialSourceGroup {
  label: string;
  style: 'positive' | 'negative';
  sources: FinancialSource[];
}

/**
 * Group definition for multi_group sections (each group is an accordion panel)
 */
export interface GroupDefinition {
  key: string;
  title: string;
  description?: string;
  groupType: 'repeater' | 'standard';
  fields: FieldBase[];
  itemLabel?: string;
  maxItems?: number;
}

/**
 * Section definition with conditional visibility
 */
export interface BaseSection {
  key: string;                          // Unique section identifier
  title: string;                        // Display title
  description?: string;                 // Optional description
  type?: 'standard' | 'repeater' | 'group' | 'financial_summary' | 'multi_group' | 'family_packages';
  itemLabel?: string;                   // Label for repeater items (e.g., "Asset", "Debt Item")
  summaryType?: 'income_statement' | 'balance_sheet';  // For financial_summary sections
  sourceGroups?: FinancialSourceGroup[];               // Data sources for financial_summary
  groups?: GroupDefinition[];           // For multi_group sections: accordion sub-groups
  visibleWhen?: VisibilityCondition;    // Condition for section visibility
  fields: FieldBase[];                  // Fields in this section
  apiConfig?: SectionApiConfig;         // API orchestration configuration
  previewOnly?: boolean;                // If true, section is hidden during form editing and only shown at the review step
}

/**
 * Terms and conditions section
 */
export interface TermsAndConditions {
  title?: string;                       // Title for terms section (default: "Terms and Conditions")
  content: string;                      // Terms content (supports markdown or plain text)
  agreementText?: string;               // Checkbox agreement text (default: "I agree to the terms and conditions")
}

/**
 * Complete form definition
 */
export interface FormJson {
  version: number;                      // Form schema version
  productKey: string;                   // Product identifier
  title: string;                        // Form title
  targetAudience?: string;              // Target audience (user/agent)
  sections: BaseSection[];              // Form sections
  documents?: DocumentDefinition[];     // Required documents
  termsAndConditions?: TermsAndConditions;  // Optional terms and conditions
}

/**
 * Document definition for form attachments
 */
export interface DocumentDefinition {
  key: string;            // Document identifier
  label: string;          // Display label
  required: boolean;      // Whether document is required
  accept?: string[];      // Accepted file types
  maxSizeMB?: number;     // Maximum file size in MB
  ocr?: {
    enabled?: boolean;
    mode?: string;
    triggerState?: string;
    queries?: Array<{ alias: string; text: string }>;
  };
}

