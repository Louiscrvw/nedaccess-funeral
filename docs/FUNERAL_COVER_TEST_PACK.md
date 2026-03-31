# Funeral Cover – Test Pack

**Product:** NNLA Funeral Plan (`funeral_cover`)  
**Form version:** 5  
**Last updated:** 2026-03-13

---

## 1. Plan Options Reference

| Option | Plan | Who is covered | Cover amounts available | Max per policy |
|---|---|---|---|---|
| A | Individual | Main insured only | N$5k / 10k / 15k / 20k / 30k / 40k / 50k / 60k / 75k | N$30,000 |
| B | Family | Spouse + up to 9 children (under 21) | Same as above | N$30,000 |
| C | Parents | Father, Mother, Father-in-law, Mother-in-law | N$5k / 10k / 15k / 20k / 30k (shared, split per parent) | N$30,000 per parent |
| D | Extended | Up to 4 named extended members (each own cover) | N$5k / 10k / 15k / 20k / 40k / 60k / 75k | N$20,000 |

Options A, B, C can be selected in any combination. D is mutually exclusive by export format (standard vs extended CSV).  
A single application may select **A + B + C** simultaneously, or **D** alone or combined with A/B/C.

---

## 2. Premium Tables

### Option A – Individual
| Cover | Premium/month |
|---|---|
| N$5,000 | N$19.50 |
| N$10,000 | N$39.00 |
| N$15,000 | N$58.50 |
| N$20,000 | N$78.00 |
| N$30,000 | N$117.00 |
| N$40,000 | N$156.00 (2 policies: 30k + 10k) |
| N$50,000 | N$195.00 (2 policies: 30k + 20k) |
| N$60,000 | N$234.00 (2 policies: 30k + 30k) |
| N$75,000 | N$292.50 (3 policies: 30k + 30k + 15k) |

### Option B – Family
| Cover | Premium/month |
|---|---|
| N$5,000 | N$26.00 |
| N$10,000 | N$52.00 |
| N$15,000 | N$78.00 |
| N$20,000 | N$104.00 |
| N$30,000 | N$156.00 |
| N$40,000 | N$208.00 (2 policies: 30k + 10k) |
| N$50,000 | N$260.00 (2 policies: 30k + 20k) |
| N$60,000 | N$312.00 (2 policies: 30k + 30k) |
| N$75,000 | N$390.00 (3 policies: 30k + 30k + 15k) |

### Option C – Parents (per parent, based on age band)
| Age Band | Cover | Premium/month per parent |
|---|---|---|
| Under 64 | N$5,000 | N$27.50 |
| Under 64 | N$10,000 | N$55.00 |
| Under 64 | N$15,000 | N$82.50 |
| Under 64 | N$20,000 | N$110.00 |
| Under 64 | N$30,000 | N$165.00 |
| 64–74 | N$5,000 | N$63.50 |
| 64–74 | N$10,000 | N$127.00 |
| 64–74 | N$15,000 | N$190.50 |
| 64–74 | N$20,000 | N$254.00 |
| 64–74 | N$30,000 | N$381.00 |

Cover amount is set once for all parents; the system splits it evenly across included parents (capped at N$30k per policy).

### Option D – Extended (per member, based on age band)
| Age Band | Cover | Premium/month per member |
|---|---|---|
| Under 19 | N$5,000 | N$18.00 |
| Under 19 | N$10,000 | N$36.00 |
| Under 19 | N$15,000 | N$55.00 |
| Under 19 | N$20,000 | N$78.00 |
| 20–64 | N$5,000 | N$35.00 |
| 20–64 | N$10,000 | N$70.00 |
| 20–64 | N$15,000 | N$105.00 |
| 20–64 | N$20,000 | N$140.00 |
| 65–74 | N$5,000 | N$64.00 |
| 65–74 | N$10,000 | N$128.00 |
| 65–74 | N$15,000 | N$192.00 |
| 65–74 | N$20,000 | N$256.00 |

---

## 3. Reusable Test Data

### 3.1 Main Applicants

| ID | Name | ID Number | DOB | Cell | Email |
|---|---|---|---|---|---|
| APP-A | Johannes Shikongo | 85061500001 | 1985-06-15 | 0812345678 | johannes.shikongo@test.com |
| APP-B | Maria Nakamhela | 92030800002 | 1992-03-08 | 0813456789 | maria.nakamhela@test.com |
| APP-C | Samuel Hamutenya | 78112200003 | 1978-11-22 | 0814567890 | samuel.hamutenya@test.com |

### 3.2 Spouses

