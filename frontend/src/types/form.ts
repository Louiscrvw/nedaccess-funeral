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
 * Base field definition with conditional logic support
 */
export interface FieldBase {
  key: string;                                    // Unique field identifier within section
  label: string;                                  // Display label
  type: 'text' | 'alphanumeric' | 'numeric' | 'boolean' | 'dropdown' | 'date' | 'signature';
  required?: boolean;                             // Explicitly required
  visibleWhen?: VisibilityCondition;              // Condition for field visibility
  requiredWhen?: VisibilityCondition;             // Condition for field being required
  optionsCategory?: string;                       // For dropdown fields - lookup category
  prefillFromKyc?: string;                        // KYC field to prefill from
  signatureWidth?: number;                        // For signature fields
  signatureHeight?: number;                       // For signature fields
  userside?: boolean;                             // If false, only visible to agents/admins
  fields?: FieldBase[];                           // For group fields (nested fields)
}

/**
 * Section definition with conditional visibility
 */
export interface BaseSection {
  key: string;                          // Unique section identifier
  title: string;                        // Display title
  description?: string;                 // Optional description
  type?: 'standard' | 'repeater' | 'group';  // Section type
  itemLabel?: string;                   // Label for repeater items (e.g., "Asset", "Debt Item")
  visibleWhen?: VisibilityCondition;    // Condition for section visibility
  fields: FieldBase[];                  // Fields in this section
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
}

