# MyCover Funeral — Generate Quote Request Builder
## NedAccess Implementation Guide for Coding Agent

---

## Overview

The Generate Quote API uses the **OLifE (ACORD)** message format adapted for TCS BaNCS. The request is a deeply nested JSON object with four primary sections that must be internally consistent:

| Section | Purpose |
|---|---|
| `Holding → Policy` | Product configuration, benefits, channel info |
| `Party[]` | All insured lives (main member + dependents) |
| `Relation[]` | Roles and relationship types for each Party |
| `FormInstance[]` | Supplementary questions (e.g. waiting period) |

### Endpoint
```
POST /wealthmanagement/lifeinsurancepolicyadmin/products/v4/policies/{productCode}
Base URL: https://api-q.nedsecure.co.za/nedbank2/qa
productCode path param: 1390 (BYO Funeral)
```

### Required Headers
```
accept-language: en-NA
x-ned-transaction-id: {guid}
x-ned-tenant-code: NANNL
x-ibm-client-id: {value}
x-ibm-client-secret: {value}
Content-Type: application/json
```

---

## ⚠️ Critical Rules Before You Start

1. **ID Consistency** — Every `id` string you assign to a Party **must exactly match** the `id` used on that party's Coverage block(s) and Relation entry. A single mismatch causes API failure.
2. **Assign IDs first** — Before building the payload, generate ID strings for all lives. Suggested convention:
   - Main member: `"MAINMEMBER"`
   - Dependents: `"DEPENDENT1"`, `"DEPENDENT2"`, etc.
   - Family Package lives: `"IMMPCKLIFE1"`, `"IMMPCKLIFE2"`, etc.
3. **Every insured life needs three entries** — one in `Coverage[]`, one in `Party[]`, one in `Relation[]`.
4. **All enum `value` fields are strings** — quote them. The source spec has some unquoted — treat those as typos.
5. **Family Package lives are listed as `LifeParticipant`** — they do not get their own top-level Coverage block; they are nested inside the Family Package coverage block.

---

## Enum Reference Tables

### Coverage Type Codes (`LifeCovTypeCode`)

| Benefit | `tc` | `value` | `BenefitPeriod` options |
|---|---|---|---|
| Funeral (main member or dependent) | `28` | `"OLI_COVTYPE_FUNEXP"` | Not applicable |
| Family Supporter | `501` | `"OLI_COVTYPE_FUNFAMSUP"` | `"3"`, `"6"`, `"9"`, `"12"` (months) |
| Cash Back | `502` | `"OLI_COVTYPE_FAMCB"` | `"3"`, `"5"`, `"7"`, `"10"` (years) |
| Family Package | `25` | `"OLI_COVTYPE_FAMILYINC"` | Not applicable |
| Waiver of Premium | `40` | `"OLI_COVTYPE_WAIVERDEATH"` | `"12"`, `"24"` (months) |

### Payment Mode (`PaymentMode`)

| `tc` | `value` |
|---|---|
| `1` | `"OLI_PAYMODE_MNTHLY"` |

### Arrangement Type (`ArrType`) — Debit Account

| `tc` | `value` | Meaning |
|---|---|---|
| `1` | `"NEDBANK"` | Debit from a Nedbank account |
| `2` | `"NON-NEDBANK"` | Debit from a non-Nedbank account |

### Government ID Type (`GovtIDTC`)

| `tc` | `value` |
|---|---|
| `25` | `"OLI_GOVTID_IDNUM"` |

### ID Reference Type (`IDReferenceType`) — Main Member Only

| `tc` | `value` |
|---|---|
| `35` | `"OLI_IDREFTYPE_CUSTNUM"` |

### Gender (`Gender`)

| `tc` | `value` |
|---|---|
| `1` | `"OLI_GENDER_MALE"` |
| `2` | `"OLI_GENDER_FEMALE"` |

### Preferred Communication (`PrefComm`)

| `tc` | `value` |
|---|---|
| `3` | `"OLI_PREFCOMM_EMAIL"` |

### Email Type (`EMailType`)

| `tc` | `value` |
|---|---|
| `5` | `"OLI_EMAIL_PRIMARY"` |