| Name | ID Number | DOB |
|---|---|---|
| Anna Shikongo | 88041500011 | 1988-04-15 |
| Peter Nakamhela | 87091200012 | 1987-09-12 |
| Grace Hamutenya | 80052700013 | 1980-05-27 |

### 3.3 Children

| Name | ID/Cert Number | DOB | Gender |
|---|---|---|---|
| Tomas Shikongo | 15030400021 | 2015-03-04 | Male |
| Lena Shikongo | 17080900022 | 2017-08-09 | Female |
| Dina Nakamhela | 18121500023 | 2018-12-15 | Female |
| Abel Hamutenya | 12060200024 | 2012-06-02 | Male |
| Ruth Hamutenya | 10110700025 | 2010-11-07 | Female |
| Noah Hamutenya | 20030100026 | 2020-03-01 | Male |

### 3.4 Parents

| Name | ID Number | DOB | Age (2026) | Age Band |
|---|---|---|---|---|
| Ezekiel Shikongo (Father) | 62011500031 | 1962-01-15 | 64 | **64–74** |
| Selma Shikongo (Mother) | 65050800032 | 1965-05-08 | 60 | **Under 64** |
| Martin Nakamhela (Father-in-law) | 58091200033 | 1958-09-12 | 67 | **64–74** |
| Frieda Nakamhela (Mother-in-law) | 63030400034 | 1963-03-04 | 63 | **Under 64** |

### 3.5 Extended Family Members

| Name | ID Number | DOB | Age (2026) | Relationship | Age Band |
|---|---|---|---|---|---|
| Thomas Shikongo (Brother) | 90050600041 | 1990-05-06 | 35 | Brother | **20–64** |
| Emma Shikongo (Sister) | 93071800042 | 1993-07-18 | 32 | Sister | **20–64** |
| Hanna Shikongo (Grandmother) | 52031200043 | 1952-03-12 | 74 | Grandmother | **65–74** |
| Junior Shikongo (Nephew) | 11100500044 | 2011-10-05 | 14 | Nephew | **Under 19** |

### 3.6 Beneficiaries

| Name | ID Number | Relationship |
|---|---|---|
| Ndapanda Shikongo | 88091000051 | Spouse |
| Lisa Nakamhela | 70042200052 | Mother |
| Erica Hamutenya | 82060300053 | Sister |

### 3.7 Banking Details

| ID | Account Holder | Bank | Branch | Branch Code | Account Number | Account Type | Deduction Date |
|---|---|---|---|---|---|---|---|
| BANK-1 | Johannes Shikongo | Nedbank | MAIN BRANCH | 500 | 1234567890 | Current | 1st |
| BANK-2 | Maria Nakamhela | Bank Windhoek | WERNHIL | 501 | 9876543210 | Savings | 15th |
| BANK-3 | Samuel Hamutenya | First National Bank | SWAKOPMUND | 509 | 5555666677 | Savings | 26th |

### 3.8 Consultant Details

| Name | Staff Code | Namfisa Registered |
|---|---|---|
| John Smith | JDS001 | Yes |
| Mary Brown | MBR002 | No |

---

## 4. Test Cases

---

### TC-FC-001 — Individual Plan Only (Simple)

**Purpose:** Verify the simplest possible application — Option A, single policy.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | individual_plan | ✅ true |
| Plan Selection | family_plan | false |
| Plan Selection | parents_plan | false |
| Plan Selection | extended_plan | false |
| Plan Selection | individual_cover | 10000 |
| Plan Selection | staff_application | no |
| Financial Needs | product_explained | yes |
| Financial Needs | have_dependents | no |
| Financial Needs | can_afford | yes |
| Beneficiary | relationship | spouse |
| Beneficiary | id_number | 88091000051 |
| Beneficiary | surname | SHIKONGO |
| Beneficiary | first_name | NDAPANDA |
| Beneficiary | cell | 0819900001 |
| Payment | account_holder | Johannes Shikongo |
| Payment | source_of_funds | Salary |
| Payment | bank | Nedbank |
| Payment | branch | 500 |
| Payment | account_number | 1234567890 |
| Payment | account_type | current |
| Payment | deduction_date | 1 |
| Consultant | consultant_name | John Smith |
| Consultant | staff_code | JDS001 |
| Consultant | namfisa_registered | yes |
| Consultant | namfisa_license | NFSA-1234 |
| Declaration | correspondence | email |
| Declaration | confirm | ✅ true |
| Declaration | date | 2026-03-13 |
| Applicant | APP-A (Johannes Shikongo) | |
| Address (Postal) | P O BOX 1234, Windhoek | |

