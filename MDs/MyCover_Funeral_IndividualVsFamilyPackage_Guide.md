# MyCover Funeral BYO — Individual Dependent vs Family Package Coverage
## NedAccess Implementation Guide for Coding Agent

---

## Overview

The MyCover Funeral BYO product supports two distinct ways of covering a spouse and children:

1. **Individual Cover** — each dependent is rated and covered separately with their own cover amount
2. **Family Package** — spouse and up to 5 minor children are bundled under a single combined cover amount and a single premium

These two structures are **mutually exclusive per life** — a person cannot appear in both. The choice drives completely different API payload structures and different `CoverAmountRanges` API call patterns.

Extended family (parents, grandparents, siblings, relatives, cousins, domestic workers) can **only** be covered individually — the Family Package is restricted to spouse and minor children only.

---

## Decision Point — Where the Split Happens

The split must be decided at the **form level before building the payload**. The user selects how they want to cover their spouse and children:

```
How would you like to cover your spouse and children?
  ○ Family Package  (one combined cover amount for spouse + up to 5 children)
  ○ Individually    (set a separate cover amount per person)
```

This single selection drives two completely different flows through the rest of the form and payload construction.

---

## Flow A — Individual Dependent Cover

### Who it applies to
All 8 dependent categories:
- Spouse, Child, Parent, Grandparent, Relatives, Sibling, Cousin, Domestic Worker

### Form behaviour
- Each dependent is captured separately in the dependants repeater
- Each dependent gets their own cover amount field
- `CoverAmountRanges` is called **per dependent** using their specific category and the main member cover amount
- The returned `minCoverAmount` and `maxCoverAmount` (after client-side percentage cap enforcement — see defect note below) are applied to that dependent's cover amount field

### ID assignment
Each individual dependent gets a sequential ID:
```
DEPENDENT1 → first dependent
DEPENDENT2 → second dependent
DEPENDENT3 → third dependent
... and so on
```

### Payload structure — one Coverage block per dependent

Each individually covered dependent gets their own `Coverage` block with `tc: 28`:

```json
{
  "LifeCovTypeCode": {
    "tc": 28,
    "value": "OLI_COVTYPE_FUNEXP"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": { "value": "" },
  "CurrentAmt": 10000,
  "LifeParticipant": [
    {
      "FaceAmt": 0,
      "id": "DEPENDENT1"
    }
  ],
  "id": "DEPENDENT1"
}
```

Repeat this block for every dependent — `DEPENDENT2`, `DEPENDENT3`, etc.

### Payload structure — Party entry per dependent

Each dependent also needs a `Party` entry:

```json
{
  "id": "DEPENDENT1",
  "GovtID": "{idNumber}",
  "GovtIDTC": { "tc": 25, "value": "OLI_GOVTID_IDNUM" },
  "IDReferenceNo": [],
  "IDReferenceType": [],
  "Person": {
    "FirstName": "{firstName}",
    "LastName": "{lastName}",
    "Initials": "{initials}",
    "Title": "{title}",
    "Gender": { "tc": 1, "value": "OLI_GENDER_MALE" },
    "BirthDate": "YYYY-MM-DD",
    "Age": 0,
    "SmokerStat": { "tc": 1, "value": "OLI_TOBACCO_NEVER" },
    "HighestEducationLevel": { "tc": 2, "value": "OLI_EDULEVEL_MATRIC" },
    "NetIncomeAmt": 0
  }
}
```

### Payload structure — Relation entry per dependent

```json
{
  "id": "DEPENDENT1",
  "RelationDescription": {
    "tc": 1000000006,
    "value": "COMMON-LAW PARTNER"
  },
  "RelationRoleCode": {
    "tc": 40,
    "value": "SPOUSE"
  }
}
```

> `RelationRoleCode.value` = the category name (`"SPOUSE"`, `"CHILD"`, `"PARENT"`, etc.) — not `"OLI_REL_DEPENDENT"` for funeral products.
> `RelationDescription.tc` and `value` come from the `DependentList` API response `relationTypes[].code` and `description` for the selected relationship type.

