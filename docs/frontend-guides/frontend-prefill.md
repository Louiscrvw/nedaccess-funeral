# Dynamic Form Prefill Implementation Guide

**Version:** 1.0  
**Last Updated:** October 28, 2025  
**Target Audience:** Frontend Developers

---

## 📋 Table of Contents

1. [Overview](#overview)
2. [How It Works](#how-it-works)
3. [API Endpoints](#api-endpoints)
4. [Form Definition Structure](#form-definition-structure)
5. [Frontend Implementation](#frontend-implementation)
6. [Styling Guidelines](#styling-guidelines)
7. [Testing & Validation](#testing--validation)
8. [Best Practices](#best-practices)
9. [Troubleshooting](#troubleshooting)

---

## Overview

The **Dynamic Form Prefill System** automatically populates application forms with verified user data from KYC (Know Your Customer) verification. This system is:

- ✅ **Universal**: Works for any product form (funeral cover, credit applications, investments, etc.)
- ✅ **Automatic**: Prefills on page load when KYC is verified
- ✅ **User-Friendly**: Fields remain editable; users can override any value
- ✅ **Zero Configuration**: Driven entirely by form definition metadata
- ✅ **Graceful**: Falls back to manual entry if prefill fails

### Key Benefits

- **Faster Form Completion**: Users don't re-enter verified data
- **Reduced Errors**: Pre-verified data means fewer typos
- **Better UX**: Visual indicators show which fields are verified
- **Compliance**: Maintains audit trail of prefilled vs. user-entered data

---

## How It Works

### The Flow

```
┌─────────────────────────────────────────────────────────────┐
│ 1. User starts filling out an application                   │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 2. Frontend fetches form definition                         │
│    GET /agents/forms/:productKey                            │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 3. Frontend checks if fields have "prefillFromKyc"          │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 4. Frontend verifies user's KYC status                      │
│    (Only prefill if status === 'PASSED')                    │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 5. Frontend triggers prefill                                │
│    POST /applications/:id/prefill-from-kyc                  │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 6. Backend reads form definition                            │
│    Finds all fields with "prefillFromKyc" metadata          │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 7. Backend fetches user's verified KYC data                 │
│    (identity, contact, addresses, employment)               │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 8. Backend writes to application_answers table              │
│    Returns: { updated: ["main_insured.surname", ...] }     │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 9. Frontend reloads application data                        │
│    GET /applications/:id                                    │
└───────────────────────┬─────────────────────────────────────┘
                        │
                        ▼
┌─────────────────────────────────────────────────────────────┐
│ 10. Form displays prefilled values                          │
│     Visual indicators show verified fields                  │
│     User can edit any field                                 │
└─────────────────────────────────────────────────────────────┘
```

---

## API Endpoints

### 1. Get Form Definition

**Endpoint:** `GET /agents/forms/:productKey`

**Purpose:** Fetch the form definition for a specific product (e.g., `funeral_cover_v2`)

**Request:**
```http
GET /agents/forms/funeral_cover_v2
Authorization: Bearer {token}
```

**Response:**
```json
{
  "productId": 1,
  "productKey": "funeral_cover_v2",
  "title": "Funeral Plan Application V2",
  "version": 2,
  "schema": {
    "sections": [
      {
        "key": "main_insured",
        "title": "Main Insured Life",
        "fields": [
          {
            "key": "surname",
            "label": "Surname",
            "type": "text",
            "required": true,
            "prefillFromKyc": "identities.last_name"
          },
          {
            "key": "first_names",
            "label": "First Name(s)",
            "type": "text",
            "required": true,
            "prefillFromKyc": "identities.first_names"
          }
        ]
      }
    ]
  }
}
```

---

### 2. Trigger Auto-Prefill

**Endpoint:** `POST /applications/:id/prefill-from-kyc`

**Purpose:** Automatically populate application fields with verified KYC data

**Request:**
```http
POST /applications/123/prefill-from-kyc
Authorization: Bearer {token}
Content-Type: application/json
```

**Response (Success):**
```json
{
  "updated": [
    "main_insured.surname",
    "main_insured.first_names",
    "main_insured.date_of_birth",
    "main_insured.id_or_passport",
    "main_insured.cell",
    "main_insured.email",
    "main_insured.postal_address_line1",
    "main_insured.suburb",
    "main_insured.town"
  ]
}
```

**Response (No KYC Data):**
```json
{
  "updated": []
}
```

**Response (Error):**
```json
{
  "error": "application_not_found"
}
```

---

### 3. Get Application Data

**Endpoint:** `GET /applications/:id`

**Purpose:** Retrieve application including prefilled answers

**Request:**
```http
GET /applications/123
Authorization: Bearer {token}
```

**Response:**
```json
{
  "id": 123,
  "user_id": 456,
  "product_key": "funeral_cover_v2",
  "status": "APPLICATION",
  "answers": {
    "main_insured.surname": "de Villiers",
    "main_insured.first_names": "Barend FREDRIK",
    "main_insured.date_of_birth": "1992-05-16",
    "main_insured.id_or_passport": "92051600163",
    "main_insured.cell": "+264812345678",
    "main_insured.email": "barend@example.com"
  },
  "created_at": "2025-10-28T10:00:00Z",
  "updated_at": "2025-10-28T10:05:00Z"
}
```

---

### 4. Check KYC Status

**Endpoint:** `GET /kyc/profile`

**Purpose:** Check if user has verified KYC data

**Request:**
```http
GET /kyc/profile
Authorization: Bearer {token}
```

**Response:**
```json
{
  "kycStatus": "PASSED",
  "kycPassedAt": "2025-10-25T14:30:00Z",
  "hasIdentity": true,
  "hasContact": true,
  "hasAddresses": true
}
```

---

## Form Definition Structure

### Field Metadata

Each field in the form definition can include a `prefillFromKyc` property:

```json
{
  "key": "surname",
  "label": "Surname",
  "type": "text",
  "required": true,
  "userside": true,
  "prefillFromKyc": "identities.last_name"  ← This drives prefill
}
```

### Available Source Keys

The `prefillFromKyc` value maps to normalized KYC data:

#### Identity Fields (`identities.*`)

| Source Key | Description | Example Value |
|------------|-------------|---------------|
| `identities.title` | Title (Mr/Mrs/Ms/Dr) | `"Mr"` |
| `identities.first_name` | First name only | `"Barend"` |
| `identities.middle_name` | Middle name(s) | `"FREDRIK"` |
| `identities.last_name` | Surname/Last name | `"de Villiers"` |
| `identities.first_names` | First + Middle combined | `"Barend FREDRIK"` |
| `identities.surname` | Alias for last_name | `"de Villiers"` |
| `identities.date_of_birth` | Date of birth (ISO) | `"1992-05-16"` |
| `identities.dob` | Alias for date_of_birth | `"1992-05-16"` |
| `identities.sex` | Gender (M/F/Other) | `"M"` |
| `identities.nationality` | Nationality | `"Namibian"` |
| `identities.place_of_birth` | Place of birth | `"Omaruru"` |
| `identities.country_of_birth` | Country of birth | `"Namibia"` |
| `identities.residence_status` | Residence status | `"CITIZEN"` |
| `identities.id_type` | ID type | `"NATIONAL_ID"` |
| `identities.id_number` | ID/Passport number | `"92051600163"` |
| `identities.passport_issue_date` | Passport issue date | `"2020-01-15"` |
| `identities.passport_expiry_date` | Passport expiry | `"2030-01-15"` |
| `identities.passport_issue_place` | Issue place | `"Windhoek"` |
| `identities.passport_issue_country` | Issue country | `"Namibia"` |

#### Contact Fields (`contact_details.*`)

| Source Key | Description | Example Value |
|------------|-------------|---------------|
| `contact_details.mobile_country_code` | Country code | `"+264"` |
| `contact_details.mobile_number` | Mobile number | `"812345678"` |
| `contact_details.email` | Email address | `"user@example.com"` |
| `contact_details.allow_email` | Email consent | `true` |
| `contact_details.allow_sms` | SMS consent | `true` |
| `contact_details.allow_phone` | Phone consent | `true` |
| `contact_details.allow_direct_mail` | Mail consent | `false` |

#### Address Fields (`addresses.*`)

**Residential Address:**

| Source Key | Description | Example Value |
|------------|-------------|---------------|
| `addresses.residential.unit_number` | Unit/Apt number | `"12A"` |
| `addresses.residential.building_name` | Building name | `"Green Tower"` |
| `addresses.residential.street_number` | Street number | `"42"` |
| `addresses.residential.street_name` | Street name | `"Independence Ave"` |
| `addresses.residential.address_line_1` | Address line 1 | `"42 Independence Ave"` |
| `addresses.residential.address_line_2` | Address line 2 | `"Green Tower, Unit 12A"` |
| `addresses.residential.suburb` | Suburb/Area | `"Windhoek West"` |
| `addresses.residential.city` | City/Town | `"Windhoek"` |
| `addresses.residential.region` | Region/State | `"Khomas"` |
| `addresses.residential.postal_code` | Postal code | `"9000"` |
| `addresses.residential.country` | Country | `"Namibia"` |

**Postal Address:**

| Source Key | Description |
|------------|-------------|
| `addresses.postal.address_line_1` | Postal address line 1 |
| `addresses.postal.address_line_2` | Postal address line 2 |
| `addresses.postal.suburb` | Postal suburb |
| `addresses.postal.city` | Postal city |
| `addresses.postal.region` | Postal region |
| `addresses.postal.postal_code` | Postal code |
| `addresses.postal.country` | Postal country |

#### Employment Fields (`employment.*`)

| Source Key | Description | Example Value |
|------------|-------------|---------------|
| `employment.employment_status` | Employment status | `"EMPLOYED"` |
| `employment.occupation` | Occupation | `"Software Engineer"` |
| `employment.employer_name` | Employer name | `"Tech Corp"` |
| `employment.income_frequency` | Income frequency | `"MONTHLY"` |
| `employment.total_monthly_income` | Monthly income | `15000.00` |
| `employment.married_in_community_of_property` | Marital regime | `false` |
| `employment.srcfunds_salary` | Source: Salary | `true` |
| `employment.srcfunds_business` | Source: Business | `false` |
| `employment.srcfunds_investment` | Source: Investment | `false` |
| `employment.srcfunds_pension` | Source: Pension | `false` |
| `employment.srcfunds_other` | Source: Other | `false` |
| `employment.srcfunds_other_description` | Other description | `null` |

---

## Frontend Implementation

### Full TypeScript Implementation

```typescript
// =====================================
// Types & Interfaces
// =====================================

interface FormField {
  key: string;
  label: string;
  type: string;
  required?: boolean;
  prefillFromKyc?: string;  // ← The magic metadata
  visibleWhen?: {
    field: string;
    equals: string;
  };
  optionsCategory?: string;
  userside?: boolean;
}

interface FormSection {
  key: string;
  title: string;
  fields: FormField[];
}

interface FormDefinition {
  version: number;
  productKey: string;
  title: string;
  targetAudience: string;
  sections: FormSection[];
}

interface PrefillResult {
  updated: string[];
}

interface KycStatus {
  kycStatus: 'PASSED' | 'PENDING' | 'FAILED' | 'NOT_STARTED';
  kycPassedAt?: string;
  hasIdentity: boolean;
  hasContact: boolean;
  hasAddresses: boolean;
}

// =====================================
// Custom Hook: useFormPrefill
// =====================================

export function useFormPrefill(
  applicationId: number,
  formDefinition: FormDefinition | null,
  onPrefillComplete?: (updatedFields: string[]) => void
) {
  const [isPrefilling, setIsPrefilling] = useState(false);
  const [prefilledFields, setPrefilledFields] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [hasAttempted, setHasAttempted] = useState(false);

  useEffect(() => {
    // Don't attempt multiple times
    if (hasAttempted || !formDefinition) return;

    async function attemptPrefill() {
      try {
        // 1. Check if form has any prefillable fields
        const hasPrefillableFields = formDefinition.sections.some(section =>
          section.fields.some(field => field.prefillFromKyc)
        );

        if (!hasPrefillableFields) {
          console.log('[Prefill] No prefillable fields in this form');
          setHasAttempted(true);
          return;
        }

        // 2. Check KYC status
        const kycResponse = await apiClient.get<KycStatus>('/kyc/profile');
        
        if (kycResponse.kycStatus !== 'PASSED') {
          console.log('[Prefill] KYC not verified, skipping prefill');
          setHasAttempted(true);
          return;
        }

        // 3. Trigger prefill
        setIsPrefilling(true);
        const prefillResponse = await apiClient.post<PrefillResult>(
          `/applications/${applicationId}/prefill-from-kyc`
        );

        const updatedFields = prefillResponse.updated || [];
        setPrefilledFields(updatedFields);
        
        console.log(`[Prefill] ✓ Successfully prefilled ${updatedFields.length} fields`);
        
        // 4. Notify parent component
        if (onPrefillComplete) {
          onPrefillComplete(updatedFields);
        }

      } catch (err) {
        console.error('[Prefill] Failed:', err);
        setError('Auto-prefill failed. Please fill the form manually.');
        // Don't block user - they can still fill manually
      } finally {
        setIsPrefilling(false);
        setHasAttempted(true);
      }
    }

    attemptPrefill();
  }, [applicationId, formDefinition, hasAttempted, onPrefillComplete]);

  return { 
    isPrefilling, 
    prefilledFields, 
    error,
    isFieldPrefilled: (fieldPath: string) => prefilledFields.includes(fieldPath)
  };
}

// =====================================
// Main Component: ApplicationForm
// =====================================

export function ApplicationForm({ 
  applicationId, 
  productKey 
}: { 
  applicationId: number; 
  productKey: string;
}) {
  const [formDefinition, setFormDefinition] = useState<FormDefinition | null>(null);
  const [formData, setFormData] = useState<Record<string, any>>({});
  const [isLoadingForm, setIsLoadingForm] = useState(true);
  const [isLoadingData, setIsLoadingData] = useState(false);

  // 1. Load form definition
  useEffect(() => {
    async function loadForm() {
      try {
        setIsLoadingForm(true);
        const response = await apiClient.get(`/agents/forms/${productKey}`);
        setFormDefinition(response.schema);
      } catch (error) {
        console.error('Failed to load form definition:', error);
        toast.error('Failed to load form');
      } finally {
        setIsLoadingForm(false);
      }
    }
    loadForm();
  }, [productKey]);

  // 2. Load existing application data
  useEffect(() => {
    async function loadApplicationData() {
      try {
        setIsLoadingData(true);
        const app = await apiClient.get(`/applications/${applicationId}`);
        setFormData(app.answers || {});
      } catch (error) {
        console.error('Failed to load application data:', error);
      } finally {
        setIsLoadingData(false);
      }
    }
    loadApplicationData();
  }, [applicationId]);

  // 3. Auto-prefill (happens after form definition loads)
  const { isPrefilling, prefilledFields, error: prefillError, isFieldPrefilled } = useFormPrefill(
    applicationId,
    formDefinition,
    (updatedFields) => {
      // Reload application data after prefill
      async function reloadData() {
        const app = await apiClient.get(`/applications/${applicationId}`);
        setFormData(app.answers || {});
        toast.success(`${updatedFields.length} fields auto-filled from verified data!`);
      }
      reloadData();
    }
  );

  // 4. Handle field changes
  const handleFieldChange = (sectionKey: string, fieldKey: string, value: any) => {
    const fullPath = `${sectionKey}.${fieldKey}`;
    setFormData(prev => ({
      ...prev,
      [fullPath]: value
    }));
  };

  // 5. Handle form submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.put(`/applications/${applicationId}`, { answers: formData });
      toast.success('Application saved successfully!');
    } catch (error) {
      console.error('Failed to save application:', error);
      toast.error('Failed to save application');
    }
  };

  // Loading states
  if (isLoadingForm) {
    return <div className="loading">Loading form...</div>;
  }

  if (!formDefinition) {
    return <div className="error">Form not found</div>;
  }

  // Render form
  return (
    <form onSubmit={handleSubmit} className="application-form">
      <h1>{formDefinition.title}</h1>

      {/* Prefill notification */}
      {isPrefilling && (
        <div className="prefill-notification">
          <div className="spinner" />
          <span>Auto-filling from your verified data...</span>
        </div>
      )}

      {prefillError && (
        <div className="prefill-error">
          <span>⚠️ {prefillError}</span>
        </div>
      )}

      {/* Success message */}
      {prefilledFields.length > 0 && !isPrefilling && (
        <div className="prefill-success">
          ✓ {prefilledFields.length} fields auto-filled from your verified identity
        </div>
      )}

      {/* Render sections */}
      {formDefinition.sections.map(section => (
        <FormSection 
          key={section.key}
          section={section}
          formData={formData}
          onChange={handleFieldChange}
          isFieldPrefilled={isFieldPrefilled}
        />
      ))}

      {/* Submit button */}
      <div className="form-actions">
        <button type="submit" className="btn-primary">
          Save & Continue
        </button>
      </div>
    </form>
  );
}

// =====================================
// Component: FormSection
// =====================================

function FormSection({
  section,
  formData,
  onChange,
  isFieldPrefilled
}: {
  section: FormSection;
  formData: Record<string, any>;
  onChange: (sectionKey: string, fieldKey: string, value: any) => void;
  isFieldPrefilled: (path: string) => boolean;
}) {
  return (
    <div className="form-section">
      <h2>{section.title}</h2>
      <div className="form-fields">
        {section.fields.map(field => {
          const fieldPath = `${section.key}.${field.key}`;
          const value = formData[fieldPath];
          const isPrefilled = isFieldPrefilled(fieldPath);

          return (
            <FormField
              key={field.key}
              field={field}
              sectionKey={section.key}
              value={value}
              onChange={onChange}
              isPrefilled={isPrefilled}
            />
          );
        })}
      </div>
    </div>
  );
}

// =====================================
// Component: FormField
// =====================================

function FormField({
  field,
  sectionKey,
  value,
  onChange,
  isPrefilled
}: {
  field: FormField;
  sectionKey: string;
  value: any;
  onChange: (sectionKey: string, fieldKey: string, value: any) => void;
  isPrefilled: boolean;
}) {
  const handleChange = (newValue: any) => {
    onChange(sectionKey, field.key, newValue);
  };

  return (
    <div className={`form-field ${isPrefilled ? 'prefilled' : ''}`}>
      <label htmlFor={field.key}>
        {field.label}
        {field.required && <span className="required">*</span>}
        {isPrefilled && (
          <span className="prefill-badge" title="Verified from KYC">
            ✓ Verified
          </span>
        )}
      </label>

      {/* Render different input types */}
      {field.type === 'text' || field.type === 'alphanumeric' ? (
        <input
          id={field.key}
          type="text"
          value={value || ''}
          onChange={(e) => handleChange(e.target.value)}
          required={field.required}
          className={isPrefilled ? 'prefilled-input' : ''}
        />
      ) : field.type === 'date' ? (
        <input
          id={field.key}
          type="date"
          value={value || ''}
          onChange={(e) => handleChange(e.target.value)}
          required={field.required}
          className={isPrefilled ? 'prefilled-input' : ''}
        />
      ) : field.type === 'numeric' ? (
        <input
          id={field.key}
          type="number"
          value={value || ''}
          onChange={(e) => handleChange(parseFloat(e.target.value))}
          required={field.required}
          className={isPrefilled ? 'prefilled-input' : ''}
        />
      ) : field.type === 'boolean' ? (
        <input
          id={field.key}
          type="checkbox"
          checked={value || false}
          onChange={(e) => handleChange(e.target.checked)}
          required={field.required}
        />
      ) : field.type === 'dropdown' && field.optionsCategory ? (
        <select
          id={field.key}
          value={value || ''}
          onChange={(e) => handleChange(e.target.value)}
          required={field.required}
          className={isPrefilled ? 'prefilled-input' : ''}
        >
          <option value="">-- Select --</option>
          {/* Load options from your options API */}
        </select>
      ) : null}

      {/* Help text for prefilled fields */}
      {isPrefilled && (
        <small className="prefill-help">
          This field was filled from your verified identity. You can change it if needed.
        </small>
      )}
    </div>
  );
}
```

---

## Styling Guidelines

### CSS for Prefilled Fields

```css
/* =====================================
   Prefill Notifications
   ===================================== */

.prefill-notification {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  background-color: #e3f2fd;
  border-left: 4px solid #2196f3;
  border-radius: 4px;
  margin-bottom: 24px;
  font-size: 14px;
  color: #1565c0;
}

.prefill-success {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background-color: #e8f5e9;
  border-left: 4px solid #4caf50;
  border-radius: 4px;
  margin-bottom: 24px;
  font-size: 14px;
  color: #2e7d32;
  font-weight: 500;
}

.prefill-error {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px 16px;
  background-color: #fff3e0;
  border-left: 4px solid #ff9800;
  border-radius: 4px;
  margin-bottom: 24px;
  font-size: 14px;
  color: #e65100;
}

/* =====================================
   Prefilled Form Fields
   ===================================== */

.form-field.prefilled {
  position: relative;
}

.prefilled-input {
  border-left: 3px solid #4caf50 !important;
  background-color: #f1f8f4;
  transition: all 0.2s ease;
}

.prefilled-input:focus {
  background-color: white;
  border-left-color: #2196f3 !important;
}

.prefill-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-left: 8px;
  padding: 2px 10px;
  background-color: #4caf50;
  color: white;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  border-radius: 12px;
  vertical-align: middle;
}

.prefill-help {
  display: block;
  margin-top: 6px;
  font-size: 12px;
  color: #666;
  font-style: italic;
}

/* =====================================
   Form Layout
   ===================================== */

.application-form {
  max-width: 800px;
  margin: 0 auto;
  padding: 24px;
}

.form-section {
  background: white;
  border-radius: 8px;
  padding: 24px;
  margin-bottom: 24px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.form-section h2 {
  font-size: 20px;
  font-weight: 600;
  color: #333;
  margin-bottom: 20px;
  padding-bottom: 12px;
  border-bottom: 2px solid #f0f0f0;
}

.form-fields {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.form-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-field label {
  font-size: 14px;
  font-weight: 500;
  color: #333;
  display: flex;
  align-items: center;
}

.form-field .required {
  color: #f44336;
  margin-left: 4px;
}

.form-field input,
.form-field select,
.form-field textarea {
  padding: 10px 12px;
  font-size: 14px;
  border: 1px solid #ddd;
  border-radius: 4px;
  transition: all 0.2s ease;
}

.form-field input:focus,
.form-field select:focus,
.form-field textarea:focus {
  outline: none;
  border-color: #2196f3;
  box-shadow: 0 0 0 3px rgba(33, 150, 243, 0.1);
}

/* =====================================
   Loading Spinner
   ===================================== */

.spinner {
  width: 16px;
  height: 16px;
  border: 2px solid rgba(33, 150, 243, 0.2);
  border-top-color: #2196f3;
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* =====================================
   Form Actions
   ===================================== */

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 32px;
}

.btn-primary {
  padding: 12px 24px;
  font-size: 16px;
  font-weight: 600;
  color: white;
  background-color: #2196f3;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.2s ease;
}

.btn-primary:hover {
  background-color: #1976d2;
}

.btn-primary:active {
  background-color: #1565c0;
}

/* =====================================
   Responsive
   ===================================== */

@media (max-width: 768px) {
  .application-form {
    padding: 16px;
  }

  .form-section {
    padding: 16px;
  }

  .prefill-badge {
    display: block;
    margin-left: 0;
    margin-top: 4px;
    width: fit-content;
  }
}
```

---

## Testing & Validation

### Manual Testing Checklist

#### ✅ Basic Prefill Flow

1. **Setup Test User**
   - Create a user account
   - Complete KYC verification (status should be `PASSED`)
   - Verify KYC data exists in database

2. **Test Prefill**
   - Start a new application for any product
   - Observe prefill notification appear
   - Verify fields are populated with correct data
   - Check visual indicators (green borders, badges)

3. **Test Editing**
   - Edit a prefilled field
   - Save the form
   - Reload the page
   - Verify edited value persists

#### ✅ Edge Cases

1. **No KYC Data**
   - Test with user who hasn't completed KYC
   - Verify no prefill attempt occurs
   - Form should be empty, user fills manually

2. **Partial KYC Data**
   - Test with user who has identity but no address
   - Verify identity fields prefill
   - Address fields remain empty

3. **Form with No Prefillable Fields**
   - Test a form that has no `prefillFromKyc` metadata
   - Verify no API call is made
   - No prefill notifications shown

4. **Network Errors**
   - Simulate API failure during prefill
   - Verify graceful error handling
   - User can still fill form manually

5. **Multiple Sections**
   - Test form with multiple sections
   - Verify prefill works across all sections
   - Check field path formatting (`section.field`)

#### ✅ Cross-Product Testing

Test prefill with different products:
- Funeral Cover v2
- Credit Application
- Investment Application
- Any custom form

All should work identically with no code changes.

---

### Automated Tests

```typescript
describe('Form Prefill', () => {
  it('should prefill fields when KYC is verified', async () => {
    // Mock KYC status API
    mockApiClient.get('/kyc/profile').mockResolvedValue({
      kycStatus: 'PASSED',
      hasIdentity: true,
    });

    // Mock prefill API
    mockApiClient.post('/applications/123/prefill-from-kyc').mockResolvedValue({
      updated: ['main_insured.surname', 'main_insured.first_names'],
    });

    // Render form
    render(<ApplicationForm applicationId={123} productKey="funeral_cover_v2" />);

    // Wait for prefill
    await waitFor(() => {
      expect(screen.getByText(/2 fields auto-filled/i)).toBeInTheDocument();
    });
  });

  it('should not prefill when KYC is not verified', async () => {
    mockApiClient.get('/kyc/profile').mockResolvedValue({
      kycStatus: 'PENDING',
      hasIdentity: false,
    });

    render(<ApplicationForm applicationId={123} productKey="funeral_cover_v2" />);

    // Verify no prefill API call
    await waitFor(() => {
      expect(mockApiClient.post).not.toHaveBeenCalled();
    });
  });

  it('should allow user to edit prefilled fields', async () => {
    // ... setup ...

    const surnameInput = screen.getByLabelText(/surname/i);
    expect(surnameInput).toHaveValue('de Villiers');

    // User edits field
    fireEvent.change(surnameInput, { target: { value: 'Smith' } });
    expect(surnameInput).toHaveValue('Smith');
  });

  it('should handle prefill errors gracefully', async () => {
    mockApiClient.post('/applications/123/prefill-from-kyc').mockRejectedValue(
      new Error('Network error')
    );

    render(<ApplicationForm applicationId={123} productKey="funeral_cover_v2" />);

    // Verify error message shown
    await waitFor(() => {
      expect(screen.getByText(/auto-prefill failed/i)).toBeInTheDocument();
    });

    // Form should still be usable
    const surnameInput = screen.getByLabelText(/surname/i);
    expect(surnameInput).toBeEnabled();
  });
});
```

---

## Best Practices

### ✅ Do's

1. **Always Check KYC Status First**
   ```typescript
   const kycStatus = await apiClient.get('/kyc/profile');
   if (kycStatus.kycStatus !== 'PASSED') {
     // Don't attempt prefill
     return;
   }
   ```

2. **Make Fields Editable**
   - Never set `disabled` or `readonly` on prefilled fields
   - Users must be able to override any value

3. **Show Visual Indicators**
   - Green border on prefilled fields
   - "✓ Verified" badge
   - Help text explaining editability

4. **Handle Errors Gracefully**
   - Don't block form if prefill fails
   - Show friendly error message
   - Allow manual entry as fallback

5. **Optimize Performance**
   - Only attempt prefill once per form load
   - Check if fields are already filled before prefilling
   - Use React.memo for field components

6. **Track Prefilled Fields**
   - Keep list of which fields were prefilled
   - Use for analytics and debugging
   - Help audit trail

7. **Test Cross-Product**
   - Ensure solution works for all product forms
   - Don't hardcode field names or sections

### ❌ Don'ts

1. **Don't Lock Prefilled Fields**
   ```typescript
   // ❌ BAD
   <input disabled={isPrefilled} />
   
   // ✅ GOOD
   <input className={isPrefilled ? 'prefilled' : ''} />
   ```

2. **Don't Hardcode Field Mappings**
   ```typescript
   // ❌ BAD
   if (field.key === 'surname') {
     value = kycData.identity.last_name;
   }
   
   // ✅ GOOD - Use metadata from form definition
   if (field.prefillFromKyc) {
     // Backend handles mapping
   }
   ```

3. **Don't Block Form Submission on Prefill Failure**
   ```typescript
   // ❌ BAD
   if (prefillError) {
     return <div>Cannot load form</div>;
   }
   
   // ✅ GOOD
   if (prefillError) {
     showWarning('Auto-prefill failed. Please fill manually.');
   }
   ```

4. **Don't Prefill Sensitive Fields**
   - Banking details
   - Passwords
   - Security questions
   - Beneficiary information (different person)

5. **Don't Skip KYC Verification Check**
   - Always verify `kycStatus === 'PASSED'`
   - Don't prefill from unverified data

6. **Don't Make Multiple Prefill Calls**
   - Use state to track if prefill attempted
   - Only call once per application session

---

## Troubleshooting

### Problem: Prefill Not Working

**Symptoms:** Fields remain empty, no prefill occurs

**Checklist:**
1. ✅ Is user's KYC status `PASSED`?
   - Check: `GET /kyc/profile`
   - Expected: `{ kycStatus: "PASSED" }`

2. ✅ Does form definition have `prefillFromKyc` metadata?
   - Check: `GET /agents/forms/:productKey`
   - Look for `prefillFromKyc` in field definitions

3. ✅ Does user have KYC data in database?
   - Check: `GET /profile/complete`
   - Verify `identity`, `contact`, `addresses` exist

4. ✅ Check browser console for errors
   - API call failures?
   - JavaScript errors?

5. ✅ Check network tab
   - Is `POST /applications/:id/prefill-from-kyc` called?
   - What is the response?

---

### Problem: Wrong Data Prefilled

**Symptoms:** Fields filled with incorrect or mismatched data

**Checklist:**
1. ✅ Verify `prefillFromKyc` source key is correct
   - Example: `identities.last_name` not `identity.last_name`
   - See [Available Source Keys](#available-source-keys)

2. ✅ Check field path formatting
   - Should be: `section_key.field_key`
   - Example: `main_insured.surname`

3. ✅ Verify data type compatibility
   - Date fields need ISO format (`YYYY-MM-DD`)
   - Boolean fields need `true`/`false`
   - Dropdowns need exact option value

---

### Problem: Prefill Indicator Not Showing

**Symptoms:** Data prefills but no visual indicators

**Checklist:**
1. ✅ Is `isFieldPrefilled` function called?
   - Pass field path: `main_insured.surname`
   - Returns `true` if field was prefilled

2. ✅ Are CSS classes applied?
   - Check for `.prefilled-input` class
   - Check for `.prefill-badge` element

3. ✅ Is CSS imported?
   - Verify stylesheet is loaded
   - Check browser dev tools for styles

---

### Problem: Can't Edit Prefilled Fields

**Symptoms:** Prefilled fields are disabled or readonly

**Solution:**
```typescript
// ❌ DON'T DO THIS
<input 
  value={value} 
  readOnly={isPrefilled}  // BAD!
  disabled={isPrefilled}  // BAD!
/>

// ✅ DO THIS
<input 
  value={value}
  onChange={(e) => handleChange(e.target.value)}
  className={isPrefilled ? 'prefilled-input' : ''}
/>
```

---

### Problem: Prefill Fails Silently

**Symptoms:** No error shown, fields not filled, no notification

**Debug Steps:**
1. Check if KYC status is verified
2. Add console logs in `useFormPrefill` hook
3. Check network tab for API call
4. Verify error handling shows messages

**Fix:**
```typescript
catch (err) {
  console.error('[Prefill] Failed:', err);
  setError('Auto-prefill failed');  // Make sure this is set!
  toast.error('Could not auto-fill form');  // Show to user
}
```

---

## Example: Complete User Flow

### Scenario: Agent Creates Application for Client

1. **Agent logs in**
   - Has `agent` role
   - Can create applications for clients

2. **Agent selects client**
   - Client has verified KYC (status: `PASSED`)
   - Client's identity, contact, address data in database

3. **Agent starts new Funeral Cover application**
   - Frontend: `POST /applications` → Creates application
   - Returns: `{ id: 123, status: 'APPLICATION' }`

4. **Frontend loads form definition**
   - `GET /agents/forms/funeral_cover_v2`
   - Receives form schema with `prefillFromKyc` metadata

5. **Frontend checks KYC status**
   - `GET /kyc/profile` (for the client)
   - Response: `{ kycStatus: 'PASSED', hasIdentity: true }`

6. **Frontend triggers prefill**
   - `POST /applications/123/prefill-from-kyc`
   - Backend reads form definition
   - Backend fetches client's KYC data
   - Backend populates `application_answers` table
   - Response: `{ updated: ["main_insured.surname", ...] }`

7. **Frontend shows success notification**
   - "✓ 9 fields auto-filled from verified data"
   - Green notification banner

8. **Frontend reloads application data**
   - `GET /applications/123`
   - Response includes prefilled answers

9. **Form displays with prefilled values**
   - Surname: "de Villiers" (green border, ✓ badge)
   - First Names: "Barend FREDRIK" (green border, ✓ badge)
   - ID: "92051600163" (green border, ✓ badge)
   - ... etc

10. **Agent reviews and edits if needed**
    - All fields remain editable
    - Agent can override any prefilled value

11. **Agent fills remaining fields**
    - Plan selection
    - Beneficiary details
    - Payment information

12. **Agent submits application**
    - `PUT /applications/123` with all answers
    - Application moves to `SUBMITTED` status

---

## Summary

The **Dynamic Form Prefill System** provides:

- ✅ **Zero Configuration**: Works automatically for any product
- ✅ **Form-Driven**: Metadata in JSON controls behavior
- ✅ **User-Friendly**: Visual indicators, editable fields
- ✅ **Robust**: Graceful error handling, fallback to manual entry
- ✅ **Auditable**: Tracks which fields were prefilled
- ✅ **Performant**: Single API call, efficient rendering

### Key Takeaways

1. **Form definitions drive everything** - `prefillFromKyc` metadata
2. **Backend handles mapping** - No frontend logic for data extraction
3. **Always check KYC status** - Only prefill verified data
4. **Never lock fields** - Users must be able to edit
5. **Fail gracefully** - Manual entry is always fallback

### Next Steps

1. ✅ Integrate `useFormPrefill` hook into your form components
2. ✅ Add CSS for visual indicators
3. ✅ Test with multiple product forms
4. ✅ Add analytics tracking for prefill success rates
5. ✅ Document any product-specific customizations

---

**Questions or Issues?**

Contact the backend team or refer to:
- [FRONTEND_FORM_PREFILL_GUIDE.md](./FRONTEND_FORM_PREFILL_GUIDE.md)
- [DATABASE_ERD.md](./DATABASE_ERD.md)
- [AGENT_KYC_FLOW_REQUIREMENTS.md](./AGENT_KYC_FLOW_REQUIREMENTS.md)

---

**Document Version:** 1.0  
**Last Updated:** October 28, 2025  
**Maintained By:** Backend Team