**Expected Premium:** N$39.00/month (Individual N$10,000)  
**Expected Policies Generated:** 1 (Individual, N$10,000)

**Expected CSV (Standard export — 1 row):**
| Column | Value |
|---|---|
| plan | INDIVIDUAL |
| cover_amount_a | 10000 |
| cover_amount_b | 0 |
| cover_amount_c | 0 |
| spouse_surname | *(empty)* |
| father_surname | *(empty)* |
| mother_surname | *(empty)* |

**Pass Criteria:**
- [ ] Premium displays N$39.00 on form
- [ ] 1 policy generated
- [ ] CSV: 1 row, plan = INDIVIDUAL, cover_amount_a = 10000
- [ ] CSV: spouse, children, and all parent columns are empty
- [ ] CSV: applicant details match KYC identity data

---

### TC-FC-002 — Family Plan with Spouse and Children

**Purpose:** Verify Option B with spouse and 2 children.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | family_plan | ✅ true |
| Plan Selection | individual_plan | false |
| Plan Selection | parents_plan | false |
| Plan Selection | extended_plan | false |
| Plan Selection | family_cover | 20000 |
| Plan Selection | staff_application | no |
| Financial Needs | product_explained | yes |
| Financial Needs | have_dependents | yes |
| Financial Needs | can_afford | yes |
| Family Members | include_spouse | ✅ true |
| Family Members | spouse_initials | A |
| Family Members | spouse_first_name | Anna |
| Family Members | spouse_surname | Shikongo |
| Family Members | spouse_id_passport | 88041500011 |
| Family Members | spouse_date_of_birth | 1988-04-15 |
| Family Members | has_children | ✅ true |
| Children [0] | first_name | Tomas |
| Children [0] | surname | Shikongo |
| Children [0] | id_number | 15030400021 |
| Children [0] | date_of_birth | 2015-03-04 |
| Children [0] | gender | male |
| Children [1] | first_name | Lena |
| Children [1] | surname | Shikongo |
| Children [1] | id_number | 17080900022 |
| Children [1] | date_of_birth | 2017-08-09 |
| Children [1] | gender | female |
| Beneficiary | (use BANK-1 beneficiary) | |
| Payment | (use BANK-1) | |
| Consultant | (use John Smith) | |
| Applicant | APP-A (Johannes Shikongo) | |

**Expected Premium:** N$104.00/month (Family N$20,000)  
**Expected Policies Generated:** 1 (Family, N$20,000)

**Expected CSV (Standard export — 1 row):**
| Column | Value |
|---|---|
| plan | FAMILY |
| cover_amount_a | 0 |
| cover_amount_b | 20000 |
| cover_amount_c | 0 |
| spouse_surname | SHIKONGO |
| spouse_firstname | ANNA |
| spouse_id | 88041500011 |
| child_surname | SHIKONGO |
| child_firstname | TOMAS |
| child_2_surname | SHIKONGO |
| child_2_firstname | LENA |
| father_surname | *(empty)* |
| mother_surname | *(empty)* |

**Pass Criteria:**
- [ ] Premium displays N$104.00 on form
- [ ] 1 policy generated
- [ ] CSV: 1 row, plan = FAMILY, cover_amount_b = 20000
- [ ] CSV: spouse details populated
- [ ] CSV: children in child_surname / child_2_surname columns
- [ ] CSV: parent columns (father_surname, etc.) are empty
- [ ] CSV: cover_amount_a and cover_amount_c are 0

---

### TC-FC-003 — Parents Plan (Both Parents Under 64)

**Purpose:** Verify Option C with father and mother, both under 64. Cover split evenly across both parents.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | parents_plan | ✅ true |
| Plan Selection | individual_plan | false |
| Plan Selection | family_plan | false |
| Plan Selection | extended_plan | false |
| Plan Selection | staff_application | no |
| Financial Needs | have_dependents | no |
| Parents Details | overall_cover_amount | 20000 |
| Parents Details | include_father | ✅ true |
| Parents Details | father_first_name | Ezekiel |
| Parents Details | father_surname | Shikongo |
| Parents Details | father_id_number | 62011500031 |
| Parents Details | father_date_of_birth | 1962-01-15 |
| Parents Details | father_age_band | **64_to_74** *(age = 64)* |
| Parents Details | include_mother | ✅ true |
| Parents Details | mother_first_name | Selma |
| Parents Details | mother_surname | Shikongo |
| Parents Details | mother_id_number | 65050800032 |
| Parents Details | mother_date_of_birth | 1965-05-08 |
| Parents Details | mother_age_band | under_64 *(age = 60)* |
| Parents Details | include_father_in_law | false |
| Parents Details | include_mother_in_law | false |
| Beneficiary | (use standard beneficiary) | |
| Payment | (use BANK-1) | |
| Consultant | (use John Smith) | |
| Applicant | APP-A (Johannes Shikongo) | |

