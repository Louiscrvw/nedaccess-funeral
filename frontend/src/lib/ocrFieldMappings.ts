/**
 * OCR Field Mapping Configuration
 * Maps OCR query results to form field paths for auto-fill suggestions
 */

export interface FieldMapping {
  ocrAlias: string;      // OCR query result key (e.g., "account_number")
  formFieldKey: string;  // Form field path (e.g., "banking.account_number")
  transform?: (value: string) => any;  // Optional value transformation
}

export interface OcrQueryResult {
  text: string;
  confidence?: number;
}

/**
 * OCR field mappings by document type
 * These mappings define how OCR extracted data maps to form fields
 */
export const OCR_FIELD_MAPPINGS: Record<string, FieldMapping[]> = {
  // Bank statement OCR mappings
  bank_statement: [
    { 
      ocrAlias: 'account_holder_name', 
      formFieldKey: 'banking.account_holder_name' 
    },
    { 
      ocrAlias: 'account_number', 
      formFieldKey: 'banking.account_number',
      transform: (v) => v.replace(/\s/g, '') // Remove spaces
    },
    { 
      ocrAlias: 'bank_name', 
      formFieldKey: 'banking.bank_name' 
    },
    { 
      ocrAlias: 'branch_code', 
      formFieldKey: 'banking.branch_code',
      transform: (v) => v.replace(/\s/g, '') // Remove spaces
    },
    {
      ocrAlias: 'account_type',
      formFieldKey: 'banking.account_type'
    },
  ],
  
  // Payslip OCR mappings
  payslip: [
    { 
      ocrAlias: 'employee_name', 
      formFieldKey: 'employment.full_name' 
    },
    { 
      ocrAlias: 'gross_salary', 
      formFieldKey: 'employment.monthly_income',
      transform: (v) => {
        // Extract numeric value from currency string
        const cleaned = v.replace(/[^0-9.]/g, '');
        const parsed = parseFloat(cleaned);
        return isNaN(parsed) ? v : parsed;
      }
    },
    { 
      ocrAlias: 'net_salary', 
      formFieldKey: 'employment.net_income',
      transform: (v) => {
        const cleaned = v.replace(/[^0-9.]/g, '');
        const parsed = parseFloat(cleaned);
        return isNaN(parsed) ? v : parsed;
      }
    },
    { 
      ocrAlias: 'employer_name', 
      formFieldKey: 'employment.employer_name' 
    },
    { 
      ocrAlias: 'employer_address', 
      formFieldKey: 'employment.employer_address' 
    },
    { 
      ocrAlias: 'employee_id', 
      formFieldKey: 'employment.employee_id' 
    },
    { 
      ocrAlias: 'position', 
      formFieldKey: 'employment.position' 
    },
    {
      ocrAlias: 'payment_date',
      formFieldKey: 'employment.last_payment_date'
    },
  ],
  
  // Address proof (utility bill, etc.) OCR mappings
  address_proof: [
    { 
      ocrAlias: 'full_address', 
      formFieldKey: 'residential.full_address' 
    },
    { 
      ocrAlias: 'street_address', 
      formFieldKey: 'residential.street' 
    },
    { 
      ocrAlias: 'suburb', 
      formFieldKey: 'residential.suburb' 
    },
    { 
      ocrAlias: 'city', 
      formFieldKey: 'residential.city' 
    },
    { 
      ocrAlias: 'postal_code', 
      formFieldKey: 'residential.postal_code' 
    },
    { 
      ocrAlias: 'province', 
      formFieldKey: 'residential.province' 
    },
    { 
      ocrAlias: 'country', 
      formFieldKey: 'residential.country' 
    },
  ],
  
  // Employment letter OCR mappings
  employment_letter: [
    { 
      ocrAlias: 'company_name', 
      formFieldKey: 'employment.employer_name' 
    },
    { 
      ocrAlias: 'employee_name', 
      formFieldKey: 'employment.full_name' 
    },
    { 
      ocrAlias: 'position', 
      formFieldKey: 'employment.position' 
    },
    { 
      ocrAlias: 'start_date', 
      formFieldKey: 'employment.start_date',
      transform: (v) => {
        // Try to parse date and format as YYYY-MM-DD
        try {
          const date = new Date(v);
          if (!isNaN(date.getTime())) {
            return date.toISOString().split('T')[0];
          }
        } catch {}
        return v;
      }
    },
    { 
      ocrAlias: 'salary', 
      formFieldKey: 'employment.monthly_income',
      transform: (v) => {
        const cleaned = v.replace(/[^0-9.]/g, '');
        const parsed = parseFloat(cleaned);
        return isNaN(parsed) ? v : parsed;
      }
    },
    { 
      ocrAlias: 'employment_type', 
      formFieldKey: 'employment.employment_type' 
    },
  ],
};

/**
 * Map OCR query results to form fields
 * @param docKey Document type key
 * @param ocrResults OCR query results from backend
 * @returns Mapped form field values with metadata
 */
export function mapOcrToFormFields(
  docKey: string,
  ocrResults: Record<string, OcrQueryResult>
): Record<string, { value: any; confidence?: number; source: string }> {
  const mappings = OCR_FIELD_MAPPINGS[docKey];
  
  if (!mappings) {
    console.warn(`No OCR mappings defined for document type: ${docKey}`);
    return {};
  }
  
  const formData: Record<string, { value: any; confidence?: number; source: string }> = {};
  
  for (const mapping of mappings) {
    const ocrValue = ocrResults[mapping.ocrAlias];
    
    // Only include if value exists and is not empty
    if (ocrValue?.text && ocrValue.text.trim() !== '') {
      const transformedValue = mapping.transform 
        ? mapping.transform(ocrValue.text)
        : ocrValue.text;
      
      formData[mapping.formFieldKey] = {
        value: transformedValue,
        confidence: ocrValue.confidence,
        source: mapping.ocrAlias,
      };
    }
  }
  
  return formData;
}

/**
 * Get document types that support OCR auto-fill
 */
export function getOcrSupportedDocTypes(): string[] {
  return Object.keys(OCR_FIELD_MAPPINGS);
}

/**
 * Check if a document type supports OCR auto-fill
 */
export function isOcrSupported(docKey: string): boolean {
  return docKey in OCR_FIELD_MAPPINGS;
}

/**
 * Get field label from form field key for display
 */
export function getFieldLabel(formFieldKey: string): string {
  const parts = formFieldKey.split('.');
  const fieldName = parts[parts.length - 1];
  
  // Convert snake_case or camelCase to Title Case
  return fieldName
    .replace(/_/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ')
    .trim();
}

