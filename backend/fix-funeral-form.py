#!/usr/bin/env python3
"""
Script to fix Funeral Cover form by replacing embedded options with optionsCategory references.
"""

import json
import re

# Load the form
with open('src/Funeral Cover.json', 'r', encoding='utf-8') as f:
    form = json.load(f)

# Mapping of option patterns to category names
# For simplicity, we'll map based on field key patterns rather than exact JSON matches
FIELD_KEY_MAPPINGS = {
    'gender': 'gender',
    'marital_status': 'marital_status',
    'title': 'title',
    'payment_method': 'payment_method',
    'preferred_correspondence': 'correspondence_method',
    'staff_application': 'yes_no',
    'product_explained': 'yes_no',
    'have_dependents': 'yes_no',
    'can_afford_premium': 'yes_no',
    'is_different_from_main_insured': 'yes_no',
    'namfisa_registered': 'yes_no',
}

def normalize_json_array(options_list):
    """Convert options list to normalized JSON string for comparison."""
    if not isinstance(options_list, list):
        return None
    # Normalize by converting to JSON with consistent formatting
    return json.dumps(options_list, separators=(',', ':'), sort_keys=True)

def process_field(field):
    """Process a single field, replacing options with optionsCategory if applicable."""
    field_key = field.get('key', '')
    
    if 'options' in field and isinstance(field['options'], list):
        # Check if field key matches a known mapping
        if field_key in FIELD_KEY_MAPPINGS:
            category = FIELD_KEY_MAPPINGS[field_key]
            del field['options']
            field['optionsCategory'] = category
            print(f"  Replaced options in field '{field_key}' with '{category}'")
        else:
            # For unknown patterns, just remove options and add a placeholder
            # We'll manually create these categories later
            print(f"  [!] Field '{field_key}' needs a new category")
            # Don't remove options yet - keep them for reference
    
    # Recursively process nested fields
    if 'fields' in field:
        for nested_field in field['fields']:
            process_field(nested_field)

def process_section(section):
    """Process a section and all its fields."""
    if 'fields' in section:
        for field in section['fields']:
            process_field(field)

# Process all sections
print("Processing form sections...")
for section in form['sections']:
    print(f"\nSection: {section.get('title', 'Unknown')}")
    process_section(section)

# Save the updated form
with open('src/Funeral Cover.json', 'w', encoding='utf-8') as f:
    json.dump(form, f, indent=2, ensure_ascii=False)

print("\n[OK] Form updated successfully!")
print("\nNext steps:")
print("1. Review the [!] warnings above for options that need new lookup categories")
print("2. Create those categories in dropdown_values.json")
print("3. Re-run this script to replace them")
print("4. Test with: yarn ts-node src/scripts/saveForm.ts 'src/Funeral Cover.json' funeral_cover agent")

