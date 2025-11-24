/**
 * Field Formatters (Backend)
 * Server-side utilities for formatting field values in CSV exports and API responses
 */

/**
 * Currency formatting options
 */
export interface CurrencyFormatOptions {
  currencySymbol?: string;
  currencyPosition?: 'prefix' | 'suffix';
  thousandsSeparator?: string;
  decimalSeparator?: string;
  decimalPlaces?: number;
}

/**
 * Number formatting options
 */
export interface NumberFormatOptions {
  thousandsSeparator?: string;
  decimalSeparator?: string;
  decimalPlaces?: number;
}

/**
 * Format options from field definition
 */
export interface FormatOptions {
  currencySymbol?: string;
  currencyPosition?: 'prefix' | 'suffix';
  thousandsSeparator?: string;
  decimalSeparator?: string;
  decimalPlaces?: number;
  dateFormat?: string;
}

export type DateFormat = 'date-short' | 'date-long' | 'date-numeric';
export type NumberFormat = 'currency' | 'number' | 'percentage' | 'integer';
export type FieldFormat = DateFormat | NumberFormat;

/**
 * Format a currency value
 * @param value - The value to format (number or string)
 * @param options - Formatting options
 * @returns Formatted currency string
 */
export function formatCurrency(
  value: number | string | null | undefined,
  options?: CurrencyFormatOptions
): string {
  if (value === null || value === undefined || value === '') return '';

  const {
    currencySymbol = 'N$',
    currencyPosition = 'prefix',
    thousandsSeparator = ',',
    decimalSeparator = '.',
    decimalPlaces = 2,
  } = options || {};

  // Convert to number
  const numValue = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(numValue)) return '';

  // Format the number
  const formatted = formatNumberInternal(
    numValue,
    thousandsSeparator,
    decimalSeparator,
    decimalPlaces
  );

  // Add currency symbol
  if (currencyPosition === 'suffix') {
    return `${formatted} ${currencySymbol}`;
  } else {
    return `${currencySymbol} ${formatted}`;
  }
}

/**
 * Format a number value
 * @param value - The value to format
 * @param options - Formatting options
 * @returns Formatted number string
 */
export function formatNumber(
  value: number | string | null | undefined,
  options?: NumberFormatOptions
): string {
  if (value === null || value === undefined || value === '') return '';

  const {
    thousandsSeparator = ',',
    decimalSeparator = '.',
    decimalPlaces = 2,
  } = options || {};

  // Convert to number
  const numValue = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(numValue)) return '';

  return formatNumberInternal(
    numValue,
    thousandsSeparator,
    decimalSeparator,
    decimalPlaces
  );
}

/**
 * Internal number formatting logic
 */
function formatNumberInternal(
  value: number,
  thousandsSeparator: string,
  decimalSeparator: string,
  decimalPlaces: number
): string {
  // Round to specified decimal places
  const rounded = value.toFixed(decimalPlaces);
  const parts = rounded.split('.');
  const integerPart = parts[0] || '';
  const decimalPart = parts[1];

  // Add thousands separator
  const formattedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, thousandsSeparator);

  // Combine with decimal part
  if (decimalPlaces > 0 && decimalPart) {
    return `${formattedInteger}${decimalSeparator}${decimalPart}`;
  }
  return formattedInteger;
}

/**
 * Format a percentage value
 * @param value - The value to format (e.g., 0.15 for 15%, or 15)
 * @param decimalPlaces - Number of decimal places
 * @param asDecimal - If true, treat value as decimal (0.15 = 15%), else as percentage (15 = 15%)
 * @returns Formatted percentage string
 */
export function formatPercentage(
  value: number | string | null | undefined,
  decimalPlaces: number = 2,
  asDecimal: boolean = false
): string {
  if (value === null || value === undefined || value === '') return '';

  // Convert to number
  const numValue = typeof value === 'string' ? parseFloat(value) : value;
  if (isNaN(numValue)) return '';

  // Convert decimal to percentage if needed
  const percentValue = asDecimal ? numValue * 100 : numValue;

  // Format with decimal places
  const formatted = percentValue.toFixed(decimalPlaces);

  return `${formatted}%`;
}

/**
 * Format a date value
 * @param value - The date to format (Date object or ISO string)
 * @param format - The format to use
 * @returns Formatted date string
 */
export function formatDate(
  value: Date | string | null | undefined,
  format: DateFormat = 'date-short'
): string {
  if (!value) return '';

  const date = typeof value === 'string' ? new Date(value) : value;
  if (isNaN(date.getTime())) return '';

  switch (format) {
    case 'date-short':
      // dd/MM/yyyy
      return formatDateShort(date);
    case 'date-long':
      // d MMM yyyy
      return formatDateLong(date);
    case 'date-numeric':
      // YYYY-MM-DD (ISO format)
      return formatDateNumeric(date);
    default:
      return formatDateShort(date);
  }
}

/**
 * Format date as dd/MM/yyyy
 */
function formatDateShort(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Format date as d MMM yyyy
 */
function formatDateLong(date: Date): string {
  const day = date.getDate();
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const month = monthNames[date.getMonth()];
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

/**
 * Format date as YYYY-MM-DD
 */
function formatDateNumeric(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Format a field value based on field definition
 * @param value - The value to format
 * @param format - The format type
 * @param formatOptions - The format options
 * @returns Formatted string
 */
export function formatFieldValue(
  value: any,
  format?: FieldFormat,
  formatOptions?: FormatOptions
): string {
  if (value === null || value === undefined) return '';

  if (!format) return String(value);

  switch (format) {
    case 'currency':
      return formatCurrency(value, formatOptions);
    case 'number':
      return formatNumber(value, formatOptions);
    case 'integer':
      return formatNumber(value, { ...formatOptions, decimalPlaces: 0 });
    case 'percentage':
      return formatPercentage(value, formatOptions?.decimalPlaces);
    case 'date-short':
    case 'date-long':
    case 'date-numeric':
      return formatDate(value, format);
    default:
      return String(value);
  }
}