### Phone Type (`PhoneTypeCode`)

| `tc` | `value` |
|---|---|
| `26` | `"OLI_PHONETYPE_PRIMARY"` |

### Preferred Language (`PrefLanguage`)

| `tc` | `value` |
|---|---|
| `9` | `"OLI_LANG_ENGLISH"` |

### Distribution Channel (`DistributionChannelCode`)

| Value | Use When |
|---|---|
| `"ONLINEB"` | NedAccess Web (use this) |
| `"MONEYAPP"` | Mobile Money App |

### Relation Description — Main Member

| `tc` | `value` |
|---|---|
| `91` | `"OLI_RELDESC_SELF"` |

### Relation Role Code

| `tc` | `value` | Use When |
|---|---|---|
| `8` | `"OLI_REL_OWNER"` | Main member only |
| `40` | Dependent category string | All dependents (see below) |

### Relation Role Value for Dependents (Funeral Products)
> For funeral products, pass the **category name** as `RelationRoleCode.value` — do NOT use `"OLI_REL_DEPENDENT"`.

| Category | `RelationRoleCode.value` |
|---|---|
| Spouse / Common-law partner | `"SPOUSE"` |
| Child | `"CHILD"` |
| Parent / Parent-in-law | `"PARENT"` |
| Grandparent | `"GRANDPARENT"` |
| Sibling | `"SIBLING"` |
| Relative (aunt/uncle/niece/nephew) | `"RELATIVE"` |
| Cousin | `"COUSIN"` |
| Domestic worker | `"DOMESTICWORKER"` |

### Smoker Status (`SmokerStat`)

| `tc` | `value` |
|---|---|
| `1` | `"OLI_TOBACCO_NEVER"` |

### Education Level (`HighestEducationLevel`)

| `tc` | `value` |
|---|---|
| `2` | `"OLI_EDULEVEL_MATRIC"` |

---

## Step-by-Step Request Construction

### Step 1 — Assign IDs to All Lives

Before touching the JSON, generate the ID map for this quote:

```
MAINMEMBER         → the policy holder / main insured life
DEPENDENT1         → first dependent (e.g. spouse)
DEPENDENT2         → second dependent (e.g. child)
IMMPCKLIFE1        → first life in Family Package (if applicable)
IMMPCKLIFE2        → second life in Family Package (if applicable)
```

---

### Step 2 — Build the `Holding` Block

```json
"Holding": [
  {
    "Arrangement": [
      {
        "ArrType": {
          "tc": 1,
          "value": "NEDBANK"
        }
      }
    ],
    "Policy": [ /* see Step 3 */ ]
  }
]
```

**`ArrType.tc`**: Set to `1` if client debits a Nedbank account, `2` if non-Nedbank.

---

### Step 3 — Build the `Policy` Block

```json
{
  "CarrierAdminSystem": "TCS_BaNCS",
  "ProductCode": "1390",
  "PolNumber": "",
  "ProductVersionCode": "1",
  "PaymentMode": {
    "tc": 1,
    "value": "OLI_PAYMODE_MNTHLY"
  },
  "Life": {
    "Coverage": [ /* see Step 4 */ ]
  },
  "RequirementInfo": [
    {
      "FulfilledDate": "YYYY-MM-DD"
    }
  ],
  "ApplicationInfo": {
    "PrefLanguage": {
      "tc": 9,
      "value": "OLI_LANG_ENGLISH"
    },
    "DistributionChannelCode": "ONLINEB",
    "UserCode": "{adviserEclipseCode}"
  }
}
```

**Notes:**
- `PolNumber` — leave as empty string for quote; populated on issue.
- `FulfilledDate` — use today's date in `YYYY-MM-DD` format.
- `UserCode` — the adviser's Eclipse code.

---

### Step 4 — Build the `Coverage[]` Array

Build one Coverage block per benefit. The order is:

1. **Funeral — Main Member** (always required)
2. **Family Supporter** (if selected)
3. **Cash Back** (if selected)
4. **Family Package** (if selected)
5. **Waiver of Premium** (if selected)
6. **Funeral — Dependent 1** (repeat for each dependent with individual funeral cover)
7. **Funeral — Dependent N** ...

