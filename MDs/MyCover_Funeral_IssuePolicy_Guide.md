# MyCover Funeral — Issue Policy Endpoint
## NedAccess Implementation Guide for Coding Agent

---

## Overview

The Issue Policy endpoint converts a successful Generate Quote into a live policy on TCS BaNCS. It does not repeat the coverage structure — all benefit and premium details are carried forward via the `TrackingID` returned from Generate Quote.

### Endpoint
```
POST /wealthmanagement/lifeinsurancepolicyadmin/products/v4/policies/funeral
Base URL: https://api-q.nedsecure.co.za/nedbank2/qa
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

## ⚠️ Critical Structural Differences vs Generate Quote

The Issue Policy endpoint has several non-obvious structural differences from Generate Quote that **will cause failures if not followed exactly**:

| | Generate Quote | Issue Policy |
|---|---|---|
| Root array key | `oLifE` (lowercase o, lowercase i) | `OLifE` (capital O, capital L) |
| Root wrapper | None | None |
| `BankAcctType` | N/A | Plain string — NOT a `{tc, value}` object |
| `Arrangement` content | `ArrType {tc, value}` | `DayOfMonth` integer only — no `ArrType` |
| `EffDate` | Not present | Required — policy start date |
| `ProductCode` | Required | Not present |
| `ProductVersionCode` | Required | Not present |
| `PaymentMode` | Required | Not present |
| `Life.Coverage[]` | Required | Not present — carried via TrackingID |
| `PrefLanguage` | Required | Not present |
| `ApplicationInfo.TrackingID` | Not present | Required — from GQ response |
| `MAINMEMBER.Person` | Full object | Empty object `{}` |
| Parties included | MAINMEMBER + dependants | MAINMEMBER + BENEFICIARY + ACCOUNTHOLDER |
| Dependants in Party[] | Required | Not present |
| `FormInstance` questions | Question 15 only | Question 15 + Question 1 |

---

## Payload Structure

### Top-level shape

```json
{
  "OLifE": [
    {
      "Holding": [ ... ],
      "Party": [ ... ],
      "Relation": [ ... ],
      "FormInstance": [ ... ]
    }
  ]
}
```

> Root key is `OLifE` — capital O, capital L, lowercase i, capital E. This is different from Generate Quote's `oLifE`. The API will return `"The OLifE field is required"` if wrong casing is used.

---

## Section 1 — Holding

The `Holding` block contains three sub-sections: `Banking`, `Arrangement`, and `Policy`.

### 1a. Banking

```json
"Banking": {
  "BankBranchName": "{branchCode}",
  "BankName": "{bankName}",
  "AccountNumber": "{accountNumber}",
  "BankAcctType": "OLI_BANKACCT_SAVINGS",
  "id": "BANKINGDETAILS"
}
```

| Field | Type | Notes |
|---|---|---|
| `BankBranchName` | String | Branch code from GetBanks API |
| `BankName` | String | Bank name from GetBanks API |
| `AccountNumber` | String | Client's account number |
| `BankAcctType` | **Plain string** | Enum value only — do NOT pass as `{tc, value}` object. API will reject it. |
| `id` | String | Always hardcode `"BANKINGDETAILS"` |

### BankAcctType enum values

| Value | Description |
|---|---|
| `"OLI_BANKACCT_SAVINGS"` | Savings account |
| `"OLI_BANKACCT_CHEQUE"` | Cheque / current account |

> `OLI_BANKACCT_CHECKING` is **not** a valid value — the TCS BankAcctTypeEnum uses `OLI_BANKACCT_CHEQUE` (Namibian/SA banking terminology). Sending `OLI_BANKACCT_CHECKING` causes a JSON deserialization failure (`IBRVAL`) which also surfaces as a cascading `issuePolicyCommand is required` error.

### 1b. Arrangement

```json
"Arrangement": [
  {
    "DayOfMonth": 1
  }
]
```

| Field | Type | Notes |
|---|---|---|
| `DayOfMonth` | Integer | The day of the month the debit order runs. Use the value selected by the client in the payment section (1–31). Do NOT include `ArrType` — it is not part of Issue Policy. |

### 1c. Policy

```json
"Policy": [
  {
    "CarrierAdminSystem": "TCS_BaNCS",
    "EffDate": "YYYY-MM-DD",
    "RequirementInfo": [
      {
        "FulfilledDate": "YYYY-MM-DD"
      }
    ],
    "ApplicationInfo": {
      "TrackingID": "{trackingIdFromGenerateQuote}",
      "DistributionChannelCode": "NEDNAM"
    }
  }
]
```

| Field | Value | Notes |
|---|---|---|
| `CarrierAdminSystem` | `"TCS_BaNCS"` | Hardcoded — match casing exactly including lowercase 'a' |
| `EffDate` | First of next month | Policy start date. Calculate dynamically: if today is any day in May 2026, `EffDate = "2026-06-01"` |
| `RequirementInfo.FulfilledDate` | Today's date | Application date in `YYYY-MM-DD` format |
| `TrackingID` | From Generate Quote response | The `trackingID` value from `oLife[0].holding[0].policy[0].applicationInfo.trackingID` — this is what links Issue Policy to the quote |
| `DistributionChannelCode` | `"NEDNAM"` | NedAccess Namibia channel code |

> `TrackingID` is the most critical field in the entire Issue Policy request. If it is missing, stale, or incorrect, TCS BaNCS cannot locate the quote and the policy cannot be issued.

---

## Section 2 — Party[]

Issue Policy requires exactly **three** Party entries: `MAINMEMBER`, `BENEFICIARY`, and `ACCOUNTHOLDER`. Dependants from the Generate Quote are **not included** — their details are carried forward via the TrackingID.

### 2a. MAINMEMBER

```json
{
  "id": "MAINMEMBER",
  "GovtID": "{idNumber}",
  "GovtIDTC": { "tc": 25, "value": "OLI_GOVTID_IDNUM" },
  "IDReferenceNo": ["{cisNumber}"],
  "IDReferenceType": [
    { "tc": 35, "value": "OLI_IDREFTYPE_CUSTNUM" }
  ],
  "EMailAddress": [
    {
      "EMailType": { "tc": 5, "value": "OLI_EMAIL_PRIMARY" },
      "AddrLine": "{emailAddress}"
    }
  ],
  "Person": {}
}
```

| Field | Notes |
|---|---|
| `GovtID` | Client's Namibian ID number — must match what was sent in Generate Quote |
| `IDReferenceNo` | CIS/EPN number — must match Generate Quote |
| `EMailAddress` | Required — API enforces this even on Issue Policy |
| `Person` | **Empty object `{}`** — TCS BaNCS pulls personal details from the quote via TrackingID. Do not repeat the full Person object here. |

### 2b. BENEFICIARY

```json
{
  "id": "BENEFICIARY",
  "GovtID": "{beneficiaryIdNumber}",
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
    "NetIncomeAmt": 0
  }
}
```

| Field | Notes |
|---|---|
| `GovtID` | Beneficiary's Namibian ID number — different person from main member unless self-nominated |
| `IDReferenceNo` | Empty array `[]` |
| `IDReferenceType` | Empty array `[]` |
| `Person` | Full personal details required |
| `NetIncomeAmt` | Always `0` |

> The beneficiary must be 18 years or older. Validate `BirthDate` before building the payload.

### 2c. ACCOUNTHOLDER

The account holder is the person whose bank account will be debited. In most cases this is the same person as the main member.

```json
{
  "id": "ACCOUNTHOLDER",
  "GovtID": "{accountHolderIdNumber}",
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
    "NetIncomeAmt": 0
  }
}
```

| Field | Notes |
|---|---|
| `GovtID` | If same as main member, use the same ID number |
| `IDReferenceNo` | Empty array `[]` — even if same as main member |
| `IDReferenceType` | Empty array `[]` |
| `Person` | Full personal details — repeat from main member data if same person |
| `NetIncomeAmt` | Always `0` |

---

## Section 3 — Relation[]

Three Relation entries — one per Party.

### 3a. MAINMEMBER

```json
{
  "id": "MAINMEMBER",
  "RelationDescription": { "tc": 91, "value": "OLI_RELDESC_SELF" },
  "RelationRoleCode": { "tc": 8, "value": "OLI_REL_OWNER" }
}
```

Always hardcoded — identical to Generate Quote.

### 3b. BENEFICIARY

```json
{
  "id": "BENEFICIARY",
  "RelationDescription": { "tc": 4, "value": "" },
  "RelationRoleCode": { "tc": 34, "value": "OLI_REL_BENEFICIARY" }
}
```

| Field | Value | Notes |
|---|---|---|
| `RelationDescription.tc` | `4` | Hardcoded |
| `RelationDescription.value` | `""` | Empty string — hardcoded |
| `RelationRoleCode.tc` | `34` | Hardcoded |
| `RelationRoleCode.value` | `"OLI_REL_BENEFICIARY"` | Hardcoded |

### 3c. ACCOUNTHOLDER

```json
{
  "id": "ACCOUNTHOLDER",
  "RelationDescription": { "tc": 91, "value": "OLI_RELDESC_SELF" },
  "RelationRoleCode": { "tc": 31, "value": "OLI_REL_PAYER" }
}
```

| Field | Value | Notes |
|---|---|---|
| `RelationDescription.tc` | `91` | Same as main member — hardcoded |
| `RelationRoleCode.tc` | `31` | Hardcoded |
| `RelationRoleCode.value` | `"OLI_REL_PAYER"` | Hardcoded |

---

## Section 4 — FormInstance[]

Issue Policy requires **two** FormResponse entries — one more than Generate Quote.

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
      },
      {
        "QuestionNumber": "1",
        "QuestionText": "FnaIdentityDisclosure",
        "ResponseCode": 0,
        "ResponseData": "2",
        "ResponseText": "Yes"
      }
    ]
  }
]
```