### Cover amount validation — client-side percentage cap (critical)

The `CoverAmountRanges` API has a confirmed defect where it returns only the hard cap and ignores the percentage-of-main-member constraint. Until this is fixed in TCS BaNCS, NedAccess must enforce the percentage cap client-side:

```javascript
const CATEGORY_PERCENTAGES = {
  spouse:          1.00,
  child:           1.00,
  parent:          0.50,
  grandparent:     0.50,
  sibling:         0.30,
  relatives:       0.30,
  cousin:          0.15,
  domestic_worker: 1.00
};

function getEffectiveMax(apiMaxCoverAmount, mainMemberCoverAmount, category) {
  const percentage = CATEGORY_PERCENTAGES[category];
  const percentageCap = Math.floor(mainMemberCoverAmount * percentage);
  return Math.min(apiMaxCoverAmount, percentageCap);
}
```

Always use `getEffectiveMax()` to set the `max` on the dependent's cover amount field — never use the raw API response value directly.

---

## Flow B — Family Package Cover

### Who it applies to
- Spouse (maximum 1)
- Minor children (maximum 5)
- Total lives in the package: up to 6

> The Family Package is **not available** for extended family (parents, grandparents, siblings, relatives, cousins, domestic workers). Those categories must always use individual cover (Flow A).

### Product rules
| Parameter | Value |
|---|---|
| Maximum cover amount | Lower of 100% of main member cover or N$40,000 |
| Minimum cover amount | N$1,000 |
| Maximum lives in package | Spouse + 5 children (6 total) |
| Premium basis | Rated on spouse's age if spouse is included; otherwise main member's age |
| Waiting period | 6 months (immediate family) |
| Main member must be covered | Yes — `mainMemberCoverAmount` cannot be 0 when calling `CoverAmountRanges` for FamilyPackage |

### Form behaviour
- Capture each family package member's personal details (name, DOB, ID, gender, relationship)
- There is **one shared cover amount** for the entire package — not per person
- Call `CoverAmountRanges` once with `categoryType: "FamilyPackage"` to get the min/max for the package cover amount
- Enforce `min: 1000`, `max: min(api.maxCoverAmount, mainMemberCoverAmount, 40000)`

### ID assignment
Family Package lives use a different ID prefix to distinguish them from individual dependants:
```
IMMPCKLIFE1 → first package member (typically spouse)
IMMPCKLIFE2 → second package member (first child)
IMMPCKLIFE3 → third package member (second child)
... up to IMMPCKLIFE6
```

### API call — CoverAmountRanges for Family Package

```json
POST /wealthservices/insuranceclientsreferencedata/v2/products/1390/coveramountranges

{
  "CategoryType": ["FamilyPackage"],
  "mainMemberCoverAmount": 50000,
  "dependentAge": 35,
  "dependentsCount": 3
}
```

> `dependentAge` should be the spouse's age if a spouse is included; otherwise the first child's age.
> `dependentsCount` = total number of lives being added to the package.

### Payload structure — single Coverage block for the entire package

All Family Package members are listed as `LifeParticipant` entries inside **one** `tc: 25` Coverage block. There are no individual `tc: 28` Coverage blocks for package members.

```json
{
  "LifeCovTypeCode": {
    "tc": 25,
    "value": "OLI_COVTYPE_FAMILYINC"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": { "value": "" },
  "CurrentAmt": 20000,
  "LifeParticipant": [
    { "FaceAmt": 0, "id": "IMMPCKLIFE1" },
    { "FaceAmt": 0, "id": "IMMPCKLIFE2" },
    { "FaceAmt": 0, "id": "IMMPCKLIFE3" }
  ],
  "id": "MAINMEMBER"
}
```

> `CurrentAmt` = the single shared package cover amount chosen by the client.
> `FaceAmt` = always `0` for package lives — they are not individually rated.
> `id` on the Coverage block itself = `"MAINMEMBER"` — the package is owned by the main member.
> The number of `LifeParticipant` entries = the number of lives in the package (max 6).

### Payload structure — Party entry per package member