**Expected Premium breakdown (N$20,000 split: Father N$10,000, Mother N$10,000):**
- Father (age 64, age band 64–74): N$127.00
- Mother (age 60, age band under 64): N$55.00
- **Total: N$182.00/month**

**Expected Policies Generated:** 2 (one per parent)

**Expected CSV (Standard export — 2 rows):**

Row 1 (Father policy):
| Column | Value |
|---|---|
| plan | PARENTS |
| cover_amount_a | 0 |
| cover_amount_b | 0 |
| cover_amount_c | 10000 |
| spouse_surname | *(empty)* |
| child_surname | *(empty)* |
| father_surname | SHIKONGO |
| father_firstname | EZEKIEL |
| mother_surname | SHIKONGO |
| mother_firstname | SELMA |

Row 2 (Mother policy):
| Column | Value |
|---|---|
| plan | PARENTS |
| cover_amount_c | 10000 |
| father_surname | SHIKONGO |
| mother_surname | SHIKONGO |

**Pass Criteria:**
- [ ] Premium displays N$182.00/month on form
- [ ] Breakdown shows Father N$127.00, Mother N$55.00
- [ ] 2 policies generated
- [ ] CSV: 2 rows both with plan = PARENTS
- [ ] CSV: spouse and children columns are empty on both rows
- [ ] CSV: father and mother details populated on both rows

---

### TC-FC-004 — Extended Family Plan (2 Members)

**Purpose:** Verify Option D with 2 extended family members, different age bands.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | extended_plan | ✅ true |
| Plan Selection | individual_plan | false |
| Plan Selection | family_plan | false |
| Plan Selection | parents_plan | false |
| Plan Selection | staff_application | no |
| Extended Members [0] | first_name | Thomas |
| Extended Members [0] | surname | Shikongo |
| Extended Members [0] | id_number | 90050600041 |
| Extended Members [0] | date_of_birth | 1990-05-06 |
| Extended Members [0] | relationship | brother |
| Extended Members [0] | gender | male |
| Extended Members [0] | cover_amount | 10000 |
| Extended Members [1] | first_name | Hanna |
| Extended Members [1] | surname | Shikongo |
| Extended Members [1] | id_number | 52031200043 |
| Extended Members [1] | date_of_birth | 1952-03-12 |
| Extended Members [1] | relationship | grandmother |
| Extended Members [1] | gender | female |
| Extended Members [1] | cover_amount | 10000 |
| Beneficiary | (use standard beneficiary) | |
| Payment | (use BANK-2) | |
| Consultant | (use John Smith) | |
| Applicant | APP-B (Maria Nakamhela) | |

**Expected Premium breakdown:**
- Thomas (age 35, age band 20–64), N$10,000: N$70.00
- Hanna (age 74, age band 65–74), N$10,000: N$128.00
- **Total: N$198.00/month**

**Expected Policies Generated:** 2 (one per extended member)

**Expected CSV (Extended export — 2 rows):**

Row 1 (Thomas — primary):
| Column | Value |
|---|---|
| cover_amount | 10000 |
| member_1_relation | BROTHER |
| member_1_surname | SHIKONGO |
| member_1_first | THOMAS |
| member_2_relation | GRANDMOTHER |
| member_2_surname | SHIKONGO |
| member_2_first | HANNA |

Row 2 (Hanna — primary):
| Column | Value |
|---|---|
| cover_amount | 10000 |
| member_1_relation | GRANDMOTHER |
| member_1_surname | SHIKONGO |
| member_1_first | HANNA |
| member_2_relation | BROTHER |
| member_2_surname | SHIKONGO |
| member_2_first | THOMAS |

**Pass Criteria:**
- [ ] Premium displays N$198.00/month
- [ ] 2 extended policies generated
- [ ] CSV exported via Extended tab in date filter dialog
- [ ] CSV: 2 rows; each row rotates its primary member to member_1 position
- [ ] CSV: unique_code columns populated with policy numbers

---

### TC-FC-005 — Individual + Parents Combo (CSV Fix Verification)

