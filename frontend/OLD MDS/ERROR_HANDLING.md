# Error Handling Improvements

## Overview

The frontend has been enhanced with a comprehensive error handling system that provides better user experience for KYC validation errors and other API errors.

## Key Features

### 1. Structured Error Parsing

The system now parses KYC validation errors into a structured format that separates:
- **Errors**: Critical issues that prevent validation
- **Warnings**: Issues that may affect validation quality
- **Hints**: Information about what was successfully detected

### 2. User-Friendly Error Display

Instead of showing raw error messages, the system now displays:
- Clear, categorized error information
- Confidence levels with descriptive labels (Excellent, Good, Fair, Poor, Very Poor)
- Validation status indicators (Valid/Invalid)
- Document role identification (SELFIE, ID_FRONT, ID_BACK)
- Actionable guidance specific to document type and error type
- User-friendly error descriptions (e.g., "low_confidence" → "The image quality is too low for reliable verification...")

### 3. Consistent Error Handling

All error handling now uses the same utilities across the application:
- `parseKycError()` - Parses KYC-specific errors (supports both nested and flat structures)
- `formatErrorMessage()` - Formats any error for display with user-friendly descriptions
- `getErrorSeverity()` - Determines appropriate UI severity
- `isImageIndexingError()` - Detects potential image indexing issues
- `getKycDebugInfo()` - Extracts debugging information for troubleshooting

## Components

### ErrorDisplay Component

A reusable component that renders errors in a user-friendly format:

```tsx
import ErrorDisplay from '../components/ErrorDisplay';

// Basic usage
<ErrorDisplay error={error} />

// With custom title
<ErrorDisplay error={error} title="Upload Failed" />

// Without detailed breakdown
<ErrorDisplay error={error} showDetails={false} />
```

### Error Utilities

Located in `src/lib/errorUtils.ts`:

```tsx
import { parseKycError, formatErrorMessage, getErrorSeverity } from '../lib/errorUtils';

// Parse KYC errors
const kycError = parseKycError(error);

// Format any error for display
const message = formatErrorMessage(error);

// Get appropriate severity level
const severity = getErrorSeverity(error);
```

## Example Error Response

### New Nested Structure (Current)
Before (raw error):
```json
{
  "error": "document_validation_failed",
  "details": {
    "selfie": {
      "documentType": "SELFIE",
      "confidence": 40,
      "isValid": false,
      "errors": [
        "low_confidence"
      ],
      "warnings": [],
      "hints": [
        "OCR extracted 0 characters",
        "Detected document type: SELFIE",
        "Face detection passed: 1 face detected"
      ],
      "extractedFields": {}
    }
  }
}
```

After (user-friendly display):
- **Title**: Document Validation Failed
- **Document Role**: SELFIE (with validation status chip)
- **Summary**: The SELFIE (SELFIE) could not be validated properly.
- **Validation Status**: Invalid (red chip)
- **Confidence**: 40% (Fair) (orange chip)
- **Issues Found**: 
  - The image quality is too low for reliable verification. Please try again with better lighting and focus.
- **What we found**: Bulleted list of successful detections
- **Guidance**: 💡 For your selfie, please ensure good lighting, clear focus, and a neutral expression. Avoid shadows on your face.

### Legacy Flat Structure (Fallback)
Before (raw error):
```json
{
  "error": "document_validation_failed",
  "details": {
    "documentType": "ID_CARD",
    "confidence": 55,
    "errors": [],
    "warnings": [
      "Missing required pattern: SURNAME:",
      "Missing required pattern: FIRST NAME",
      "Missing required field: surname",
      "Missing required field: firstNames"
    ],
    "hints": [
      "OCR extracted 91 characters",
      "Detected document type: ID_CARD",
      "Found required pattern: REPUBLIC OF NAMIBIA",
      "Found required pattern: NATIONAL IDENTITY CARD",
      "Face detection passed: 1 face detected",
      "Found required field: idNumber"
    ]
  }
}
```

After (user-friendly display):
- **Title**: Document Validation Failed
- **Summary**: The ID_CARD could not be validated properly.
- **Confidence**: 55% (Fair) (with color-coded chip)
- **Warnings**: Bulleted list of missing patterns/fields
- **What we found**: Bulleted list of successful detections

## Implementation

### Updated Components

1. **KycPage** - Uses new error handling for document uploads and KYC runs
2. **ApplicationFormPage** - Uses new error handling for document uploads and form submissions
3. **ErrorDisplay** - New reusable component for consistent error display

### Error Severity Levels

- **Error** (red): Critical issues that prevent validation
- **Warning** (orange): Issues that may affect quality but don't prevent validation
- **Info** (blue): Informational messages about successful detections

## Testing

The error handling system includes comprehensive tests in `src/lib/errorUtils.test.ts` that verify:
- Correct parsing of KYC validation errors
- Proper formatting of error messages
- Appropriate severity level determination
- Handling of non-KYC errors

## Benefits

1. **Better UX**: Users see clear, actionable error messages instead of technical jargon
2. **Consistency**: All errors are handled and displayed consistently across the app
3. **Maintainability**: Centralized error handling logic is easier to maintain and update
4. **Accessibility**: Structured error display is more accessible to screen readers
5. **Debugging**: Developers can still access raw error data when needed
6. **Image Indexing Prevention**: Visual preview of uploaded images with document IDs helps prevent image indexing issues
7. **Specific Guidance**: Users receive targeted advice based on document type and specific errors
8. **Validation Status**: Clear visual indicators show validation status and confidence levels

## Image Preview Feature

### Overview
The KYC flow now includes a visual preview of all uploaded images on the final verification step, showing:
- Thumbnail previews of each uploaded image
- Document IDs associated with each image
- Clear labeling of image types (ID Front, ID Back, Selfie)

### Benefits
- **Prevents Image Indexing Issues**: Users can verify that the correct images are associated with the right document types
- **Visual Confirmation**: Users see exactly what images will be processed
- **Easy Correction**: "Start Over" button allows users to re-upload images if needed
- **Debugging Aid**: Document IDs are clearly displayed for troubleshooting

### Implementation
- Images are stored as object URLs for preview
- Automatic cleanup of object URLs to prevent memory leaks
- Visual indicators show upload status and document associations
- Responsive design works on both desktop and mobile devices