Despite being in a shared Coverage block, each package member still needs their own `Party` entry using their `IMMPCKLIFE` ID:

```json
{
  "id": "IMMPCKLIFE1",
  "GovtID": "{spouseIdNumber}",
  "GovtIDTC": { "tc": 25, "value": "OLI_GOVTID_IDNUM" },
  "IDReferenceNo": [],
  "IDReferenceType": [],
  "Person": {
    "FirstName": "{firstName}",
    "LastName": "{lastName}",
    "Initials": "{initials}",
    "Title": "{title}",
    "Gender": { "tc": 2, "value": "OLI_GENDER_FEMALE" },
    "BirthDate": "YYYY-MM-DD",
    "Age": 35,
    "SmokerStat": { "tc": 1, "value": "OLI_TOBACCO_NEVER" },
    "HighestEducationLevel": { "tc": 2, "value": "OLI_EDULEVEL_MATRIC" },
    "NetIncomeAmt": 0
  }
}
```

Repeat for `IMMPCKLIFE2`, `IMMPCKLIFE3`, etc.

### Payload structure — Relation entry per package member

Each package member also needs a `Relation` entry using their `IMMPCKLIFE` ID:

```json
{
  "id": "IMMPCKLIFE1",
  "RelationDescription": {
    "tc": 1,
    "value": "Husband"
  },
  "RelationRoleCode": {
    "tc": 40,
    "value": "SPOUSE"
  }
}
```

```json
{
  "id": "IMMPCKLIFE2",
  "RelationDescription": {
    "tc": 3,
    "value": "Son"
  },
  "RelationRoleCode": {
    "tc": 40,
    "value": "CHILD"
  }
}
```

> `RelationDescription.tc` and `value` come from the `DependentList` API response for the selected relationship type.
> `RelationRoleCode.value` = category name (`"SPOUSE"` or `"CHILD"`).
> `RelationRoleCode.tc` = always `40` for dependants.

---

## Flow C — Mixed Scenario (Family Package + Individual Dependants)

This is the most common real-world scenario. A client may have:
- Spouse and 2 children covered via Family Package
- A parent and a grandparent covered individually

### How to handle it

Build both structures in the same payload — they coexist without conflict:

```
Coverage[]:
  [0]  tc:28  id:MAINMEMBER         → Main member funeral cover (individual)
  [1]  tc:25  id:MAINMEMBER         → Family Package (spouse + children)
              LifeParticipant: [IMMPCKLIFE1, IMMPCKLIFE2, IMMPCKLIFE3]
  [2]  tc:28  id:DEPENDENT1         → Parent (individual)
  [3]  tc:28  id:DEPENDENT2         → Grandparent (individual)
  [4]  tc:501 id:MAINMEMBER         → Family Supporter rider (if selected)
  [5]  tc:40  id:MAINMEMBER         → Waiver of Premium rider (if selected)

Party[]:
  [0]  id:MAINMEMBER
  [1]  id:IMMPCKLIFE1   (spouse)
  [2]  id:IMMPCKLIFE2   (child 1)
  [3]  id:IMMPCKLIFE3   (child 2)
  [4]  id:DEPENDENT1    (parent)
  [5]  id:DEPENDENT2    (grandparent)

Relation[]:
  [0]  id:MAINMEMBER    → OLI_REL_OWNER
  [1]  id:IMMPCKLIFE1   → SPOUSE
  [2]  id:IMMPCKLIFE2   → CHILD
  [3]  id:IMMPCKLIFE3   → CHILD
  [4]  id:DEPENDENT1    → PARENT
  [5]  id:DEPENDENT2    → GRANDPARENT
```

### Key rule — no double covering

A person can only appear in **one** of these two structures. If the spouse is in the Family Package (`IMMPCKLIFE1`), they must not also appear as `DEPENDENT1` with an individual `tc: 28` Coverage block. Enforce this in the form logic by ensuring that once a dependent is assigned to the Family Package, they are removed from the individual dependants list and vice versa.

---

## API Call Sequence — Family Package Path