**Purpose:** Verify the CSV row isolation fix — Individual row must NOT contain parent details, Parents row must NOT contain spouse/children.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | individual_plan | ✅ true |
| Plan Selection | parents_plan | ✅ true |
| Plan Selection | family_plan | false |
| Plan Selection | extended_plan | false |
| Plan Selection | individual_cover | 10000 |
| Plan Selection | staff_application | no |
| Financial Needs | have_dependents | yes |
| Parents Details | overall_cover_amount | 10000 |
| Parents Details | include_father | ✅ true |
| Parents Details | father_first_name | Ezekiel |
| Parents Details | father_surname | Shikongo |
| Parents Details | father_id_number | 62011500031 |
| Parents Details | father_date_of_birth | 1962-01-15 |
| Parents Details | father_age_band | 64_to_74 |
| Parents Details | include_mother | false |
| Parents Details | include_father_in_law | false |
| Parents Details | include_mother_in_law | false |
| Beneficiary | (standard) | |
| Payment | (use BANK-1) | |
| Consultant | (use John Smith) | |
| Applicant | APP-A (Johannes Shikongo) | |

**Expected Premium:**
- Individual N$10,000: N$39.00
- Father (age 64, 64–74 band), N$10,000: N$127.00
- **Total: N$166.00/month**

**Expected Policies Generated:** 2 (1 Individual + 1 Parents)

**Expected CSV (Standard export — 2 rows):**

Row 1 — Individual policy:
| Column | Expected |
|---|---|
| plan | INDIVIDUAL |
| cover_amount_a | 10000 |
| cover_amount_b | 0 |
| cover_amount_c | 0 |
| spouse_surname | *(MUST be empty)* |
| child_surname | *(MUST be empty)* |
| **father_surname** | ***(MUST be empty)*** |
| **mother_surname** | ***(MUST be empty)*** |

Row 2 — Parents policy:
| Column | Expected |
|---|---|
| plan | PARENTS |
| cover_amount_a | 0 |
| cover_amount_b | 0 |
| cover_amount_c | 10000 |
| spouse_surname | *(MUST be empty)* |
| child_surname | *(MUST be empty)* |
| **father_surname** | **SHIKONGO** |
| **father_firstname** | **EZEKIEL** |

**Pass Criteria:**
- [ ] 2 policies generated (Individual + Parents)
- [ ] ✅ **CSV Row 1 (Individual): father_surname, mother_surname = empty**
- [ ] ✅ **CSV Row 1 (Individual): spouse, children = empty**
- [ ] ✅ **CSV Row 2 (Parents): father_surname = SHIKONGO**
- [ ] ✅ **CSV Row 2 (Parents): cover_amount_a = 0, cover_amount_c = 10000**
- [ ] Both rows have same applicant details (name, ID, banking)

---

### TC-FC-006 — Family + Parents Combo

**Purpose:** Verify family row has spouse/children data, parents rows have parent data only. Tests the same CSV fix across 3 rows.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | family_plan | ✅ true |
| Plan Selection | parents_plan | ✅ true |
| Plan Selection | individual_plan | false |
| Plan Selection | extended_plan | false |
| Plan Selection | family_cover | 15000 |
| Plan Selection | staff_application | no |
| Family Members | include_spouse | ✅ true |
| Family Members | spouse_first_name | Anna |
| Family Members | spouse_surname | Shikongo |
| Family Members | spouse_id_passport | 88041500011 |
| Family Members | spouse_date_of_birth | 1988-04-15 |
| Family Members | has_children | false |
| Parents Details | overall_cover_amount | 10000 |
| Parents Details | include_father | ✅ true |
| Parents Details | father_first_name | Ezekiel |
| Parents Details | father_surname | Shikongo |
| Parents Details | father_id_number | 62011500031 |
| Parents Details | father_date_of_birth | 1962-01-15 |
| Parents Details | father_age_band | 64_to_74 |
| Parents Details | include_mother | ✅ true |
| Parents Details | mother_first_name | Selma |
| Parents Details | mother_surname | Shikongo |
| Parents Details | mother_id_number | 65050800032 |
| Parents Details | mother_date_of_birth | 1965-05-08 |
| Parents Details | mother_age_band | under_64 |
| Beneficiary | (standard) | |
| Payment | (use BANK-1) | |
| Applicant | APP-A | |

**Expected Premium:**
- Family N$15,000: N$78.00
- Father (64–74) N$5,000: N$63.50
- Mother (under 64) N$5,000: N$27.50
- **Total: N$169.00/month**

**Expected Policies Generated:** 3 (1 Family + 2 Parents)

**Expected CSV (Standard export — 3 rows):**

