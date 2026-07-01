# Personal Loan Application — Agent Guide

> **Product key:** `personal_loan`  
> **Audience:** Agent, User, Admin  
> **Currency:** Namibian Dollar (N$)

---

## Workflow States

The application moves through the following states. Agents can act on states marked **Agent editable**.

```
[APPLICATION] ──submit──► [SUBMITTED] ──start_review──► [UNDER_REVIEW] ──submit_for_credit_review──► [PENDING_CREDIT_APPROVAL]
      ▲                        │                               │                                               │
      │                flag_for_correction            flag_for_correction                          ┌──────────┼──────────┐
      │                        ▼                               ▼                                   ▼          ▼          ▼
      │              [PENDING_CORRECTION] ◄──────────────────────                            [APPROVED] [CREDIT_DECLINED] [REFERRED]
      └──return_to_draft──────────┘                                                               │                         │
                                                                                         has_offer▼              reconsider_decision▼
                                                                                            [OFFERED]         [PENDING_CREDIT_APPROVAL]
                                                                                          accept/reject
                                                                                         ┌────┴────┐
                                                                                         ▼         ▼
                                                                                     [ACCEPTED] [OFFER_REJECTED]
                                                                                         │
                                                                                  start_fulfillment
                                                                                         ▼
                                                                                   [FULFILLMENT]
                                                                                         │
                                                                                  complete_loan
                                                                                         ▼
                                                                                   [COMPLETED]
```

### State Reference Table

| State | Label | Agent Editable | Transitions Available to Agent |
|---|---|---|---|
| `APPLICATION` | Application | Yes | Submit, Cancel |
| `SUBMITTED` | Submitted | No | — |
| `PENDING_CORRECTION` | Pending Corrections | Yes | Return to Draft, Cancel |
| `UNDER_REVIEW` | Under Review (RPA/CDE Processing) | No | — |
| `PENDING_CREDIT_APPROVAL` | Pending Credit Approval | No | — |
| `APPROVED` | Approved | No | — |
| `OFFERED` | Offer Made | **Yes** | Accept Offer, Reject Offer |
| `ACCEPTED` | Accepted | No | — |
| `FULFILLMENT` | Fulfillment (RPA Processing) | No | — |
| `COMPLETED` | Completed | No (terminal) | — |
| `OFFER_REJECTED` | Offer Rejected | No (terminal) | — |
| `CREDIT_DECLINED` | Credit Declined | No (terminal) | — |
| `CANCELLED` | Cancelled | No (terminal) | — |
| `REFERRED` | Referred | No | — |

---

## Application Sections & Fields

### 1. Agent Information

> Section key: `agent_info`

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Agent Number | `agent_number` | Alphanumeric | No | Read-only. Auto-filled from agent profile (`cc_number`). Not shown to client. |

---

### 2. Loan Details

> Section key: `loan_details`

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Nedbank Reference Number | `nedbank_reference_number` | Alphanumeric | No | Agent-only field. Optional prior enquiry reference. |
| Loan Amount | `loan_amount` | Currency (N$) | Yes | Minimum N$0. Numbers only — no commas or symbols. |
| Term | `loan_term_in_months` | Dropdown | Yes | Options from `loan_term` category. |
| Purpose | `loan_purpose` | Dropdown | Yes | Options from `loan_purpose` category. |
| Insurance Cover Type | `cover_type` | Dropdown | Yes | Options from `loan_cover_type` category. Retrenchment cover provides additional protection. |
| Is this loan for an asset purchase? | `is_asset_purchase` | Boolean (toggle) | Yes | Default: No. If Yes, the **Asset Details** section appears. |

---

### 3. Asset Details *(conditional)*

> Section key: `asset_details`  
> **Visible only when** `loan_details.is_asset_purchase = true`

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Asset Year | `asset_year` | Numeric | Yes* | Year the asset was manufactured/released. Range: 2000–2030. |
| Asset Make / Brand | `asset_make` | Text | Yes* | e.g., iPhone, Samsung, HP, Dell |
| Asset Model | `asset_model` | Text | Yes* | e.g., iPhone 16 Pro Max, 1TB |

\* Required only when `is_asset_purchase = true`.

---

### 4. Employment

> Section key: `employment`

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Employment Type | `employment_type` | Dropdown | Yes | Options from `employment_type` category. |
| Present Employer | `present_employer` | Text | Yes | Full registered name. Pre-filled from KYC if available. |
| Employed Since (Year) | `employed_since_year` | Numeric | Yes | Year only (e.g., 2018). |
| Employed Since (Month) | `employed_since_month` | Numeric | Yes | Month number 1–12. |
| Occupation | `occupation` | Text | Yes | Current job title. Pre-filled from KYC if available. |
| Industry | `employment_industry` | Dropdown | Yes | Options from `employment_industry` category. |
| Work Physical Address | `work_physical_address` | Text | Yes | Full street address of employer. |
| Work Contact Number Country Code | `work_contact_number_code` | Dropdown | Yes | Options from `country_dial_code` category. |
| Work Contact Number (HR or Line Manager) | `work_contact_number` | Text | Yes | e.g., 812345678 (no country code). |
| Work Contact Email (HR or Line Manager) | `work_contact_email` | Text | Yes | HR or manager email for verification. |

