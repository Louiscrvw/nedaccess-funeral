# Conditional Logic Testing Guide
## Funeral Plan Application V3 - Test Form

This guide explains how to test the conditional logic system using the provided test form definition.

---

## 🎯 What We're Testing

The conditional logic system supports:
1. **Simple conditions** (field equals value, field in array)
2. **Complex conditions** (AND/OR logic with multiple operators)
3. **Conditional visibility** (show/hide fields and sections)
4. **Conditional required state** (fields become required based on conditions)
5. **Real-time reactivity** (UI updates immediately when conditions change)

---

## 📋 Test Scenarios

### **Test 1: Basic Visibility - Coverage Type**

**Field**: `coverage.coverage_type` (dropdown)

**Expected Behavior**:
- Field is always visible (no conditions)
- Options: "Individual", "Family", "Extended Family"
- This field controls the visibility of other fields

**How to Test**:
1. Open the application form
2. Navigate to the "Coverage Details" section
3. Verify the "Coverage Type" dropdown is visible
4. Note the available options

**Expected Result**: ✅ Dropdown is visible with 3 options

---

### **Test 2: Simple Conditional Visibility - Number of Dependents**

**Field**: `coverage.number_of_dependents` (number input)

**Condition**:
```json
{
  "field": "coverage.coverage_type",
  "in": ["Family", "Extended Family"]
}
```

**Expected Behavior**:
- Hidden when "Individual" is selected
- Visible when "Family" OR "Extended Family" is selected

**How to Test**:
1. Set "Coverage Type" to "Individual"
   - **Expected**: "Number of Dependents" field is **hidden**
2. Set "Coverage Type" to "Family"
   - **Expected**: "Number of Dependents" field **appears**
3. Set "Coverage Type" to "Extended Family"
   - **Expected**: "Number of Dependents" field **remains visible**

**Expected Result**: ✅ Field appears/disappears based on coverage type selection

---

### **Test 3: Complex AND Logic - Dependent Names**

**Field**: `coverage.dependent_names` (text area)

**Condition**:
```json
{
  "all": [
    {
      "fieldKey": "coverage.coverage_type",
      "operator": "in",
      "value": ["Family", "Extended Family"]
    },
    {
      "fieldKey": "coverage.number_of_dependents",
      "operator": "gte",
      "value": 1
    }
  ]
}
```

**Expected Behavior**:
- Visible ONLY when:
  - Coverage type is "Family" OR "Extended Family" **AND**
  - Number of dependents is >= 1

**How to Test**:
1. Set "Coverage Type" to "Individual"
   - **Expected**: "Dependent Names" field is **hidden**
2. Set "Coverage Type" to "Family", leave "Number of Dependents" empty
   - **Expected**: "Dependent Names" field is **hidden** (not >= 1)
3. Set "Number of Dependents" to 0
   - **Expected**: "Dependent Names" field is **hidden**
4. Set "Number of Dependents" to 1
   - **Expected**: "Dependent Names" field **appears**
5. Set "Number of Dependents" to 5
   - **Expected**: "Dependent Names" field **remains visible**

**Expected Result**: ✅ Field only appears when BOTH conditions are met

---

### **Test 4: Numeric Comparison Operators**

**Field**: `coverage.large_family_discount` (checkbox)

**Condition**:
```json
{
  "fieldKey": "coverage.number_of_dependents",
  "operator": "gte",
  "value": 4
}
```

**Expected Behavior**:
- Hidden when number_of_dependents < 4
- Visible when number_of_dependents >= 4

**How to Test**:
1. Set "Number of Dependents" to 1
   - **Expected**: "Large Family Discount" checkbox is **hidden**
2. Set "Number of Dependents" to 3
   - **Expected**: Still **hidden**
3. Set "Number of Dependents" to 4
   - **Expected**: Checkbox **appears**
4. Set "Number of Dependents" to 10
   - **Expected**: Checkbox **remains visible**

**Expected Result**: ✅ Field appears when >= 4 dependents

---

### **Test 5: Conditional Required - Premium Payment**

**Field**: `coverage.premium_payment_method` (dropdown)

**Condition**:
```json
{
  "requiredWhen": {
    "field": "coverage.coverage_type",
    "in": ["Family", "Extended Family"]
  }
}
```

**Expected Behavior**:
- Always visible
- REQUIRED when coverage type is "Family" or "Extended Family"
- Optional when coverage type is "Individual"

**How to Test**:
1. Set "Coverage Type" to "Individual"
   - **Expected**: Field is visible but NOT marked as required (no red asterisk)
2. Try to proceed without filling it
   - **Expected**: No validation error
3. Set "Coverage Type" to "Family"
   - **Expected**: Field is marked as required (red asterisk appears)
4. Try to proceed without filling it
   - **Expected**: Validation error "Required"
5. Fill in the field
   - **Expected**: Validation error clears

**Expected Result**: ✅ Field becomes required dynamically based on coverage type

---

### **Test 6: Section-Level Visibility**

**Section**: "Payment Information"

**Condition**:
```json
{
  "visibleWhen": {
    "all": [
      {
        "fieldKey": "coverage.coverage_type",
        "operator": "truthy"
      },
      {
        "fieldKey": "beneficiary.full_name",
        "operator": "truthy"
      }
    ]
  }
}
```

