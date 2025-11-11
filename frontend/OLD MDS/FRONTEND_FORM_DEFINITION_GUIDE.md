# Frontend Form Definition Guide

## Complete Reference for Rendering Dynamic Forms

This guide explains every property, tag, and logic element in the form definitions and how the frontend should handle them.

---

## Table of Contents

1. [Form Root Properties](#form-root-properties)
2. [Field Properties](#field-properties)
3. [Section Types](#section-types)
4. [Conditional Logic](#conditional-logic)
5. [Field Types & Validation](#field-types--validation)
6. [Document Requirements](#document-requirements)
7. [Workflow Integration](#workflow-integration)
8. [Role-Based Rendering](#role-based-rendering)
9. [Prefill Mechanism](#prefill-mechanism)
10. [Form Submission](#form-submission)
11. [Common Pitfalls](#common-pitfalls)

---

## 1. Form Root Properties

### `version` (number)
- **Purpose**: Form schema version
- **Frontend Action**: Display in debug/admin views, send to backend on save
- **Example**: `"version": 3`

### `productKey` (string)
- **Purpose**: Unique identifier for the product type
- **Frontend Action**: Used in API endpoints (`/api/forms/{productKey}`)
- **Example**: `"productKey": "funeral_cover"`

### `title` (string)
- **Purpose**: Display name of the form
- **Frontend Action**: Show as page title or form header
- **Example**: `"title": "Funeral Plan Application"`

### `description` (string)
- **Purpose**: Detailed description of the product
- **Frontend Action**: Display as subtitle or help text
- **Example**: `"description": "Complete funeral insurance application..."`

### `shortDescription` (string)
- **Purpose**: Brief summary for listings
- **Frontend Action**: Use in product selection cards/lists
- **Example**: `"shortDescription": "Digital funeral cover application"`

### `targetAudience` (string)
- **Values**: `"user"`, `"agent"`, `"both"`
- **Frontend Action**: 
  - `"user"`: Only show to regular users
  - `"agent"`: Only show to agents in agent portal
  - `"both"`: Show to both user types
- **Example**: `"targetAudience": "agent"`

### `visibility` (object)
- **Purpose**: Fine-grained visibility control
- **Properties**: `user`, `agent`, `admin` (all boolean)
- **Frontend Action**: Check current user role against these flags
- **Example**:
```json
"visibility": { 
  "user": true, 
  "agent": true, 
  "admin": true 
}
```

### `workflow` (object)
- **Purpose**: Defines application lifecycle states
- **Frontend Action**: See [Workflow Integration](#workflow-integration)
- **Properties**: `initial`, `states`

---

## 2. Field Properties

### Core Properties

#### `key` (string) **[REQUIRED]**
- **Purpose**: Unique identifier within the section
- **Frontend Action**: 
  - Use as form field name
  - When saving, construct full path: `{sectionKey}.{fieldKey}`
  - Example: `agent_info.agent_number`
- **Important**: Never use just `key` alone when saving to backend

#### `label` (string) **[REQUIRED]**
- **Purpose**: Human-readable label
- **Frontend Action**: Display as field label
- **Example**: `"label": "Agent Number"`

#### `type` (string) **[REQUIRED]**
- **Purpose**: Field input type
- **Frontend Action**: See [Field Types & Validation](#field-types--validation)
- **Values**: `text`, `numeric`, `alphanumeric`, `date`, `dropdown`, `boolean`, `signature`, `file`

#### `required` (boolean)
- **Purpose**: Whether field must be filled
- **Frontend Action**:
  - Add visual indicator (asterisk, color)
  - Validate on blur and submit
  - **BUT**: Check `requiredWhen` first (see below)
  - **AND**: If field is hidden by `visibleWhen`, skip validation
- **Example**: `"required": true`

### Read-Only & Editability

#### `readonly` (boolean)
- **Purpose**: Field is visible but cannot be edited
- **Frontend Action**: 
  - **MUST** disable input (make non-editable)
  - Display value in read-only style (gray background, disabled cursor)
  - Still send value to backend on save
  - Use for: calculated fields, prefilled values user shouldn't change
- **Example**: `"readonly": true`
- **Common Use**: Agent number, calculated premiums, timestamps

#### `userside` (boolean)
- **Purpose**: Controls which user type can see/edit the field
- **Frontend Action**:
  ```typescript
  if (field.userside === false) {
    // Agent/admin field - HIDE from regular users
    if (currentUserRole === 'user') {
      return null; // Don't render
    }
  } else if (field.userside === true) {
    // User field - visible to everyone
    // Render normally
  } else if (field.userside === undefined) {
    // No restriction - visible to everyone
  }
  ```
- **Values**:
  - `true`: User-facing field (everyone can see)
  - `false`: Agent/admin-only field (hide from regular users)
  - `undefined`: No restriction
- **Example**: `"userside": false` for `agent_info.agent_number`

### Prefill Configuration

#### `prefillFromKyc` (string)
- **Purpose**: Maps field to prefill data source
- **Frontend Action**:
  1. Call `GET /api/forms/{productKey}/prefill` on form load
  2. Match `prefillFromKyc` value to response keys
  3. Set field value from prefill data
  4. **Important**: Prefilled values can be edited unless `readonly: true`
- **Source Paths**:
  ```typescript
  // User data
  "users.agent_number"
  "users.full_name"
  "user.email"
  "user.cell_phone"
  
  // Identity data (from KYC)
  "identities.title"
  "identities.first_name"
  "identities.middle_name"
  "identities.last_name"
  "identities.first_names" // first + middle
  "identities.surname" // last name
  "identities.date_of_birth"
  "identities.sex" // "M" or "F"
  "identities.nationality"
  "identities.id_number"
  
  // Contact details
  "contact_details.mobile_number"
  "contact_details.email"
  
  // Address data
  "addresses.residential.address_line_1"
  "addresses.residential.address_line_2"
  "addresses.residential.suburb"
  "addresses.residential.city"
  "addresses.postal.address_line_1"
  // ... etc
  
  // Employment
  "employment.employer_name"
  "employment.occupation"
  ```
- **Example**: `"prefillFromKyc": "identities.last_name"`

### Validation & Constraints

#### `min` (number)
- **Applies to**: `numeric` fields
- **Frontend Action**: Validate value >= min
- **Example**: `"min": 0`, `"min": 1900`

#### `max` (number)
- **Applies to**: `numeric` fields
- **Frontend Action**: Validate value <= max
- **Example**: `"max": 12`, `"max": 10`

#### `helpText` (string)
- **Purpose**: Additional guidance for the user
- **Frontend Action**: Display as tooltip, help icon, or subtitle
- **Example**: `"helpText": "Enter the NAD amount for FX rate threshold check"`

### Dropdown Configuration

#### `options` (array)
- **Purpose**: Static dropdown options
- **Frontend Action**: Render as `<select>` or custom dropdown
- **Format**:
```json
"options": [
  { "value": "DEBIT_ORDER", "label": "Debit Order" },
  { "value": "CASH", "label": "Cash" }
]
```
- **Important**: Use `value` for saving, display `label` to user

#### `optionsCategory` (string)
- **Purpose**: Dynamic options from backend
- **Frontend Action**: 
  1. Call `GET /api/lookups/{category}` on form load
  2. Populate dropdown with response
  3. Cache results per category
- **Example**: `"optionsCategory": "bank_name"`
- **Common Categories**: 
  - `title`, `gender`, `marital_status`
  - `bank_name`, `account_type`, `branch`
  - `country`, `nationality`, `currency`
  - `loan_term`, `loan_purpose`, `employment_type`

---

## 3. Section Types

### Standard Section

```json
{
  "key": "contact_details",
  "title": "Contact Details",
  "description": "Your contact information",
  "fields": [...]
}
```

**Frontend Rendering**:
- Display section title as heading
- Show description as subtitle
- Render all fields in order
- Check section-level `visibleWhen` before rendering

### Repeater Section

```json
{
  "key": "debt_obligations",
  "title": "Debt Obligations",
  "type": "repeater",
  "itemLabel": "Debt Item",
  "fields": [...]
}
```

**Frontend Rendering**:
1. Render "Add {itemLabel}" button
2. Each instance gets unique ID: `debt_obligations[0]`, `debt_obligations[1]`, etc.
3. Save format:
```json
{
  "debt_obligations[0].type": "CREDIT_CARD",
  "debt_obligations[0].institution": "Bank A",
  "debt_obligations[1].type": "LOAN",
  "debt_obligations[1].institution": "Bank B"
}
```
4. Include "Remove" button for each instance
5. Allow reordering (optional but recommended)

### Terms and Conditions Section

```json
{
  "key": "terms_and_conditions",
  "title": "Terms & Conditions",
  "content": "I hereby acknowledge...",
  "agreementText": "I have read and agree"
}
```

**Properties**:
- No `fields` array
- `content`: Full T&C text (may contain HTML)
- `agreementText`: Checkbox label

**Frontend Rendering**:
1. Display `content` in scrollable box
2. Add checkbox with `agreementText` as label
3. Checkbox must be checked to submit
4. Save as: `{sectionKey}.accepted: true`

---

## 4. Conditional Logic

### `visibleWhen` (Field or Section Level)

Controls whether a field/section is displayed.

#### Simple Format (Legacy)
```json
"visibleWhen": {
  "field": "payment.fec_already_booked",
  "equals": true
}
```

**Frontend Logic**:
```typescript
const isVisible = formState[visibleWhen.field] === visibleWhen.equals;
```

#### Complex Format (Preferred)
```json
"visibleWhen": {
  "all": [
    { "fieldKey": "plan_details.plan_option", "operator": "eq", "value": "A_INDIVIDUAL" }
  ]
}
```

**Operators**:
- `eq`: Equal to
- `neq`: Not equal to
- `in`: Value in array
- `nin`: Value not in array
- `gt`: Greater than
- `lt`: Less than
- `gte`: Greater than or equal
- `lte`: Less than or equal
- `truthy`: Evaluates to true (Boolean coercion)
- `falsy`: Evaluates to false

**Logic Combinators**:
- `all`: AND logic (all conditions must be true)
- `any`: OR logic (at least one condition must be true)

**Complex Example**:
```json
"visibleWhen": {
  "any": [
    { "fieldKey": "bop.bop_code", "operator": "eq", "value": "40100" },
    { "fieldKey": "bop.payment_purpose", "operator": "eq", "value": "GIFT" }
  ]
}
```

**Frontend Implementation**:
```typescript
function evaluateCondition(condition: Condition, formState: Record<string, any>): boolean {
  if ('all' in condition) {
    return condition.all.every(rule => evaluateRule(rule, formState));
  }
  if ('any' in condition) {
    return condition.any.some(rule => evaluateRule(rule, formState));
  }
  // Handle simple format
  if ('field' in condition) {
    return formState[condition.field] === condition.equals;
  }
  return true;
}

function evaluateRule(rule: ConditionRule, formState: Record<string, any>): boolean {
  const fieldValue = getNestedValue(formState, rule.fieldKey);
  
  switch (rule.operator) {
    case 'eq': return fieldValue === rule.value;
    case 'neq': return fieldValue !== rule.value;
    case 'in': return Array.isArray(rule.value) && rule.value.includes(fieldValue);
    case 'nin': return Array.isArray(rule.value) && !rule.value.includes(fieldValue);
    case 'gt': return Number(fieldValue) > Number(rule.value);
    case 'lt': return Number(fieldValue) < Number(rule.value);
    case 'gte': return Number(fieldValue) >= Number(rule.value);
    case 'lte': return Number(fieldValue) <= Number(rule.value);
    case 'truthy': return Boolean(fieldValue);
    case 'falsy': return !Boolean(fieldValue);
    default: return true;
  }
}
```

**Important**: 
- Hidden fields should NOT be validated
- Hidden field values should be cleared from state (see below)

### Clearing Hidden Field Values

When a field becomes hidden, clear its value:

```typescript
useEffect(() => {
  const fieldsToHide = getAllFields()
    .filter(field => field.visibleWhen && !evaluateCondition(field.visibleWhen, formState))
    .map(field => `${field.sectionKey}.${field.key}`);
  
  const updates = {};
  fieldsToHide.forEach(fieldPath => {
    if (formState[fieldPath] !== undefined) {
      updates[fieldPath] = null; // Clear the value
    }
  });
  
  if (Object.keys(updates).length > 0) {
    setFormState(prev => ({
      ...prev,
      ...updates
    }));
    
    // Send null values to backend to delete from database
    apiClient.patch(`/applications/${applicationId}/answers`, updates);
  }
}, [formState]);
```

### `requiredWhen` (Field Level)

Makes a field conditionally required.

**Example**:
```json
{
  "key": "user_decision",
  "label": "Do you accept the offer?",
  "type": "dropdown",
  "required": false,
  "requiredWhen": { 
    "field": "app.status", 
    "in": ["OFFERED"] 
  }
}
```

**Frontend Logic**:
```typescript
function isFieldRequired(field: Field, formState: Record<string, any>): boolean {
  // First check base required property
  if (!field.required && !field.requiredWhen) {
    return false;
  }
  
  // If field is hidden, it's never required
  if (field.visibleWhen && !evaluateCondition(field.visibleWhen, formState)) {
    return false;
  }
  
  // Check requiredWhen condition
  if (field.requiredWhen) {
    return evaluateCondition(field.requiredWhen, formState);
  }
  
  return field.required;
}
```

---

## 5. Field Types & Validation

### `text`
- **Render**: `<input type="text">`
- **Validation**: String, any characters
- **Example**: Name, address fields

### `numeric`
- **Render**: `<input type="number">`
- **Validation**: 
  - Must be valid number
  - Respect `min` and `max` if present
- **Save Format**: Number
- **Example**: Age, amount, income

### `alphanumeric`
- **Render**: `<input type="text">`
- **Validation**: Letters and numbers only
- **Regex**: `/^[A-Za-z0-9]+$/`
- **Example**: ID numbers, account numbers, reference codes

### `date`
- **Render**: `<input type="date">` or date picker
- **Format**: ISO 8601 (`YYYY-MM-DD`)
- **Validation**: Valid date
- **Example**: Date of birth, start date

### `dropdown`
- **Render**: `<select>` or custom dropdown
- **Options Source**: `options` array or `optionsCategory`
- **Save Format**: The `value` from selected option
- **Example**: Gender, country, payment method

### `boolean`
- **Render**: Checkbox or toggle
- **Save Format**: `true` or `false`
- **Example**: Consent checkboxes, yes/no questions

### `signature`
- **Render**: Canvas or signature pad
- **Save Format**: Base64 encoded image string or URL
- **Example**: Applicant signature, authorization

### `file` (used in documents array)
- **Render**: File upload component
- **Validation**: 
  - Check `accept` for allowed MIME types
  - Check `maxSizeMB` for size limit
- **Example**: ID document, proof of address

---

## 6. Document Requirements

Documents are defined in the root-level `documents` array.

### Basic Document

```json
{
  "key": "proof_of_address",
  "label": "Proof of Address (≤ 3 months)",
  "required": true,
  "accept": ["application/pdf", "image/jpeg", "image/png"],
  "maxSizeMB": 10,
  "description": "Utility bill or bank statement"
}
```

**Frontend Handling**:
1. Render file upload component
2. Validate file type against `accept` array
3. Validate file size against `maxSizeMB`
4. Show `description` as help text
5. Mark as required if `required: true`

### Conditional Document (`requiredWhen`)

```json
{
  "key": "gift_affidavit",
  "label": "Gift Affidavit",
  "required": false,
  "requiredWhen": {
    "any": [
      { "fieldKey": "bop.bop_code", "operator": "eq", "value": "40100" },
      { "fieldKey": "bop.payment_purpose", "operator": "eq", "value": "GIFT" }
    ]
  },
  "accept": ["application/pdf"],
  "maxSizeMB": 10
}
```

**Frontend Logic**:
```typescript
function isDocumentRequired(doc: DocumentRequirement, formState: Record<string, any>): boolean {
  // Base required
  if (doc.required) return true;
  
  // Conditional required
  if (doc.requiredWhen) {
    return evaluateCondition(doc.requiredWhen, formState);
  }
  
  return false;
}
```

**Important**: 
- Dynamically show/hide document uploads based on form answers
- Update validation as user fills form
- Show clear indicator when document becomes required

### Multiple Files

```json
{
  "key": "supporting_documents",
  "label": "Additional Supporting Documents",
  "required": false,
  "multiple": true,
  "accept": ["application/pdf", "image/jpeg", "image/png"],
  "maxSizeMB": 10
}
```

**Frontend Handling**:
- Allow multiple file selection
- Show list of selected files
- Individual remove buttons
- Validate each file separately

### Textract Validation (Backend-processed)

```json
{
  "key": "invoice",
  "label": "Invoice",
  "required": true,
  "textractValidation": {
    "extractFields": ["beneficiary_name", "tax_number"],
    "crossReferences": [
      {
        "field": "beneficiary_name",
        "matchesFormField": "beneficiary.name_surname_entity",
        "required": true,
        "errorMessage": "Invoice beneficiary name must match OPO beneficiary"
      }
    ]
  }
}
```

**Frontend Handling**:
- This is backend-processed after upload
- Show upload progress
- Display validation errors if backend returns them
- Allow re-upload if validation fails

---

## 7. Workflow Integration

### Workflow Definition

```json
"workflow": {
  "initial": "APPLICATION",
  "states": [
    {
      "key": "APPLICATION",
      "label": "Application",
      "editableBy": ["user", "agent"],
      "transitions": [{ "to": "SUBMITTED", "action": "submit" }]
    },
    {
      "key": "SUBMITTED",
      "label": "Submitted",
      "editableBy": ["admin", "ops"],
      "transitions": [{ "to": "APPROVED", "action": "approve" }]
    }
  ]
}
```

### Frontend Workflow Handling

#### 1. Display Current Status
```typescript
const currentState = workflow.states.find(s => s.key === application.status);
console.log(`Application is in: ${currentState.label}`);
```

#### 2. Check Edit Permissions
```typescript
function canEditApplication(application: Application, currentUserRole: string): boolean {
  const currentState = workflow.states.find(s => s.key === application.status);
  return currentState?.editableBy.includes(currentUserRole) || false;
}

// Use this to:
// - Enable/disable form fields
// - Show/hide save button
// - Display read-only message
```

#### 3. Show Available Actions
```typescript
function getAvailableActions(application: Application, currentUserRole: string): Transition[] {
  const currentState = workflow.states.find(s => s.key === application.status);
  if (!currentState) return [];
  
  // Filter transitions user can perform
  return currentState.transitions.filter(t => {
    const targetState = workflow.states.find(s => s.key === t.to);
    return targetState?.editableBy.includes(currentUserRole);
  });
}

// Render action buttons:
// - "Submit Application"
// - "Approve"
// - "Reject"
// etc.
```

#### 4. Execute Transitions
```typescript
async function performTransition(applicationId: string, action: string) {
  const response = await apiClient.post(
    `/applications/${applicationId}/workflow/transition`,
    { action }
  );
  
  // Refresh application state
  await loadApplication(applicationId);
}
```

#### 5. Workflow Visualization

Show progress stepper or timeline:

```tsx
<WorkflowStepper>
  {workflow.states
    .filter(s => !s.terminal) // Optionally exclude terminal states
    .map(state => (
      <Step 
        key={state.key}
        label={state.label}
        status={
          state.key === currentStatus ? 'current' :
          isStateBefore(state.key, currentStatus) ? 'completed' :
          'pending'
        }
      />
    ))
  }
</WorkflowStepper>
```

---

## 8. Role-Based Rendering

### User Roles
- `user`: Regular customer
- `agent`: Agent assisting customers
- `admin`: System administrator
- `ops`: Back-office operations staff

### Filtering Fields by Role

```typescript
function getVisibleFields(section: Section, currentUserRole: string): Field[] {
  return section.fields.filter(field => {
    // Check userside property
    if (field.userside === false && currentUserRole === 'user') {
      return false; // Hide agent-only fields from users
    }
    
    // Check visibility condition
    if (field.visibleWhen && !evaluateCondition(field.visibleWhen, formState)) {
      return false;
    }
    
    return true;
  });
}
```

### Agent Portal vs User Portal

**Agent Portal** (`/agent/applications`):
- Show ALL fields (including `userside: false`)
- Allow creating applications for clients
- Prefill agent data (agent_number, agent_name)
- Use `clientId` parameter for prefill: `GET /api/forms/{productKey}/prefill?clientId=123`

**User Portal** (`/applications`):
- Hide fields with `userside: false`
- User fills their own application
- Prefill from logged-in user's data: `GET /api/forms/{productKey}/prefill`

---

## 9. Prefill Mechanism

### Step 1: Fetch Prefill Data

**On Form Load:**
```typescript
// For user filling their own form
const prefillResponse = await apiClient.get(`/api/forms/${productKey}/prefill`);

// For agent filling for a client
const prefillResponse = await apiClient.get(
  `/api/forms/${productKey}/prefill?clientId=${clientId}`
);
```

**Response Format:**
```json
{
  "prefilled": {
    "agent_info.agent_number": "AG12345",
    "agent_info.agent_name": "John Agent",
    "main_insured.first_names": "Jane",
    "main_insured.surname": "Doe",
    "contact_details.email": "jane@example.com"
  },
  "applied": [
    "agent_info.agent_number",
    "agent_info.agent_name",
    "main_insured.first_names"
  ],
  "availableSources": ["user", "identities", "contact_details"]
}
```

### Step 2: Apply Prefill to Form State

```typescript
function applyPrefill(formDefinition: FormDefinition, prefillData: PrefillResponse) {
  const initialState = {};
  
  // Iterate through all fields
  formDefinition.sections.forEach(section => {
    if (!section.fields) return; // Skip T&C sections
    
    section.fields.forEach(field => {
      const fieldPath = `${section.key}.${field.key}`;
      
      // Check if prefill data exists for this field
      if (prefillData.prefilled[fieldPath] !== undefined) {
        initialState[fieldPath] = prefillData.prefilled[fieldPath];
      }
    });
  });
  
  return initialState;
}
```

### Step 3: Handle Readonly Prefilled Fields

```tsx
<TextField
  value={formState['agent_info.agent_number']}
  onChange={handleChange('agent_info.agent_number')}
  disabled={field.readonly === true} // ← Critical!
  label={field.label}
  required={isFieldRequired(field, formState)}
/>
```

### Agent Data Prefill

For fields with `userside: false` and `prefillFromKyc`:
- When agent is filling form, prefill from agent's data (not client's)
- Example: `agent_info.agent_number`, `agent_info.agent_name`
- Backend handles this automatically based on `userside` property

---

## 10. Form Submission

### Step 1: Validation

```typescript
function validateForm(formDefinition: FormDefinition, formState: Record<string, any>): ValidationErrors {
  const errors: ValidationErrors = {};
  
  formDefinition.sections.forEach(section => {
    // Check section visibility
    if (section.visibleWhen && !evaluateCondition(section.visibleWhen, formState)) {
      return; // Skip hidden sections
    }
    
    if (!section.fields) return; // Skip T&C sections
    
    section.fields.forEach(field => {
      const fieldPath = `${section.key}.${field.key}`;
      
      // Check field visibility
      if (field.visibleWhen && !evaluateCondition(field.visibleWhen, formState)) {
        return; // Skip hidden fields
      }
      
      // Check if required
      if (isFieldRequired(field, formState)) {
        const value = formState[fieldPath];
        if (value === undefined || value === null || value === '') {
          errors[fieldPath] = `${field.label} is required`;
        }
      }
      
      // Type-specific validation
      if (field.type === 'numeric') {
        const value = Number(formState[fieldPath]);
        if (field.min !== undefined && value < field.min) {
          errors[fieldPath] = `Must be at least ${field.min}`;
        }
        if (field.max !== undefined && value > field.max) {
          errors[fieldPath] = `Must be at most ${field.max}`;
        }
      }
      
      if (field.type === 'alphanumeric') {
        const value = formState[fieldPath];
        if (value && !/^[A-Za-z0-9]+$/.test(value)) {
          errors[fieldPath] = 'Only letters and numbers allowed';
        }
      }
    });
  });
  
  return errors;
}
```

### Step 2: Save Draft (Auto-save)

```typescript
async function saveDraft(applicationId: string, answers: Record<string, any>) {
  // Only send changed fields
  const changedFields = getChangedFields(answers, previousAnswers);
  
  await apiClient.patch(`/applications/${applicationId}/answers`, changedFields);
}
```

**Key Path Format**: Always use `section.field` format:
```json
{
  "agent_info.agent_number": "AG12345",
  "main_insured.first_names": "Jane",
  "payment_options.payment_option": "DEBIT_ORDER"
}
```

### Step 3: Submit Application

```typescript
async function submitApplication(applicationId: string) {
  // 1. Validate form
  const errors = validateForm(formDefinition, formState);
  if (Object.keys(errors).length > 0) {
    showErrors(errors);
    return;
  }
  
  // 2. Validate documents
  const docErrors = validateDocuments(formDefinition, uploadedDocuments, formState);
  if (Object.keys(docErrors).length > 0) {
    showErrors(docErrors);
    return;
  }
  
  // 3. Submit
  const response = await apiClient.post(`/applications/${applicationId}/submit`);
  
  // 4. Navigate to success page or workflow view
  navigate(`/applications/${applicationId}`);
}
```

---

## 11. Common Pitfalls

### ❌ MISTAKE 1: Ignoring `readonly` Property

**Wrong:**
```tsx
<input 
  value={formState['agent_info.agent_number']} 
  onChange={handleChange}
/>
```

**Correct:**
```tsx
<input 
  value={formState['agent_info.agent_number']} 
  onChange={handleChange}
  disabled={field.readonly === true} // ← Add this!
  className={field.readonly ? 'readonly-field' : ''}
/>
```

### ❌ MISTAKE 2: Saving Without Section Key

**Wrong:**
```json
{
  "agent_number": "AG12345",  // ← Missing section!
  "first_names": "Jane"
}
```

**Correct:**
```json
{
  "agent_info.agent_number": "AG12345",
  "main_insured.first_names": "Jane"
}
```

### ❌ MISTAKE 3: Validating Hidden Fields

**Wrong:**
```typescript
if (field.required && !formState[fieldPath]) {
  errors[fieldPath] = 'Required'; // ← Even if hidden!
}
```

**Correct:**
```typescript
if (field.visibleWhen && !evaluateCondition(field.visibleWhen, formState)) {
  return; // Skip validation for hidden fields
}

if (isFieldRequired(field, formState) && !formState[fieldPath]) {
  errors[fieldPath] = 'Required';
}
```

### ❌ MISTAKE 4: Not Clearing Hidden Field Values

**Wrong:**
```typescript
// Field becomes hidden, but value stays in state
// This causes validation errors and data inconsistency
```

**Correct:**
```typescript
useEffect(() => {
  const hiddenFields = getHiddenFields(formDefinition, formState);
  const updates = {};
  
  hiddenFields.forEach(fieldPath => {
    if (formState[fieldPath] !== undefined) {
      updates[fieldPath] = null; // Clear it
    }
  });
  
  if (Object.keys(updates).length > 0) {
    setFormState(prev => ({ ...prev, ...updates }));
    
    // Also clear from backend
    apiClient.patch(`/applications/${applicationId}/answers`, updates);
  }
}, [formState]);
```

### ❌ MISTAKE 5: Showing Agent Fields to Users

**Wrong:**
```tsx
{section.fields.map(field => (
  <Field key={field.key} {...field} /> // ← Shows ALL fields
))}
```

**Correct:**
```tsx
{section.fields
  .filter(field => {
    if (field.userside === false && currentUserRole === 'user') {
      return false; // Hide from users
    }
    return true;
  })
  .map(field => (
    <Field key={field.key} {...field} />
  ))
}
```

### ❌ MISTAKE 6: Not Respecting `targetAudience`

**Wrong:**
```tsx
// Show all forms to all users
{forms.map(form => <FormCard {...form} />)}
```

**Correct:**
```tsx
{forms
  .filter(form => {
    if (form.targetAudience === 'agent' && currentUserRole !== 'agent') {
      return false;
    }
    if (form.targetAudience === 'user' && currentUserRole === 'agent') {
      return false;
    }
    return true;
  })
  .map(form => <FormCard {...form} />)
}
```

### ❌ MISTAKE 7: Using Wrong API Endpoints by Role

**Wrong:**
```typescript
// Agent using user endpoints
apiClient.post('/applications', { ... }); // ← User endpoint!
```

**Correct:**
```typescript
// Agent portal uses agent endpoints
if (currentUserRole === 'agent' || currentUserRole === 'ops') {
  apiClient.post('/agent-applications', { clientId, productId, ... });
} else {
  apiClient.post('/applications', { productId, ... });
}
```

---

## Testing Checklist

### Form Rendering
- [ ] All field types render correctly
- [ ] Readonly fields are non-editable
- [ ] Agent-only fields hidden from users
- [ ] Dropdown options load from backend
- [ ] Repeater sections allow add/remove
- [ ] Terms & Conditions sections display properly

### Conditional Logic
- [ ] Fields show/hide based on `visibleWhen`
- [ ] Fields become required based on `requiredWhen`
- [ ] Hidden fields are not validated
- [ ] Hidden field values are cleared
- [ ] Complex `all`/`any` logic works
- [ ] All operators work (`eq`, `neq`, `in`, `gt`, etc.)

### Prefill
- [ ] Prefill data loads on form open
- [ ] Prefilled readonly fields are disabled
- [ ] Agent fields prefill from agent data
- [ ] User fields prefill from user data
- [ ] Prefilled values can be edited (if not readonly)

### Validation
- [ ] Required fields validated
- [ ] Numeric min/max enforced
- [ ] Alphanumeric pattern enforced
- [ ] Date format validated
- [ ] Hidden fields skipped
- [ ] Conditional documents validated

### Workflow
- [ ] Current status displays correctly
- [ ] Edit permissions enforced by state
- [ ] Available actions shown by role
- [ ] Transitions execute correctly
- [ ] Progress visualization works

### Role-Based Access
- [ ] User portal hides agent fields
- [ ] Agent portal shows all fields
- [ ] Correct API endpoints used by role
- [ ] Permissions enforced on actions

### Submission
- [ ] Draft auto-saves
- [ ] Full validation before submit
- [ ] Documents validated
- [ ] Success/error handling
- [ ] Workflow transition on submit

---

## Quick Reference: Field Property Matrix

| Property | Type | Required | Purpose | Frontend Action |
|----------|------|----------|---------|-----------------|
| `key` | string | ✅ | Field identifier | Use in form state, combine with section key when saving |
| `label` | string | ✅ | Display name | Show as field label |
| `type` | string | ✅ | Input type | Render appropriate input component |
| `required` | boolean | ❌ | Base required flag | Validate if true AND field visible |
| `readonly` | boolean | ❌ | Non-editable | **MUST disable input** |
| `userside` | boolean | ❌ | Visibility by role | Hide from users if `false` |
| `prefillFromKyc` | string | ❌ | Prefill source | Fetch and set initial value |
| `visibleWhen` | object | ❌ | Conditional visibility | Show/hide field, skip validation if hidden |
| `requiredWhen` | object | ❌ | Conditional required | Override `required` based on condition |
| `min` | number | ❌ | Numeric minimum | Validate value >= min |
| `max` | number | ❌ | Numeric maximum | Validate value <= max |
| `helpText` | string | ❌ | Help text | Show as tooltip or subtitle |
| `options` | array | ❌ | Static dropdown | Populate select options |
| `optionsCategory` | string | ❌ | Dynamic dropdown | Fetch from `/api/lookups/{category}` |

---

## API Endpoints Summary

### Forms
- `GET /api/forms/{productKey}` - Get form definition for user
- `GET /api/agents/forms/{productKey}` - Get form definition for agent
- `GET /api/forms/{productKey}/prefill` - Get prefill data for logged-in user
- `GET /api/forms/{productKey}/prefill?clientId={id}` - Get prefill data for client (agents only)

### Applications (User Portal)
- `POST /api/applications` - Create new application
- `GET /api/applications/{id}` - Get application details
- `PATCH /api/applications/{id}/answers` - Save/update answers
- `POST /api/applications/{id}/submit` - Submit application

### Agent Applications (Agent Portal)
- `POST /api/agents/applications` - Create application for client
- `GET /api/agent-applications/{id}` - Get agent application details
- `PUT /api/agent-applications/{id}` - Update agent application
- `POST /api/applications/{id}/submit` - Submit (same as user)

### Workflow
- `GET /api/applications/{id}/workflow` - Get workflow state
- `GET /api/applications/{id}/workflow/actions` - Get available actions
- `POST /api/applications/{id}/workflow/transition` - Execute transition

### Lookups
- `GET /api/lookups/{category}` - Get dropdown options

---

## Support

For questions or issues with form definitions:
1. Check this guide first
2. Review the form JSON for the specific product
3. Test with different user roles
4. Check browser console for validation errors
5. Contact backend team if API endpoints behave unexpectedly

