# Signature Document Generation - User Guide

## Overview

The signature document generation system automatically creates PDF documents with embedded signatures when applications are submitted. Templates are stored in the database and configurable per product.

## Architecture

### Components

1. **Database Table**: `signature_templates` - Stores HTML templates per product
2. **Entity**: `SignatureTemplate.ts` - TypeORM entity for templates
3. **Service**: `signatureDocuments.ts` - Core document generation logic
4. **Migration**: `20250115000001-CreateSignatureTemplates.ts` - Database schema
5. **Seed Script**: `seedSignatureTemplates.ts` - Initial template data
6. **Admin API**: Endpoints in `admin.ts` for CRUD operations

### Data Flow

```
User submits application
  ↓
Validation passes
  ↓
Application status = SUBMITTED
  ↓
Workflow transitions
  ↓
[NEW] Generate signature documents:
  - Fetch active templates for product
  - For each template:
    - Check required fields exist
    - Prepare data (flatten form fields, embed signatures)
    - Render Mustache template
    - Convert HTML to PDF with Puppeteer
    - Save to application_documents with doc_key
  ↓
SFTP export (includes generated docs)
```

## Setup & Installation

### 1. Run Migration

```bash
cd backend
yarn typeorm migration:run -d src/config/typeorm.ops.ts
```

This creates the `signature_templates` table.

### 2. Seed Initial Templates

```bash
cd backend
yarn seed:signature-templates
```

This creates templates for:
- **Funeral Cover**: Applicant declaration with signature
- **Personal Loan**: Loan agreement with signature

### 3. Verify Installation

Check that templates were created:

```sql
SELECT id, product_key, template_key, doc_key, is_active 
FROM signature_templates 
ORDER BY product_key, template_key;
```

Expected output:
```
id | product_key    | template_key            | doc_key                           | is_active
---+----------------+-------------------------+-----------------------------------+----------
1  | funeral_cover  | applicant_declaration  | signature_applicant_declaration   | 1
2  | personal_loan  | loan_agreement         | signature_loan_agreement          | 1
```

## Usage

### Automatic Generation

Signature documents are **automatically generated** when an application is submitted, provided:

1. A template exists for the product (`product_key` matches `products.key_slug`)
2. The template is active (`is_active = 1`)
3. All required fields are present in the application data

No additional code or API calls are needed - it's fully integrated into the submission flow.

### Generated Documents

Generated PDFs are stored in:
- **Database**: `application_documents` table with `doc_key` from template
- **File System**: `${STORAGE_ROOT}/application_documents/` directory
- **Filename Pattern**: `{doc_key}_app{applicationId}_{timestamp}.pdf`

Example:
```
signature_applicant_declaration_app123_1705324800000.pdf
```

## Template Management

### Admin API Endpoints

#### 1. List Templates for Product

```http
GET /admin/signature-templates/:productKey
Authorization: Bearer {token}
```

Example:
```bash
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/admin/signature-templates/funeral_cover
```

Response:
```json
{
  "templates": [
    {
      "id": "1",
      "product_key": "funeral_cover",
      "template_key": "applicant_declaration",
      "doc_key": "signature_applicant_declaration",
      "template_html": "<!DOCTYPE html>...",
      "required_fields": "[\"declaration.signature\"]",
      "is_active": true,
      "created_at": "2025-01-15T10:00:00Z",
      "updated_at": "2025-01-15T10:00:00Z"
    }
  ]
}
```

#### 2. Get Single Template

```http
GET /admin/signature-templates/:productKey/:templateKey
Authorization: Bearer {token}
```

Example:
```bash
curl -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/admin/signature-templates/funeral_cover/applicant_declaration
```

#### 3. Create/Update Template (Upsert)

```http
POST /admin/signature-templates
Authorization: Bearer {token}
Content-Type: application/json

{
  "productKey": "funeral_cover",
  "templateKey": "applicant_declaration",
  "docKey": "signature_applicant_declaration",
  "templateHtml": "<!DOCTYPE html>...",
  "requiredFields": ["declaration.signature", "declaration.signature_date"],
  "isActive": true
}
```

**Fields:**
- `productKey` (required): Links to `products.key_slug`
- `templateKey` (required): Unique identifier for template
- `docKey` (required): Used as `document_type` in `application_documents`
- `templateHtml` (required): Mustache HTML template
- `requiredFields` (optional): Array of field paths that must exist
- `isActive` (optional): Enable/disable template (default: true)