---

### 5. Income

> Section key: `income`

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Income Type | `income_type` | Dropdown | Yes | Salary earners: 3-month bank statement. Commission/variable: 6-month statement. |
| Gross Monthly Salary | `gross_monthly_salary` | Currency (N$) | Yes | Before deductions. |
| Permanent Allowances | `permanent_allowances` | Currency (N$) | No | Default 0. |
| Pension or Retirement Annuities | `pension_or_retirement_annuities` | Currency (N$) | No | Default 0. |
| 13th Cheque / Bonus | `thirteenth_cheque_bonus` | Currency (N$) | No | Default 0. |
| Disability Grant | `disability_grant` | Currency (N$) | No | Default 0. |
| Overtime & Non-recurring Income | `overtime_and_non_recurring_income` | Currency (N$) | No | Default 0. |
| Commission (6-month average) | `commission_six_months_average` | Currency (N$) | No | Default 0. |
| Maintenance Income | `maintenance` | Currency (N$) | No | Default 0. |
| Net Salary (Auto-calculated) | `net_salary` | Currency (N$) | Yes | **Read-only / Calculated.** Formula: Gross Salary + All Allowances − Total Payslip Deductions. Pre-filled from KYC if available. |
| Rental Income | `rental_income` | Currency (N$) | No | Default 0. |
| Other Income | `other_income` | Currency (N$) | No | Default 0. |

> **Calculated household expenses** are also derived from Gross PIM (Gross Salary + Permanent Allowances) using income-scaling tiers:
> - Up to N$10,000 → 26%
> - N$10,001–N$25,000 → 23%
> - N$25,001–N$50,000 → 20%
> - Above N$50,000 → 18%

---

### 6. Payslip Details

> Section key: `payslip`  
> Enter deductions from the client's latest payslip. Leave at 0 if not applicable.

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Taxation | `taxation` | Currency | No | Default 0. |
| Union Fees | `union_fees` | Currency | No | Default 0. |
| Pension/Provident | `pension_provident` | Currency | No | Default 0. |
| Medical Aid | `medical_aid` | Currency | No | Default 0. |
| Assurance | `assurance` | Currency | No | Default 0. |
| Admin Orders | `payslip_admin_orders` | Currency | No | Default 0. |
| Garnishee Orders | `garnishee_orders` | Currency | No | Default 0. |
| Other Deductions | `other_deductions` | Currency | No | Default 0. |
| Housing Deductions | `housing_deductions` | Currency | No | Default 0. |
| Vehicle Deductions | `vehicle_deductions` | Currency | No | Default 0. |
| Non-current Month Deductions | `non_current_month_deductions` | Currency | No | Default 0. |

> These deductions feed into the **Net Salary** auto-calculation in the Income section.

---

### 7. Household Expenses

> Section key: `household_expenses`  
> Typical monthly expenses. Enter 0 for items that do not apply.

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Accommodation / Rent | `accommodation_rent` | Currency (N$) | Yes | Default 0. |
| Transport | `transport` | Currency (N$) | Yes | Default 0. |
| Food & Groceries | `food_groceries` | Currency (N$) | Yes | Default 0. |
| Education | `education` | Currency (N$) | No | Default 0. |
| Medical Expenses | `medical_expenses` | Currency (N$) | No | Default 0. |
| Water & Electricity | `water_and_electricity` | Currency (N$) | No | Default 0. |
| Maintenance | `maintenance_expense` | Currency (N$) | No | Default 0. |
| Insurance Premiums | `insurance_premiums` | Currency (N$) | No | Default 0. |
| Bank Fees & Overdraft Interest Costs | `bank_fees_and_overdraft_interest_costs` | Currency (N$) | No | Default 0. |
| Other Household Expenses | `other_household_expenses` | Currency (N$) | No | Default 0. |

---

### 8. Bank Details

> Section key: `bank`

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Bank Name | `bank_name` | Dropdown | Yes | Options from `bank_name` category. |
| Branch | `branch` | Dropdown | Yes | Dependent on Bank Name. Options from `bank_branch` category. |
| Account Number | `account_number` | Alphanumeric | Yes | Digits only. |
| Account Description | `account_description` | Text | No | Short label for the account. |
| Current Bank Balance | `bank_balance` | Currency (N$) | No | |
| Debit Order Day | `debit_order_day` | Dropdown | Yes | Day of month for debit order (1–31 or Last day). |

---

### 9. Assets *(repeater)*

> Section key: `assets`  
> Optional. Add one entry per asset. Select the asset type first — relevant fields appear based on the type.

| Asset Type | Extra Fields |
|---|---|
| **Credit Card** | Credit Card Supplier, Outstanding Balance, Monthly Repayments, Total Value of Credit |
| **Fixed Property** | Outstanding Balance, Monthly Repayments, Total Value of Credit, Date of Transfer, Complex, Physical Address, City, Market Value |
| **Other Loans** | Asset Description, Outstanding Balance, Monthly Repayments, Total Value of Credit |
| **Vehicle** | Make, Model, Year, Outstanding Balance, Monthly Repayments, Total Value of Credit, Market Value |
| **Investment** | Institution, Investment Type, Market Value |
| **Life Insurance** | Insurance Provider, Surrender Value |
| **Bank Balance** | Bank Name, Account Description, Market Value |

