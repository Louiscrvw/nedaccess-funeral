# Generate Quote Template - Usage Guide

## Overview
This template generates the **OLifE (ACORD)** JSON payload for the Nedbank MyCover **Generate Quote** API.

## How to Install the Template

### Step 1: Access Admin Portal
1. Navigate to **Admin Portal** → **API Integrations**
2. Click on the **"Payload Templates"** tab
3. Select:
   - **Environment**: `QA` (or `PRODUCTION` when ready)
   - **Operation**: `generateQuote`

### Step 2: Paste the Template
Copy the contents of `generateQuote_template_with_dependents.json` and paste into the **Template JSON** editor.

### Step 3: Save
Click **Save Template**. The system will validate the JSON format.

## Context Variables Available

The template uses Handlebars-style placeholders: `{{path.to.value}}`

### Identity & Personal Info
| Placeholder | Description | Example |
|-------------|-------------|---------|
| `{{identity.id_number}}` | User's ID number from KYC | "9001010010089" |
| `{{identity.first_name}}` | First name | "John" |
| `{{identity.last_name}}` | Last name | "Doe" |
| `{{identity.date_of_birth}}` | Date of birth | "1990-01-01" |
| `{{identity.title}}` | Title | "Mr" |
| `{{identity.gender}}` | Gender (M/F) | "M" |

### Computed Params (Auto-generated)
| Placeholder | Description | Source |
|-------------|-------------|--------|
| `{{params.genderCode}}` | 1 for Male, 2 for Female | Computed from identity.gender |
| `{{params.genderValue}}` | "OLI_GENDER_MALE" or "OLI_GENDER_FEMALE" | Computed from identity.gender |
| `{{params.mainMemberAge}}` | Age in years | Computed from DOB |
| `{{params.mainMemberInitials}}` | Initials from first name | Computed |
| `{{params.arrTypeCode}}` | 1 (Nedbank) or 2 (Non-Nedbank) | From bank selection |
| `{{params.arrTypeValue}}` | "NEDBANK" or "NON-NEDBANK" | From bank selection |
| `{{params.todayDate}}` | Today's date (YYYY-MM-DD) | System date |
| `{{params.productCode}}` | EPC product code | "1390" |
| `{{params.adviserCode}}` | Agent's Eclipse code | User profile |
| `{{params.familySupporterAmount}}` | Calculated: monthly × months | Computed from answers |

### Form Answers
| Placeholder | Description |
|-------------|-------------|
| `{{answers.setup_plan.self_cover_amount}}` | Main member cover amount |
| `{{answers.setup_plan.family_supporter_months}}` | Family supporter term (3,6,9,12) |
| `{{answers.setup_plan.cash_back_years}}` | Cash back interval (3,5,7,10) |
| `{{answers.setup_plan.cash_back_percentage}}` | Cash back % (10,25,50,100) |
| `{{answers.setup_plan.family_package_amount}}` | Family package cover amount |
| `{{answers.setup_plan.waiver_months}}` | Waiver period (12,24) |
| `{{answers.personal_details.marital_status}}` | Marital status |
| `{{answers.employment_details.occupation}}` | Occupation |

### Contact & Address
| Placeholder | Description |
|-------------|-------------|
| `{{contact.email_address}}` | Email address |
| `{{contact.cell_phone}}` | Mobile number |

### API Metadata (from ICON lookup)
| Placeholder | Description |
|-------------|-------------|
| `{{apiMetadata.cisNumber}}` | CIS/EPN number from ICON |

## Testing the Template

### Step 1: Create Test Application
1. Create a funeral cover application (product: `funeral_cover_tcs` or `funeral_fixed`)
2. Fill in personal details, contact info, and plan selection
3. Note the **Application ID**

### Step 2: Test in Admin Portal
1. In the **Payload Templates** tab, enter your **Application ID** in the Preview section
2. Click **Preview** to see the resolved JSON
3. Verify all fields are populated correctly

### Step 3: Live API Test
1. Switch to the **API Testing** tab
2. Select endpoint: `generateQuote`
3. Enter:
   - `productCode`: `1390` (or appropriate code)
   - `applicationId`: Your test application ID
4. Click **Test** to call the live Nedbank API

## Template Structure

The OLifE payload has four main sections:

### 1. Holding → Policy → Life → Coverage[]
Contains all benefit blocks:
- **Main Member Funeral** (tc: 28) - Always included
- **Family Supporter** (tc: 501) - Optional rider
- **Cash Back** (tc: 502) - Optional rider
- **Family Package** (tc: 25) - Optional benefit
- **Waiver of Premium** (tc: 40) - Optional rider
- **Dependent Coverages** (tc: 28) - Auto-added from dependant sections

### 2. Party[]
Contains all insured lives:
- **Main Member** (id: "MAINMEMBER") - Always included
- **IMMPCKLIFE1** (if Family Package selected)
- **Dependent Parties** - Auto-added from dependant sections

### 3. Relation[]
Maps roles and relationships:
- **Main Member** (role: OWNER, relation: SELF)
- **Dependent Relations** - Auto-added with proper OLI codes

### 4. FormInstance[]
Waiting period acknowledgment:
- Question 15: "WaitingPeriod" = "Yes"

## Dependent Handling

Dependents are automatically processed from the application's `dependants` or `children` section. The system:

1. Builds a **Party** block for each dependent with id `DEPENDENT1`, `DEPENDENT2`, etc.
2. Builds a **Coverage** block linked to the dependent's id
3. Builds a **Relation** block with the proper OLI relationship code

### Relationship Mappings
| Internal Value | OLI Code | Example |
|----------------|----------|---------|
| spouse | SPOUSE | Wife/Husband |
| common_law_partner | SPOUSE | Partner |
| child | CHILD | Son/Daughter |
| parent | PARENT | Mother/Father |
| grandparent | GRANDPARENT | Grandmother |
| sibling | SIBLING | Brother/Sister |
| relative | RELATIVE | Aunt/Uncle |
| cousin | COUSIN | Cousin |
| domestic_worker | DOMESTICWORKER | Helper |

## Troubleshooting

### "Gender is not showing"
- Ensure the user's KYC/identity has `gender` set to "M" or "F"
- Check `params.genderCode` and `params.genderValue` are in the template

### "Age is 0"
- Ensure `identity.date_of_birth` is in valid YYYY-MM-DD format
- The system computes age from DOB automatically

### "Dependent blocks not appearing"
- Ensure the application has saved dependents in the `dependants` or `children` section
- Check the dependent has `id_number`, `first_name`, `date_of_birth` fields

### "CIS number is empty"
- The `apiMetadata.cisNumber` comes from the ICON Client Details API call
- Ensure the client lookup was performed before generating the quote

### Template Validation Errors
- All enum values must be **quoted strings** (e.g., `"OLI_GENDER_MALE"` not `OLI_GENDER_MALE`)
- Numbers can be unquoted in the template (they'll be preserved)
- Check for trailing commas in JSON

## File Locations

| File | Purpose |
|------|---------|
| `generateQuote_template.json` | Basic template (main member only) |
| `generateQuote_template_full.json` | Full template with all riders |
| `generateQuote_template_with_dependents.json` | Template with dependent placeholders |

## Related Documentation

- `docs/FUNERAL_TCS_DETAILS/MyCover_Funeral_GenerateQuote_Request_Guide.md` - Full API specification
- `backend/src/types/nedbank/funeral.types.ts` - TypeScript type definitions