| Question | Number | Notes |
|---|---|---|
| WaitingPeriod | `"15"` | Same as Generate Quote. `ResponseData` should reflect whether client has a previous policy — confirm correct values with Nedbank |
| FnaIdentityDisclosure | `"1"` | New on Issue Policy only. Hardcode as shown. Represents the client's consent/disclosure acknowledgement |

---

## Complete Payload Template

```json
{
  "OLifE": [
    {
      "Holding": [
        {
          "Banking": {
            "BankBranchName": "{branchCode}",
            "BankName": "{bankName}",
            "AccountNumber": "{accountNumber}",
            "BankAcctType": "OLI_BANKACCT_SAVINGS",
            "id": "BANKINGDETAILS"
          },
          "Arrangement": [
            {
              "DayOfMonth": 1
            }
          ],
          "Policy": [
            {
              "CarrierAdminSystem": "TCS_BaNCS",
              "EffDate": "YYYY-MM-DD",
              "RequirementInfo": [
                {
                  "FulfilledDate": "YYYY-MM-DD"
                }
              ],
              "ApplicationInfo": {
                "TrackingID": "{trackingIdFromGenerateQuote}",
                "DistributionChannelCode": "NEDNAM"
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
          "IDReferenceType": [
            { "tc": 35, "value": "OLI_IDREFTYPE_CUSTNUM" }
          ],
          "EMailAddress": [
            {
              "EMailType": { "tc": 5, "value": "OLI_EMAIL_PRIMARY" },
              "AddrLine": "{emailAddress}"
            }
          ],
          "Person": {}
        },
        {
          "id": "BENEFICIARY",
          "GovtID": "{beneficiaryIdNumber}",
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
            "NetIncomeAmt": 0
          }
        },
        {
          "id": "ACCOUNTHOLDER",
          "GovtID": "{accountHolderIdNumber}",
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
          "id": "BENEFICIARY",
          "RelationDescription": { "tc": 4, "value": "" },
          "RelationRoleCode": { "tc": 34, "value": "OLI_REL_BENEFICIARY" }
        },
        {
          "id": "ACCOUNTHOLDER",
          "RelationDescription": { "tc": 91, "value": "OLI_RELDESC_SELF" },
          "RelationRoleCode": { "tc": 31, "value": "OLI_REL_PAYER" }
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
            },
            {
              "QuestionNumber": "1",
              "QuestionText": "FnaIdentityDisclosure",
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

## Two-Step Flow — Generate Quote → Issue Policy

```
Step 1: Generate Quote
  POST /wealthmanagement/lifeinsurancepolicyadmin/products/v4/policies/1390
  
  On R00 response:
  └─ Extract: oLife[0].holding[0].policy[0].applicationInfo.trackingID
  └─ Store as: trackingID

