# Funeral Cover Form - KYC Prefill Implementation

## Summary

Added `prefillFromKyc` metadata to the Funeral Cover form to enable automatic population of fields from verified KYC data.

## Changes Made

### 1. New Agent Info Section
Added a new `agent_info` section (after `financial_needs`, before `applicant`):
- **agent_number** - Prefills from `users.agent_number`
  - Agent-only field (`userside: false`)
  - Readonly (cannot be edited)

### 2. Applicant Section (Conditional Fields)
When applicant is different from main insured, these fields auto-fill:
- **title** → `identities.title`
- **first_name** → `identities.first_name`
- **surname** → `identities.last_name`
- **id_passport** → `identities.id_number`
- **date_of_birth** → `identities.date_of_birth`
- **gender** → `identities.sex`
- **cell** → `contact_details.mobile_number`
- **email** → `contact_details.email`

### 3. Main Insured Section
Primary insured person's details auto-fill from KYC:
- **title** → `identities.title`
- **first_name** → `identities.first_name`
- **surname** → `identities.last_name`
- **id_passport** → `identities.id_number`
- **date_of_birth** → `identities.date_of_birth`
- **gender** → `identities.sex`
- **cell** → `contact_details.mobile_number`
- **email** → `contact_details.email`
- **postal_address_line1** → `addresses.postal.address_line_1`
- **postal_address_line2** → `addresses.postal.address_line_2`
- **town** → `addresses.postal.city`

## How It Works

### Flow
1. **Frontend loads form** → Detects fields with `prefillFromKyc` metadata
2. **Checks KYC status** → Only prefills if user has `PASSED` KYC verification
3. **Calls prefill endpoint** → `POST /applications/:id/prefill-from-kyc`
4. **Backend fetches KYC data** → Reads from:
   - `identities` table (name, DOB, ID, gender)
   - `contact_details` table (phone, email)
   - `addresses` table (postal address)
   - `users` table (agent_number)
5. **Populates form** → Writes to `application_answers` table
6. **Frontend displays** → Shows prefilled values with visual indicators

### User Experience
- ✅ Fields show green border when prefilled
- ✅ "✓ Verified" badge displayed
- ✅ All fields remain editable (users can override)
- ✅ If prefill fails, form remains usable for manual entry

## Available Source Keys

### Identity (`identities.*`)
- `identities.title`, `identities.first_name`, `identities.middle_name`, `identities.last_name`
- `identities.date_of_birth` (or `identities.dob`)
- `identities.sex` (M/F)
- `identities.id_number`, `identities.id_type`
- `identities.nationality`, `identities.residence_status`

### Contact (`contact_details.*`)
- `contact_details.mobile_number`, `contact_details.mobile_country_code`
- `contact_details.email`

### Address (`addresses.postal.*` / `addresses.residential.*`)
- `addresses.postal.address_line_1`, `addresses.postal.address_line_2`
- `addresses.postal.suburb`, `addresses.postal.city`, `addresses.postal.region`
- `addresses.postal.postal_code`, `addresses.postal.country`

### User/Agent (`users.*`)
- `users.agent_number`
- `users.full_name`, `users.email`

## Testing

### Prerequisites
1. User must have completed KYC (status: `PASSED`)
2. User must have data in relevant tables (identities, contact_details, addresses)

### Test Steps
1. Create a new Funeral Cover application
2. Observe automatic prefill notification
3. Verify fields are populated correctly
4. Test editing prefilled fields
5. Submit application and verify data saves

### API Endpoints
- **Get Form**: `GET /agents/forms/funeral_cover`
- **Trigger Prefill**: `POST /applications/:id/prefill-from-kyc`
- **Check KYC Status**: `GET /kyc/profile`

## Deployment

### Local Testing
```bash
# Update form in database
npx ts-node src/scripts/loadAllProductsAndDropdowns.ts
```

### Server Deployment
```powershell
# Deploy updated form to server
cd backend
.\deploy-staging.ps1
```

The deployment script automatically:
1. Builds the application
2. Packages the updated form definition
3. Uploads to server
4. Runs migrations
5. Syncs form dropdowns
6. Restarts the application

## Benefits

1. **Faster Application Completion** - Users don't re-enter verified data
2. **Reduced Errors** - Pre-verified data means fewer typos
3. **Better UX** - Visual indicators show which fields are verified
4. **Compliance** - Maintains audit trail of prefilled vs. user-entered data
5. **Universal** - Works automatically for any form with prefill metadata

## See Also

- [Frontend Prefill Guide](../frontend/Frontend%20Prefill.md) - Complete frontend implementation guide
- [Form Definition Guide](../docs/frontend-guides/form-definitions.md) - Form schema reference
- Backend implementation: `backend/src/services/prefillFromKyc.ts`
- API routes: `backend/src/routes/applications.prefill.ts`, `backend/src/routes/forms.prefill.ts`

---

**Date:** November 4, 2025  
**Version:** Funeral Cover v5 (with signature fields and KYC prefill)