#### 4a. Funeral Cover — Main Member

```json
{
  "LifeCovTypeCode": {
    "tc": 28,
    "value": "OLI_COVTYPE_FUNEXP"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": {
    "value": ""
  },
  "CurrentAmt": 50000,
  "LifeParticipant": [
    {
      "FaceAmt": 0,
      "id": "MAINMEMBER"
    }
  ],
  "id": "MAINMEMBER"
}
```

- `CurrentAmt` — the main member's chosen funeral cover amount (N$5,000–N$100,000).
- `BenefitIndex` — cover escalation percentage index if applicable; default `0`.
- `LifeParticipant[0].id` and `id` — both must be `"MAINMEMBER"`.

#### 4b. Family Supporter Rider (optional)

```json
{
  "LifeCovTypeCode": {
    "tc": 501,
    "value": "OLI_COVTYPE_FUNFAMSUP"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": {
    "value": "12"
  },
  "CurrentAmt": 12000,
  "LifeParticipant": [
    {
      "FaceAmt": 0,
      "id": "MAINMEMBER"
    }
  ],
  "id": "MAINMEMBER"
}
```

- `BenefitPeriod.value` — payout term in months: `"3"`, `"6"`, `"9"`, or `"12"`.
- `CurrentAmt` — derived: monthly payout amount × payout term months (e.g. N$1,000 × 12 = N$12,000).
- Only applicable to main member.

#### 4c. Cash Back Rider (optional)

```json
{
  "LifeCovTypeCode": {
    "tc": 502,
    "value": "OLI_COVTYPE_FAMCB"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": {
    "value": "3"
  },
  "CurrentAmt": 0,
  "LifeParticipant": [
    {
      "FaceAmt": 0,
      "id": "MAINMEMBER"
    }
  ],
  "id": "MAINMEMBER"
}
```

- `BenefitPeriod.value` — cash back interval in years: `"3"`, `"5"`, `"7"`, or `"10"`.
- `CurrentAmt` — the cash back percentage selection (e.g. `10`, `25`, `50`, `100`). Confirm with API whether this field carries the percentage or the calculated amount.
- Only applicable to main member.

#### 4d. Family Package (optional)

```json
{
  "LifeCovTypeCode": {
    "tc": 25,
    "value": "OLI_COVTYPE_FAMILYINC"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": {
    "value": ""
  },
  "CurrentAmt": 20000,
  "LifeParticipant": [
    {
      "FaceAmt": 0,
      "id": "IMMPCKLIFE1"
    },
    {
      "FaceAmt": 0,
      "id": "IMMPCKLIFE2"
    }
  ],
  "id": "MAINMEMBER"
}
```

- `CurrentAmt` — the Family Package cover amount (max: lower of 100% of main member cover and N$40,000).
- `LifeParticipant[]` — add one entry per life included in the package using sequential IDs (`IMMPCKLIFE1`, `IMMPCKLIFE2`, etc.).
- `FaceAmt` — not required for package lives; set to `0`.
- The `id` on the Coverage block itself is `"MAINMEMBER"` (the package is owned by the main member).

#### 4e. Waiver of Premium Rider (optional)

```json
{
  "LifeCovTypeCode": {
    "tc": 40,
    "value": "OLI_COVTYPE_WAIVERDEATH"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": {
    "value": "24"
  },
  "CurrentAmt": 0,
  "LifeParticipant": [
    {
      "FaceAmt": 0,
      "id": "MAINMEMBER"
    }
  ],
  "id": "MAINMEMBER"
}
```

- `BenefitPeriod.value` — payout term in months: `"12"` or `"24"`.
- `CurrentAmt` — derived by the system: total dependent premium × term. Pass `0` or omit; TCS BaNCS calculates this.
- Only applicable to main member. Requires dependents to be covered on the policy.

#### 4f. Funeral Cover — Each Individual Dependent

For each dependent covered individually (not via Family Package), add a separate Coverage block:

```json
{
  "LifeCovTypeCode": {
    "tc": 28,
    "value": "OLI_COVTYPE_FUNEXP"
  },
  "BenefitIndex": 0,
  "BenefitPeriod": {
    "value": ""
  },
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

- Repeat this block for `DEPENDENT2`, `DEPENDENT3`, etc.
- `CurrentAmt` — this dependent's cover amount (must satisfy the category min/max from `CoverAmountRanges` API).
- `id` on both the Coverage block and `LifeParticipant[0]` must match the dependent's Party `id`.

---

### Step 5 — Build the `Party[]` Array

#### 5a. Main Member Party

```json
{
  "id": "MAINMEMBER",
  "GovtID": "{idNumber}",
  "GovtIDTC": {
    "tc": 25,
    "value": "OLI_GOVTID_IDNUM"
  },
  "IDReferenceNo": ["{cisOrEpnNumber}"],
  "IDReferenceType": [
    {
      "tc": 35,
      "value": "OLI_IDREFTYPE_CUSTNUM"
    }
  ],
  "PrefComm": {
    "tc": 3,
    "value": "OLI_PREFCOMM_EMAIL"
  },
  "EMailAddress": [
    {
      "EMailType": {
        "tc": 5,
        "value": "OLI_EMAIL_PRIMARY"
      },
      "AddrLine": "{emailAddress}"
    }
  ],
  "Phone": [
    {
      "PhoneTypeCode": {
        "tc": 26,
        "value": "OLI_PHONETYPE_PRIMARY"
      },
      "PhoneValue": "{mobileNumber}"
    }
  ],
  "Person": {
    "FirstName": "{firstName}",
    "LastName": "{lastName}",
    "Initials": "{initials}",
    "Title": "{title}",
    "Gender": {
      "tc": 1,
      "value": "OLI_GENDER_MALE"
    },
    "BirthDate": "YYYY-MM-DD",
    "Age": 0,
    "SmokerStat": {
      "tc": 1,
      "value": "OLI_TOBACCO_NEVER"
    },
    "HighestEducationLevel": {
      "tc": 2,
      "value": "OLI_EDULEVEL_MATRIC"
    },
    "Occupation": "{occupation}",
    "MarStat": {
      "tc": 0,
      "value": "{maritalStatus}"
    },
    "NetIncomeAmt": 0
  }
}
```

**Notes:**
- `IDReferenceNo` — the client's CIS/EPN (Nedbank internal customer number). Obtained from Client Details (ICON) API.
- `NetIncomeAmt` — always hardcode to `0`.
- `Age` — derive from `BirthDate`; pass as integer (age last birthday).
- `PhoneValue` — include country code (e.g. `"+264..."` for Namibia).

#### 5b. Dependent Party

```json
{
  "id": "DEPENDENT1",
  "GovtID": "{dependentIdNumber}",
  "GovtIDTC": {
    "tc": 25,
    "value": "OLI_GOVTID_IDNUM"
  },
  "IDReferenceNo": [],
  "IDReferenceType": [],
  "Person": {
    "FirstName": "{firstName}",
    "LastName": "{lastName}",
    "Initials": "{initials}",
    "Title": "{title}",
    "Gender": {
      "tc": 1,
      "value": "OLI_GENDER_MALE"
    },
    "BirthDate": "YYYY-MM-DD",
    "Age": 0,
    "SmokerStat": {
      "tc": 1,
      "value": "OLI_TOBACCO_NEVER"
    },
    "HighestEducationLevel": {
      "tc": 2,
      "value": "OLI_EDULEVEL_MATRIC"
    },
    "NetIncomeAmt": 0
  }
}
```

**Differences from main member:**
- `IDReferenceNo` and `IDReferenceType` — both empty arrays `[]`.
- No `PrefComm`, `EMailAddress`, or `Phone` fields.
- No `Occupation` or `MarStat` fields.

Repeat for each additional dependent with the next ID (`DEPENDENT2`, etc.).

---

### Step 6 — Build the `Relation[]` Array

One entry per Party. Order must correspond to the Party array.

#### 6a. Main Member Relation

```json
{
  "id": "MAINMEMBER",
  "RelationDescription": {
    "tc": 91,
    "value": "OLI_RELDESC_SELF"
  },
  "RelationRoleCode": {
    "tc": 8,
    "value": "OLI_REL_OWNER"
  }
}
```

#### 6b. Dependent Relation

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

**`RelationDescription`** — use the specific relationship `tc` and description string from the `DependentList` API response (`relationTypes[].code` and `description`).

**`RelationRoleCode.value`** — for funeral products, pass the **category name** (e.g. `"SPOUSE"`, `"CHILD"`, `"PARENT"`). Do not use `"OLI_REL_DEPENDENT"`.

**`RelationRoleCode.tc`** — always `40` for dependents.

---

### Step 7 — Build `FormInstance[]`

```json
"FormInstance": [
  {
    "FormResponse": [
      {
        "QuestionNumber": "15",
        "QuestionText": "WaitingPeriod",
        "ResponseCode": 0,
        "ResponseData": "2",
        "ResponseText": "Yes"
      }
    ]
  }
]
```

This block carries the waiting period acknowledgement. Hardcode as shown unless additional questions are required.

---

## Complete Payload Template

```json
{
  "oLifE": [
    {
      "Holding": [
        {
          "Arrangement": [
            {
              "ArrType": {
                "tc": 1,
                "value": "NEDBANK"
              }
            }
          ],
          "Policy": [
            {
              "CarrierAdminSystem": "TCS_BaNCS",
              "ProductCode": "1390",
              "PolNumber": "",
              "ProductVersionCode": "1",
              "PaymentMode": {
                "tc": 1,
                "value": "OLI_PAYMODE_MNTHLY"
              },
              "Life": {
                "Coverage": [
                  {
                    "LifeCovTypeCode": { "tc": 28, "value": "OLI_COVTYPE_FUNEXP" },
                    "BenefitIndex": 0,
                    "BenefitPeriod": { "value": "" },
                    "CurrentAmt": 50000,
                    "LifeParticipant": [{ "FaceAmt": 0, "id": "MAINMEMBER" }],
                    "id": "MAINMEMBER"
                  },
                  {
                    "LifeCovTypeCode": { "tc": 501, "value": "OLI_COVTYPE_FUNFAMSUP" },
                    "BenefitIndex": 0,
                    "BenefitPeriod": { "value": "12" },
                    "CurrentAmt": 12000,
                    "LifeParticipant": [{ "FaceAmt": 0, "id": "MAINMEMBER" }],
                    "id": "MAINMEMBER"
                  },
                  {
                    "LifeCovTypeCode": { "tc": 502, "value": "OLI_COVTYPE_FAMCB" },
                    "BenefitIndex": 0,
                    "BenefitPeriod": { "value": "3" },
                    "CurrentAmt": 10,
                    "LifeParticipant": [{ "FaceAmt": 0, "id": "MAINMEMBER" }],
                    "id": "MAINMEMBER"
                  },
                  {
                    "LifeCovTypeCode": { "tc": 25, "value": "OLI_COVTYPE_FAMILYINC" },
                    "BenefitIndex": 0,
                    "BenefitPeriod": { "value": "" },
                    "CurrentAmt": 20000,
                    "LifeParticipant": [
                      { "FaceAmt": 0, "id": "IMMPCKLIFE1" },
                      { "FaceAmt": 0, "id": "IMMPCKLIFE2" }
                    ],
                    "id": "MAINMEMBER"
                  },
                  {
                    "LifeCovTypeCode": { "tc": 40, "value": "OLI_COVTYPE_WAIVERDEATH" },
                    "BenefitIndex": 0,
                    "BenefitPeriod": { "value": "24" },
                    "CurrentAmt": 0,
                    "LifeParticipant": [{ "FaceAmt": 0, "id": "MAINMEMBER" }],
                    "id": "MAINMEMBER"
                  },
                  {
                    "LifeCovTypeCode": { "tc": 28, "value": "OLI_COVTYPE_FUNEXP" },
                    "BenefitIndex": 0,
                    "BenefitPeriod": { "value": "" },
                    "CurrentAmt": 10000,
                    "LifeParticipant": [{ "FaceAmt": 0, "id": "DEPENDENT1" }],
                    "id": "DEPENDENT1"
                  }
                ]
              },
              "RequirementInfo": [
                { "FulfilledDate": "YYYY-MM-DD" }
              ],
              "ApplicationInfo": {
                "PrefLanguage": { "tc": 9, "value": "OLI_LANG_ENGLISH" },
                "DistributionChannelCode": "ONLINEB",
                "UserCode": "{adviserEclipseCode}"
              }
            }
          ]
        }
      ],
      "Party": [
        {
          "id": "MAINMEMBER",
          "GovtID": "{idNumber}",
          "GovtIDTC": { "tc": 25, "value": "OLI_GOVTID_IDNUM" },
          "IDReferenceNo": ["{cisNumber}"],
          "IDReferenceType": [{ "tc": 35, "value": "OLI_IDREFTYPE_CUSTNUM" }],
          "PrefComm": { "tc": 3, "value": "OLI_PREFCOMM_EMAIL" },
          "EMailAddress": [
            {
              "EMailType": { "tc": 5, "value": "OLI_EMAIL_PRIMARY" },
              "AddrLine": "{email}"
            }
          ],
          "Phone": [
            {
              "PhoneTypeCode": { "tc": 26, "value": "OLI_PHONETYPE_PRIMARY" },
              "PhoneValue": "{mobile}"
            }
          ],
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
            "Occupation": "{occupation}",
            "MarStat": { "tc": 0, "value": "{maritalStatus}" },
            "NetIncomeAmt": 0
          }
        },
        {
          "id": "DEPENDENT1",
          "GovtID": "{dependentIdNumber}",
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
      ],
      "Relation": [
        {
          "id": "MAINMEMBER",
          "RelationDescription": { "tc": 91, "value": "OLI_RELDESC_SELF" },
          "RelationRoleCode": { "tc": 8, "value": "OLI_REL_OWNER" }
        },
        {
          "id": "DEPENDENT1",
          "RelationDescription": { "tc": 1000000006, "value": "COMMON-LAW PARTNER" },
          "RelationRoleCode": { "tc": 40, "value": "SPOUSE" }
        }
      ],
      "FormInstance": [
        {
          "FormResponse": [
            {
              "QuestionNumber": "15",
              "QuestionText": "WaitingPeriod",
              "ResponseCode": 0,
              "ResponseData": "2",
              "ResponseText": "Yes"
            }
          ]
        }
      ]
    }
  ]
}
```

---

## Data Flow — API Call Sequence Before Generate Quote

The Generate Quote request depends on data retrieved from earlier API calls. Build in this order:

```
1. ClientDetails (ICON)
   └─ Returns: CIS/EPN number → use in Party.IDReferenceNo

