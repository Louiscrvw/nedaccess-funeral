# Signature Pad Implementation

This document describes the signature pad functionality implemented in the NedAccess frontend application.

## Overview

The signature pad allows users to capture digital signatures directly in application forms. It supports both mouse and touch input, making it mobile-friendly.

## Components

### 1. SignaturePad Component (`src/components/SignaturePad.tsx`)

A React component that renders a canvas-based signature pad with the following features:

- **Touch and mouse support** for drawing signatures
- **Clear functionality** to reset the signature
- **Download functionality** to save signatures as PNG files
- **Visual feedback** showing signature status
- **Error handling** with validation messages
- **Responsive design** that adapts to different screen sizes

#### Props

```typescript
interface SignaturePadProps {
  value?: string;           // Base64 signature data
  onChange: (value: string) => void;
  onBlur?: () => void;
  error?: boolean;
  helperText?: string;
  required?: boolean;
  label?: string;
  width?: number;          // Canvas width (default: 400)
  height?: number;         // Canvas height (default: 200)
  disabled?: boolean;
}
```

### 2. FieldRenderer Integration (`src/components/FieldRenderer.tsx`)

The FieldRenderer component has been updated to support signature fields:

- Added `'signature'` to the field type union
- Added signature-specific properties (`signatureWidth`, `signatureHeight`)
- Integrated SignaturePad component for signature field types

#### Field Definition

```typescript
{
  "key": "applicant_signature",
  "label": "Applicant Signature",
  "type": "signature",
  "required": true,
  "signatureWidth": 400,
  "signatureHeight": 200
}
```

### 3. Utility Functions (`src/lib/signatureUtils.ts`)

Provides utility functions for signature handling:

- **`validateSignature()`** - Validates signature data and checks for empty signatures
- **`convertSignatureFormat()`** - Converts signatures between PNG/JPEG formats
- **`getSignatureDimensions()`** - Gets signature image dimensions
- **`compressSignature()`** - Compresses signature data to reduce file size

### 4. Custom Hook (`src/hooks/useSignatureField.ts`)

A custom hook for managing signature field state:

- **State management** for signature data and validation
- **Compression handling** with configurable quality
- **Validation callbacks** for form integration

### 5. Form Schema Utilities (`src/lib/formSchemaUtils.ts`)

Refactored form handling utilities that support signature fields:

- **`buildFormSchema()`** - Builds Zod schema including signature fields
- **`convertFormValuesToCorrectTypes()`** - Converts form values including signatures
- **`mapAnswersToFormStructure()`** - Maps saved answers to form structure

## Usage Examples

### Basic Signature Field

```json
{
  "key": "applicant_signature",
  "label": "Applicant Signature",
  "type": "signature",
  "required": true
}
```

### Conditional Signature Field

```json
{
  "key": "agent_signature",
  "label": "Agent Signature",
  "type": "signature",
  "required": false,
  "visibleWhen": {
    "field": "signatures.counter_signed_by_registered_agent",
    "equals": true
  }
}
```

### Custom Size Signature Field

```json
{
  "key": "large_signature",
  "label": "Large Signature",
  "type": "signature",
  "required": true,
  "signatureWidth": 600,
  "signatureHeight": 300
}
```

## Data Storage

Signatures are stored as base64 data URLs in the format:
```
data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...
```

This format:
- Can be stored directly in form answers
- Can be uploaded as document attachments
- Can be converted to different image formats
- Is compatible with most web systems

## Integration with Backend

The signature data flows through the existing application form system:

1. **Form Definition** - Backend sends form schema with signature fields
2. **User Input** - User draws signature in the canvas
3. **Data Storage** - Signature stored as base64 string in form answers
4. **Submission** - Signature data sent via `PATCH /applications/:id/answers`
5. **Document Upload** - Optional: Signature can be uploaded as document via `POST /applications/:id/documents`

## Mobile Support

The signature pad is fully mobile-friendly:

- **Touch events** for drawing on mobile devices
- **Responsive sizing** that adapts to screen size
- **Optimized canvas** for touch input
- **Gesture support** for natural drawing experience

## Validation

Signature validation includes:

- **Required field validation** - Ensures signature is provided when required
- **Empty signature detection** - Prevents submission of blank signatures
- **Format validation** - Ensures signature data is valid base64 image
- **Content validation** - Checks that signature contains actual drawing content

## Performance Considerations

- **Canvas optimization** - Efficient drawing with proper event handling
- **Memory management** - Proper cleanup of canvas resources
- **Compression** - Optional signature compression to reduce data size
- **Lazy loading** - Signature pad only loads when needed

## Browser Compatibility

The signature pad works in all modern browsers that support:
- HTML5 Canvas API
- Touch events (for mobile)
- Base64 encoding/decoding
- ES6+ JavaScript features

## Security Considerations

- **Client-side validation** - Basic validation on the frontend
- **Server-side validation** - Backend should validate signature data
- **Data sanitization** - Signature data should be sanitized before storage
- **Access control** - Ensure only authorized users can modify signatures

## Future Enhancements

Potential improvements for the signature pad:

1. **Digital certificates** - Integration with digital certificate signing
2. **Biometric signatures** - Support for biometric signature capture
3. **Signature templates** - Pre-defined signature templates
4. **Advanced validation** - More sophisticated signature validation
5. **Offline support** - Work offline and sync when connected
6. **Multi-signature** - Support for multiple signatures in one field

## Troubleshooting

### Common Issues

1. **Signature not saving** - Check if signature data is being properly converted to base64
2. **Mobile touch issues** - Ensure touch events are properly handled
3. **Canvas sizing** - Verify canvas dimensions are set correctly
4. **Validation errors** - Check signature validation logic

### Debug Tips

- Use browser developer tools to inspect canvas element
- Check network requests for signature data transmission
- Verify form schema includes signature field type
- Test signature validation with different input types

## Installation

No additional packages are required. The signature pad uses native HTML5 Canvas API and React hooks.

## Dependencies

- React 18+
- Material-UI (MUI)
- React Hook Form
- Zod (for validation)

The implementation is self-contained and doesn't require external signature pad libraries.