---

### 10. Other Debt Obligations

> Section key: `other_debt_obligations`

| Field | Key | Type | Required | Notes |
|---|---|---|---|---|
| Overdraft - Value | `overdraft_value` | Currency (N$) | No | Default 0. |
| Overdraft - Institution Name | `overdraft_institution` | Text | No | |
| Overdraft - Monthly Payment | `overdraft_monthly_payment` | Currency (N$) | No | Default 0. |
| Personal Loan - Value | `personal_loan_value` | Currency (N$) | No | Default 0. |
| Personal Loan - Institution Name | `personal_loan_institution` | Text | No | |
| Personal Loan - Monthly Instalment | `personal_loan_monthly_instalment` | Currency (N$) | No | Default 0. |
| Retail Credit - Value | `retail_credit_value` | Currency (N$) | No | Default 0. |
| Retail Credit - Institution Name | `retail_credit_institution` | Text | No | |
| Retail Credit - Monthly Payment | `retail_credit_monthly_payment` | Currency (N$) | No | Default 0. |

---

### 11. Declaration and Consent

> Section key: `consent`

| Field | Key | Type | Required | Agent Note |
|---|---|---|---|---|
| Information accuracy declaration | `information_consent` | Boolean (toggle) | Yes | Client confirms all information is true and complete. |
| Credit bureau consent | `credit_bureau_consent` | Boolean (toggle) | Yes | **Agent label:** "I confirm that the client has given verbal consent for credit bureau and credit scoring enquiries to be conducted on their credit profile." |

> When an agent submits, the credit bureau consent toggle represents verbal consent given by the client to the agent.

---

### 12. Loan Offer *(read-only for agent)*

> Section key: `offer_details`  
> Visible to agents when status is: `OFFERED`, `ACCEPTED`, `OFFER_REJECTED`, `FULFILLMENT`, or `COMPLETED`

| Field | Notes |
|---|---|
| Approved Loan Amount (N$) | Read-only. Set by Admin/Ops. |
| Interest Rate (% p.a.) | Read-only. Set by Admin/Ops. |
| Loan Term (Months) | Read-only. Set by Admin/Ops. |
| Monthly Instalment (N$) | Read-only. Set by Admin/Ops. |
| Offer Expires | Read-only. Expiry date of the offer. |

When the status is `OFFERED`, the agent (or client) can accept or reject the offer.

---

## Required Documents

| Document | Key | Required | Accepted Format | Size Limit | Notes |
|---|---|---|---|---|---|
| Latest Payslip | `payslip` | Yes* | PDF | 10 MB | *Required for Permanent Employee, Fixed Term, and Contractor employment types. OCR triggered at `UNDER_REVIEW`. |
| Bank Statement | `bank_statement` | Yes | PDF | 20 MB | 3 months for salary earners; 6 months for commission/variable income. OCR triggered at `SUBMITTED`. |
| Additional Supporting Documents | `additional_docs` | No | Any | — | Multiple files allowed. OCR triggered at `UNDER_REVIEW`. |

---

## Agent Workflow — Step by Step

1. **Create application** — Start a new Personal Loan application for the client. The application is in `APPLICATION` state.
2. **Fill Agent Information** — Agent number is auto-populated (read-only).
3. **Fill Loan Details** — Enter loan amount, term, purpose, cover type, and whether it is an asset purchase.
4. **Fill Asset Details** *(if asset purchase)* — Enter year, make, and model of the asset.
5. **Fill Employment** — Enter employer details, employment dates, occupation, industry, work address and contact.
6. **Fill Income** — Enter gross salary and all applicable income streams. Net Salary calculates automatically after Payslip Deductions are entered.
7. **Fill Payslip Details** — Enter each deduction line from the client's latest payslip.
8. **Fill Household Expenses** — Enter monthly living costs.
9. **Fill Bank Details** — Enter the account for disbursement and debit orders.
10. **Fill Assets** *(optional)* — Add any owned assets with their balances and repayments.
11. **Fill Other Debt Obligations** *(optional)* — Enter any existing loans, overdrafts, or retail credit.
12. **Declaration and Consent** — Toggle both consent fields. For credit bureau consent, verbal consent from the client is sufficient.
13. **Upload Documents** — Attach the payslip (PDF) and bank statement (PDF). Add any additional documents if required.
14. **Submit** — Transition the application to `SUBMITTED`. It is now with Admin/Ops.
15. **Monitor for corrections** — If Admin/Ops flags the application, it returns to `PENDING_CORRECTION`. Edit and resubmit.
16. **Offer stage** — If approved and an offer is generated (`OFFERED`), the agent can accept or reject the offer on behalf of the client.
17. **Post-acceptance** — Once accepted, fulfillment and completion are handled by Admin/Ops and RPA systems.
