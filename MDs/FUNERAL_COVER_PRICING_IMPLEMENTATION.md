# Funeral Cover Premium Calculation - Implementation Summary

## Background and Requirements

A detailed JSON specification was provided for the **Nedbank Flexible Funeral Plans** pricing system. The requirement was to implement real-time premium calculation that displays to agents as they fill out forms, with backend validation on submission.

---

## Pricing Structure (From Specification)

### 1. Individual Plan (Option A)
- **Fixed per-policy pricing** (not age-dependent)
- Cover options: N$5,000 - N$30,000

| Cover Amount | Monthly Premium |
|--------------|-----------------|
| N$5,000 | N$19.50 |
| N$10,000 | N$39.00 |
| N$15,000 | N$58.50 |
| N$20,000 | N$78.00 |
| N$30,000 | N$117.00 |

### 2. Family Plan (Option B)
- **Fixed per-policy pricing** (covers spouse + up to 9 children under 21)
- Premium does NOT change based on number of children

| Cover Amount | Monthly Premium |
|--------------|-----------------|
| N$5,000 | N$26.00 |
| N$10,000 | N$52.00 |
| N$15,000 | N$78.00 |
| N$20,000 | N$104.00 |
| N$30,000 | N$156.00 |

### 3. Parents Plan (Option C)
- **Per-parent pricing with 2 age bands**
- Covers: Father, Mother, Father-in-Law, Mother-in-Law
- Each parent has individual cover selection

**Age Band: Under 64 years**
| Cover | Monthly Premium (per parent) |
|-------|------------------------------|
| N$5,000 | N$27.50 |
| N$10,000 | N$55.00 |
| N$15,000 | N$82.50 |
| N$20,000 | N$110.00 |
| N$30,000 | N$165.00 |

**Age Band: 64-74 years**
| Cover | Monthly Premium (per parent) |
|-------|------------------------------|
| N$5,000 | N$63.50 |
| N$10,000 | N$127.00 |
| N$15,000 | N$190.50 |
| N$20,000 | N$254.00 |
| N$30,000 | N$381.00 |

### 4. Extended Family Plan (Option D)
- **Per-member pricing with 3 age bands**
- Up to 4 extended family members
- Each member has individual cover selection (max N$20,000)
- Relationships: brother, sister, niece, nephew, aunt, uncle, grandparent, grandchild

**Age Band: Under 19 years**
| Cover | Monthly Premium |
|-------|-----------------|
| N$5,000 | N$18.00 |
| N$10,000 | N$36.00 |
| N$15,000 | N$55.00 |
| N$20,000 | N$78.00 |

**Age Band: 20-64 years**
| Cover | Monthly Premium |
|-------|-----------------|
| N$5,000 | N$35.00 |
| N$10,000 | N$70.00 |
| N$15,000 | N$105.00 |
| N$20,000 | N$140.00 |

**Age Band: 65-74 years**
| Cover | Monthly Premium |
|-------|-----------------|
| N$5,000 | N$64.00 |
| N$10,000 | N$128.00 |
| N$15,000 | N$192.00 |
| N$20,000 | N$256.00 |

### Business Rules
- Maximum total cover per life: **N$75,000** across all plans
- Maximum age for parents/extended: **74 years**
- Policy splitting enabled if desired cover exceeds max per policy

---

## Implementation Details

### Backend: `funeralPremiumService.ts`

**Location:** `backend/src/services/funeralPremiumService.ts`

**Key Features:**
- Premium lookup tables as `Record<number, number>` for O(1) lookups
- Age calculation from DOB with birthday adjustment
- Age band determination functions (`getParentAgeBand`, `getExtendedAgeBand`)
- Per-plan premium calculation functions
- Main `calculateTotalPremium()` function that processes entire form data
- `validatePremium()` for backend validation with tolerance

**Key Functions:**
```typescript
calculateAgeFromDOB(dob: Date | string): number
getParentAgeBand(age: number): 'PARENT_LT_64' | 'PARENT_64_TO_74'
getExtendedAgeBand(age: number): 'EXT_LT_19' | 'EXT_20_TO_64' | 'EXT_65_TO_74'
calculateIndividualPremium(cover: number): number
calculateFamilyPremium(cover: number): number
calculateParentPremium(age: number, cover: number): number
calculateExtendedMemberPremium(age: number, cover: number): number
calculateTotalPremium(formData): PremiumBreakdown
validatePremium(formData, providedPremium, tolerance): ValidationResult
```

