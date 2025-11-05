# Repeater Sections - Implementation Guide

## Overview

Repeater sections in PersonalLoan.json allow users to add **multiple rows** to sections like debt obligations, assets, and insurance policies. They function as dynamic, multi-row tables where users can add, edit, and delete items.

## Current State

The PersonalLoan.json form has **three repeater sections** already configured:

### 1. Debt Obligations (Lines 158-171)
```json
{
  "key": "debt_obligations",
  "title": "Debt Obligations",
  "description": "List your current credit commitments (e.g., loans, credit cards, store accounts). Add each obligation separately.",
  "type": "repeater",
  "itemLabel": "Debt Item",
  "fields": [
    { "key": "type", "label": "Type", "type": "dropdown", "optionsCategory": "debt_type", ... },
    { "key": "institution", "label": "Institution", "type": "text", ... },
    { "key": "installment", "label": "Monthly Instalment", "type": "numeric", ... },
    { "key": "outstanding", "label": "Outstanding Balance", "type": "numeric", ... },
    { "key": "account_number", "label": "Account Number", "type": "alphanumeric", ... },
    { "key": "description", "label": "Description", "type": "text", ... }
  ]
}
```

### 2. Assets (Lines 174-186)
```json
{
  "key": "assets",
  "title": "Assets",
  "description": "Tell us about assets you own (e.g., property, vehicles, investments).",
  "type": "repeater",
  "itemLabel": "Asset",
  "fields": [
    { "key": "type", "label": "Type", "type": "dropdown", "optionsCategory": "asset_type", ... },
    { "key": "name", "label": "Name/Description", "type": "text", ... },
    { "key": "value", "label": "Estimated Value", "type": "numeric", ... },
    { "key": "institution", "label": "Institution", "type": "text", ... },
    { "key": "description", "label": "Notes", "type": "text", ... }
  ]
}
```

### 3. Insurance Policies (Lines 189-201)
```json
{
  "key": "insurance",
  "title": "Insurance Policies",
  "description": "If you have life or other policies that could support your application, add them here.",
  "type": "repeater",
  "itemLabel": "Policy",
  "fields": [
    { "key": "type", "label": "Type", "type": "dropdown", "optionsCategory": "insurance_type", ... },
    { "key": "name", "label": "Policy Name", "type": "text", ... },
    { "key": "value", "label": "Cover Value", "type": "numeric", ... },
    { "key": "institution", "label": "Insurer", "type": "text", ... },
    { "key": "description", "label": "Notes", "type": "text", ... }
  ]
}
```

## How It Works

### Frontend Rendering
1. **Detection**: The `ApplicationFormPage.tsx` component checks if `section.type === 'repeater'`
2. **Component**: Renders the `RepeaterSection` component instead of regular fields
3. **Interface**: Users see:
   - A form to add/edit items
   - "Add {itemLabel}" button (e.g., "Add Asset", "Add Debt Item")
   - Table listing all added items with Edit/Delete buttons
   - "Save rows" button to persist changes

### Data Storage
- **Table**: `application_section_answers`
- **Column**: `section_data` (NVARCHAR(MAX) storing JSON)
- **Structure**: Array of objects, one per item
- **Example**:
  ```json
  [
    {
      "type": "home_loan",
      "institution": "Nedbank",
      "installment": 5000,
      "outstanding": 250000,
      "account_number": "12345",
      "description": "Primary residence mortgage"
    },
    {
      "type": "vehicle_finance",
      "institution": "Standard Bank",
      "installment": 3500,
      "outstanding": 120000,
      "account_number": "67890",
      "description": "Toyota Hilux 2022"
    }
  ]
  ```

### CSV Export
Repeater sections are exported as a **JSON column** in CSV:
- Column name: `{Section Title} (JSON)`
- Example column: "Debt Obligations (JSON)"
- Value: Entire JSON array as a string

## What Was Fixed

### Issue
The `itemLabel` property was defined in the JSON but:
1. Not included in the TypeScript `BaseSection` interface
2. Not being used by the frontend (showed generic "Add Item" instead)

### Solution
1. ✅ Added `itemLabel?: string` to `frontend/src/types/form.ts` `BaseSection` interface
2. ✅ Updated `ApplicationFormPage.tsx` to:
   - Pass `itemLabel` to `RepeaterSection` component
   - Use it in the "Add {itemLabel}" / "Edit {itemLabel} #X" labels
   - Use it in button text: "Add {itemLabel}" / "Update {itemLabel}"

### Result
Now the UI will show:
- "Add Debt Item" instead of "Add Item"
- "Add Asset" instead of "Add Item"
- "Add Policy" instead of "Add Item"
- "Edit Debt Item #1" instead of "Edit Item #1"

## Required Dropdown Categories

For the repeater sections to work properly, ensure these dropdown categories exist in `dropdown_values` table:

1. **debt_type** (for Debt Obligations)
   - Examples: "Personal Loan", "Vehicle Finance", "Home Loan", "Credit Card", "Store Account"

2. **asset_type** (for Assets)
   - Examples: "Property", "Vehicle", "Investment", "Savings", "Other"

3. **insurance_type** (for Insurance)
   - Examples: "Life Insurance", "Funeral Cover", "Medical Aid", "Short-term Insurance", "Other"

## Validation

Repeater sections:
- Are **NOT** validated by the main form schema (they're handled separately)
- Each field within a repeater row can have `required: true`
- Frontend validates individual rows before adding them
- Backend stores whatever is submitted (no server-side validation currently)

## Testing Checklist

- [ ] Debt Obligations section allows adding multiple debt items
- [ ] Assets section allows adding multiple assets
- [ ] Insurance section allows adding multiple policies
- [ ] "Add Asset" button shows correct label (not generic "Add Item")
- [ ] Items can be edited and updated
- [ ] Items can be deleted
- [ ] "Save rows" persists changes to database
- [ ] Data is retrieved correctly when reopening the application
- [ ] CSV export includes repeater data as JSON columns

## Future Enhancements

Potential improvements:
1. Add "Remove" button next to each row in the list (currently must edit then delete)
2. Add drag-and-drop reordering
3. Add import/export of individual sections
4. Add summary totals (e.g., total debt obligations)
5. Add server-side validation for repeater data
6. Expand CSV export to create separate columns per repeater field