```
1. MaximumDependents (isMMCovered=true or false)
   └─ Get total dependent cap for the policy

2. DependentList (category=Spouse, featureType="1")
   └─ Get allowed relationship types and age range for spouse in package context

3. DependentList (category=Child, featureType="1")
   └─ Get allowed relationship types and age range for children in package context

4. CoverAmountRanges (categoryType="FamilyPackage")
   └─ Get min/max cover amount for the package
   └─ Apply: effectiveMax = min(api.maxCoverAmount, mainMemberCoverAmount, 40000)

5. Generate Quote
   └─ Build payload with tc:25 Coverage block + IMMPCKLIFE Party/Relation entries
```

---

## API Call Sequence — Individual Dependent Path

```
1. MaximumDependents (isMMCovered=true or false)
   └─ Get total dependent cap for the policy

2. For each dependent added:
   a. DependentList (category={selectedCategory}, featureType="1")
      └─ Get allowed relationship types (for RelationDescription) and age range validation

   b. CoverAmountRanges (categoryType={selectedCategory})
      └─ Get min/max cover amount for this dependent
      └─ Apply client-side percentage cap:
         effectiveMax = min(api.maxCoverAmount, floor(mainMemberCoverAmount × categoryPercentage))

3. Generate Quote
   └─ Build payload with tc:28 Coverage blocks + DEPENDENT Party/Relation entries
```

---

## ID Naming Convention Summary

| Context | ID Format | Example |
|---|---|---|
| Main member | `MAINMEMBER` | `MAINMEMBER` |
| Individual dependant | `DEPENDENT{n}` | `DEPENDENT1`, `DEPENDENT2` |
| Family Package member | `IMMPCKLIFE{n}` | `IMMPCKLIFE1`, `IMMPCKLIFE2` |

> These IDs must be consistent across `Coverage[].id`, `Coverage[].LifeParticipant[].id`, `Party[].id`, and `Relation[].id`. Any mismatch causes an API failure.

---

## Form Definition Changes Required

The current form definition (`funeral_cover_tcs` V1) does not support the Family Package path at all. The following additions are required:

### 1. Cover type selector (new field in `setup_plan` or `dependants` section)

```json
{
  "key": "spouse_child_cover_type",
  "label": "How would you like to cover your spouse and children?",
  "type": "radio",
  "required": false,
  "optionsCategory": "spouse_child_cover_type_options",
  "visibleWhen": {
    "any": [
      { "fieldKey": "setup_plan.cover_plan", "operator": "eq", "value": "myself_and_dependants" },
      { "fieldKey": "setup_plan.cover_plan", "operator": "eq", "value": "dependants_only" }
    ]
  }
}
```

```json
"spouse_child_cover_type_options": [
  { "value": "family_package", "label": "Family Package (one combined cover amount)" },
  { "value": "individual",     "label": "Individually (set cover per person)" }
]
```

### 2. Family Package section (new repeater for package member capture)

A separate repeater section for Family Package members containing:
- ID number
- Title, initials, first name, surname
- Date of birth
- Gender
- Relationship (restricted to Spouse / Child only)

Plus a single shared cover amount field for the package (not per person).

### 3. Individual dependants section — restrict categories when package selected

When `spouse_child_cover_type = "family_package"`, the individual dependants repeater should:
- Remove Spouse and Child from the `relationship_to_you` dropdown
- Only show extended family categories: Parent, Grandparent, Relatives, Sibling, Cousin, Domestic Worker

### 4. Mutual exclusion enforcement

If a user selects Family Package and then switches to Individual, any previously captured Family Package members should be cleared (or migrated to the individual dependants list with a prompt). The reverse also applies.

---

## Payload Builder Logic — Pseudocode

