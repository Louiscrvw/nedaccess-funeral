# Frontend Dropdown Implementation Guide

## Table of Contents
1. [Overview](#overview)
2. [How It Works](#how-it-works)
3. [Fetching Dropdown Options](#fetching-dropdown-options)
4. [Rendering Dropdowns](#rendering-dropdowns)
5. [Saving Values](#saving-values)
6. [Prefill Integration](#prefill-integration)
7. [Caching Strategy](#caching-strategy)
8. [Validation](#validation)
9. [Error Handling](#error-handling)
10. [Testing Checklist](#testing-checklist)
11. [Common Patterns](#common-patterns)
12. [Troubleshooting](#troubleshooting)

---

## Overview

**The dropdown system has been standardized** to ensure data integrity and consistency across the application:

- **Database**: Always stores **codes** (e.g., `"M"`, `"EMPLOYED"`, `"DEBIT_ORDER"`)
- **Lookups Table**: Maps codes to human-readable **labels** (`"M"` → `"Male"`)
- **Form Definitions**: All dropdown fields use `optionsCategory` (no more embedded `options`)
- **Backend**: Validates codes against lookup table on save
- **Frontend**: Fetches `{ value, label }` pairs from API and saves only `value` (the code)

**Key Change**: Embedded `options` arrays in form JSONs are **deprecated**. All dropdowns now reference a lookup category.

---

## How It Works

### Data Flow

```
1. Form Definition
   → Field has `type: "dropdown"` and `optionsCategory: "gender"`

2. Frontend Fetches Options
   → GET /api/lookups/gender
   → Response: [{ value: "M", label: "Male" }, { value: "F", label: "Female" }]

3. User Selects Option
   → Dropdown shows "Male" but stores "M" in state

4. Form Submission
   → Saves "M" to backend (not "Male")

5. Backend Validation
   → Validates "M" exists in lookup table
   → Rejects invalid codes

6. Database Storage
   → Stores "M" in application_answers table

7. Form Retrieval
   → Backend returns "M"
   → Frontend fetches lookups again
   → Displays "Male" to user
```

### Code vs Label

| What | Where | Example |
|------|-------|---------|
| **Code** | Database, API requests/responses | `"M"`, `"EMPLOYED"`, `"DEBIT_ORDER"` |
| **Label** | UI display only | `"Male"`, `"Employed"`, `"Debit Order"` |

**Critical**: Always save `option.value` (code), never `option.label`.

---

## Fetching Dropdown Options

### API Endpoint

```
GET /api/lookups/{category}
```

**Query Parameters:**
- `q` (optional): Search query for filtering options

**Response:**
```json
[
  { "value": "M", "label": "Male" },
  { "value": "F", "label": "Female" }
]
```

### TypeScript Interface

```typescript
export interface LookupOption {
  value: string;
  label: string;
}
```

### Example: Fetching Options

```typescript
import { apiClient } from './api';

async function fetchLookupOptions(category: string): Promise<LookupOption[]> {
  try {
    const response = await apiClient.get(`/api/lookups/${category}`);
    return response.data;
  } catch (error) {
    console.error(`Failed to fetch lookup options for ${category}:`, error);
    return [];
  }
}
```

---

## Rendering Dropdowns

### React Component Example

```tsx
import React, { useState, useEffect } from 'react';
import { apiClient } from '../api';

interface DropdownFieldProps {
  field: {
    key: string;
    label: string;
    type: string;
    optionsCategory?: string;
    required?: boolean;
  };
  value: string;
  onChange: (value: string) => void;
  error?: string;
}

export const DropdownField: React.FC<DropdownFieldProps> = ({
  field,
  value,
  onChange,
  error
}) => {
  const [options, setOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!field.optionsCategory) {
      console.warn(`Dropdown field "${field.key}" missing optionsCategory`);
      return;
    }

    setLoading(true);
    apiClient.get(`/api/lookups/${field.optionsCategory}`)
      .then(response => {
        setOptions(response.data);
      })
      .catch(error => {
        console.error(`Failed to load options for ${field.optionsCategory}:`, error);
        setOptions([]);
      })
      .finally(() => setLoading(false));
  }, [field.optionsCategory]);

  if (loading) {
    return <div>Loading options...</div>;
  }

  return (
    <div className="form-field">
      <label htmlFor={field.key}>
        {field.label}
        {field.required && <span className="required">*</span>}
      </label>
      
      <select
        id={field.key}
        value={value || ''}
        onChange={(e) => onChange(e.target.value)}
        required={field.required}
        className={error ? 'error' : ''}
      >
        <option value="">-- Select --</option>
        {options.map(opt => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
      
      {error && <span className="error-message">{error}</span>}
    </div>
  );
};
```

### Using Material-UI / Ant Design

```tsx
// Material-UI Example
import { FormControl, InputLabel, Select, MenuItem } from '@mui/material';

export const MuiDropdownField: React.FC<DropdownFieldProps> = ({
  field,
  value,
  onChange,
  error
}) => {
  const [options, setOptions] = useState<LookupOption[]>([]);

  useEffect(() => {
    if (field.optionsCategory) {
      apiClient.get(`/api/lookups/${field.optionsCategory}`)
        .then(res => setOptions(res.data))
        .catch(console.error);
    }
  }, [field.optionsCategory]);

  return (
    <FormControl fullWidth error={!!error} required={field.required}>
      <InputLabel>{field.label}</InputLabel>
      <Select
        value={value || ''}
        onChange={(e) => onChange(e.target.value as string)}
      >
        <MenuItem value="">-- Select --</MenuItem>
        {options.map(opt => (
          <MenuItem key={opt.value} value={opt.value}>
            {opt.label}
          </MenuItem>
        ))}
      </Select>
      {error && <FormHelperText>{error}</FormHelperText>}
    </FormControl>
  );
};
```

---

## Saving Values

### Critical Rule

**ALWAYS save `option.value` (the code), NEVER save `option.label`.**

### Example: Form Submission

```typescript
// ❌ WRONG - Saving labels
const formData = {
  'personal_info.gender': 'Male',  // WRONG!
  'personal_info.marital_status': 'Single'  // WRONG!
};

// ✅ CORRECT - Saving codes
const formData = {
  'personal_info.gender': 'M',  // Correct
  'personal_info.marital_status': 'S'  // Correct
};
```

### Saving to Backend

```typescript
async function saveApplicationAnswers(
  applicationId: number,
  answers: Record<string, any>
): Promise<void> {
  try {
    await apiClient.patch(`/api/applications/${applicationId}/answers`, {
      answers
    });
  } catch (error) {
    // Backend will reject invalid codes
    if (error.response?.status === 400) {
      const details = error.response.data.details;
      console.error('Validation errors:', details);
      // Handle validation errors in UI
    }
    throw error;
  }
}
```

---

## Prefill Integration

### How Prefill Works

When loading a form with prefill data:

1. Backend returns **codes** from KYC/profile data
2. Frontend receives codes (e.g., `"M"`)
3. Frontend loads dropdown options
4. Frontend matches code to display label (`"M"` → `"Male"`)

### Example: Prefilling Form

```typescript
async function loadFormWithPrefill(productKey: string, clientId?: string) {
  // 1. Fetch prefill data
  const prefillUrl = clientId 
    ? `/api/forms/${productKey}/prefill?clientId=${clientId}`
    : `/api/forms/${productKey}/prefill`;
  
  const prefillResponse = await apiClient.get(prefillUrl);
  const prefillData = prefillResponse.data.prefilled; // Contains codes
  
  // 2. Load form definition
  const formResponse = await apiClient.get(`/api/agents/forms/${productKey}`);
  const formDef = formResponse.data;
  
  // 3. Initialize form state with prefilled codes
  const initialValues: Record<string, any> = { ...prefillData };
  
  // 4. Load all dropdown options (codes will match)
  for (const section of formDef.sections) {
    if (!section.fields) continue;
    for (const field of section.fields) {
      if (field.type === 'dropdown' && field.optionsCategory) {
        // Options will be loaded per field when rendering
        // The prefilled code (e.g., "M") will match option.value
      }
    }
  }
  
  return { formDef, initialValues };
}
```

### Verifying Prefill Match

```typescript
// When rendering dropdown, verify prefilled value exists in options
useEffect(() => {
  if (value && options.length > 0) {
    const valueExists = options.some(opt => opt.value === value);
    if (!valueExists) {
      console.warn(
        `Prefilled value "${value}" not found in options for ${field.key}. ` +
        `Available: ${options.map(o => o.value).join(', ')}`
      );
    }
  }
}, [value, options]);
```

---

## Caching Strategy

**Recommended**: Cache lookup options globally to avoid redundant API calls.

### Global Cache Implementation

```typescript
// lookupCache.ts
const lookupCache = new Map<string, LookupOption[]>();
const cacheExpiry = new Map<string, number>();
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

export async function getLookupOptions(
  category: string
): Promise<LookupOption[]> {
  const now = Date.now();
  const cached = lookupCache.get(category);
  const expiry = cacheExpiry.get(category);
  
  // Return cached if still valid
  if (cached && expiry && now < expiry) {
    return cached;
  }
  
  // Fetch from API
  try {
    const response = await apiClient.get(`/api/lookups/${category}`);
    const options = response.data;
    
    // Update cache
    lookupCache.set(category, options);
    cacheExpiry.set(category, now + CACHE_TTL);
    
    return options;
  } catch (error) {
    console.error(`Failed to fetch lookups for ${category}:`, error);
    
    // Return stale cache if available
    if (cached) {
      console.warn(`Using stale cache for ${category}`);
      return cached;
    }
    
    return [];
  }
}

export function clearLookupCache(category?: string): void {
  if (category) {
    lookupCache.delete(category);
    cacheExpiry.delete(category);
  } else {
    lookupCache.clear();
    cacheExpiry.clear();
  }
}
```

### Using Cached Lookups

```typescript
// In component
useEffect(() => {
  if (field.optionsCategory) {
    getLookupOptions(field.optionsCategory)
      .then(setOptions)
      .catch(console.error);
  }
}, [field.optionsCategory]);
```

---

## Validation

### Frontend Validation

```typescript
function validateDropdownValue(
  value: string,
  options: LookupOption[],
  required: boolean
): string | null {
  if (!value && required) {
    return 'This field is required';
  }
  
  if (value && !options.some(opt => opt.value === value)) {
    return `Invalid value. Please select from the dropdown.`;
  }
  
  return null;
}
```

### Backend Validation

The backend automatically validates dropdown codes against the lookup table:

```
PATCH /api/applications/:id/answers
{
  "answers": {
    "personal_info.gender": "INVALID_CODE"
  }
}

Response (400):
{
  "error": "validation_failed",
  "details": {
    "personal_info.gender": {
      "message": "invalid_option_for_category_gender"
    }
  }
}
```

---

## Error Handling

### Common Errors

| Error | Cause | Solution |
|-------|-------|----------|
| `404` from lookups API | Category doesn't exist in DB | Check `optionsCategory` value in form |
| `400` validation_failed | Sent label instead of code | Always save `option.value`, not `option.label` |
| Empty dropdown | API failed, no cache | Implement fallback UI, check network |
| Prefilled value not in dropdown | Code mismatch (e.g., "Male" vs "M") | Ensure backend sends codes, not labels |

### Error Handling Example

```typescript
try {
  const options = await apiClient.get(`/api/lookups/${category}`);
  setOptions(options.data);
  setError(null);
} catch (error) {
  if (error.response?.status === 404) {
    setError(`Dropdown category "${category}" not found. Contact support.`);
  } else {
    setError('Failed to load options. Please try again.');
  }
  setOptions([]);
}
```

---

## Testing Checklist

### Unit Tests

- [ ] Dropdown renders with correct options
- [ ] Selected value displays correct label
- [ ] Saving form sends code, not label
- [ ] Validation rejects invalid codes
- [ ] Prefilled codes map to correct labels

### Integration Tests

- [ ] Fetch options from API successfully
- [ ] Handle API errors gracefully
- [ ] Cache prevents redundant API calls
- [ ] Stale cache used on API failure
- [ ] Form submission with dropdown values succeeds

### End-to-End Tests

- [ ] Complete KYC (stores `sex: "M"`)
- [ ] Start application
- [ ] Prefilled gender shows "Male" (from code "M")
- [ ] Change to "Female"
- [ ] Submit form
- [ ] Verify database has `gender: "F"` (code, not label)
- [ ] Reload form
- [ ] Verify gender dropdown shows "Female" correctly

---

## Common Patterns

### Searchable Dropdown

```typescript
const [searchQuery, setSearchQuery] = useState('');
const [options, setOptions] = useState<LookupOption[]>([]);

useEffect(() => {
  if (field.optionsCategory) {
    const url = searchQuery
      ? `/api/lookups/${field.optionsCategory}?q=${encodeURIComponent(searchQuery)}`
      : `/api/lookups/${field.optionsCategory}`;
    
    apiClient.get(url)
      .then(res => setOptions(res.data))
      .catch(console.error);
  }
}, [field.optionsCategory, searchQuery]);
```

### Cascading Dropdowns

```typescript
// Country dropdown changes → Region dropdown updates
useEffect(() => {
  if (selectedCountry && field.key === 'region') {
    // Region options depend on country
    apiClient.get(`/api/lookups/region?country=${selectedCountry}`)
      .then(res => setOptions(res.data))
      .catch(console.error);
  }
}, [selectedCountry, field.key]);
```

### Multi-Select Dropdown

```typescript
// Save as array of codes
const [selectedValues, setSelectedValues] = useState<string[]>([]);

const handleChange = (event: SelectChangeEvent<string[]>) => {
  const values = event.target.value as string[];
  setSelectedValues(values);
  onChange(values); // Saves: ["M", "F"] not ["Male", "Female"]
};
```

---

## Troubleshooting

### Issue: Dropdown shows code instead of label

**Symptoms**: Dropdown displays "M" instead of "Male"

**Causes**:
- Options not loaded from API
- Options API call failed
- Wrong data structure

**Solutions**:
```typescript
// 1. Check if options loaded
console.log('Options for', field.optionsCategory, ':', options);

// 2. Verify data structure
// Should be: [{ value: "M", label: "Male" }]
// NOT: ["M", "F"] or [{ id: 1, name: "Male" }]

// 3. Check API response
const response = await apiClient.get(`/api/lookups/${category}`);
console.log('API response:', response.data);
```

### Issue: Form submission fails with validation error

**Symptoms**: Backend returns `400 validation_failed`

**Causes**:
- Sending label ("Male") instead of code ("M")
- Sending invalid/outdated code
- Code exists but in wrong category

**Solutions**:
```typescript
// 1. Verify saving code, not label
console.log('Saving value:', formState[fieldKey]); // Should be "M" not "Male"

// 2. Check if code exists in current options
const option = options.find(opt => opt.value === formState[fieldKey]);
if (!option) {
  console.error(`Value "${formState[fieldKey]}" not in options for ${field.key}`);
}

// 3. Re-fetch options before submission
await getLookupOptions(field.optionsCategory);
```

### Issue: Prefilled value not showing in dropdown

**Symptoms**: Dropdown empty despite prefill data

**Causes**:
- Prefill returns label, dropdown expects code
- Code changed in lookup table
- Race condition (options load after value set)

**Solutions**:
```typescript
// 1. Verify prefill returns codes
console.log('Prefilled data:', prefillData); // Should have codes like "M", not "Male"

// 2. Load options before setting value
await getLookupOptions(field.optionsCategory);
setFormState(prefillData);

// 3. Add defensive check
useEffect(() => {
  if (value && options.length > 0) {
    const exists = options.some(opt => opt.value === value);
    if (!exists) {
      console.warn(`Value "${value}" not found for ${field.key}`);
      // Optionally clear invalid value
      onChange('');
    }
  }
}, [value, options]);
```

### Issue: Options empty or not loading

**Symptoms**: Dropdown has no options

**Causes**:
- Lookups not imported to database
- Category name mismatch
- API endpoint incorrect
- Network error

**Solutions**:
```typescript
// 1. Verify category name
console.log('Loading options for category:', field.optionsCategory);

// 2. Test API directly
fetch(`http://localhost:4001/api/lookups/${field.optionsCategory}`)
  .then(r => r.json())
  .then(console.log);

// 3. Check backend logs
// Backend should have: "Loaded lookups for category: gender"

// 4. Verify database
// Run: SELECT * FROM dropdown_values WHERE category = 'gender'
```

---

## Summary

### Key Takeaways

1. **Always use codes** (`"M"`, not `"Male"`) for storage and transmission
2. **Labels are display-only** - never save them to database or send in API calls
3. **Fetch options from `/api/lookups/{category}`** - no embedded options in forms
4. **Cache lookups globally** to improve performance
5. **Validate dropdown values** on both frontend and backend
6. **Test prefill integration** to ensure codes map correctly
7. **Handle errors gracefully** with fallback UI

### Migration Checklist

If migrating from embedded options:

- [ ] Update all form JSONs to use `optionsCategory`
- [ ] Remove embedded `options` arrays
- [ ] Import lookup data to database (`yarn lookups:import`)
- [ ] Update frontend to fetch from `/api/lookups`
- [ ] Test that codes (not labels) are saved
- [ ] Verify prefill works with codes
- [ ] Update all existing dropdown components
- [ ] Test form submission end-to-end

---

## Additional Resources

- **Backend API**: `/api/lookups/{category}`
- **Lookup Categories**: See `DROPDOWN_AUDIT.md` for complete list
- **Form Schema**: See `FRONTEND_FORM_DEFINITION_GUIDE.md`
- **Prefill Guide**: See existing prefill documentation

**Questions?** Contact the backend team or refer to the API documentation.

