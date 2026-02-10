# Input Validation & Sanitization

## Overview

NedAccess implements comprehensive input validation at multiple layers to prevent injection attacks, data corruption, and application errors. This document covers all validation mechanisms, sanitization techniques, and best practices.

## Table of Contents

1. [Parameter Validation with Zod](#parameter-validation-with-zod)
2. [Form Schema Validation](#form-schema-validation)
3. [Custom Validators](#custom-validators)
4. [Email Validation](#email-validation)
5. [URL Validation](#url-validation)
6. [Phone Number Validation](#phone-number-validation)
7. [Dropdown Value Validation](#dropdown-value-validation)
8. [Sanitization Functions](#sanitization-functions)

---

## Parameter Validation with Zod

### Why Zod?

- Type-safe validation library
- Automatic TypeScript type inference
- Schema composition and reusability
- Clear error messages
- Automatic type coercion
- Runtime validation matches TypeScript types

**Location**: Throughout route files

### Route Parameter Validation

```typescript
import { z } from 'zod';

// GET /applications/:id
router.get('/applications/:id', requireAuth, async (req, res) => {
  // Validate route parameters
  const paramsSchema = z.object({
    id: z.coerce.number().int().positive()
  });
  
  const params = paramsSchema.safeParse(req.params);
  
  if (!params.success) {
    return res.status(400).json({
      error: 'invalid_parameters',
      details: params.error.flatten()
    });
  }
  
  const applicationId = params.data.id;
  // ... continue with validated ID
});
```

### Query Parameter Validation

```typescript
// GET /applications?status=draft&page=1&limit=10
router.get('/applications', requireAuth, async (req, res) => {
  const querySchema = z.object({
    status: z.enum(['draft', 'submitted', 'approved', 'rejected']).optional(),
    page: z.coerce.number().int().positive().default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    sortBy: z.enum(['created_at', 'updated_at', 'status']).optional(),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
    search: z.string().max(255).optional()
  });
  
  const query = querySchema.safeParse(req.query);
  
  if (!query.success) {
    return res.status(400).json({
      error: 'invalid_query',
      details: query.error.flatten()
    });
  }
  
  const { status, page, limit, sortBy, sortOrder, search } = query.data;
  // ... use validated values
});
```

### Request Body Validation

```typescript
// POST /auth/register
router.post('/auth/register', async (req, res) => {
  const bodySchema = z.object({
    email: z.string().email().toLowerCase(),
    password: z.string().min(8).max(128),
    firstName: z.string().min(1).max(100).trim(),
    lastName: z.string().min(1).max(100).trim(),
    cellPhone: z.string().regex(/^\+\d{10,15}$/),
    idNumber: z.string().length(11).regex(/^\d{11}$/),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    agreeToTerms: z.boolean().refine(val => val === true, {
      message: 'Must agree to terms'
    })
  });
  
  const body = bodySchema.safeParse(req.body);
  
  if (!body.success) {
    return res.status(400).json({
      error: 'validation_failed',
      details: body.error.flatten().fieldErrors
    });
  }
  
  const userData = body.data;
  // ... continue with validated data
});
```

### Complex Object Validation

```typescript
// POST /applications with nested objects
const addressSchema = z.object({
  street: z.string().min(1).max(255),
  city: z.string().min(1).max(100),
  province: z.string().min(1).max(100),
  postalCode: z.string().regex(/^\d{4}$/),
  country: z.string().default('Namibia')
});

const employmentSchema = z.object({
  status: z.enum(['employed', 'self-employed', 'unemployed', 'retired']),
  employer: z.string().max(255).optional(),
  occupation: z.string().max(255).optional(),
  monthlyIncome: z.coerce.number().min(0).optional(),
  employmentStartDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()
});

const applicationSchema = z.object({
  productId: z.coerce.number().int().positive(),
  personalInfo: z.object({
    firstName: z.string().min(1).max(100),
    lastName: z.string().min(1).max(100),
    idNumber: z.string().length(11),
    dateOfBirth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
  }),
  contactInfo: z.object({
    email: z.string().email(),
    cellPhone: z.string().regex(/^\+\d{10,15}$/),
    alternativePhone: z.string().regex(/^\+\d{10,15}$/).optional()
  }),
  residentialAddress: addressSchema,
  postalAddress: addressSchema.optional(),
  employment: employmentSchema,
  declarations: z.object({
    accurateInfo: z.boolean().refine(val => val === true),
    creditCheck: z.boolean().refine(val => val === true)
  })
});

router.post('/applications', requireAuth, async (req, res) => {
  const parsed = applicationSchema.safeParse(req.body);
  
  if (!parsed.success) {
    return res.status(400).json({
      error: 'validation_failed',
      details: parsed.error.flatten()
    });
  }
  
  // ... create application with parsed.data
});
```

### Reusable Schemas

```typescript
// backend/src/schemas/common.ts
export const idSchema = z.coerce.number().int().positive();
export const emailSchema = z.string().email().toLowerCase();
export const phoneSchema = z.string().regex(/^\+\d{10,15}$/);
export const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const paginationSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

// Usage in routes
import { idSchema, paginationSchema } from '../schemas/common';

router.get('/users/:id', requireAuth, async (req, res) => {
  const { id } = idSchema.parse(req.params.id);
  // ...
});
```

---

## Form Schema Validation

### Purpose

Validate dynamic form answers against database-stored form schemas to prevent:
- Arbitrary field injection
- DoS attacks via excessive fields
- Invalid field names
- Type mismatches

**Location**: `backend/src/middleware/formSchemaValidator.ts`

### validateAnswersAgainstSchema

```typescript
export async function validateAnswersAgainstSchema(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const applicationId = parseInt(req.params.id);
    
    // Fetch application's product and form schema
    const application = await AppDataSource.query(
      `SELECT a.product_id, p.form_definition
       FROM applications a
       JOIN products p ON p.id = a.product_id
       WHERE a.id = @0`,
      [applicationId]
    );
    
    if (!application[0]) {
      return res.status(404).json({ error: 'application_not_found' });
    }
    
    const formSchema = JSON.parse(application[0].form_definition);
    const answers = req.body.answers || {};
    
    // Extract valid field keys from schema
    const validKeys = extractFieldKeys(formSchema);
    
    // System fields (allowed to be set by backend/integrations)
    const systemFields = [
      'loan_amount_approved',
      'interest_rate',
      'loan_term',
      'monthly_repayment',
      'credit_score',
      'credit_grade',
      'decision_status',
      'approval_status',
      'rejection_reason'
    ];
    
    // Limit: Max 200 fields per request (DoS protection)
    const answerKeys = Object.keys(answers);
    if (answerKeys.length > 200) {
      return res.status(400).json({
        error: 'too_many_fields',
        message: 'Maximum 200 fields allowed per request'
      });
    }
    
    // Validate each answer key
    const invalidKeys = answerKeys.filter(key => 
      !validKeys.includes(key) && !systemFields.includes(key)
    );
    
    if (invalidKeys.length > 0) {
      return res.status(400).json({
        error: 'invalid_fields',
        message: 'Some fields are not in the form schema',
        invalidFields: invalidKeys
      });
    }
    
    // Attach validated answers to request
    req.validatedAnswers = answers;
    next();
  } catch (error) {
    return res.status(500).json({ error: 'internal_error' });
  }
}

function extractFieldKeys(formSchema: any): string[] {
  const keys: string[] = [];
  
  if (!formSchema.sections) {
    return keys;
  }
  
  for (const section of formSchema.sections) {
    if (!section.fields) continue;
    
    for (const field of section.fields) {
      // Format: section.field
      keys.push(`${section.id}.${field.id}`);
    }
  }
  
  return keys;
}
```

**Usage**:
```typescript
router.patch('/applications/:id/answers',
  requireAuth,
  verifyApplicationOwnership,
  validateAnswersAgainstSchema,  // Validates against form schema
  updateApplicationAnswers
);
```

### Edit Answers Validation

```typescript
export async function validateEditAnswersRequest(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const bodySchema = z.object({
      edits: z.array(
        z.object({
          key: z.string().max(255),
          value: z.any(),
          reason: z.string().max(500).optional()
        })
      ).max(50)  // Max 50 edits per request
    });
    
    const parsed = bodySchema.safeParse(req.body);
    
    if (!parsed.success) {
      return res.status(400).json({
        error: 'invalid_edit_request',
        details: parsed.error.flatten()
      });
    }
    
    // Validate edit keys against form schema
    const validKeys = await getValidFieldKeys(req.params.id);
    
    for (const edit of parsed.data.edits) {
      if (!validKeys.includes(edit.key)) {
        return res.status(400).json({
          error: 'invalid_field_key',
          field: edit.key
        });
      }
    }
    
    req.validatedEdits = parsed.data.edits;
    next();
  } catch (error) {
    return res.status(500).json({ error: 'internal_error' });
  }
}
```

---

## Custom Validators

### ID Number Validation (Namibian)

```typescript
export function validateNamibianIdNumber(idNumber: string): boolean {
  // Format: 11 digits (YYMMDDSSSCC)
  if (!/^\d{11}$/.test(idNumber)) {
    return false;
  }
  
  // Extract components
  const year = parseInt(idNumber.substring(0, 2));
  const month = parseInt(idNumber.substring(2, 4));
  const day = parseInt(idNumber.substring(4, 6));
  
  // Validate month
  if (month < 1 || month > 12) {
    return false;
  }
  
  // Validate day
  if (day < 1 || day > 31) {
    return false;
  }
  
  // Simple date validation
  const daysInMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > daysInMonth[month - 1]) {
    return false;
  }
  
  return true;
}
```

### Bank Account Number Validation

```typescript
export function validateBankAccountNumber(
  accountNumber: string,
  bankCode?: string
): boolean {
  // Remove spaces and hyphens
  const cleaned = accountNumber.replace(/[\s-]/g, '');
  
  // Basic format: 8-16 digits
  if (!/^\d{8,16}$/.test(cleaned)) {
    return false;
  }
  
  // Bank-specific validation
  if (bankCode === 'FNB') {
    return cleaned.length === 11;
  }
  if (bankCode === 'NEDBANK') {
    return cleaned.length === 11;
  }
  if (bankCode === 'STANDARD') {
    return cleaned.length === 11;
  }
  
  return true;
}
```

### Currency Amount Validation

```typescript
export function validateCurrencyAmount(
  amount: number,
  min: number = 0,
  max: number = 10_000_000
): boolean {
  // Check numeric
  if (typeof amount !== 'number' || isNaN(amount)) {
    return false;
  }
  
  // Check range
  if (amount < min || amount > max) {
    return false;
  }
  
  // Check decimal places (max 2)
  const decimalPlaces = (amount.toString().split('.')[1] || '').length;
  if (decimalPlaces > 2) {
    return false;
  }
  
  return true;
}
```

---

## Email Validation

### RFC-Compliant Validation

```typescript
export function validateEmail(email: string): boolean {
  // RFC 5322 simplified regex
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
  
  if (!emailRegex.test(email)) {
    return false;
  }
  
  // Additional checks
  const [localPart, domain] = email.split('@');
  
  // Local part max 64 characters
  if (localPart.length > 64) {
    return false;
  }
  
  // Domain max 255 characters
  if (domain.length > 255) {
    return false;
  }
  
  // Domain must have at least one dot
  if (!domain.includes('.')) {
    return false;
  }
  
  // TLD must be at least 2 characters
  const tld = domain.split('.').pop();
  if (!tld || tld.length < 2) {
    return false;
  }
  
  return true;
}
```

### Email Sanitization

```typescript
export function sanitizeEmail(email: string): string {
  // Trim whitespace
  let sanitized = email.trim();
  
  // Convert to lowercase
  sanitized = sanitized.toLowerCase();
  
  // Remove leading/trailing dots from local part
  const [localPart, domain] = sanitized.split('@');
  const cleanedLocal = localPart.replace(/^\.+|\.+$/g, '');
  
  return `${cleanedLocal}@${domain}`;
}
```

### Disposable Email Detection

```typescript
const DISPOSABLE_DOMAINS = [
  'tempmail.com',
  '10minutemail.com',
  'guerrillamail.com',
  'mailinator.com',
  // ... more disposable domains
];

export function isDisposableEmail(email: string): boolean {
  const domain = email.split('@')[1]?.toLowerCase();
  return DISPOSABLE_DOMAINS.includes(domain);
}
```

---

## URL Validation

### Whitelist Protocol Validation

```typescript
export function validateUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    
    // Only allow http and https
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      return false;
    }
    
    return true;
  } catch {
    return false;
  }
}

export function sanitizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    
    // Block dangerous protocols
    const dangerousProtocols = ['javascript:', 'data:', 'vbscript:', 'file:'];
    if (dangerousProtocols.includes(parsed.protocol)) {
      throw new Error('Dangerous protocol');
    }
    
    return parsed.toString();
  } catch {
    // Return safe fallback
    return 'about:blank';
  }
}
```

---

## Phone Number Validation

### International Format Validation

```typescript
export function validatePhoneNumber(phone: string): boolean {
  // Remove spaces, hyphens, parentheses
  const cleaned = phone.replace(/[\s\-()]/g, '');
  
  // Must start with + and be 10-15 digits
  if (!/^\+\d{10,15}$/.test(cleaned)) {
    return false;
  }
  
  return true;
}

export function normalizePhoneNumber(phone: string): string {
  // Remove all non-digit characters except leading +
  let cleaned = phone.replace(/[^\d+]/g, '');
  
  // Ensure starts with +
  if (!cleaned.startsWith('+')) {
    // Assume Namibian number, add country code
    cleaned = `+264${cleaned}`;
  }
  
  return cleaned;
}
```

### Country-Specific Validation

```typescript
export function validateNamibianPhoneNumber(phone: string): boolean {
  const cleaned = phone.replace(/[\s\-()]/g, '');
  
  // Namibian format: +264 (country) + 8 digits
  // Mobile: +264 81/85 + 6 digits
  // Landline: +264 61/63/64/65/66/67 + 6 digits
  
  if (!/^\+2648\d{7}$/.test(cleaned)) {
    return false;
  }
  
  // Validate mobile prefixes
  const prefix = cleaned.substring(4, 6);
  const validPrefixes = ['81', '85', '61', '63', '64', '65', '66', '67'];
  
  return validPrefixes.includes(prefix);
}
```

---

## Dropdown Value Validation

### Database-Backed Validation

**Location**: `backend/src/services/dropdownValidation.ts`

```typescript
export async function validateDropdownValue(
  field: string,
  value: string,
  productId?: number
): Promise<boolean> {
  const query = productId
    ? `SELECT 1 FROM lookups 
       WHERE field = @0 AND value = @1 AND (product_id = @2 OR product_id IS NULL)`
    : `SELECT 1 FROM lookups 
       WHERE field = @0 AND value = @1 AND product_id IS NULL`;
  
  const params = productId ? [field, value, productId] : [field, value];
  
  const result = await AppDataSource.query(query, params);
  
  return result.length > 0;
}

export async function getDropdownOptions(
  field: string,
  productId?: number
): Promise<string[]> {
  const query = productId
    ? `SELECT value FROM lookups 
       WHERE field = @0 AND (product_id = @1 OR product_id IS NULL) 
       ORDER BY sort_order, value`
    : `SELECT value FROM lookups 
       WHERE field = @0 AND product_id IS NULL 
       ORDER BY sort_order, value`;
  
  const params = productId ? [field, productId] : [field];
  
  const results = await AppDataSource.query(query, params);
  
  return results.map(r => r.value);
}
```

**Middleware Usage**:
```typescript
router.patch('/applications/:id/answers', requireAuth, async (req, res) => {
  const answers = req.body.answers;
  
  // Validate dropdown fields
  for (const [key, value] of Object.entries(answers)) {
    if (isDropdownField(key)) {
      const valid = await validateDropdownValue(key, value as string);
      
      if (!valid) {
        return res.status(400).json({
          error: 'invalid_dropdown_value',
          field: key,
          value
        });
      }
    }
  }
  
  // ... continue
});
```

---

## Sanitization Functions

### Text Sanitization

```typescript
export function sanitizeText(input: string): string {
  let sanitized = input;
  
  // Remove HTML tags
  sanitized = sanitized.replace(/<[^>]*>/g, '');
  
  // Remove dangerous patterns
  sanitized = sanitized.replace(/javascript:/gi, '');
  sanitized = sanitized.replace(/onerror=/gi, '');
  sanitized = sanitized.replace(/onclick=/gi, '');
  sanitized = sanitized.replace(/vbscript:/gi, '');
  sanitized = sanitized.replace(/data:text\/html/gi, '');
  
  // Remove script tags (double check)
  sanitized = sanitized.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  
  return sanitized.trim();
}
```

### Alphanumeric Sanitization

```typescript
export function sanitizeAlphanumeric(input: string): string {
  // Keep only letters, numbers, spaces, and basic punctuation
  return input.replace(/[^a-zA-Z0-9\s.,!?'-]/g, '');
}
```

### Filename Sanitization

```typescript
export function sanitizeFilename(filename: string): string {
  // Remove path components
  let sanitized = filename.replace(/^.*[\\\/]/, '');
  
  // Remove null bytes
  sanitized = sanitized.replace(/\0/g, '');
  
  // Remove control characters
  sanitized = sanitized.replace(/[\x00-\x1F\x7F]/g, '');
  
  // Keep only safe characters
  sanitized = sanitized.replace(/[^a-zA-Z0-9._-]/g, '_');
  
  // Remove leading/trailing dots and spaces
  sanitized = sanitized.replace(/^[.\s]+|[.\s]+$/g, '');
  
  // Limit length
  if (sanitized.length > 255) {
    const ext = sanitized.split('.').pop();
    sanitized = sanitized.substring(0, 255 - ext!.length - 1) + '.' + ext;
  }
  
  return sanitized;
}
```

### SQL String Escaping (Fallback)

```typescript
export function escapeSqlString(input: string): string {
  // ONLY use if parameterized queries are not possible
  // Replace single quotes with two single quotes
  return input.replace(/'/g, "''");
}
```

**⚠️ Warning**: This should NEVER be used for query construction. Always use parameterized queries.

---

## Input Validation Best Practices

### Validation Checklist

- [x] Validate all user input (parameters, query, body)
- [x] Use Zod schemas for type-safe validation
- [x] Validate against form schemas for dynamic forms
- [x] Validate dropdown values against database
- [x] Sanitize text input (remove HTML, scripts)
- [x] Normalize email addresses (lowercase, trim)
- [x] Normalize phone numbers (international format)
- [x] Validate file names before storage
- [x] Set maximum field counts (DoS protection)
- [x] Set maximum field lengths
- [x] Use allow-lists for enums
- [x] Validate data types at runtime
- [x] Return clear validation errors

### Validation Layers

```
1. Frontend Validation (UX)
   ↓
2. API Gateway / Rate Limiting
   ↓
3. Schema Validation (Zod)
   ↓
4. Business Logic Validation
   ↓
5. Database Constraints
```

### Error Response Format

```typescript
{
  "error": "validation_failed",
  "details": {
    "email": ["Invalid email format"],
    "password": ["Password must be at least 8 characters"],
    "phoneNumber": ["Phone number must start with +"]
  }
}
```

---

**Last Updated**: February 6, 2026  
**Next Review**: May 6, 2026  
**Document Owner**: Security Team