2. PolicySectionCount (for fixed plans only)
   └─ Returns: existingCount vs maximumCount → gate product selection

3. CoverAmountDetails
   └─ Returns: allowedCoverAmount for main member → cap CurrentAmt

4. DependentList
   └─ Returns: relationTypes[].code + description → use in Relation.RelationDescription
              ageRangeMin / ageRangeMax → validate dependent DOB
              maxCountsAllowed → enforce in UI

5. CoverAmountRanges (per dependent category)
   └─ Returns: minCoverAmount, maxCoverAmount → validate dependent CurrentAmt

6. → BUILD AND SEND Generate Quote request
```

---

## Common Mistakes to Avoid

| Mistake | Result |
|---|---|
| `id` mismatch between Coverage, Party, and Relation | API failure |
| Using `"OLI_REL_DEPENDENT"` as `RelationRoleCode.value` for funeral products | Incorrect role mapping |
| Unquoted string enum values (e.g. `OLI_COVTYPE_FAMCB` without quotes) | JSON parse error |
| Passing `mainMemberCoverAmount: 0` for Family Package in CoverAmountRanges | API returns error |
| Omitting `IDReferenceNo`/`IDReferenceType` arrays for dependents (leaving them out entirely vs empty `[]`) | Possible serialisation error |
| Sending contact fields (`Phone`, `EMailAddress`) for dependents | May cause validation failure |
| Hardcoding `DistributionChannelCode: "MONEYAPP"` for NedAccess Web | Wrong channel attribution |
| Not deriving `Age` from `BirthDate` (passing stale/hardcoded value) | Age validation failure |
