# Personal Loan Application — UAT Test Pack

**Product:** Personal Loan (`personal_loan`)
**Environment:** [https://nedaccess.today-ww.net](https://nedaccess.today-ww.net)
**Document version:** 1.0
**Date:** March 2026

---

## Table of Contents

1. [Introduction](#1-introduction)
2. [Test Personas & Access](#2-test-personas--access)
3. [Form Section Test Cases](#3-form-section-test-cases)
   - [TC-LD: Loan Details](#tc-ld--loan-details)
   - [TC-AD: Asset Details](#tc-ad--asset-details-conditional)
   - [TC-EM: Employment](#tc-em--employment)
   - [TC-PS: Payslip Details](#tc-ps--payslip-details)
   - [TC-IN: Income](#tc-in--income)
   - [TC-HE: Household Expenses](#tc-he--household-expenses)
   - [TC-BK: Bank Details](#tc-bk--bank-details)
   - [TC-AS: Assets (Repeater)](#tc-as--assets-repeater)
   - [TC-OD: Other Debt Obligations](#tc-od--other-debt-obligations)
   - [TC-CN: Consent](#tc-cn--consent)
4. [Document Upload & OCR Test Cases](#4-document-upload--ocr-test-cases)
5. [Workflow & Outcome Test Cases](#5-workflow--outcome-test-cases)
6. [Role Access Control Tests](#6-role-access-control-tests)
7. [Test Data Reference](#7-test-data-reference)

---

## 1. Introduction

### Purpose

This document provides a structured set of User Acceptance Tests (UAT) for the **Personal Loan Application** product on the NedAccess platform. Testers work through each section to confirm:

- All form fields accept valid input and reject invalid input correctly.
- Conditional sections appear and disappear as expected.
- Document uploads are validated and OCR results are produced.
- The application moves through all workflow states correctly.
- Each user role sees only what they are permitted to see.

### Scope

| In scope | Out of scope |
|----------|-------------|
| Personal Loan form (all sections) | Funeral Cover, other products |
| Document upload & OCR extraction | Internal RPA/CDE processing logic |
| All workflow state transitions | Back-end database internals |
| Role-based visibility controls | Performance / load testing |

### How to Record Results

Each test case has a **Pass / Fail / N/A** column. Mark:
- **PASS** — the system behaved exactly as described in "Expected Result".
- **FAIL** — the system did not behave as expected. Note what actually happened in the "Notes" column.
- **N/A** — the test case does not apply to the current environment/configuration.

### Test Environment

| Item | Value |
|------|-------|
| URL | https://nedaccess.today-ww.net |
| Browser | Chrome (latest) or Edge (latest) recommended |

---

## 2. Test Personas & Access

Three roles are required to complete this test pack. The test coordinator must create or confirm test accounts for each before starting.

| Role | Who uses it | What they can do |
|------|------------|-----------------|
| **Applicant** | End customer | Start and fill in their own loan application, upload documents, accept or decline an offer |
| **Agent** | Nedbank branch agent | Complete an application on behalf of a client, see agent-specific fields |
| **Admin / Ops** | Back-office credit & ops staff | Process submitted applications, make credit decisions, create offers, move workflow states |

### Logging In

1. Navigate to [https://nedaccess.today-ww.net](https://nedaccess.today-ww.net).
2. Click **Sign In** and use the test credentials provided by your test coordinator.
3. Confirm the correct role is displayed in the top navigation before starting any test.

---

## 3. Form Section Test Cases

### How to Start a New Application

1. Log in as **Applicant** (or **Agent**).
2. From the dashboard, click **Apply Now** under Personal Loan.
3. A new application is created in **APPLICATION** status.
4. Work through each section in order.

> All sections auto-save as you move between them. You do not need to click Save on each section.

---

### TC-LD — Loan Details

**Section:** Loan Details
**Fields:** Nedbank Reference Number, Loan Amount, Term, Purpose, Insurance Cover Type, Asset Purchase toggle

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-LD-01 | Loan Amount | `50000` | Accepted, displayed as N$ 50,000.00 | | |
| TC-LD-02 | Loan Amount | `0` | Accepted (0 is the minimum) | | |
| TC-LD-03 | Loan Amount | `-500` | Rejected — amount must be 0 or greater | | |
| TC-LD-04 | Loan Amount | `abc` | Rejected — numeric field, text not accepted | | |
| TC-LD-05 | Term | Select any valid term from the dropdown | Dropdown populates with available terms; selection saves | | |
| TC-LD-06 | Term | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-LD-07 | Purpose | Select any valid purpose | Accepted | | |
| TC-LD-08 | Purpose | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-LD-09 | Insurance Cover Type | Select each available option one at a time | Each selection is accepted and saved | | |
| TC-LD-10 | Insurance Cover Type | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-LD-11 | Asset Purchase toggle | Set to **Yes** | The **Asset Details** section appears below | | |
| TC-LD-12 | Asset Purchase toggle | Set to **No** (or leave as default) | The **Asset Details** section is hidden | | |
| TC-LD-13 | Nedbank Reference Number | `REF-2024-001` | Accepted (optional field, alphanumeric) | | |
| TC-LD-14 | Nedbank Reference Number | Leave blank | Accepted — field is optional | | |

---

### TC-AD — Asset Details (Conditional)

> **Pre-condition:** Set "Is this loan for an asset purchase?" to **Yes** in TC-LD-11 before running these tests. If it is set to No, this section will not be visible and all tests below are N/A.

**Fields:** Asset Year, Asset Make / Brand, Asset Model

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AD-01 | Section visibility | Asset Purchase = Yes | Asset Details section is visible | | |
| TC-AD-02 | Section visibility | Asset Purchase = No | Asset Details section is hidden entirely | | |
| TC-AD-03 | Asset Year | `2024` | Accepted | | |
| TC-AD-04 | Asset Year | `1999` | Rejected — minimum year is 2000 | | |
| TC-AD-05 | Asset Year | `2031` | Rejected — maximum year is 2030 | | |
| TC-AD-06 | Asset Year | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-AD-07 | Asset Make / Brand | `Samsung` | Accepted | | |
| TC-AD-08 | Asset Make / Brand | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-AD-09 | Asset Model | `Galaxy S24 Ultra` | Accepted | | |
| TC-AD-10 | Asset Model | Leave blank, attempt to proceed | Validation error: field is required | | |

---

### TC-EM — Employment

**Fields:** Employment Type, Present Employer, Employed Since Year, Employed Since Month, Occupation, Industry, Work Physical Address, Work Contact Number Country Code, Work Contact Number, Work Contact Email

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-EM-01 | Employment Type | Select **Permanent Employee** | Accepted | | |
| TC-EM-02 | Employment Type | Select **Contractor** | Accepted | | |
| TC-EM-03 | Employment Type | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-04 | Present Employer | `Nedbank Namibia` | Accepted | | |
| TC-EM-05 | Present Employer | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-06 | Employed Since Year | `2015` | Accepted | | |
| TC-EM-07 | Employed Since Year | `1899` | Rejected — minimum year is 1900 | | |
| TC-EM-08 | Employed Since Year | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-09 | Employed Since Month | `6` | Accepted | | |
| TC-EM-10 | Employed Since Month | `0` | Rejected — minimum is 1 | | |
| TC-EM-11 | Employed Since Month | `13` | Rejected — maximum is 12 | | |
| TC-EM-12 | Employed Since Month | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-13 | Occupation | `Software Engineer` | Accepted | | |
| TC-EM-14 | Occupation | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-15 | Industry | Select any valid industry | Accepted | | |
| TC-EM-16 | Industry | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-17 | Work Physical Address | `123 Independence Ave, Windhoek` | Accepted | | |
| TC-EM-18 | Work Physical Address | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-19 | Work Contact Number Code | Select `+264` (Namibia) | Accepted | | |
| TC-EM-20 | Work Contact Number Code | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-21 | Work Contact Number | `812345678` | Accepted | | |
| TC-EM-22 | Work Contact Number | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-EM-23 | Work Contact Email | `hr@company.com` | Accepted | | |
| TC-EM-24 | Work Contact Email | Leave blank, attempt to proceed | Validation error: field is required | | |

---

### TC-PS — Payslip Details

> All fields in this section are **optional** and default to **0**. They represent deductions from the applicant's payslip and feed into the automatic Net Salary calculation in the Income section.

**Fields:** Taxation, Union Fees, Pension/Provident, Medical Aid, Assurance, Admin Orders, Garnishee Orders, Other Deductions, Housing Deductions, Vehicle Deductions, Non-current Month Deductions

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-PS-01 | All fields | Leave all at 0 | Section accepted, no validation errors | | |
| TC-PS-02 | Taxation | `3500` | Accepted, displayed as currency | | |
| TC-PS-03 | Taxation | `-100` | Rejected — minimum is 0 | | |
| TC-PS-04 | Union Fees | `250` | Accepted | | |
| TC-PS-05 | Pension/Provident | `2000` | Accepted | | |
| TC-PS-06 | Medical Aid | `1500` | Accepted | | |
| TC-PS-07 | Assurance | `500` | Accepted | | |
| TC-PS-08 | Admin Orders | `800` | Accepted | | |
| TC-PS-09 | Garnishee Orders | `1200` | Accepted | | |
| TC-PS-10 | Other Deductions | `300` | Accepted | | |
| TC-PS-11 | Housing Deductions | `4000` | Accepted | | |
| TC-PS-12 | Vehicle Deductions | `3200` | Accepted | | |
| TC-PS-13 | Non-current Month Deductions | `0` | Accepted | | |
| TC-PS-14 | Net Salary effect | Enter Gross Salary = `25000` in Income section, then enter Taxation = `3500` here | Net Salary in Income section automatically recalculates downward | | |

---

### TC-IN — Income

> **Note:** The **Net Salary** field is read-only and calculated automatically as:
> `Net Salary = Gross Monthly Salary + All Allowances − Total Payslip Deductions`
> It cannot be edited directly.

**Fields:** Income Type, Gross Monthly Salary, Permanent Allowances, Pension or Retirement Annuities, 13th Cheque / Bonus, Disability Grant, Overtime & Non-recurring Income, Commission (6-month average), Maintenance Income, Net Salary (auto-calculated), Rental Income, Other Income

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-IN-01 | Income Type | Select **Salary** | Accepted. Bank statement requirement note shows 3 months. | | |
| TC-IN-02 | Income Type | Select **Commission / Variable** | Accepted. Bank statement requirement note shows 6 months. | | |
| TC-IN-03 | Income Type | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-IN-04 | Gross Monthly Salary | `30000` | Accepted | | |
| TC-IN-05 | Gross Monthly Salary | `-100` | Rejected — minimum is 0 | | |
| TC-IN-06 | Gross Monthly Salary | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-IN-07 | Net Salary (auto-calc) | Attempt to type a value directly | Field is read-only — cannot be edited | | |
| TC-IN-08 | Net Salary calculation | Gross = `25000`, all allowances = 0, all payslip deductions = 0 | Net Salary shows `25,000.00` | | |
| TC-IN-09 | Net Salary calculation | Gross = `25000`, Payslip Taxation = `3500`, Payslip Pension = `2000` | Net Salary shows `19,500.00` | | |
| TC-IN-10 | Net Salary calculation | Gross = `25000`, Permanent Allowances = `2000`, Taxation = `3500` | Net Salary shows `23,500.00` | | |
| TC-IN-11 | Permanent Allowances | `2000` | Accepted | | |
| TC-IN-12 | Commission | `5000` | Accepted | | |
| TC-IN-13 | Rental Income | `3000` | Accepted | | |
| TC-IN-14 | Other Income | `500` | Accepted | | |

---

### TC-HE — Household Expenses

> **Required fields:** Accommodation / Rent, Transport, Food & Groceries. All others are optional and default to 0.

**Fields:** Accommodation / Rent, Transport, Food & Groceries, Education, Medical Expenses, Water & Electricity, Maintenance, Insurance Premiums, Bank Fees & Overdraft Interest Costs, Other Household Expenses

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-HE-01 | Accommodation / Rent | `5000` | Accepted | | |
| TC-HE-02 | Accommodation / Rent | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-HE-03 | Transport | `1500` | Accepted | | |
| TC-HE-04 | Transport | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-HE-05 | Food & Groceries | `3000` | Accepted | | |
| TC-HE-06 | Food & Groceries | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-HE-07 | Education | `0` | Accepted (optional) | | |
| TC-HE-08 | Education | `2000` | Accepted | | |
| TC-HE-09 | Water & Electricity | `800` | Accepted | | |
| TC-HE-10 | Insurance Premiums | `600` | Accepted | | |
| TC-HE-11 | All optional fields | Leave all optional fields at 0 | No validation errors, section proceeds | | |
| TC-HE-12 | Any numeric field | `-100` | Rejected — minimum is 0 | | |

---

### TC-BK — Bank Details

> **Important:** The **Branch** dropdown is dependent on **Bank Name**. It will only populate after a bank has been selected.

**Fields:** Bank Name, Branch, Account Number, Account Description, Current Bank Balance, Debit Order Day

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-BK-01 | Bank Name | Select **Nedbank** | Accepted | | |
| TC-BK-02 | Bank Name | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-BK-03 | Branch (before selecting bank) | Attempt to open Branch dropdown | Dropdown is empty or disabled — no branches available until bank is selected | | |
| TC-BK-04 | Branch (after selecting bank) | Select any available branch | Branch list populates; selection saves | | |
| TC-BK-05 | Branch | Leave blank after selecting a bank, attempt to proceed | Validation error: field is required | | |
| TC-BK-06 | Account Number | `1234567890` | Accepted | | |
| TC-BK-07 | Account Number | Leave blank, attempt to proceed | Validation error: field is required | | |
| TC-BK-08 | Account Description | `Current Account` | Accepted (optional) | | |
| TC-BK-09 | Account Description | Leave blank | Accepted — field is optional | | |
| TC-BK-10 | Current Bank Balance | `15000` | Accepted (optional) | | |
| TC-BK-11 | Current Bank Balance | Leave blank | Accepted — field is optional | | |
| TC-BK-12 | Debit Order Day | Select **1st** | Accepted | | |
| TC-BK-13 | Debit Order Day | Select **Last day** | Accepted | | |
| TC-BK-14 | Debit Order Day | Leave blank, attempt to proceed | Validation error: field is required | | |

---

### TC-AS — Assets (Repeater)

> This section allows the applicant to add zero or more assets. Each asset has a **Type** dropdown, and additional fields appear depending on the type selected. You can add multiple assets of different types.

#### TC-AS-A: General Repeater Behaviour

| Test ID | Action | Expected Result | Pass / Fail | Notes |
|---------|--------|----------------|-------------|-------|
| TC-AS-A-01 | Open section with no assets added | Section shows an "Add Asset" button; no validation errors | | |
| TC-AS-A-02 | Add one asset, fill all fields, save | Asset appears in the list | | |
| TC-AS-A-03 | Add three assets of different types | All three appear in the list; each shows its type | | |
| TC-AS-A-04 | Remove an asset | Asset is removed from the list; remaining assets unchanged | | |
| TC-AS-A-05 | Leave section empty (no assets) | No validation error — assets are optional | | |

#### TC-AS-B: Credit Card

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AS-B-01 | Asset Type | Select **Credit Card** | Credit Card Supplier, Outstanding Balance, Monthly Repayments, Total Value of Credit fields appear | | |
| TC-AS-B-02 | Credit Card Supplier | `FNB` | Accepted | | |
| TC-AS-B-03 | Outstanding Balance | `25000` | Accepted | | |
| TC-AS-B-04 | Monthly Repayments | `1500` | Accepted | | |
| TC-AS-B-05 | Total Value of Credit | `30000` | Accepted | | |

#### TC-AS-C: Fixed Property

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AS-C-01 | Asset Type | Select **Fixed Property** | Date of Transfer, Complex, Physical Address, City, Market Value, Outstanding Balance, Monthly Repayments, Total Value of Credit appear | | |
| TC-AS-C-02 | Date of Transfer | `2019-06-15` | Accepted | | |
| TC-AS-C-03 | Physical Address | `10 Main Street, Windhoek` | Accepted | | |
| TC-AS-C-04 | City | `Windhoek` | Accepted | | |
| TC-AS-C-05 | Market Value | `1500000` | Accepted | | |
| TC-AS-C-06 | Complex | Leave blank | Accepted — field is optional | | |

#### TC-AS-D: Vehicle

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AS-D-01 | Asset Type | Select **Vehicle** | Make, Model, Year, Market Value, Outstanding Balance, Monthly Repayments, Total Value of Credit appear | | |
| TC-AS-D-02 | Make | `Toyota` | Accepted | | |
| TC-AS-D-03 | Model | `Fortuner` | Accepted | | |
| TC-AS-D-04 | Year | `2022` | Accepted | | |
| TC-AS-D-05 | Market Value | `450000` | Accepted | | |

#### TC-AS-E: Investment

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AS-E-01 | Asset Type | Select **Investment** | Institution, Investment Type, Market Value fields appear | | |
| TC-AS-E-02 | Institution | `Old Mutual` | Accepted | | |
| TC-AS-E-03 | Investment Type | `Unit Trust` | Accepted | | |
| TC-AS-E-04 | Market Value | `80000` | Accepted | | |

#### TC-AS-F: Life Insurance

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AS-F-01 | Asset Type | Select **Life Insurance** | Insurance Provider, Surrender Value fields appear | | |
| TC-AS-F-02 | Insurance Provider | `Sanlam` | Accepted | | |
| TC-AS-F-03 | Surrender Value | `120000` | Accepted | | |

#### TC-AS-G: Bank Balance

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AS-G-01 | Asset Type | Select **Bank Balance** | Bank Name, Account Description, Market Value fields appear | | |
| TC-AS-G-02 | Bank Name | `Nedbank` | Accepted | | |
| TC-AS-G-03 | Account Description | `Savings Account` | Accepted | | |
| TC-AS-G-04 | Market Value | `35000` | Accepted | | |

#### TC-AS-H: Other Loans

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-AS-H-01 | Asset Type | Select **Other Loans** | Asset Description, Outstanding Balance, Monthly Repayments, Total Value of Credit fields appear | | |
| TC-AS-H-02 | Asset Description | `Study Loan - FNB` | Accepted | | |
| TC-AS-H-03 | Outstanding Balance | `55000` | Accepted | | |
| TC-AS-H-04 | Monthly Repayments | `2200` | Accepted | | |

---

### TC-OD — Other Debt Obligations

> All fields are optional and default to 0. If an institution name is provided, the corresponding value and monthly payment should also be filled in (no system enforcement, but good practice to test).

**Fields:** Overdraft Value/Institution/Monthly Payment, Personal Loan Value/Institution/Monthly Instalment, Retail Credit Value/Institution/Monthly Payment

| Test ID | Field | Input | Expected Result | Pass / Fail | Notes |
|---------|-------|-------|----------------|-------------|-------|
| TC-OD-01 | All fields | Leave all at 0 / blank | No validation errors | | |
| TC-OD-02 | Overdraft Value | `10000` | Accepted | | |
| TC-OD-03 | Overdraft Institution | `Bank Windhoek` | Accepted | | |
| TC-OD-04 | Overdraft Monthly Payment | `800` | Accepted | | |
| TC-OD-05 | Personal Loan Value | `50000` | Accepted | | |
| TC-OD-06 | Personal Loan Institution | `FNB` | Accepted | | |
| TC-OD-07 | Personal Loan Monthly Instalment | `2500` | Accepted | | |
| TC-OD-08 | Retail Credit Value | `15000` | Accepted | | |
| TC-OD-09 | Retail Credit Institution | `Woolworths Financial Services` | Accepted | | |
| TC-OD-10 | Retail Credit Monthly Payment | `900` | Accepted | | |
| TC-OD-11 | Any numeric field | `-50` | Rejected — minimum is 0 | | |

---

### TC-CN — Consent

> **Both consent checkboxes must be ticked before the application can be submitted.** Leaving either unchecked will block submission.

**Fields:**
1. Declaration of truthfulness
2. Credit bureau enquiry consent

| Test ID | Action | Expected Result | Pass / Fail | Notes |
|---------|--------|----------------|-------------|-------|
| TC-CN-01 | Tick both checkboxes, attempt to submit | Submission proceeds to next step | | |
| TC-CN-02 | Leave both checkboxes unchecked, attempt to submit | Validation error on both — submission blocked | | |
| TC-CN-03 | Tick only the first checkbox, attempt to submit | Validation error on the second checkbox — submission blocked | | |
| TC-CN-04 | Tick only the second checkbox, attempt to submit | Validation error on the first checkbox — submission blocked | | |
| TC-CN-05 | Agent view: credit bureau consent | The consent label for an agent reads "I confirm that the client has given **verbal** consent..." (different wording to applicant view) | | |

---

## 4. Document Upload & OCR Test Cases

### Overview

The Personal Loan application requires three compulsory documents and allows optional additional documents. OCR (Optical Character Recognition) runs automatically at specific workflow stages:

| Document | Required | Accepted formats | Max size | OCR trigger | OCR type |
|----------|----------|-----------------|----------|-------------|----------|
| Proof of Address | Yes | PDF, JPG, PNG | 10 MB | On SUBMIT | Full document analysis |
| Latest Payslip | Yes (for Permanent/Fixed Term/Contractor) | PDF only | 10 MB | On UNDER_REVIEW | Query-based extraction |
| Bank Statement | Yes | PDF only | 20 MB | On SUBMIT | Query-based extraction |
| Additional Supporting Documents | No | Any | — | On UNDER_REVIEW | Text detection |

### Document Upload Tests

| Test ID | Document | Action | Expected Result | Pass / Fail | Notes |
|---------|----------|--------|----------------|-------------|-------|
| TC-DOC-01 | Proof of Address | Upload a valid PDF (≤ 10 MB) | Upload accepted; file name appears; no error | | |
| TC-DOC-02 | Proof of Address | Upload a valid JPG image (≤ 10 MB) | Upload accepted | | |
| TC-DOC-03 | Proof of Address | Upload a valid PNG image (≤ 10 MB) | Upload accepted | | |
| TC-DOC-04 | Proof of Address | Upload a file larger than 10 MB | Rejected — error message states file exceeds maximum size | | |
| TC-DOC-05 | Proof of Address | Upload a `.docx` file | Rejected — file type not accepted | | |
| TC-DOC-06 | Latest Payslip | Upload a valid PDF (≤ 10 MB) | Upload accepted | | |
| TC-DOC-07 | Latest Payslip | Upload a JPG image | Rejected — PDF only | | |
| TC-DOC-08 | Latest Payslip | Upload a file larger than 10 MB | Rejected — file exceeds maximum size | | |
| TC-DOC-09 | Bank Statement | Upload a valid 3-month PDF (≤ 20 MB) | Upload accepted | | |
| TC-DOC-10 | Bank Statement | Upload a valid 6-month PDF (≤ 20 MB) | Upload accepted | | |
| TC-DOC-11 | Bank Statement | Upload a file larger than 20 MB | Rejected — file exceeds maximum size | | |
| TC-DOC-12 | Bank Statement | Upload a JPG | Rejected — PDF only | | |
| TC-DOC-13 | Additional Docs | Upload any file type | Upload accepted | | |
| TC-DOC-14 | Additional Docs | Upload multiple files | All files accepted; each appears in the list | | |
| TC-DOC-15 | All required docs | Attempt to submit with all required docs uploaded | Submission succeeds (no document errors) | | |
| TC-DOC-16 | All required docs | Attempt to submit with Proof of Address missing | Submission blocked — error: required document missing | | |
| TC-DOC-17 | All required docs | Attempt to submit with Bank Statement missing | Submission blocked — error: required document missing | | |
| TC-DOC-18 | All required docs | Attempt to submit with Payslip missing (employment type = Permanent Employee) | Submission blocked — error: required document missing | | |

### OCR Extraction Tests

> OCR is processed by the system automatically. These tests verify that results are visible to Admin / Ops after the OCR trigger stage is reached.

**Pre-condition:** Log in as Admin / Ops and open the application after it has passed the trigger state.

#### Proof of Address OCR (triggers on SUBMIT)

| Test ID | What to check | Expected Result | Pass / Fail | Notes |
|---------|--------------|----------------|-------------|-------|
| TC-OCR-01 | After submitting the application, open it as Admin | Proof of Address shows an OCR result / analysis in the document viewer | | |
| TC-OCR-02 | OCR result content | Document analysis output is visible (text extracted from the document) | | |

#### Payslip OCR (triggers on UNDER_REVIEW)

> OCR runs when Admin moves the application to **Under Review**.

| Test ID | Query | Expected Result | Pass / Fail | Notes |
|---------|-------|----------------|-------------|-------|
| TC-OCR-03 | Gross salary | A value is extracted from the payslip for "gross salary / total package" | | |
| TC-OCR-04 | Net salary | A value is extracted for "net salary" | | |
| TC-OCR-05 | Employer name | The employer name is extracted from the payslip | | |
| TC-OCR-06 | Employee name | The employee name is extracted | | |
| TC-OCR-07 | Pay period | The pay period / pay date is extracted | | |
| TC-OCR-08 | Cross-check | Employer name from OCR matches "Present Employer" entered by applicant | | |

#### Bank Statement OCR (triggers on SUBMIT)

| Test ID | Query | Expected Result | Pass / Fail | Notes |
|---------|-------|----------------|-------------|-------|
| TC-OCR-09 | Bank name | Bank name extracted from the statement header | | |
| TC-OCR-10 | Account holder | Account holder name extracted | | |
| TC-OCR-11 | Account number | Account number extracted | | |
| TC-OCR-12 | Statement period | Statement date range extracted | | |
| TC-OCR-13 | Cross-check | Account number from OCR matches account number entered by applicant in Bank Details section | | |

#### Additional Documents OCR (triggers on UNDER_REVIEW)

| Test ID | What to check | Expected Result | Pass / Fail | Notes |
|---------|--------------|----------------|-------------|-------|
| TC-OCR-14 | After moving to Under Review, open additional doc | Detected text is stored and visible in the document details | | |

---

## 5. Workflow & Outcome Test Cases

### Workflow State Map

```
                                       ┌─────────────────┐
                                       │   APPLICATION   │ (start)
                                       └────────┬────────┘
                                   submit ↓     │ cancel ↓
                              ┌──────────┐  ┌────────────┐
                              │ SUBMITTED│  │ CANCELLED  │ ✗
                              └────┬─────┘  └────────────┘
             flag_for_correction ↙ │ start_review ↓
           ┌──────────────────────┐ │
           │  PENDING_CORRECTION  │ │
           └──────────────────────┘ │
                                    ↓
                            ┌─────────────┐
                            │ UNDER_REVIEW│
                            └──────┬──────┘
          flag_for_correction ↙    │ submit_for_credit_review ↓
     (PENDING_CORRECTION again)    │
                            ┌──────┴────────────────┐
                            │ PENDING_CREDIT_APPROVAL│
                            └───┬───────────────────┘
          credit_reject ↙   credit_approve ↓   credit_refer ↘
     ┌──────────┐      ┌──────────┐         ┌─────────┐
     │ REJECTED │✗     │ APPROVED │         │ REFERRED│
     └──────────┘      └────┬─────┘         └────┬────┘
                   has_offer↓         reconsider_decision ↑ or return_to_review ↑
                     ┌──────┴──┐
                     │ OFFERED │
                     └────┬────┘
        decline_offer ↙   │ accept_offer ↓
   ┌──────────┐      ┌────┴────┐
   │ DECLINED │✗     │ACCEPTED │
   └──────────┘      └────┬────┘
                          │ start_fulfillment ↓
                   ┌──────┴──────┐
                   │ FULFILLMENT │
                   └──────┬──────┘
                          │ complete_loan ↓
                    ┌─────┴─────┐
                    │ COMPLETED │ ✗
                    └───────────┘
```

> ✗ = Terminal state (no further transitions possible)

### Workflow Test Cases

#### TC-WF-01: Happy Path — Full Approval and Completion

**Role sequence:** Applicant → Admin → Applicant → Admin

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1 | Applicant | Complete all form sections and upload all documents | APPLICATION | | |
| 2 | Applicant | Click **Submit Application** | SUBMITTED | | |
| 3 | Admin | Open application, click **Start Review** | UNDER_REVIEW | | |
| 4 | Admin | Click **Submit for Credit Review** | PENDING_CREDIT_APPROVAL | | |
| 5 | Admin | Click **Credit Approve** | APPROVED | | |
| 6 | Admin | Create a loan offer (enter approved amount, interest rate, term, monthly instalment, expiry date) | OFFERED | | |
| 7 | Applicant | Open application, review offer, click **Accept Offer** | ACCEPTED | | |
| 8 | Admin | Click **Start Fulfillment** | FULFILLMENT | | |
| 9 | Admin | Click **Complete Loan** | COMPLETED | | |

**Expected final state:** COMPLETED — no further actions available.

---

#### TC-WF-02: Credit Rejection

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1 | Applicant | Submit a complete application | SUBMITTED | | |
| 2 | Admin | Start Review | UNDER_REVIEW | | |
| 3 | Admin | Submit for Credit Review | PENDING_CREDIT_APPROVAL | | |
| 4 | Admin | Click **Credit Reject**, enter a rejection reason | REJECTED | | |

**Expected final state:** REJECTED — no further transitions. Rejection reason is visible on the application.

---

#### TC-WF-03: Credit Referral → Reconsidered and Approved

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1 | Applicant | Submit | SUBMITTED | | |
| 2 | Admin | Start Review | UNDER_REVIEW | | |
| 3 | Admin | Submit for Credit Review | PENDING_CREDIT_APPROVAL | | |
| 4 | Admin | Click **Refer** | REFERRED | | |
| 5 | Admin | Click **Reconsider Decision** | PENDING_CREDIT_APPROVAL | | |
| 6 | Admin | Click **Credit Approve** | APPROVED | | |
| 7 | Admin | Create offer | OFFERED | | |
| 8 | Applicant | Accept offer | ACCEPTED | | |
| 9 | Admin | Complete | COMPLETED | | |

---

#### TC-WF-04: Credit Referral → Returned to Review

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1–4 | (same as TC-WF-03 steps 1–4) | | REFERRED | | |
| 5 | Admin | Click **Return to Review** | UNDER_REVIEW | | |

---

#### TC-WF-05: Offer Declined by Applicant

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1–7 | (same as TC-WF-01 steps 1–6, up to OFFERED) | | OFFERED | | |
| 8 | Applicant | Click **Decline Offer** | DECLINED | | |

**Expected final state:** DECLINED — no further transitions.

---

#### TC-WF-06: Flagged for Correction from SUBMITTED

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1 | Applicant | Submit application | SUBMITTED | | |
| 2 | Admin | Click **Flag for Correction** (add a note explaining what needs fixing) | PENDING_CORRECTION | | |
| 3 | Applicant | Open application — should see correction notes | PENDING_CORRECTION | | |
| 4 | Applicant | Make corrections, resubmit | SUBMITTED | | |

---

#### TC-WF-07: Flagged for Correction from UNDER_REVIEW

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1 | Applicant | Submit | SUBMITTED | | |
| 2 | Admin | Start Review | UNDER_REVIEW | | |
| 3 | Admin | Click **Flag for Correction** | PENDING_CORRECTION | | |
| 4 | Applicant | Make corrections, resubmit | SUBMITTED | | |

---

#### TC-WF-08: Applicant Cancels Own Application

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1 | Applicant | Start application (do not submit) | APPLICATION | | |
| 2 | Applicant | Click **Cancel Application** | CANCELLED | | |

**Expected final state:** CANCELLED — applicant cannot edit or resubmit.

---

#### TC-WF-09: Admin Cancels a Submitted Application

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1 | Applicant | Submit application | SUBMITTED | | |
| 2 | Admin | Click **Cancel** | CANCELLED | | |

---

#### TC-WF-10: Return for Corrections from APPROVED

| Step | Role | Action | Expected Status | Pass / Fail | Notes |
|------|------|--------|----------------|-------------|-------|
| 1–5 | (complete TC-WF-01 steps 1–5, reaching APPROVED) | | APPROVED | | |
| 6 | Admin | Click **Return for Corrections** | PENDING_CORRECTION | | |
| 7 | Applicant | Make corrections, resubmit | SUBMITTED | | |

---

## 6. Role Access Control Tests

> These tests confirm that each role can only see and do what they are permitted to. Run each test while logged in as the stated role.

| Test ID | Role | Action / What to look for | Expected Result | Pass / Fail | Notes |
|---------|------|--------------------------|----------------|-------------|-------|
| TC-AC-01 | Applicant | Open a SUBMITTED application | No "Start Review", "Submit for Credit", or "Credit Approve" buttons visible | | |
| TC-AC-02 | Applicant | Open a PENDING_CREDIT_APPROVAL application | No credit decision buttons visible | | |
| TC-AC-03 | Applicant | Open any application | **Admin Decision** section is not visible | | |
| TC-AC-04 | Agent | Open an APPLICATION or PENDING_CORRECTION application | Form fields are editable | | |
| TC-AC-05 | Agent | Open a SUBMITTED application | Form fields are read-only (not editable) | | |
| TC-AC-06 | Agent | Open an OFFERED application | Accept / Decline offer buttons are visible | | |
| TC-AC-07 | Agent | Open any application | **Admin Decision** section is not visible | | |
| TC-AC-08 | Admin | Open any application | **Admin Decision** section is visible | | |
| TC-AC-09 | Admin | Open an OFFERED application | Can see offer details; cannot accept/decline on behalf of applicant | | |
| TC-AC-10 | Admin | Open a COMPLETED or REJECTED application | No further action buttons available (terminal state) | | |
| TC-AC-11 | Applicant | Attempt to access another applicant's application URL directly | Access denied (403 / redirect to dashboard) | | |

---

## 7. Test Data Reference

Use the values below for a clean happy-path run (TC-WF-01). Copy and paste directly into the form.

### Loan Details

| Field | Value |
|-------|-------|
| Loan Amount | `80000` |
| Term | `60 months` |
| Purpose | `Debt Consolidation` |
| Cover Type | `Credit Life` |
| Asset Purchase | `No` |
| Nedbank Reference Number | *(leave blank)* |

### Employment

| Field | Value |
|-------|-------|
| Employment Type | `Permanent Employee` |
| Present Employer | `Ministry of Finance` |
| Employed Since Year | `2018` |
| Employed Since Month | `3` |
| Occupation | `Senior Accountant` |
| Industry | `Government` |
| Work Physical Address | `Government Office Park, Windhoek, Namibia` |
| Work Contact Code | `+264` |
| Work Contact Number | `612001234` |
| Work Contact Email | `hr@finance.gov.na` |

### Payslip Deductions

| Field | Value |
|-------|-------|
| Taxation | `4200` |
| Pension/Provident | `2800` |
| Medical Aid | `1600` |
| All others | `0` |

### Income

| Field | Value |
|-------|-------|
| Income Type | `Salary` |
| Gross Monthly Salary | `35000` |
| Permanent Allowances | `2000` |
| All other income fields | `0` |
| Net Salary (auto-calculated) | `28400` *(35000 + 2000 − 4200 − 2800 − 1600)* |

### Household Expenses

| Field | Value |
|-------|-------|
| Accommodation / Rent | `6500` |
| Transport | `2000` |
| Food & Groceries | `4000` |
| Water & Electricity | `800` |
| All others | `0` |

### Bank Details

| Field | Value |
|-------|-------|
| Bank Name | `Nedbank` |
| Branch | *(select any available)* |
| Account Number | `1082345678` |
| Account Description | `Current Account` |
| Current Bank Balance | `12000` |
| Debit Order Day | `1st` |

### Other Debt Obligations

| Field | Value |
|-------|-------|
| All fields | `0` / blank |

### Consent

| Field | Value |
|-------|-------|
| Declaration of truthfulness | Tick ✓ |
| Credit bureau enquiry consent | Tick ✓ |

### Documents

| Document | File to use |
|----------|------------|
| Proof of Address | Any recent utility bill or bank statement (PDF or image, < 10 MB) |
| Latest Payslip | Most recent payslip (PDF only, < 10 MB) |
| Bank Statement | 3-month bank statement (PDF only, < 20 MB) |

---

*End of UAT Test Pack — Personal Loan Application*
