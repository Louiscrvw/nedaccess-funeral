import { useState, useEffect, type FC, type ReactNode, type ChangeEvent, type FormEvent, type MouseEvent, type KeyboardEvent, type ChangeEventHandler } from 'react';
import { TextField, type TextFieldProps } from '@mui/material';
import { formatFieldValue, parseFormattedValue } from '../lib/formatters';
import type { FieldFormat, FormatOptions } from '../types/form';

export interface FormattedTextFieldProps extends Omit<TextFieldProps, 'onChange' | 'value' | 'type'> {
  value: any;
  onChange: (value: any) => void;
  format?: FieldFormat;
  formatOptions?: FormatOptions;
  readOnly?: boolean;
}

/**
 * FormattedTextField component
 * Displays formatted values and handles input masking for numbers, currency, and dates
 */
export function FormattedTextField({
  value,
  onChange,
  format,
  formatOptions,
  readOnly,
  ...textFieldProps
}: FormattedTextFieldProps) {
  // State for the display value (formatted)
  const [displayValue, setDisplayValue] = useState<string>('');
  const [isFocused, setIsFocused] = useState(false);

  // Update display value when value or format changes
  useEffect(() => {
    if (isFocused) {
      // When focused, show the raw value for easier editing
      if (format && isNumericFormat(format)) {
        // For numeric formats, show without thousands separators but keep decimal separator
        const parsed = parseFormattedValue(String(value || ''), format, formatOptions);
        setDisplayValue(parsed !== undefined ? String(parsed) : '');
      } else {
        setDisplayValue(value || '');
      }
    } else {
      // When not focused, show formatted value
      const formatted = formatFieldValue(value, format, formatOptions);
      setDisplayValue(formatted);
    }
  }, [value, format, formatOptions, isFocused]);

  const isNumericFormat = (fmt?: FieldFormat): boolean => {
    return fmt === 'currency' || fmt === 'number' || fmt === 'integer' || fmt === 'percentage';
  };

  const isDateFormat = (fmt?: FieldFormat): boolean => {
    return fmt === 'date-short' || fmt === 'date-long' || fmt === 'date-numeric';
  };

  const handleFocus = () => {
    setIsFocused(true);
    // Convert to editable format
    if (format && isNumericFormat(format)) {
      const parsed = parseFormattedValue(String(value || ''), format, formatOptions);
      setDisplayValue(parsed !== undefined ? String(parsed) : '');
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    // Format the value on blur
    if (format) {
      const parsed = parseFormattedValue(displayValue, format, formatOptions);
      if (parsed !== undefined && parsed !== value) {
        onChange(parsed);
      }
    }
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const newValue = event.target.value;
    
    if (format && isNumericFormat(format)) {
      // For numeric formats, validate and restrict input
      // Allow digits, decimal separator, minus sign
      const decimalSep = formatOptions?.decimalSeparator || '.';
      const allowedChars = new RegExp(`^-?\\d*\\${decimalSep}?\\d*$`);
      
      if (allowedChars.test(newValue) || newValue === '') {
        setDisplayValue(newValue);
        
        // Parse and send to form
        const parsed = parseFormattedValue(newValue, format, formatOptions);
        if (parsed !== undefined) {
          onChange(parsed);
        } else if (newValue === '') {
          onChange(undefined);
        }
      }
    } else if (format && isDateFormat(format)) {
      // For date formats, let the native input handle it
      setDisplayValue(newValue);
      onChange(newValue);
    } else {
      // For other formats, pass through
      setDisplayValue(newValue);
      onChange(newValue);
    }
  };

  // Determine input type
  let inputType: string = 'text';
  if (format && isDateFormat(format)) {
    inputType = 'date';
  } else if (format && isNumericFormat(format)) {
    // Use text input with numeric validation for better control over formatting
    inputType = 'text';
  }

  // For read-only display, just show formatted value
  if (readOnly) {
    const formatted = formatFieldValue(value, format, formatOptions);
    return (
      <TextField
        {...textFieldProps}
        value={formatted}
        InputProps={{
          readOnly: true,
          ...textFieldProps.InputProps,
        }}
        sx={{
          ...textFieldProps.sx,
          '& .MuiInputBase-input': {
            cursor: 'not-allowed',
            bgcolor: 'action.disabledBackground',
          },
        }}
      />
    );
  }

  return (
    <TextField
      {...textFieldProps}
      type={inputType}
      value={displayValue}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      inputProps={{
        ...textFieldProps.inputProps,
        inputMode: isNumericFormat(format) ? 'decimal' : undefined,
      }}
    />
  );
}

export default FormattedTextField;