**Premium Tables (Constants):**
```typescript
export const INDIVIDUAL_PREMIUMS: Record<number, number> = {
  5000: 19.50,
  10000: 39.00,
  15000: 58.50,
  20000: 78.00,
  30000: 117.00,
};

export const FAMILY_PREMIUMS: Record<number, number> = {
  5000: 26.00,
  10000: 52.00,
  15000: 78.00,
  20000: 104.00,
  30000: 156.00,
};

export const PARENT_PREMIUMS: Record<ParentAgeBand, Record<number, number>> = {
  PARENT_LT_64: { 5000: 27.50, 10000: 55.00, 15000: 82.50, 20000: 110.00, 30000: 165.00 },
  PARENT_64_TO_74: { 5000: 63.50, 10000: 127.00, 15000: 190.50, 20000: 254.00, 30000: 381.00 },
};

export const EXTENDED_PREMIUMS: Record<ExtendedAgeBand, Record<number, number>> = {
  EXT_LT_19: { 5000: 18.00, 10000: 36.00, 15000: 55.00, 20000: 78.00 },
  EXT_20_TO_64: { 5000: 35.00, 10000: 70.00, 15000: 105.00, 20000: 140.00 },
  EXT_65_TO_74: { 5000: 64.00, 10000: 128.00, 15000: 192.00, 20000: 256.00 },
};
```

---

### Frontend: `funeralPremiumCalculator.ts`

**Location:** `frontend/src/lib/funeralPremiumCalculator.ts`

**Key Features:**
- Mirrors backend logic exactly for consistent calculations
- Returns `null` instead of throwing errors (frontend-friendly)
- Includes human-readable age band labels for display
- Generates breakdown text summaries for UI display
- Works with the `sectionDataMap` structure from the wizard

**Return Type:**
```typescript
interface PremiumBreakdown {
  individualPremium: number;
  familyPremium: number;
  parentsPremium: number;
  parentsBreakdown: ParentBreakdownItem[];
  parentsBreakdownText: string;  // "Father (Under 64 years): N$55.00"
  extendedPremium: number;
  extendedBreakdown: ExtendedBreakdownItem[];
  extendedBreakdownText: string;
  totalMonthlyPremium: number;
  errors: string[];
}
```

---

### Form JSON Changes

**Location:** `backend/src/Funeral Cover.json`

**Added Premium Summary Section:**
```json
{
  "key": "premium_summary",
  "title": "Premium Summary",
  "description": "Monthly premium breakdown based on your selections",
  "fields": [
    { "key": "individual_premium", "type": "numeric", "readonly": true },
    { "key": "family_premium", "type": "numeric", "readonly": true },
    { "key": "parents_premium", "type": "numeric", "readonly": true },
    { "key": "parents_premium_breakdown", "type": "text", "readonly": true },
    { "key": "extended_premium", "type": "numeric", "readonly": true },
    { "key": "extended_premium_breakdown", "type": "text", "readonly": true },
    { "key": "total_monthly_premium", "type": "numeric", "readonly": true, "required": true }
  ]
}
```

**Other Form Structure Changes:**
- Updated `parent_age_bands` dropdown to match 2-band pricing (Under 64, 64-74)
- Added per-parent cover amount selection fields
- Added per-member cover amount for extended family (in repeater)
- Added `cover_amounts_extended` dropdown (N$5,000 - N$20,000 only)

---

### Wizard Integration

**Location:** `frontend/src/pages/AgentApplicationWizardPage.tsx`

**How It Works:**
1. A `useEffect` hook watches for changes to plan selections and member details
2. When relevant fields change, it calls `calculateTotalPremium()`
3. Results are automatically populated into the `premium_summary` section fields
4. The `payment.premium` field is also auto-filled with the total

**Dependencies Watched:**
- Plan selection toggles (individual, family, parents, extended)
- Cover amount selections
- Parent DOBs and cover amounts
- Extended member entries (from repeater)