Example:
```bash
curl -X POST \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "productKey": "funeral_cover",
    "templateKey": "applicant_declaration",
    "docKey": "signature_applicant_declaration",
    "templateHtml": "<!DOCTYPE html><html>...</html>",
    "requiredFields": ["declaration.signature"],
    "isActive": true
  }' \
  http://localhost:4001/admin/signature-templates
```

#### 4. Delete Template

```http
DELETE /admin/signature-templates/:productKey/:templateKey
Authorization: Bearer {token}
```

Example:
```bash
curl -X DELETE \
  -H "Authorization: Bearer $TOKEN" \
  http://localhost:4001/admin/signature-templates/funeral_cover/applicant_declaration
```

#### 5. Preview Template

```http
POST /admin/signature-templates/preview
Authorization: Bearer {token}
Content-Type: application/json

{
  "templateHtml": "<!DOCTYPE html>...",
  "testData": {
    "application": { "id": 123, "productName": "Test Product" },
    "applicant": { "main_insured_first_name": "John" },
    "signatures": { "declaration_signature": "<img src='...' />" }
  }
}
```

Returns rendered HTML for testing.

## Template Syntax

### Mustache Basics

Templates use [Mustache](https://mustache.github.io/) syntax:

- `{{variable}}` - Escaped output
- `{{{variable}}}` - Unescaped output (use for HTML like signatures)
- `{{#section}}...{{/section}}` - Conditional/loop
- `{{^section}}...{{/section}}` - Inverted conditional

### Available Data

Templates receive the following data structure:

```typescript
{
  application: {
    id: number,              // Application ID
    productName: string,     // Product name from database
    submittedAt: string,     // Submission timestamp
    status: string           // Application status
  },
  applicant: {
    // All form fields with dot notation flattened to underscores
    // Example: "main_insured.first_name" becomes "main_insured_first_name"
    main_insured_first_name: "John",
    main_insured_surname: "Doe",
    declaration_signature_date: "2025-01-15",
    // ... all other form fields
  },
  signatures: {
    // Signature fields converted to <img> tags
    // Example: "declaration.signature" becomes "declaration_signature"
    declaration_signature: "<img src='data:image/png;base64,...' style='...' />",
    consultant_signature: "<img src='data:image/png;base64,...' style='...' />"
  },
  termsAndConditions: string, // From form definition (if available)
  generatedAt: string,        // Document generation timestamp
  certificateId: string       // Unique certificate ID
}
```

### Field Naming Convention

Form fields use **dot notation** (e.g., `main_insured.first_name`), but in templates they use **underscore notation** (e.g., `main_insured_first_name`).

**Examples:**

| Form Field                        | Template Variable                       |
|-----------------------------------|-----------------------------------------|
| `main_insured.first_name`         | `{{applicant.main_insured_first_name}}` |
| `declaration.signature`           | `{{{signatures.declaration_signature}}}` |
| `cover_amount.premium_amount`     | `{{applicant.cover_amount_premium_amount}}` |

### Signature Embedding

Signatures are stored as Base64 PNG data URLs and automatically converted to `<img>` tags.

**Important**: Use **triple braces** `{{{...}}}` for signatures to avoid HTML escaping:

```html
<!-- ✅ CORRECT -->
<div class="signature-box">
  <p><strong>Applicant Signature:</strong></p>
  {{{signatures.declaration_signature}}}
</div>

<!-- ❌ WRONG - Will escape HTML -->
<div class="signature-box">
  {{signatures.declaration_signature}}
</div>
```

The generated `<img>` tag includes inline styling:
```html
<img src="data:image/png;base64,iVBORw0KG..." 
     style="max-width: 400px; border-bottom: 1px solid #000; display: block;" />
```

## Example Template

### Minimal Template

```html
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <style>
    body { font-family: Arial, sans-serif; padding: 40px; }
    .signature { max-width: 400px; border-bottom: 2px solid #000; }
  </style>
</head>
<body>
  <h1>{{application.productName}}</h1>
  <p>Application ID: {{application.id}}</p>
  
  <h2>Applicant</h2>
  <p>Name: {{applicant.main_insured_first_name}} {{applicant.main_insured_surname}}</p>
  
  <h2>Signature</h2>
  {{{signatures.declaration_signature}}}
  <p>Date: {{applicant.declaration_signature_date}}</p>
  
  <footer>
    <p>Generated: {{generatedAt}}</p>
    <p>Certificate ID: {{certificateId}}</p>
  </footer>
</body>
</html>
```

### Full Featured Template

See `backend/src/scripts/seedSignatureTemplates.ts` for complete examples used for Funeral Cover and Personal Loan products.

## Required Fields

Templates can specify required fields that must exist in the application data before the document is generated.

### Configuration

Set `requiredFields` when creating/updating a template:

```json
{
  "requiredFields": [
    "declaration.signature",
    "declaration.signature_date",
    "main_insured.first_name"
  ]
}
```

### Behavior

If any required field is missing:
- Document generation for that template is **skipped**
- A warning is logged: `[SIGNATURE_DOCS] Skipping template {templateKey}: required fields missing`
- Other templates (if any) continue to be processed
- Application submission **succeeds** (non-fatal)

## Troubleshooting

### Document Not Generated

Check the following:

1. **Template exists and is active**
   ```sql
   SELECT * FROM signature_templates 
   WHERE product_key = 'funeral_cover' AND is_active = 1;
   ```

2. **Required fields are present**
   - Check logs for: `[SIGNATURE_DOCS] Missing required field: ...`
   - Verify application has all required signature fields

3. **Application was submitted**
   - Documents are only generated on submission
   - Check application status is `SUBMITTED`

4. **Check logs**
   ```bash
   pm2 logs backend-staging | grep SIGNATURE_DOCS
   ```

### Template Rendering Errors

Common issues:

1. **Unclosed Mustache tags**
   - Every `{{` must have a matching `}}`
   - Every `{{{` must have a matching `}}}`

2. **Missing data**
   - Use `{{#variable}}...{{/variable}}` for conditional rendering
   - Or provide default values: `{{variable}}` (shows empty if missing)

3. **HTML escaping**
   - Use `{{{...}}}` for signatures and HTML content
   - Use `{{...}}` for plain text

### PDF Generation Fails

If Puppeteer fails:

1. **Check Puppeteer dependencies** (Linux)
   ```bash
   sudo apt-get install -y \
     libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 \
     libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 \
     libxfixes3 libxrandr2 libgbm1 libasound2
   ```

2. **Check disk space**
   ```bash
   df -h /var/www/backend-staging
   ```

3. **Check logs**
   ```bash
   pm2 logs backend-staging --lines 50 | grep -A 5 "SIGNATURE_DOCS"
   ```

## Performance Considerations

### Document Generation Time

- **Typical**: 2-5 seconds per document
- **Depends on**:
  - Template complexity
  - Number of signatures
  - Server resources

### Best Practices

1. **Keep templates simple**
   - Avoid external resources (use inline CSS/images)
   - Minimize DOM complexity

2. **Limit number of templates per product**
   - Recommended: 1-3 templates per product
   - Each template adds generation time

3. **Use required fields wisely**
   - Only mark truly essential fields as required
   - Missing optional fields won't block generation

4. **Monitor logs**
   - Watch for generation failures
   - Track generation times

## Security

### Template Safety

- Templates are stored in database, not filesystem
- Only admin/ops users can create/modify templates
- Template HTML is sanitized by Puppeteer
- No JavaScript execution in generated PDFs

### Access Control

- Template management requires `admin` or `ops` role
- Generated documents inherit application access controls
- Documents are encrypted at rest (via `encryptPath`)

## Future Enhancements

Potential improvements:

1. **Template versioning** - Track template changes over time
2. **Multi-language support** - Templates per locale
3. **Dynamic fields** - Form-driven field selection
4. **Batch generation** - Regenerate documents for existing applications
5. **Template library** - Reusable template components
6. **Frontend UI** - Monaco editor for template editing

## Summary

The signature document generation system provides:

- ✅ **Automatic** PDF generation on submission
- ✅ **Configurable** HTML templates per product
- ✅ **Embedded signatures** from Base64 data
- ✅ **Admin API** for template CRUD
- ✅ **Non-fatal** - submission succeeds even if generation fails
- ✅ **Included in exports** - generated docs in CSV ZIP downloads

For questions or issues, contact the development team.