```javascript
function buildCoverageArray(formData) {
  const coverage = [];

  // 1. Main member funeral cover (always present if main member is covered)
  if (formData.coverPlan !== 'dependants_only') {
    coverage.push(buildFuneralCoverage('MAINMEMBER', formData.selfCoverAmount));
  }

  // 2. Family Package (if selected)
  if (formData.spouseChildCoverType === 'family_package') {
    const participantIds = formData.packageMembers.map((_, i) => `IMMPCKLIFE${i + 1}`);
    coverage.push(buildFamilyPackageCoverage(participantIds, formData.packageCoverAmount));
  }

  // 3. Individual dependants (always for extended family; for spouse/child only if individual selected)
  formData.individualDependants.forEach((dep, i) => {
    coverage.push(buildFuneralCoverage(`DEPENDENT${i + 1}`, dep.coverAmount));
  });

  // 4. Optional riders (main member only)
  if (formData.familySupporterEnabled) {
    coverage.push(buildFamilySupporterCoverage(
      'MAINMEMBER',
      formData.familySupporterAmount * formData.familySupporterPeriod,
      formData.familySupporterPeriod
    ));
  }
  if (formData.wopEnabled) {
    coverage.push(buildWopCoverage('MAINMEMBER', formData.wopPeriod));
  }
  if (formData.cashBackEnabled) {
    coverage.push(buildCashBackCoverage('MAINMEMBER', formData.cashBackPercentage, formData.cashBackInterval));
  }

  return coverage;
}

function buildPartyArray(formData) {
  const parties = [];

  // Main member
  parties.push(buildMainMemberParty(formData.mainMember));

  // Family Package members
  if (formData.spouseChildCoverType === 'family_package') {
    formData.packageMembers.forEach((member, i) => {
      parties.push(buildDependantParty(`IMMPCKLIFE${i + 1}`, member));
    });
  }

  // Individual dependants
  formData.individualDependants.forEach((dep, i) => {
    parties.push(buildDependantParty(`DEPENDENT${i + 1}`, dep));
  });

  return parties;
}

function buildRelationArray(formData) {
  const relations = [];

  // Main member
  relations.push(buildMainMemberRelation());

  // Family Package members
  if (formData.spouseChildCoverType === 'family_package') {
    formData.packageMembers.forEach((member, i) => {
      relations.push(buildDependantRelation(`IMMPCKLIFE${i + 1}`, member));
    });
  }

  // Individual dependants
  formData.individualDependants.forEach((dep, i) => {
    relations.push(buildDependantRelation(`DEPENDENT${i + 1}`, dep));
  });

  return relations;
}
```

---

## Validation Rules Summary

| Rule | Individual Cover | Family Package |
|---|---|---|
| Max lives | 29 total dependants (or 14 if MM not covered) | 6 (1 spouse + 5 children) |
| Cover amount per life | Per category min/max from CoverAmountRanges API + client-side % cap | Single shared amount: min N$1,000, max min(MM cover, N$40,000) |
| Categories allowed | All 8 | Spouse and Child only |
| Same person in both | ❌ Not allowed | ❌ Not allowed |
| CoverAmountRanges call | One call per dependent per category | One call with categoryType: "FamilyPackage" |
| Premium basis | Per life age | Spouse age (or MM age if no spouse) |
| Waiting period | 6 months (immediate family) / 12 months (extended family) | 6 months |
| Coverage block type | tc:28 per dependent | tc:25 single block with LifeParticipant[] |
| ID prefix | DEPENDENT{n} | IMMPCKLIFE{n} |

---

## Common Mistakes to Avoid

| Mistake | Consequence |
|---|---|
| Giving a Family Package member their own `tc:28` Coverage block | Double cover — policy terms violation |
| Using `IMMPCKLIFE` IDs in individual `tc:28` blocks | ID mismatch — API failure |
| Using `DEPENDENT` IDs as `LifeParticipant` entries in the `tc:25` block | ID mismatch — API failure |
| Setting `FaceAmt` to the cover amount for package lives | Incorrect — always `0` for package LifeParticipant entries |
| Calling `CoverAmountRanges` with `categoryType: "Spouse"` for a Family Package member | Wrong API path — use `"FamilyPackage"` category for the package |
| Allowing more than 5 children in the Family Package | Exceeds product limit |
| Not enforcing client-side percentage cap on individual dependent cover amounts | Defect workaround bypassed — over-cover risk |
| Putting the same person in both the package and the individual dependants list | Double cover — API may reject or create compliance issue |