**Code Snippet:**
```typescript
// Calculate and update premium summary for Funeral Cover
useEffect(() => {
  const productKey = formSchema?.product_key || formSchema?.schema?.productKey;
  
  if (!formSchema?.schema || productKey !== 'funeral_cover') {
    return;
  }
  
  // Build section data map for premium calculation
  const calcData = {
    plan_selection: { /* plan toggles and cover amounts */ },
    parents_details: { /* parent info from formData */ },
    extended_members: sectionDataMap['extended_members'] || [],
  };
  
  const premiumBreakdown = calculateTotalPremium(calcData);
  
  setFormData(prev => ({
    ...prev,
    'premium_summary.individual_premium': premiumBreakdown.individualPremium,
    'premium_summary.family_premium': premiumBreakdown.familyPremium,
    'premium_summary.parents_premium': premiumBreakdown.parentsPremium,
    'premium_summary.extended_premium': premiumBreakdown.extendedPremium,
    'premium_summary.total_monthly_premium': premiumBreakdown.totalMonthlyPremium,
    'payment.premium': premiumBreakdown.totalMonthlyPremium,
  }));
}, [/* dependencies */]);
```

---

### Backend Validation

**Location:** `backend/src/validation/formSchema.ts`

**`validateFuneralPremium()` Function:**
- Runs on form submission
- Recalculates the expected premium from all form data
- Compares against the submitted `payment.premium` value
- Allows N$0.10 tolerance for rounding differences
- Returns validation errors if mismatch detected

```typescript
export function validateFuneralPremium(
  answers: Record<string, unknown>,
  productKey: string
): { valid: boolean; calculatedPremium: number; providedPremium: number; errors: string[] } {
  if (productKey !== 'funeral_cover') {
    return { valid: true, calculatedPremium: 0, providedPremium: 0, errors: [] };
  }
  
  const formData = convertAnswersToFormData(answers);
  const providedPremium = Number(answers['payment.premium'] || 0);
  const breakdown = calculateTotalPremium(formData);
  
  const diff = Math.abs(breakdown.totalMonthlyPremium - providedPremium);
  if (providedPremium > 0 && diff > 0.10) {
    errors.push(`Premium mismatch: form shows N$${providedPremium}, calculated N$${breakdown.totalMonthlyPremium}`);
  }
  
  return { valid: errors.length === 0, calculatedPremium: breakdown.totalMonthlyPremium, providedPremium, errors };
}
```

---

## How Premium Calculation Works (Flow)

```
┌─────────────────────────────────────────────────────────────────┐
│                     AGENT FILLS FORM                            │
│  - Selects plans (Individual, Family, Parents, Extended)        │
│  - Enters DOBs for parents/extended members                     │
│  - Selects cover amounts                                        │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│               FRONTEND CALCULATOR RUNS                          │
│  - useEffect triggers on field changes                          │
│  - calculateTotalPremium() processes all selections             │
│  - Age bands determined from DOBs                               │
│  - Premium looked up from tables                                │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                PREMIUMS DISPLAY LIVE                            │
│  - Read-only fields in Premium Summary section update           │
│  - Breakdown text shows per-member details                      │
│  - Total auto-fills payment.premium field                       │
└─────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────┐
│                 FORM SUBMISSION                                 │
│  - Backend recalculates premium from saved answers              │
│  - Compares with submitted payment.premium                      │
│  - Rejects if mismatch > N$0.10                                 │
└─────────────────────────────────────────────────────────────────┘
```

---

## Example Calculation

**Scenario:** Family with Individual + Parents plans

| Selection | Details | Premium |
|-----------|---------|---------|
| Individual Plan | N$20,000 cover | N$78.00 |
| Father | Age 58 (Under 64), N$15,000 cover | N$82.50 |
| Mother | Age 66 (64-74), N$10,000 cover | N$127.00 |

**Total Monthly Premium: N$287.50**

---

## Files Modified/Created

| File | Action | Description |
|------|--------|-------------|
| `backend/src/services/funeralPremiumService.ts` | Created | Backend premium calculation service |
| `frontend/src/lib/funeralPremiumCalculator.ts` | Created | Frontend real-time calculator |
| `backend/src/Funeral Cover.json` | Modified | Added premium_summary section, per-member cover fields |
| `backend/src/validation/formSchema.ts` | Modified | Added validateFuneralPremium() |
| `frontend/src/pages/AgentApplicationWizardPage.tsx` | Modified | Integrated premium calculator with useEffect |

---

## Testing the Implementation

1. **Start a new Funeral Cover application**
2. **Select Individual Plan** with N$10,000 cover → Should show N$39.00
3. **Enable Parents Plan** and add Father (DOB making them 60 years old) with N$20,000 cover → Should add N$110.00
4. **Check Premium Summary section** → Should show breakdown and total of N$149.00
5. **Submit form** → Backend should validate premium matches