Row 1 — Family:
- plan = FAMILY, cover_amount_b = 15000
- spouse_surname = SHIKONGO ✅
- father_surname = *(empty)* ✅

Row 2 — Parents (Father policy):
- plan = PARENTS, cover_amount_c = 5000
- spouse_surname = *(empty)* ✅
- father_surname = SHIKONGO ✅

Row 3 — Parents (Mother policy):
- plan = PARENTS, cover_amount_c = 5000
- spouse_surname = *(empty)* ✅
- mother_surname = SHIKONGO ✅

**Pass Criteria:**
- [ ] 3 policies generated
- [ ] CSV: Row 1 (Family) has spouse populated, no parents
- [ ] CSV: Rows 2–3 (Parents) have father/mother populated, no spouse
- [ ] All 3 rows share same applicant/banking/consultant details

---

### TC-FC-007 — Multi-Policy Split: Individual N$40,000 (2 Policies)

**Purpose:** Verify that selecting N$40,000 Individual cover generates 2 policies (N$30,000 + N$10,000).

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | individual_plan | ✅ true |
| Plan Selection | individual_cover | 40000 |
| All others | false | |
| Payment | (use BANK-1) | |
| Applicant | APP-A | |

**Expected Premium:** N$156.00/month (N$117.00 + N$39.00)  
**Expected Policies Generated:** 2 (Individual N$30,000 + Individual N$10,000)

**Expected CSV (Standard export — 2 rows):**
- Row 1: plan = INDIVIDUAL, cover_amount_a = 30000
- Row 2: plan = INDIVIDUAL, cover_amount_a = 10000
- Both rows: same applicant data, different policy numbers

**Pass Criteria:**
- [ ] Policy split preview shows "2 policies: N$30,000 + N$10,000"
- [ ] Premium = N$156.00 on form
- [ ] CSV: 2 rows, both INDIVIDUAL, amounts sum to N$40,000
- [ ] Different policy numbers on each row

---

### TC-FC-008 — Multi-Policy Split: Individual N$75,000 (3 Policies)

**Purpose:** Verify maximum cover amount generates 3 policies.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | individual_plan | ✅ true |
| Plan Selection | individual_cover | 75000 |
| All others | false | |
| Payment | (use BANK-1) | |
| Applicant | APP-A | |

**Expected Premium:** N$292.50/month (N$117.00 + N$117.00 + N$58.50)  
**Expected Policies Generated:** 3 (N$30,000 + N$30,000 + N$15,000)

**Pass Criteria:**
- [ ] Premium = N$292.50 on form
- [ ] 3 policies generated
- [ ] CSV: 3 rows, cover amounts = 30000, 30000, 15000
- [ ] 3 distinct policy numbers

---

### TC-FC-009 — Parents Plan: Mixed Age Bands + All 4 Parent Types

**Purpose:** Verify all four parent types with mixed age bands.

**Input:**
| Section | Field | Value |
|---|---|---|
| Plan Selection | parents_plan | ✅ true |
| Parents Details | overall_cover_amount | 20000 |
| Parents Details | include_father | ✅ true |
| Parents Details | father_first_name | Ezekiel |
| Parents Details | father_surname | Shikongo |
| Parents Details | father_id_number | 62011500031 |
| Parents Details | father_date_of_birth | 1962-01-15 |
| Parents Details | father_age_band | 64_to_74 |
| Parents Details | include_mother | ✅ true |
| Parents Details | mother_first_name | Selma |
| Parents Details | mother_surname | Shikongo |
| Parents Details | mother_id_number | 65050800032 |
| Parents Details | mother_date_of_birth | 1965-05-08 |
| Parents Details | mother_age_band | under_64 |
| Parents Details | include_father_in_law | ✅ true |
| Parents Details | father_in_law_first_name | Martin |
| Parents Details | father_in_law_surname | Nakamhela |
| Parents Details | father_in_law_id_number | 58091200033 |
| Parents Details | father_in_law_date_of_birth | 1958-09-12 |
| Parents Details | father_in_law_age_band | 64_to_74 |
| Parents Details | include_mother_in_law | ✅ true |
| Parents Details | mother_in_law_first_name | Frieda |
| Parents Details | mother_in_law_surname | Nakamhela |
| Parents Details | mother_in_law_id_number | 63030400034 |
| Parents Details | mother_in_law_date_of_birth | 1963-03-04 |
| Parents Details | mother_in_law_age_band | under_64 |
| Payment | (use BANK-1) | |
| Applicant | APP-A | |

