/**
 * OCR Field Mappings - Utility for admin OCR review UI
 * 
 * This file contains utility functions for displaying OCR field labels
 * in a human-readable format for admin review purposes only.
 */

/**
 * Convert a field key to a human-readable label
 * Used in admin OCR review UI to display field names nicely
 */
export function getFieldLabel(fieldKey: string): string {
  // Common field label mappings
  const labelMap: Record<string, string> = {
    // Bank statement fields
    bank_name: 'Bank Name',
    account_holder: 'Account Holder',
    account_number: 'Account Number',
    account_type: 'Account Type',
    statement_period: 'Statement Period',
    opening_balance: 'Opening Balance',
    closing_balance: 'Closing Balance',
    
    // Payslip fields
    gross_salary: 'Gross Salary',
    net_salary: 'Net Salary',
    employer_name: 'Employer Name',
    employee_name: 'Employee Name',
    pay_period: 'Pay Period',
    pay_date: 'Pay Date',
    
    // Identity fields
    first_name: 'First Name',
    last_name: 'Last Name',
    full_name: 'Full Name',
    id_number: 'ID Number',
    date_of_birth: 'Date of Birth',
    
    // Address fields
    address: 'Address',
    city: 'City',
    postal_code: 'Postal Code',
  };

  // Return mapped label if exists
  if (labelMap[fieldKey]) {
    return labelMap[fieldKey];
  }

  // Otherwise, convert snake_case/camelCase to Title Case
  return fieldKey
    .replace(/_/g, ' ')
    .replace(/([A-Z])/g, ' $1')
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}
