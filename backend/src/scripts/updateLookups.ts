import * as fs from 'fs';
import * as path from 'path';

/**
 * Script to update dropdown_values.json:
 * 1. Standardize existing categories to use codes instead of display values
 * 2. Add 11 new categories from embedded form options
 */

const lookupMappings: Record<string, Record<string, string>> = {
  // Standardize gender to use codes
  gender: {
    'Male': 'M',
    'Female': 'F',
  },
  
  // Standardize marital_status to use codes
  marital_status: {
    'Single': 'S',
    'Married': 'M',
    'Divorced': 'D',
    'Separated': 'P', // Separated
    'Widowed': 'W',
  },
};

async function main() {
  const filePath = path.join(__dirname, '..', 'dropdown_values.json');
  console.log(`Reading from: ${filePath}`);
  
  // Read existing data
  const rawData = fs.readFileSync(filePath, 'utf-8');
  const lookups = JSON.parse(rawData);
  
  console.log(`Loaded ${lookups.length} existing lookup entries`);
  
  // Update existing entries to use codes
  let updatedCount = 0;
  for (const lookup of lookups) {
    const category = lookup.category;
    const oldValue = lookup.value;
    
    if (lookupMappings[category] && lookupMappings[category][oldValue]) {
      lookup.value = lookupMappings[category][oldValue];
      updatedCount++;
      console.log(`  Updated ${category}: "${oldValue}" → "${lookup.value}"`);
    }
  }
  
  console.log(`\nUpdated ${updatedCount} existing entries to use codes`);
  
  // Add new categories from embedded options
  const newCategories = [
    {
      category: 'funeral_employment_status',
      entries: [
        { value: 'EMPLOYED', label: 'Employed', sort: 1 },
        { value: 'SELF_EMPLOYED', label: 'Self Employed', sort: 2 },
        { value: 'UNEMPLOYED', label: 'Unemployed', sort: 3 },
        { value: 'RETIRED', label: 'Retired', sort: 4 },
      ]
    },
    {
      category: 'funeral_plan_option',
      entries: [
        { value: 'A_INDIVIDUAL', label: 'Individual Plan', sort: 1 },
        { value: 'B_FAMILY', label: 'Family Plan', sort: 2 },
        { value: 'C_GROUP', label: 'Group Plan', sort: 3 },
      ]
    },
    {
      category: 'payment_method',
      entries: [
        { value: 'DEBIT_ORDER', label: 'Debit Order', sort: 1 },
        { value: 'CASH', label: 'Cash', sort: 2 },
        { value: 'CARD', label: 'Credit/Debit Card', sort: 3 },
      ]
    },
    {
      category: 'correspondence_method',
      entries: [
        { value: 'EMAIL', label: 'Email', sort: 1 },
        { value: 'SMS', label: 'SMS', sort: 2 },
        { value: 'PHONE', label: 'Phone', sort: 3 },
        { value: 'POST', label: 'Post', sort: 4 },
      ]
    },
    {
      category: 'loan_decision_status',
      entries: [
        { value: 'UNDER_REVIEW', label: 'Under Review', sort: 1 },
        { value: 'APPROVED', label: 'Approved', sort: 2 },
        { value: 'OFFERED', label: 'Offered', sort: 3 },
        { value: 'REJECTED', label: 'Rejected', sort: 4 },
      ]
    },
    {
      category: 'offer_decision',
      entries: [
        { value: 'ACCEPT', label: 'Accept', sort: 1 },
        { value: 'REJECT', label: 'Reject', sort: 2 },
      ]
    },
    {
      category: 'fx_rate_status',
      entries: [
        { value: 'PENDING', label: 'Pending FX Dealer Quote', sort: 1 },
        { value: 'QUOTED', label: 'Quote Provided', sort: 2 },
        { value: 'APPLIED', label: 'Rate Applied', sort: 3 },
      ]
    },
    {
      category: 'charge_type',
      entries: [
        { value: 'BEN', label: 'All local and overseas charges borne by Beneficiary (BEN)', sort: 1 },
        { value: 'OUR', label: 'All local and overseas charges borne by remitter (OUR)', sort: 2 },
        { value: 'SHA', label: 'All local charges borne by remitter and overseas charges by Beneficiary (SHA)', sort: 3 },
      ]
    },
    {
      category: 'bop_code',
      entries: [
        { value: '40100', label: '40100 - Gift Payment', sort: 1 },
        { value: 'B20Q', label: 'B20Q - Services Delivered', sort: 2 },
        { value: '10301', label: '10301 - Imports', sort: 3 },
        { value: 'TUITION', label: 'Tuition Fees', sort: 4 },
        { value: 'ADVANCE', label: 'Advance Payments', sort: 5 },
        { value: 'CONTRACT_WORKER', label: 'Contract Worker Payment', sort: 6 },
        { value: 'OTHER', label: 'Other', sort: 7 },
      ]
    },
    {
      category: 'payment_purpose',
      entries: [
        { value: 'GIFT', label: 'Gift Payment', sort: 1 },
        { value: 'SERVICES', label: 'Services Delivered', sort: 2 },
        { value: 'TUITION', label: 'Tuition Fees', sort: 3 },
        { value: 'IMPORT', label: 'Import Payment', sort: 4 },
        { value: 'ADVANCE', label: 'Advance Payment', sort: 5 },
        { value: 'CONTRACT_WORKER', label: 'Contract Worker Payment', sort: 6 },
        { value: 'OTHER', label: 'Other', sort: 7 },
      ]
    },
    {
      category: 'validation_status',
      entries: [
        { value: 'PENDING', label: 'Pending Validation', sort: 1 },
        { value: 'PASSED', label: 'All Checks Passed', sort: 2 },
        { value: 'FAILED', label: 'Validation Failed', sort: 3 },
        { value: 'REQUIRES_CLARIFICATION', label: 'Requires Clarification', sort: 4 },
      ]
    },
  ];
  
  let addedCount = 0;
  for (const newCat of newCategories) {
    // Check if category already exists
    const existing = lookups.filter((l: any) => l.category === newCat.category);
    if (existing.length > 0) {
      console.log(`\n⚠️  Category "${newCat.category}" already exists with ${existing.length} entries, skipping...`);
      continue;
    }
    
    // Add new entries
    for (const entry of newCat.entries) {
      lookups.push({
        id: null,
        category: newCat.category,
        value: entry.value,
        label: entry.label,
        is_active: 1,
        sort_order: entry.sort,
      });
      addedCount++;
    }
    console.log(`\nAdded new category: "${newCat.category}" (${newCat.entries.length} entries)`);
  }
  
  console.log(`\nTotal added: ${addedCount} new entries`);
  console.log(`Total entries: ${lookups.length}`);
  
  // Write back to file
  fs.writeFileSync(filePath, JSON.stringify(lookups, null, 2), 'utf-8');
  console.log(`\n✅ Successfully updated ${filePath}`);
  
  // Summary
  console.log('\n' + '='.repeat(60));
  console.log('SUMMARY');
  console.log('='.repeat(60));
  console.log(`Standardized codes: ${updatedCount} entries`);
  console.log(`Added new categories: ${newCategories.length}`);
  console.log(`Added new entries: ${addedCount}`);
  console.log(`Total lookup entries: ${lookups.length}`);
  console.log('='.repeat(60));
}

main().catch((err) => {
  console.error('Error updating lookups:', err);
  process.exit(1);
});