**Expected Policies Generated:** 4 (one per parent, N$5,000 each from N$20,000 split)

**Premium estimate (4 parents, N$5,000 each):**
- Father (64–74): N$63.50
- Mother (under 64): N$27.50
- Father-in-law (64–74): N$63.50
- Mother-in-law (under 64): N$27.50
- **Total: N$182.00/month**

**Pass Criteria:**
- [ ] 4 policies generated
- [ ] CSV: 4 rows, all plan = PARENTS
- [ ] Each row has father, mother, father_inlaw, mother_inlaw columns populated (all 4 parents are on every row)
- [ ] No spouse or children data on any row

---

### TC-FC-010 — All Four Plans Combined (Full Stress Test)

**Purpose:** Verify all plans A + B + C + D selected simultaneously.

**Input:**
| Plan | Cover/Selection |
|---|---|
| Individual (A) | N$10,000 |
| Family (B) | N$15,000 — spouse + 1 child |
| Parents (C) | N$10,000 — father only (under 64) |
| Extended (D) | 1 member (Thomas, age 35, N$10,000) |

**Applicant:** APP-C (Samuel Hamutenya)  
**Payment:** BANK-3

**Expected Premium:**
- Individual: N$39.00
- Family: N$78.00
- Father (under 64, N$10,000): N$55.00
- Extended (Thomas, 20–64, N$10,000): N$70.00
- **Total: N$242.00/month**

**Expected Policies Generated:** 4 (1 Individual + 1 Family + 1 Parents + 1 Extended)

**Expected Standard CSV (3 rows — A + B + C):**
- Row 1: plan = INDIVIDUAL, cover_amount_a = 10000, spouse/children/parents = empty
- Row 2: plan = FAMILY, cover_amount_b = 15000, spouse populated, parents = empty
- Row 3: plan = PARENTS, cover_amount_c = 10000, father populated, spouse/children = empty

**Expected Extended CSV (1 row — D):**
- Row 1: cover_amount = 10000, member_1 = Thomas

**Pass Criteria:**
- [ ] Premium = N$242.00 on form
- [ ] 4 policies in generated_policies repeater
- [ ] Standard CSV: 3 rows (Individual + Family + Parents)
- [ ] Extended CSV: 1 row (Extended)
- [ ] Each row contains only the data relevant to its plan type

---

### TC-FC-011 — Staff Application Flag

**Purpose:** Verify the staff_application flag can be set to "yes".

**Input:** Same as TC-FC-001 but:
| Field | Value |
|---|---|
| staff_application | **yes** |

**Pass Criteria:**
- [ ] Application submits successfully
- [ ] Staff flag is visible in submitted application detail view

---

### TC-FC-012 — Payer Different From Account Holder

**Purpose:** Verify premium payer fields when someone other than the applicant pays.

**Input:** Same as TC-FC-001 but add to Payment section:
| Field | Value |
|---|---|
| payer_different | yes |
| payer_first_name | Ndapanda |
| payer_surname | Shikongo |
| payer_id | 88091000051 |

**Expected CSV:**
| Column | Value |
|---|---|
| ppayer_surname | SHIKONGO |
| ppayer_firstname | NDAPANDA |
| ppayer_id | 88091000051 |

**Pass Criteria:**
- [ ] CSV ppayer fields reflect the different payer, not the applicant

---

### TC-FC-013 — Extended Plan with 4 Members (Maximum)

**Purpose:** Verify upper limit of 4 extended members.

**Input:**
| Member | Name | DOB | Cover | Age Band |
|---|---|---|---|---|
| 1 | Thomas Shikongo | 1990-05-06 | N$10,000 | 20–64 |
| 2 | Emma Shikongo | 1993-07-18 | N$15,000 | 20–64 |
| 3 | Hanna Shikongo | 1952-03-12 | N$5,000 | 65–74 |
| 4 | Junior Shikongo | 2011-10-05 | N$10,000 | Under 19 |

**Expected Premium:**
- Thomas (20–64, N$10k): N$70.00
- Emma (20–64, N$15k): N$105.00
- Hanna (65–74, N$5k): N$64.00
- Junior (under 19, N$10k): N$36.00
- **Total: N$275.00/month**

**Expected Policies Generated:** 4

**Pass Criteria:**
- [ ] Cannot add a 5th member (form enforces maxItems: 4)
- [ ] Premium = N$275.00
- [ ] 4 policies in extended CSV, each rotating primary member to member_1

---

### TC-FC-014 — Deduction Date Options

**Purpose:** Verify all deduction date options can be selected.