**Expected Behavior**:
- Entire "Payment Information" section is hidden until:
  - Coverage type is selected **AND**
  - Beneficiary full name is filled in

**How to Test**:
1. On form load
   - **Expected**: "Payment Information" section is **NOT in the step progress**
2. Fill in "Coverage Type"
   - **Expected**: Section still **hidden** (beneficiary name not filled)
3. Navigate to "Beneficiary Details" and fill in "Full Name"
   - **Expected**: "Payment Information" section **appears** in step progress
4. Clear "Coverage Type"
   - **Expected**: "Payment Information" section **disappears**

**Expected Result**: ✅ Entire section appears/disappears based on conditions

---

### **Test 7: Complex OR Logic - Special Instructions**

**Field**: `payment.special_instructions` (text area)

**Condition**:
```json
{
  "any": [
    {
      "fieldKey": "payment.payment_frequency",
      "operator": "eq",
      "value": "Annually"
    },
    {
      "fieldKey": "coverage.large_family_discount",
      "operator": "eq",
      "value": true
    }
  ]
}
```

**Expected Behavior**:
- Visible when:
  - Payment frequency is "Annually" **OR**
  - Large family discount is checked

**How to Test**:
1. Set "Payment Frequency" to "Monthly"
   - **Expected**: "Special Instructions" is **hidden**
2. Check "Large Family Discount" (if visible)
   - **Expected**: "Special Instructions" **appears**
3. Uncheck "Large Family Discount"
   - **Expected**: "Special Instructions" is **hidden** again
4. Set "Payment Frequency" to "Annually"
   - **Expected**: "Special Instructions" **appears**

**Expected Result**: ✅ Field appears when ANY condition is met

---

## 🔍 Debugging Tools

### Browser Console Logs

The implementation includes detailed console logging. Open browser DevTools (F12) and check the Console tab:

```
[formConditions] Field visibility: {
  fieldKey: "number_of_dependents",
  hasVisibleWhen: true,
  visibleWhen: {...},
  result: true,
  formData: {...}
}
```

### What to Look For:
- **fieldKey**: The field being evaluated
- **visibleWhen**: The condition being checked
- **result**: Whether the field should be visible (true/false)
- **formData**: Current form values used for evaluation

---

## ⚠️ Common Issues

### Issue 1: Fields Not Updating
**Symptom**: Changing a dropdown doesn't show/hide dependent fields  
**Cause**: Form is not reactive to changes  
**Solution**: ✅ **FIXED** - Using `watch()` to make form reactive

### Issue 2: All Fields Always Visible
**Symptom**: Conditional fields are always shown  
**Cause**: `visibleSections` not being used  
**Solution**: ✅ **FIXED** - Replaced `sections` with `visibleSections` throughout

### Issue 3: Required Validation Not Working
**Symptom**: Fields marked as required don't show validation errors  
**Cause**: Schema not including conditional required fields  
**Solution**: ✅ **FIXED** - `buildFormSchema` now evaluates `requiredWhen`

---

## 🎬 Step-by-Step Test Execution

### Quick Test Sequence:

1. **Open form** → Navigate to "Coverage Details"
2. **Select "Individual"** → Verify "Number of Dependents" is hidden
3. **Select "Family"** → Verify "Number of Dependents" appears
4. **Enter "3"** → Verify "Dependent Names" stays hidden
5. **Enter "1"** → Verify "Dependent Names" appears
6. **Enter "4"** → Verify "Large Family Discount" appears
7. **Check console** → Verify logs show correct evaluations
8. **Navigate sections** → Verify "Payment Information" appears when conditions met

---

## ✅ Success Criteria

All conditional logic is working correctly if:
- ✅ Fields appear/disappear in real-time as you type/select
- ✅ Section visibility updates in the step progress bar
- ✅ Required state changes dynamically (asterisk appears/disappears)
- ✅ Form validation respects conditional required fields
- ✅ Console logs show correct condition evaluation
- ✅ No TypeScript errors in build
- ✅ No runtime errors in browser console

---

## 📊 Test Checklist

Use this checklist to verify all functionality:

- [ ] Simple equality condition (`equals`)
- [ ] Simple array condition (`in`)
- [ ] Complex AND logic (`all`)
- [ ] Complex OR logic (`any`)
- [ ] Numeric comparison (gte, gt, lt, lte)
- [ ] Truthy/falsy operators
- [ ] Field-level visibility
- [ ] Section-level visibility
- [ ] Conditional required state
- [ ] Real-time reactivity (no page reload needed)
- [ ] Console debugging logs visible
- [ ] Form submission validates correctly

---

## 🚀 Next Steps

After testing, you should:
1. Remove debug console logs from `src/lib/formConditions.ts` (lines with `console.log`)
2. Create unit tests for `formConditions.ts`
3. Test with real application forms
4. Monitor production for edge cases

---

## 📝 Notes

- All operators: `eq`, `neq`, `gt`, `lt`, `gte`, `lte`, `in`, `nin`, `truthy`, `falsy`
- Field paths use dot notation: `section.field`
- Conditions support both simple and complex formats
- Visibility is evaluated on every form value change
- Section visibility filters the entire section from the form flow

