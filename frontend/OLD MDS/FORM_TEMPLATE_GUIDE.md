# Form Template System - Implementation Guide

## Overview

The Form Template System provides a professional document preview and PDF generation capability for application forms. Users can review their filled forms before submission, print them, or save them as PDFs.

## Features

✅ **Preview Before Submission** - Modal preview before users confirm submission
✅ **Professional Document Style** - Clean, printable design suitable for archiving
✅ **Print/Download PDF** - Browser-native print-to-PDF functionality
✅ **Terms & Conditions** - Embedded terms in form definitions
✅ **Applicant Information** - Automatic inclusion of user details
✅ **Section Organization** - Form data organized by sections
✅ **Email Ready** - Designed for email delivery

## Architecture

### Component Structure

```
src/
├── types/
│   └── form.ts                    # Updated with TermsAndConditions interface
├── components/
│   ├── FormDocument.tsx           # Core document renderer
│   └── FormTemplatePreview.tsx    # Preview modal wrapper
└── pages/
    └── ApplicationFormPage.tsx    # Integrated submission flow
```

### Data Flow

1. User fills out application form
2. User clicks "Submit Application"
3. Form data is saved to backend
4. Preview modal opens with FormDocument
5. User can print/download or go back to edit
6. User clicks "Confirm and Submit"
7. Application is submitted with final status

## Form Definition Schema

### Adding Terms & Conditions

Add a `termsAndConditions` field to your form JSON:

```json
{
  "version": 1,
  "productKey": "personal-loan",
  "title": "Personal Loan Application",
  "sections": [...],
  "documents": [...],
  "termsAndConditions": {
    "title": "Terms and Conditions",
    "content": "Full terms text here...",
    "agreementText": "I have read, understood, and agree to the Terms and Conditions"
  }
}
```

### TermsAndConditions Interface

```typescript
interface TermsAndConditions {
  title?: string;                    // Default: "Terms and Conditions"
  content: string;                   // Full terms text (supports \n for line breaks)
  agreementText?: string;            // Default: "I agree to the terms and conditions"
}
```

## Component API

### FormDocument

Renders the professional document view.

```typescript
interface FormDocumentProps {
  formDefinition: FormJson;          // Form schema with sections
  formData: Record<string, any>;     // Filled form data (dot notation keys)
  applicationInfo?: {
    id: string;
    referenceNumber?: string;
    submittedAt?: string;
    applicantName?: string;
    applicantEmail?: string;
  };
  hidePrintButton?: boolean;
}
```

**Usage:**

```tsx
<FormDocument
  formDefinition={formSchema}
  formData={formValues}
  applicationInfo={{
    id: applicationId,
    applicantName: "John Doe",
    applicantEmail: "john@example.com"
  }}
/>
```

### FormTemplatePreview

Modal wrapper with preview and submission controls.

```typescript
interface FormTemplatePreviewProps extends FormDocumentProps {
  open: boolean;
  onClose: () => void;
  onConfirmSubmit: () => void;
  isSubmitting?: boolean;
}
```

**Usage:**

```tsx
<FormTemplatePreview
  open={showPreview}
  onClose={() => setShowPreview(false)}
  onConfirmSubmit={handleActualSubmit}
  isSubmitting={isSubmitting}
  formDefinition={formSchema}
  formData={formValues}
  applicationInfo={appInfo}
/>
```

## Integration Example

### In ApplicationFormPage

```typescript
// 1. Add state for preview
const [showPreview, setShowPreview] = useState(false);
const [isSubmittingAfterPreview, setIsSubmittingAfterPreview] = useState(false);

// 2. Create preview handler
const handleSubmitClick = async () => {
  // Save current form
  await saveFormData();
  // Open preview
  setShowPreview(true);
};

// 3. Actual submission after preview
const submitApplication = async () => {
  setIsSubmittingAfterPreview(true);
  try {
    await ApplicationsApi.submit(applicationId);
    setShowPreview(false);
    showSuccess('Application Submitted!');
  } catch (error) {
    showError('Submission Failed', error.message);
  } finally {
    setIsSubmittingAfterPreview(false);
  }
};

// 4. Update submit button
<Button onClick={handleSubmitClick}>
  Submit Application
</Button>

// 5. Add preview modal to JSX
<FormTemplatePreview
  open={showPreview}
  onClose={() => setShowPreview(false)}
  onConfirmSubmit={submitApplication}
  isSubmitting={isSubmittingAfterPreview}
  formDefinition={formQuery.data}
  formData={formValues}
  applicationInfo={{
    id: applicationId,
    applicantName: user.name,
    applicantEmail: user.email
  }}
/>
```

## Print/PDF Functionality

### Browser Print

Users can print or save as PDF using browser controls:

1. Click "Print / Save as PDF" button in preview
2. Browser print dialog opens
3. Select "Save as PDF" as printer
4. Choose destination and save

### Print Styles