Run TC-FC-001 five additional times, changing only the deduction_date:
- 7 (7th of the month)
- 15 (15th of the month)
- 20 (20th of the month)
- 26 (26th of the month)
- last (Last day of the month)

**Pass Criteria:**
- [ ] Each option submits successfully
- [ ] CSV debit_date column reflects the correct value

---

### TC-FC-015 — Correspondence Preference: Postal

**Purpose:** Verify postal as correspondence method.

**Input:** Same as TC-FC-001 but:
| Field | Value |
|---|---|
| declaration.correspondence | postal |

**Pass Criteria:**
- [ ] Application submits successfully with postal preference recorded

---

## 5. Negative / Edge Case Tests

| # | Test | Expected behaviour |
|---|---|---|
| NEG-01 | Submit with no plan selected | Form validation prevents submission |
| NEG-02 | Individual cover without selecting individual_plan | Cover dropdown hidden (not required) |
| NEG-03 | Parent age > 74 (DOB 1948-01-01) | Premium calculator shows error; form prevents submission |
| NEG-04 | Extended member age > 74 (DOB 1948-01-01) | Error shown; cannot submit |
| NEG-05 | Spouse ID with 10 digits (invalid) | Validation error: must be exactly 11 digits |
| NEG-06 | Child DOB making child > 21 years old | Warning or validation error shown |
| NEG-07 | Add 5th extended member | Add button disabled/hidden at 4 members |
| NEG-08 | Beneficiary ID with 10 digits | Validation error |
| NEG-09 | Submit without signing declaration | Required field error |
| NEG-10 | Export CSV with no generated_policies | Application is skipped with warning in logs |

---

## 6. CSV Export Test Checklist

After running TC-FC-005 through TC-FC-010, export from the Submitted Applications page and verify:

### Standard Export (Plans A/B/C)
- [ ] Date filter dialog appears when selecting "Funeral Cover"
- [ ] Plan type radio shows "Standard" and "Extended"
- [ ] Selecting Standard exports only Individual/Family/Parents rows
- [ ] Selecting Extended exports only Extended rows
- [ ] File name format: `funeral_cover_Standard_YYYY-MM-DD.csv`
- [ ] UTF-8 BOM present (Excel opens without garbled text)
- [ ] One row per policy, not per application
- [ ] Individual rows: spouse/children/parents columns are empty
- [ ] Family rows: spouse/children populated, parents columns empty
- [ ] Parents rows: parent columns populated, spouse/children empty
- [ ] Banking details consistent across all rows from same application

### Extended Export (Plan D)
- [ ] File name format: `funeral_cover_Extended_YYYY-MM-DD.csv`
- [ ] Primary member for each policy appears in member_1 columns
- [ ] Remaining members fill member_2 / member_3 / member_4 slots
- [ ] unique_code column populated with policy number
- [ ] date_captured populated

---

## 7. Quick Reference — Namibian Test ID Numbers

All IDs follow the format `YYMMDDXXXXX` (11 digits). DOB is encoded in first 6 digits.  
Years 00–26 → 2000s. Years 27–99 → 1900s.

| Person | ID | DOB | Age (2026) |
|---|---|---|---|
| Johannes Shikongo (applicant) | 85061500001 | 1985-06-15 | 40 |
| Maria Nakamhela (applicant) | 92030800002 | 1992-03-08 | 34 |
| Samuel Hamutenya (applicant) | 78112200003 | 1978-11-22 | 47 |
| Anna Shikongo (spouse) | 88041500011 | 1988-04-15 | 37 |
| Ezekiel Shikongo (father) | 62011500031 | 1962-01-15 | 64 |
| Selma Shikongo (mother) | 65050800032 | 1965-05-08 | 60 |
| Martin Nakamhela (father-in-law) | 58091200033 | 1958-09-12 | 67 |
| Frieda Nakamhela (mother-in-law) | 63030400034 | 1963-03-04 | 63 |
| Thomas Shikongo (brother) | 90050600041 | 1990-05-06 | 35 |
| Emma Shikongo (sister) | 93071800042 | 1993-07-18 | 32 |
| Hanna Shikongo (grandmother) | 52031200043 | 1952-03-12 | 74 |
| Junior Shikongo (nephew) | 11100500044 | 2011-10-05 | 14 |
| Ndapanda Shikongo (beneficiary) | 88091000051 | 1988-09-10 | 37 |
| Tomas Shikongo (child) | 15030400021 | 2015-03-04 | 11 |
| Lena Shikongo (child) | 17080900022 | 2017-08-09 | 8 |