Step 2: Issue Policy
  POST /wealthmanagement/lifeinsurancepolicyadmin/products/v4/policies/funeral
  
  Use trackingID from Step 1 in:
  └─ OLifE[0].Holding[0].Policy[0].ApplicationInfo.TrackingID
```

> Never call Issue Policy without a valid `R00` from Generate Quote. Never reuse a TrackingID — each Generate Quote call produces a new one and they may expire. If the client changes any cover selection, call Generate Quote again to get a fresh TrackingID before issuing.

---

## EffDate Calculation

`EffDate` must be the **first day of the next calendar month** relative to the application date:

```javascript
function getEffDate() {
  const today = new Date();
  const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);
  return nextMonth.toISOString().split('T')[0]; // "YYYY-MM-DD"
}
```

---

## Response Handling

### Success
```json
{
  "resultSet": {
    "resultCode": "R00",
    "resultDescription": "SUCCESS"
  }
}
```

> The current QA response does not return a policy number in the response body. Confirm with Nedbank whether the policy number is returned in a subsequent field or requires a separate retrieval call after issue.

### Failure
```json
{
  "resultSet": {
    "resultCode": "R01",
    "resultDescription": "..."
  }
}
```

Any `resultCode` other than `R00` is a failure. Display `resultDescription` to the agent and block the submission.

### Validation errors
```json
{
  "metadata": {
    "validationErrors": [...],
    "result": [{ "status": "Failure", "code": "IBRVAL" }]
  }
}
```

`IBRVAL` errors are field-level validation failures caught before the request reaches TCS BaNCS. Loop through `validationErrors[]` and surface the `field` and `message` values to identify exactly what failed.

---

## Common Mistakes to Avoid

| Mistake | Consequence |
|---|---|
| Using `oLifE` instead of `OLifE` at root | `"The OLifE field is required"` validation error |
| Passing `BankAcctType` as `{tc, value}` object | JSON deserialisation failure — `IBRVAL` |
| Using `OLI_BANKACCT_CHECKING` for current/cheque accounts | `IBRVAL` + cascading `issuePolicyCommand is required` — use `OLI_BANKACCT_CHEQUE` instead |
| Including `ArrType` in `Arrangement` | Not required — may cause unexpected behaviour |
| Including `Life.Coverage[]` | Not required — coverage carried via TrackingID |
| Leaving `MAINMEMBER.Person` as full object | Not required — empty `{}` is correct |
| Including dependant Party entries | Not required — not part of Issue Policy |
| Reusing a stale TrackingID | TCS BaNCS cannot find the quote — `R01` |
| Calling Issue Policy without a prior `R00` from Generate Quote | No valid TrackingID available |
| Setting `EffDate` to today's date | Must be first of next month |
| Omitting `EMailAddress` on MAINMEMBER | `"The EMailAddress field is required"` — confirmed enforced |
