# NedAccess Documentation

Welcome to the NedAccess documentation. This directory contains all technical documentation for the platform.

## Documentation Structure

### 📁 backend/
Backend-specific documentation and setup guides.
- `README.md` - Backend architecture, setup, and API documentation

### 📁 frontend/
Frontend-specific documentation and setup guides.
- `README.md` - Frontend architecture, setup, and development guide

### 📁 frontend-guides/
Implementation guides for frontend developers working with the NedAccess API.

**Form System:**
- `form-definitions.md` - Complete guide to form definition structure and field types
- `form-template.md` - Templates and examples for creating new forms
- `conditional-logic-implementation.md` - Implementing conditional visibility and validation
- `conditional-logic-testing.md` - Testing conditional logic in forms

**Document Management:**
- `document-upload.md` - Document upload flow and API integration
- `dropdown-implementation.md` - Working with centralized dropdown lookups

**Data Prefill:**
- `frontend-prefill.md` - Prefill system overview
- `prefill-debug.md` - Debugging prefill issues
- `kyc-profile.md` - KYC profile integration

### 📁 implementation/
Implementation summaries and technical decision records.

**Recent Implementations:**
- `implementation-complete.md` - Complete implementation summary
- `document-upload-fix.md` - Document upload system overhaul
- `document-upload-frontend.md` - Frontend document upload implementation
- `dropdown-audit.md` - Dropdown standardization audit
- `field-key-format.md` - Field key format standardization

**Feature Implementations:**
- `kyc-prefill.md` - KYC prefill implementation
- `agent-kyc-flow.md` - Agent KYC workflow requirements
- `csrf-fix.md` - CSRF protection implementation
- `csrf-token-analysis.md` - CSRF token issue analysis

### 📁 deployment/
Deployment guides and infrastructure documentation.
- `README.md` - Comprehensive deployment guide for staging and production

## Quick Links

### For Backend Developers
- [Backend Setup](./backend/README.md)
- [Deployment Guide](./deployment/README.md)

### For Frontend Developers
- [Frontend Setup](./frontend/README.md)
- [Form Definitions Guide](./frontend-guides/form-definitions.md)
- [Document Upload Guide](./frontend-guides/document-upload.md)
- [Dropdown Implementation](./frontend-guides/dropdown-implementation.md)

### For DevOps
- [Deployment Guide](./deployment/README.md)
- [Backend README - Environment Section](./backend/README.md#environment)

## Historical Documentation

Both `backend/OLD MDS/` and `frontend/OLD MDS/` contain archived documentation from previous iterations. These are kept for historical reference but may be outdated.

## Contributing to Documentation

When adding new documentation:
1. Place frontend-facing guides in `frontend-guides/`
2. Place implementation summaries in `implementation/`
3. Place deployment/infrastructure docs in `deployment/`
4. Update this README with links to new documentation
5. Keep documentation up-to-date as APIs change

## Documentation Standards

- Use clear, descriptive filenames (lowercase with hyphens)
- Include code examples where applicable
- Keep guides focused and single-purpose
- Cross-reference related documentation
- Include "last updated" dates for time-sensitive content

