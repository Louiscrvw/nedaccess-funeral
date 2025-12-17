import { useState, useEffect } from 'react';
import {
  TextField,
  InputAdornment,
  Select,
  MenuItem,
  FormControl,
  Box,
  FormHelperText
} from '@mui/material';
import { Phone as PhoneIcon } from '@mui/icons-material';
import { validatePhone, formatPhoneForE164, PHONE_VALIDATION_RULES } from '../../lib/validators';

interface PhoneInputProps {
  value: string;
  onChange: (value: string) => void;
  error?: string;
  countryCode?: string;
  label?: string;
  required?: boolean;
  disabled?: boolean;
  helperText?: string;
  onBlur?: () => void;
  fullWidth?: boolean;
}

const COUNTRY_CODES = [
  { code: '+264', country: 'Namibia', flag: '🇳🇦' },
  { code: '+27', country: 'South Africa', flag: '🇿🇦' },
  { code: '+267', country: 'Botswana', flag: '🇧🇼' },
  { code: '+260', country: 'Zambia', flag: '🇿🇲' },
  { code: '+263', country: 'Zimbabwe', flag: '🇿🇼' },
  { code: '+1', country: 'USA/Canada', flag: '🇺🇸' },
  { code: '+44', country: 'UK', flag: '🇬🇧' },
];

export function PhoneInput({
  value,
  onChange,
  error,
  countryCode = '+264',
  label = 'Mobile Number',
  required = false,
  disabled = false,
  helperText,
  onBlur,
  fullWidth = true
}: PhoneInputProps) {
  const [selectedCountryCode, setSelectedCountryCode] = useState(countryCode);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [touched, setTouched] = useState(false);

  // Parse initial value
  useEffect(() => {
    if (value && value.startsWith('+')) {
      // Find matching country code
      const matchingCode = COUNTRY_CODES.find(cc => value.startsWith(cc.code));
      if (matchingCode) {
        setSelectedCountryCode(matchingCode.code);
        setPhoneNumber(value.slice(matchingCode.code.length));
      } else {
        setPhoneNumber(value);
      }
    } else if (value) {
      setPhoneNumber(value);
    }
  }, [value]);

  const handlePhoneChange = (newPhoneNumber: string) => {
    // Allow only digits
    const cleaned = newPhoneNumber.replace(/[^\d]/g, '');
    setPhoneNumber(cleaned);
    
    // Construct full E.164 number
    const fullNumber = cleaned ? `${selectedCountryCode}${cleaned}` : selectedCountryCode;
    onChange(fullNumber);
  };

  const handleCountryCodeChange = (newCode: string) => {
    setSelectedCountryCode(newCode);
    
    // Update full number with new country code
    const fullNumber = phoneNumber ? `${newCode}${phoneNumber}` : newCode;
    onChange(fullNumber);
  };

  const handleBlur = () => {
    setTouched(true);
    if (onBlur) {
      onBlur();
    }
  };

  // Validate on blur if touched
  const validationError = touched && phoneNumber ? validatePhone(`${selectedCountryCode}${phoneNumber}`, selectedCountryCode).error : undefined;
  const displayError = error || validationError;
  
  // Get example for current country
  const countryRule = PHONE_VALIDATION_RULES[selectedCountryCode];
  const examplePlaceholder = countryRule?.example || '812345678';
  const countryHelperText = countryRule 
    ? `Enter ${countryRule.length} digits (e.g., ${countryRule.example})`
    : 'Enter number without country code';

  return (
    <Box sx={{ display: 'flex', gap: 1, width: fullWidth ? '100%' : 'auto' }}>
      <FormControl sx={{ minWidth: 140 }} error={!!displayError} disabled={disabled}>
        <Select
          value={selectedCountryCode}
          onChange={(e) => handleCountryCodeChange(e.target.value)}
          size="small"
          sx={{ height: 56 }}
        >
          {COUNTRY_CODES.map((cc) => (
            <MenuItem key={cc.code} value={cc.code}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <span>{cc.flag}</span>
                <span>{cc.code}</span>
              </Box>
            </MenuItem>
          ))}
        </Select>
        {displayError && <FormHelperText>{displayError}</FormHelperText>}
      </FormControl>

      <TextField
        value={phoneNumber}
        onChange={(e) => handlePhoneChange(e.target.value)}
        onBlur={handleBlur}
        label={label}
        required={required}
        disabled={disabled}
        fullWidth
        error={!!displayError}
        helperText={displayError || helperText || countryHelperText}
        placeholder={examplePlaceholder}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <PhoneIcon />
            </InputAdornment>
          ),
        }}
        inputProps={{
          inputMode: 'numeric',
          pattern: '[0-9]*'
        }}
      />
    </Box>
  );
}