The component includes optimized print styles:

```css
@media print {
  @page {
    size: A4;
    margin: 20mm;
  }
  
  body {
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
}
```

## Document Structure

The generated document includes:

1. **Header**
   - Form title
   - Reference number
   - Submission date

2. **Applicant Information**
   - Name
   - Email

3. **Form Sections**
   - Section title and description
   - Field labels and values in table format
   - Only shows fields with values

4. **Terms and Conditions** (if defined)
   - Title
   - Full terms content
   - Agreement confirmation text

5. **Footer**
   - Generation timestamp
   - Automated document notice

## Backend Integration (Future)

### Email Delivery

To enable automatic email delivery after submission:

1. **Backend Endpoint:**
   ```
   POST /applications/:id/send-receipt
   ```

2. **Email Template:**
   - Use FormDocument component server-side (Puppeteer/React-PDF)
   - Or send form data to email service with template

3. **Attachment:**
   - Generate PDF using headless browser
   - Attach to email as `application-{referenceNumber}.pdf`

### Manual Resend

Admin panel feature:

```typescript
// Admin action button
<Button onClick={() => resendReceipt(applicationId)}>
  Resend Receipt to Applicant
</Button>
```

## Styling Customization

### Professional Document Theme

The document uses a clean, professional style:

- **Colors:** Blue headers (#1976d2), gray borders (#e0e0e0)
- **Typography:** Clear hierarchy with proper weights
- **Layout:** Table-based for field values, clean spacing
- **Paper:** A4 size (210mm width) with appropriate margins

### Customizing Appearance

Edit `src/components/FormDocument.tsx`:

```typescript
// Header styling
<Typography variant="h4" sx={{ fontWeight: 700, color: '#yourColor' }}>
  {formDefinition.title}
</Typography>

// Section titles
<Typography variant="h6" sx={{ color: '#yourColor' }}>
  {section.title}
</Typography>

// Terms background
<Paper sx={{ bgcolor: '#yourColor' }}>
  {termsContent}
</Paper>
```

## Testing

### User Flow Testing

1. Fill out a form completely
2. Click "Submit Application"
3. Verify preview modal opens
4. Check all form data is displayed correctly
5. Verify terms and conditions appear
6. Test "Go Back" button (closes modal)
7. Test "Print / Save as PDF" button
8. Test "Confirm and Submit" button
9. Verify success message appears

### Edge Cases

- **Empty fields:** Should not appear in document
- **Hidden fields (conditional logic):** Should not appear
- **Signature fields:** Show "[Signature]" placeholder
- **Date fields:** Formatted as "dd MMM yyyy"
- **Boolean fields:** Show "Yes" or "No"
- **Long terms:** Should scroll or paginate properly in print

## Example Form Definition

See `example-form-with-signatures.json` for a complete example with:
- Personal information section
- Signatures with conditional logic
- Required documents
- Terms and conditions

## Best Practices

### Form Design

1. **Keep sections organized** - Group related fields
2. **Clear field labels** - Users should understand what they're agreeing to
3. **Required fields** - Mark clearly with asterisks
4. **Terms content** - Use `\n` for line breaks, keep formatting clean

### Terms & Conditions

1. **Length** - Keep terms concise but comprehensive
2. **Formatting** - Use numbered sections for clarity
3. **Legal review** - Have terms reviewed by legal team
4. **Updates** - Include "Last Updated" date

### User Experience

1. **Always save before preview** - Ensure data isn't lost
2. **Clear submission button** - Make it obvious what action submits
3. **Loading states** - Show progress during submission
4. **Error handling** - Clear messages if submission fails

## Troubleshooting

### Preview Not Opening

**Check:**
- `formQuery.data` is loaded
- `formValues` contains form data
- `showPreview` state is set to true

### Missing Data in Preview

**Check:**
- Form data keys match section.key + field.key format
- `watch()` is used to make formValues reactive
- Values aren't being filtered out as empty

### Print Styles Not Working

**Check:**
- Browser supports print media queries
- `@media print` styles are included
- Print preview in browser shows correct layout

### Terms Not Showing

**Check:**
- `termsAndConditions` is in form JSON
- `content` field has text
- Form definition is loaded correctly

## Future Enhancements

Potential improvements:

1. **PDF Generation Server-Side**
   - Use Puppeteer or Playwright for consistent PDFs
   - Endpoint: `GET /applications/:id/pdf`

2. **Email Automation**
   - Send receipt automatically after submission
   - Queue system for reliable delivery

3. **Template Customization**
   - Per-product template styling
   - Logo and branding customization

4. **Audit Trail**
   - Store PDF snapshots in database
   - Link to application record

5. **Multi-language Support**
   - Translate terms by locale
   - Date formatting by region

## Support

For questions or issues:
- Review this guide
- Check component PropTypes
- Examine example form definition
- Test with provided example forms

---

**Version:** 1.0.0  
**Last Updated:** October 2025

