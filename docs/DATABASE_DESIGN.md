# NedAccess — Database Design

**Database Engine:** Microsoft SQL Server (Azure SQL or on-premise)  
**ORM:** TypeORM (`synchronize: false` — migrations only)  
**Last Updated:** May 2026

---

## Table of Contents

1. [Overview](#1-overview)
2. [Entity Relationship Diagram](#2-entity-relationship-diagram)
3. [OPS Database — Table Reference](#3-ops-database--table-reference)
   - [Users & Profiles](#31-users--profiles)
   - [KYC & Identity](#32-kyc--identity)
   - [Products & Forms](#33-products--forms)
   - [Applications & Workflow](#34-applications--workflow)
   - [Documents & OCR](#35-documents--ocr)
   - [Notifications](#36-notifications)
   - [Agents](#37-agents)
   - [Configuration & Security](#38-configuration--security)
   - [Exports](#39-exports)
   - [Reference Data](#310-reference-data)
4. [Logs Database — Table Reference](#4-logs-database--table-reference)
5. [Key Design Decisions](#5-key-design-decisions)
6. [Index Summary](#6-index-summary)

---

## 1. Overview

The platform uses **two separate MS SQL Server databases**:

| Database | Name | TypeORM Config | Purpose |
|----------|------|---------------|---------|
| **OPS** | `verifytoday` | `config/typeorm.ops.ts` | All application, user, KYC, workflow, and configuration data |
| **Logs** | `verifytoday_logs` | `config/typeorm.logs.ts` | Immutable audit trail and API key request logs — no PII |

Both connections use TLS and connection pooling via the `mssql` driver. `synchronize: false` is enforced on both — all schema changes go through TypeORM migrations in `src/migrations/ops/` and `src/migrations/logs/`.

All primary keys are `BIGINT` (auto-increment) unless noted. All timestamps use `DATETIME2` with `GETUTCDATE()` as default.

---

## 2. Entity Relationship Diagram

```
┌─────────────────────────────────────────────────────────────────────────────────────────┐
│  OPS DATABASE (verifytoday)                                                             │
│                                                                                         │
│  ┌──────────┐    1:1    ┌───────────────┐                                               │
│  │  users   │──────────▶│ user_profiles │  (pivot/shell — data lives in normalized tables)
│  └────┬─────┘           └───────────────┘                                               │
│       │ 1:1             ┌───────────────┐                                               │
│       │─────────────────▶  identities   │  (KYC-verified personal details)             │
│       │ 1:1             └───────────────┘                                               │
│       │─────────────────▶ contact_details                                               │
│       │ 1:1             ┌───────────────┐                                               │
│       │─────────────────▶employment_details                                             │
│       │ 1:N             ┌───────────────┐                                               │
│       │─────────────────▶   addresses   │  (POSTAL / RESIDENTIAL)                      │
│       │                 └───────────────┘                                               │
│       │ 1:N             ┌───────────────┐    1:N  ┌─────────────────────┐              │
│       │─────────────────▶ kyc_sessions  │─────────▶   kyc_documents     │             │
│       │                 └──────┬────────┘         └─────────────────────┘              │
│       │                        │ 1:1  ┌──────────────────────┐                         │
│       │                        │─────▶│liveness_verifications│                         │
│       │                        │ 1:N  └──────────────────────┘                         │
│       │                        │─────▶ selfie_comparisons                               │
│       │                        │ 1:1  ┌──────────────────────┐                         │
│       │                        │─────▶│    kyc_reviews        │                        │
│       │                        │ 1:N  └──────────────────────┘                         │
│       │                        │─────▶ risk_events                                     │
│       │                                                                                 │
│       │ 1:N             ┌───────────────┐                                               │
│       │─────────────────▶ applications  │                                               │
│       │                 └──────┬────────┘                                               │
│       │                        │ 1:N  ┌────────────────────────┐                       │
│       │                        │─────▶│  application_answers   │                       │
│       │                        │ 1:N  └────────────────────────┘                       │
│       │                        │─────▶ application_section_answers                     │
│       │                        │ 1:N  ┌────────────────────────┐   1:1                 │
│       │                        │─────▶│ application_documents  │───────▶ document_ocr │
│       │                        │ 1:N  └────────────────────────┘                       │
│       │                        │─────▶ application_ocr_reviews                         │
│       │                        │ 1:1  ┌────────────────────────┐                       │
│       │                        │─────▶│  workflow_instances    │──── 1:N ──▶ workflow_events
│       │                        │ 1:N  └────────────────────────┘                       │
│       │                        │─────▶ sftp_exports                                    │
│       │                        │ 1:N                                                    │
│       │                        │─────▶ income_verifications                            │
│       │                                                                                 │
│  ┌──────────┐    1:N    ┌───────────────────┐                                          │
│  │ products │──────────▶│ form_definitions  │                                          │
│  └────┬─────┘    1:N    └───────────────────┘                                          │
│       │──────────▶ agent_form_definitions                                               │
│       │    1:N    ┌───────────────────┐                                                 │
│       │──────────▶│  product_settings │                                                 │
│       │    1:N    └───────────────────┘                                                 │
│       │──────────▶ user_product_access                                                  │
│       │──────────▶ applications                                                         │
│                                                                                         │
│  ┌───────────────────┐   ┌───────────────────┐   ┌───────────────────┐                │
│  │  notifications    │──▶│notification_deliver│   │   agent_clients   │               │
│  └───────────────────┘   └───────────────────┘   └───────────────────┘                │
│                                                                                         │
│  [Standalone config tables — no FK to users/apps]                                      │
│  system_settings  aws_config  aws_credentials  email_credentials                       │
│  sftp_configurations  api_keys  signature_templates  dropdown_values  common_passwords │
└─────────────────────────────────────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────┐
│  LOGS DATABASE (verifytoday_logs)       │
│  audit_log          (all actions)       │
│  api_key_request_logs  (third-party)    │
└─────────────────────────────────────────┘
```

---

## 3. OPS Database — Table Reference

### 3.1 Users & Profiles

---

#### `users`
Core authentication and account record. One row per registered user, agent, or admin.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK IDENTITY | No | |
| `email` | VARCHAR(255) UNIQUE | No | Login identifier |
| `username` | VARCHAR(80) | Yes | Optional display name |
| `password_hash` | VARCHAR(255) | No | bcrypt hash |
| `roles` | VARCHAR(500) | No | Comma-separated: `user`, `agent`, `ops`, `admin` |
| `paytoday_user_id` | VARCHAR(255) | Yes | Keycloak/PayToday external ID |
| `paytoday_realm` | VARCHAR(100) | Yes | Keycloak realm |
| `email_verified_at` | DATETIME2 | Yes | Null = unverified |
| `cell_phone` | VARCHAR(20) | Yes | |
| `kyc_status` | VARCHAR(20) | No | `NONE` `PENDING` `PASSED` `FAILED` — default `NONE` |
| `kyc_passed_at` | DATETIME2 | Yes | |
| `kyc_valid_until` | DATETIME2 | Yes | KYC expiry date |
| `last_kyc_session_id` | BIGINT | Yes | FK → `kyc_sessions.id` (soft ref) |
| `created_by_agent` | BIT | No | True if agent-onboarded |
| `onboarded_by_agent_id` | BIGINT | Yes | FK → `users.id` |
| `agent_number` | VARCHAR(50) UNIQUE | Yes | Assigned to agents only |
| `created_at` | DATETIME2 | No | Default `GETUTCDATE()` |
| `updated_at` | DATETIME2 | No | Auto-updated |

**Indexes:** `idx_users_email`, `idx_users_username`, `idx_users_agent_number` (unique)

---

#### `user_profiles`
Shell/pivot record for user profile. Acts as the root of the normalised profile sub-graph.

> Legacy `kyc_data` and `profile_json` columns were removed. All profile data now lives in `identities`, `addresses`, `contact_details`, and `employment_details`.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `user_id` | BIGINT PK | No | Same value as `users.id` — 1:1 |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `identities`
KYC-verified personal identity information extracted from ID documents via AWS Textract.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | BIGINT UNIQUE | No | FK → `users.id` — one identity per user |
| `kyc_session_id` | BIGINT | Yes | FK → `kyc_sessions.id` — source session |
| `title` | NVARCHAR(20) | Yes | |
| `first_name` | NVARCHAR(160) | Yes | |
| `middle_name` | NVARCHAR(160) | Yes | |
| `last_name` | NVARCHAR(160) | Yes | |
| `date_of_birth` | DATE | Yes | |
| `sex` | NVARCHAR(20) | Yes | |
| `nationality` | NVARCHAR(100) | Yes | |
| `place_of_birth` | NVARCHAR(200) | Yes | |
| `country_of_birth` | NVARCHAR(100) | Yes | |
| `residence_status` | NVARCHAR(50) | Yes | |
| `marital_status` | NVARCHAR(50) | Yes | |
| `married_in_community_of_property` | BIT | Yes | |
| `spouse_first_name` | NVARCHAR(160) | Yes | |
| `spouse_last_name` | NVARCHAR(160) | Yes | |
| `spouse_id_number` | NVARCHAR(64) | Yes | |
| `spouse_date_of_birth` | DATE | Yes | |
| `qualification_level` | NVARCHAR(50) | Yes | |
| `has_multiple_citizenships` | BIT | Yes | FATCA compliance |
| `is_us_citizen` | BIT | Yes | FATCA compliance |
| `has_foreign_tax_obligations` | BIT | Yes | |
| `compliance_details` | NVARCHAR(1000) | Yes | |
| `id_type` | NVARCHAR(50) | Yes | `ID_CARD` `PASSPORT` `DRIVER_LICENCE` |
| `id_number` | NVARCHAR(64) UNIQUE (sparse) | Yes | Unique where not null |
| `cis_number` | NVARCHAR(50) UNIQUE (sparse) | Yes | Nedbank CIS number |
| `passport_issue_date` | DATE | Yes | |
| `passport_expiry_date` | DATE | Yes | |
| `passport_issue_place` | NVARCHAR(200) | Yes | |
| `passport_issue_country` | NVARCHAR(100) | Yes | |
| `verification_source` | NVARCHAR(20) | Yes | `AWS` `AGENT` |
| `verified_at` | DATETIME2 | Yes | |
| `verified_by_agent_id` | BIGINT | Yes | FK → `users.id` (agent) |
| `confidence_score` | DECIMAL(5,2) | Yes | AWS confidence |
| `extracted_data_json` | TEXT | Yes | Raw Textract output |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Indexes:** `idx_identities_user_id` (unique), `idx_identities_kyc_session`, `idx_identities_id_number` (sparse unique), `IX_identities_cis_number` (sparse)

---

#### `addresses`
Residential and postal addresses. One user can have multiple addresses (POSTAL + RESIDENTIAL).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | BIGINT | No | FK → `users.id` |
| `address_type` | NVARCHAR(20) | No | `POSTAL` `RESIDENTIAL` |
| `unit_number` | NVARCHAR(50) | Yes | |
| `building_name` | NVARCHAR(100) | Yes | |
| `street_number` | NVARCHAR(50) | Yes | |
| `street_name` | NVARCHAR(200) | Yes | |
| `address_line_1` | NVARCHAR(200) | Yes | |
| `address_line_2` | NVARCHAR(200) | Yes | |
| `suburb` | NVARCHAR(100) | Yes | |
| `city` | NVARCHAR(100) | No | |
| `region` | NVARCHAR(100) | No | |
| `postal_code` | NVARCHAR(20) | Yes | |
| `country` | NVARCHAR(100) | No | |
| `is_primary` | BIT | No | Default `0` |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Indexes:** `idx_addresses_user_id`, `idx_addresses_type`

---

#### `contact_details`
Communication preferences and contact info. One row per user (1:1).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | BIGINT UNIQUE | No | FK → `users.id` |
| `mobile_country_code` | NVARCHAR(10) | Yes | |
| `mobile_number` | NVARCHAR(40) | Yes | |
| `email` | NVARCHAR(255) | Yes | Contact email (may differ from login email) |
| `allow_email` | BIT | No | POPIA marketing consent |
| `allow_sms` | BIT | No | |
| `allow_phone` | BIT | No | |
| `allow_direct_mail` | BIT | No | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `employment_details`
Employment and income information. One row per user (1:1).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | BIGINT UNIQUE | No | FK → `users.id` |
| `employment_status` | NVARCHAR(50) | Yes | |
| `occupation` | NVARCHAR(200) | Yes | |
| `employer_name` | NVARCHAR(200) | Yes | |
| `income_frequency` | NVARCHAR(20) | Yes | `monthly` `weekly` etc. |
| `total_monthly_income` | DECIMAL(18,2) | Yes | |
| `married_in_community_of_property` | BIT | No | |
| `srcfunds_salary` | BIT | No | Source of funds flags |
| `srcfunds_business` | BIT | No | |
| `srcfunds_investment` | BIT | No | |
| `srcfunds_pension` | BIT | No | |
| `srcfunds_other` | BIT | No | |
| `srcfunds_other_description` | NVARCHAR(500) | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

### 3.2 KYC & Identity

---

#### `kyc_sessions`
One row per KYC or liveness verification attempt.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | BIGINT | No | FK → `users.id` |
| `session_id` | NVARCHAR(240) UNIQUE (sparse) | Yes | AWS session token |
| `kind` | NVARCHAR(20) | No | `KYC` `LIVENESS` — default `KYC` |
| `document_type` | NVARCHAR(50) | Yes | `ID_CARD` `PASSPORT` `DRIVER_LICENCE` — default `ID_CARD` |
| `status` | NVARCHAR(40) | No | `CREATED` `PROCESSING` `PASSED` `FAILED` `PENDING_REVIEW` `EXPIRED` |
| `selfie_doc_id` | BIGINT | Yes | FK → `kyc_documents.id` |
| `id_front_doc_id` | BIGINT | Yes | FK → `kyc_documents.id` |
| `id_back_doc_id` | BIGINT | Yes | FK → `kyc_documents.id` |
| `id_hold_doc_id` | BIGINT | Yes | FK → `kyc_documents.id` (selfie holding ID) |
| `verification_method` | NVARCHAR(50) | Yes | `AWS_AUTOMATED` `AGENT_MANUAL` |
| `agent_verified_by` | BIGINT | Yes | FK → `users.id` |
| `expires_at` | DATETIME2 | Yes | |
| `processed_at` | DATETIME2 | Yes | |
| `notes` | NVARCHAR(2000) | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Indexes:** `idx_kyc_sessions_user_id`, `idx_kyc_sessions_session_id` (unique sparse), `idx_kyc_sessions_status`

---

#### `kyc_documents`
Raw document images and files captured during a KYC session. Supports both DB blob and S3 path storage.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | BIGINT | No | FK → `users.id` |
| `kyc_session_id` | BIGINT | Yes | FK → `kyc_sessions.id` |
| `doc_key` | NVARCHAR(100) | No | e.g. `selfie`, `id_front`, `id_back` |
| `file_content` | VARBINARY(MAX) | Yes | DB storage (legacy/fallback) |
| `file_path` | NTEXT | Yes | S3 key or local path |
| `mime_type` | NVARCHAR(100) | No | |
| `size_bytes` | BIGINT | No | |
| `capture_metadata` | NVARCHAR(MAX) | Yes | JSON: device, capture settings |
| `created_at` | DATETIME2 | No | |

**Indexes:** `idx_kyc_documents_user_id`, `idx_kyc_documents_session_id`, `idx_kyc_documents_doc_key`

---

#### `liveness_verifications`
AWS Rekognition Face Liveness result for a KYC session. One row per session (1:1).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `kyc_session_id` | BIGINT UNIQUE | No | FK → `kyc_sessions.id` |
| `aws_session_id` | NVARCHAR(240) | Yes | AWS Rekognition session |
| `status` | NVARCHAR(40) | No | `SUCCEEDED` `FAILED` `IN_PROGRESS` `EXPIRED` |
| `confidence_score` | DECIMAL(5,2) | Yes | |
| `confidence_threshold` | DECIMAL(5,2) | Yes | Configurable threshold at time of check |
| `reference_image_s3_key` | NVARCHAR(500) | Yes | S3 key for liveness reference frame |
| `selfie_similarity` | DECIMAL(5,2) | Yes | |
| `id_front_similarity` | DECIMAL(5,2) | Yes | |
| `liveness_metadata` | NVARCHAR(MAX) | Yes | JSON: full AWS response |
| `verified_at` | DATETIME2 | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `selfie_comparisons`
AWS Rekognition face comparison results (selfie vs each ID photo).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `kyc_session_id` | BIGINT | No | FK → `kyc_sessions.id` |
| `compared_to` | VARCHAR(20) | No | `id_front` `id_back` `id_hold` |
| `similarity` | DECIMAL(5,2) | No | Rekognition similarity score |
| `threshold` | DECIMAL(5,2) | No | Configured threshold at time of check |
| `passed` | BIT | No | `similarity >= threshold` |
| `quality` | JSON | Yes | AWS quality metrics |

**Index:** `idx_selfie_session_comp` on `kyc_session_id`

---

#### `kyc_reviews`
Manual Ops review record for a KYC session that could not be auto-approved.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `kyc_session_id` | BIGINT UNIQUE | No | FK → `kyc_sessions.id` — one review per session |
| `reviewer_id` | BIGINT | Yes | FK → `users.id` (Ops user) |
| `review_status` | NVARCHAR(40) | No | `PENDING` `APPROVED` `REJECTED` `ESCALATED` |
| `review_type` | NVARCHAR(100) | No | Classification of review reason |
| `risk_level` | NVARCHAR(40) | Yes | `LOW` `MEDIUM` `HIGH` `CRITICAL` |
| `review_notes` | TEXT | Yes | |
| `decision_reason` | TEXT | Yes | |
| `reviewed_at` | DATETIME2 | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `risk_events`
Security/risk events detected during KYC processing (e.g. face mismatch, duplicate ID).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `kyc_session_id` | BIGINT | No | FK → `kyc_sessions.id` (CASCADE delete) |
| `event_type` | NVARCHAR(50) | No | |
| `risk_level` | NVARCHAR(20) | No | |
| `risk_score` | DECIMAL(5,2) | Yes | |
| `description` | NVARCHAR(MAX) | Yes | |
| `source` | NVARCHAR(100) | Yes | Service that raised the event |
| `metadata` | NVARCHAR(MAX) | Yes | JSON |
| `resolved` | BIT | No | Default `0` |
| `resolved_at` | DATETIME2 | Yes | |
| `resolved_by` | BIGINT | Yes | FK → `users.id` |
| `created_at` | DATETIME2 | No | |

---

### 3.3 Products & Forms

---

#### `products`
Financial products available on the platform (e.g. Personal Loan, Funeral Cover).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `key_slug` | VARCHAR(120) UNIQUE | No | Machine identifier e.g. `personal_loan`, `nedbank_funeral` |
| `name` | VARCHAR(160) | No | Display name |
| `description` | TEXT | Yes | |
| `short_description` | VARCHAR(500) | Yes | |
| `show_in_listing` | BIT | No | Default `1` |
| `target_audience` | VARCHAR(20) | No | `both` `user` `agent` |
| `is_active` | BIT | No | Default `1` |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Index:** `idx_products_key_slug` (unique)

---

#### `form_definitions`
JSON-schema-driven form definition for a product. Multiple versions can exist; only one should be `is_active = 1` per product.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `product_id` | BIGINT | No | FK → `products.id` |
| `version` | INT | No | Incremented per product |
| `title` | VARCHAR(255) | Yes | |
| `description` | TEXT | Yes | |
| `json_schema` | TEXT | No | Full form definition JSON |
| `is_active` | BIT | No | Default `1` |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Index:** `idx_form_product` on `product_id`

---

#### `agent_form_definitions`
Agent-specific form variant per product. Separate from user-facing `form_definitions`.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | INT PK | No | |
| `product_id` | BIGINT | No | FK → `products.id` (CASCADE) |
| `version` | INT | No | Default `1` |
| `json_schema` | NVARCHAR(MAX) | No | |
| `is_active` | BIT | No | Default `1` |
| `title` | NVARCHAR(200) | Yes | |
| `description` | NVARCHAR(1000) | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Indexes:** unique on `[product_id, version]`, `[is_active]`

---

#### `product_settings`
Key-value configuration per product (e.g. thresholds, feature toggles specific to a product).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `product_id` | BIGINT | No | FK → `products.id` |
| `setting_key` | VARCHAR(100) | No | |
| `setting_value` | NVARCHAR(MAX) | No | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Index:** unique on `[product_id, setting_key]`

---

#### `user_product_access`
Explicit per-user access grants to products. Used when a product is not publicly available.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | BIGINT | No | FK → `users.id` (CASCADE) |
| `product_id` | BIGINT | No | FK → `products.id` (CASCADE) |
| `granted_by` | BIGINT | Yes | FK → `users.id` (SET NULL) |
| `granted_at` | DATETIME2 | No | |

---

### 3.4 Applications & Workflow

---

#### `applications`
Root record for a product application. **Does not store application state** — state lives in `workflow_instances`.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | VARCHAR(64) | No | Owner user ID |
| `product_id` | BIGINT | No | FK → `products.id` |
| `computed_snapshot` | TEXT | Yes | Cached JSON of all form answers at submission |
| `api_metadata` | TEXT | Yes | JSON from external API calls (orchestration) |
| `created_by_agent_id` | BIGINT | Yes | FK → `users.id` — set if agent-created |
| `application_type` | VARCHAR(10) | No | `USER` `AGENT` — default `USER` |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

> **Note:** The `status` enum column was removed. All state management is via `workflow_instances.current_state`.

**Indexes:** `idx_app_user`, `idx_app_product`, `idx_app_created_by_agent`, `idx_app_type`

---

#### `application_answers`
Individual field answers for an application. Keyed by `section.field` format.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `application_id` | BIGINT | No | FK → `applications.id` |
| `field_key` | VARCHAR(120) | No | Format: `section_key.field_key` |
| `field_value` | TEXT | Yes | Serialized string |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Index:** `idx_answer_app` on `application_id`

---

#### `application_section_answers`
Section-level answer snapshots. Stores the full JSON payload for a completed form section.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `application_id` | BIGINT | No | FK → `applications.id` |
| `section_key` | VARCHAR(120) | No | Matches form definition section key |
| `section_data` | TEXT | No | JSON blob of all section answers |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Index:** `idx_section_app` on `application_id`

---

#### `workflow_instances`
State machine instance for an application. Defines the current workflow state.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | INT PK | No | |
| `product_key` | NVARCHAR(100) | No | Matches `products.key_slug` |
| `application_id` | INT | Yes | FK → `applications.id` |
| `user_id` | NVARCHAR(255) | Yes | |
| `current_state` | NVARCHAR(50) | No | Product-defined state string |
| `context_json` | TEXT | Yes | Additional state context data |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

> States are not a fixed enum. Each product defines its valid states in a workflow JSON config file (e.g. `PersonalLoan.json`).

---

#### `workflow_events`
Immutable log of all state transitions for a workflow instance.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | INT PK | No | |
| `workflow_instance_id` | INT | No | FK → `workflow_instances.id` (CASCADE) |
| `from_state` | NVARCHAR(50) | No | |
| `to_state` | NVARCHAR(50) | No | |
| `action` | NVARCHAR(50) | Yes | Trigger action name |
| `actor_id` | NVARCHAR(255) | Yes | User or system that triggered the transition |
| `actor_roles_json` | TEXT | Yes | JSON array of actor's roles at time of action |
| `snapshot_json` | TEXT | Yes | Snapshot of application data at transition |
| `created_at` | DATETIME2 | No | |

---

#### `income_verifications`
Result of bank statement or payslip income analysis (via Textract). Linked to an application.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `application_id` | BIGINT | Yes | FK → `applications.id` |
| `agent_application_id` | BIGINT | Yes | Alternative FK for agent-created apps |
| `document_ocr_id` | BIGINT | Yes | FK → `document_ocr.id` |
| `income_type` | VARCHAR(20) | Yes | `PAYSLIP` `BANK_STATEMENT` |
| `declared_income` | DECIMAL(18,2) | Yes | What the applicant declared |
| `extracted_average` | DECIMAL(18,2) | Yes | Average income from OCR analysis |
| `variance_percent` | DECIMAL(5,2) | Yes | % difference declared vs extracted |
| `monthly_credits` | NVARCHAR(MAX) | Yes | JSON: monthly credit totals |
| `detected_bank` | NVARCHAR(50) | Yes | Bank name detected from statement |
| `name_match_status` | NVARCHAR(20) | Yes | `MATCH` `MISMATCH` `INCONCLUSIVE` |
| `declared_name` | NVARCHAR(200) | Yes | |
| `extracted_name` | NVARCHAR(200) | Yes | Name on document |
| `status` | NVARCHAR(20) | No | `PENDING` `APPROVED` `REJECTED` `FLAGGED` |
| `flags` | NVARCHAR(MAX) | Yes | JSON array of raised flags |
| `raw_table_data` | NVARCHAR(MAX) | Yes | Raw Textract table output |
| `all_transactions` | NVARCHAR(MAX) | Yes | JSON: all detected transactions |
| `review_notes` | NVARCHAR(MAX) | Yes | |
| `reviewed_by` | BIGINT | Yes | FK → `users.id` |
| `reviewed_at` | DATETIME2 | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

### 3.5 Documents & OCR

---

#### `application_documents`
Files uploaded and attached to an application. Supports DB blob and S3 path storage.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `application_id` | BIGINT | No | FK → `applications.id` |
| `doc_key` | NVARCHAR(240) | No | Document type identifier |
| `file_path` | NTEXT | Yes | S3 key or local path |
| `mime_type` | NVARCHAR(200) | No | |
| `size_bytes` | BIGINT | No | |
| `file_content` | VARBINARY | Yes | DB blob (legacy/small files) |
| `created_at` | DATETIME2 | No | |

**Index:** `idx_doc_app` on `application_id`

---

#### `document_ocr`
AWS Textract OCR job result for an application document.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `application_document_id` | BIGINT | No | FK → `application_documents.id` |
| `doc_key` | VARCHAR(50) | Yes | Document type |
| `application_id` | BIGINT | Yes | Denormalised FK → `applications.id` |
| `textract_mode` | VARCHAR(20) | No | `DETECT_TEXT` `ANALYZE_DOCUMENT` `ANALYZE_ID` `QUERIES` |
| `status` | VARCHAR(20) | No | `PENDING` `PROCESSING` `COMPLETED` `FAILED` |
| `job_id` | VARCHAR(100) | Yes | AWS Textract async job ID |
| `queries` | JSON | Yes | Array of `{alias, text}` query definitions |
| `query_results` | JSON | Yes | Map of alias → `{text, confidence}` |
| `page_count` | INT | Yes | |
| `text` | TEXT | Yes | Full raw text extraction |
| `kv_pairs` | JSON | Yes | Key-value pairs from ANALYZE_DOCUMENT |
| `features` | JSON | Yes | Form/table features from Textract |
| `error_message` | TEXT | Yes | |
| `processed_at` | DATETIME2 | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Indexes:** `idx_dococr_doc` on `application_document_id`, `idx_document_ocr_status`

---

#### `application_ocr_reviews`
Ops admin review of an OCR result — approve, reject, or correct the extracted data.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `application_id` | BIGINT | No | |
| `document_ocr_id` | BIGINT | No | FK → `document_ocr.id` |
| `review_status` | NVARCHAR(20) | No | `PENDING` `APPROVED` `REJECTED` `CORRECTED` |
| `confidence_score` | DECIMAL(5,2) | Yes | |
| `reviewer_id` | BIGINT | Yes | FK → `users.id` |
| `review_notes` | NVARCHAR(MAX) | Yes | |
| `original_data` | NVARCHAR(MAX) | Yes | JSON snapshot of raw OCR output |
| `corrected_data` | NVARCHAR(MAX) | Yes | JSON of human-corrected values |
| `reviewed_at` | DATETIME2 | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

### 3.6 Notifications

---

#### `notifications`
Notification records (email, SMS, in-app) pending delivery.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `user_id` | VARCHAR(64) | No | Recipient user |
| `type` | VARCHAR(50) | No | Notification type code |
| `title` | VARCHAR(255) | No | |
| `message` | TEXT | No | |
| `priority` | VARCHAR(20) | No | `LOW` `NORMAL` `HIGH` — default `NORMAL` |
| `status` | VARCHAR(20) | No | `PENDING` `SENT` `FAILED` `READ` |
| `scheduled_at` | DATETIME2 | Yes | Null = send immediately |
| `sent_at` | DATETIME2 | Yes | |
| `read_at` | DATETIME2 | Yes | |
| `metadata` | TEXT | Yes | JSON |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Index:** `idx_notification_user`

---

#### `notification_deliveries`
Per-channel delivery attempt record. Multiple deliveries per notification.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `notification_id` | BIGINT | No | FK → `notifications.id` |
| `delivery_method` | VARCHAR(50) | No | `email` `sms` `in_app` |
| `delivery_address` | VARCHAR(255) | No | Email / phone number / user ID |
| `status` | VARCHAR(20) | No | `PENDING` `DELIVERED` `FAILED` |
| `attempts` | INT | No | Default `0` |
| `max_attempts` | INT | No | Default `3` |
| `last_attempt_at` | DATETIME2 | Yes | |
| `delivered_at` | DATETIME2 | Yes | |
| `error_message` | TEXT | Yes | |
| `external_id` | VARCHAR(255) | Yes | SendGrid message ID etc. |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

### 3.7 Agents

---

#### `agent_clients`
Relationship linking an agent user to a client. Auto-created when an agent submits their first application for a client. Supports multiple agents per client.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | INT PK | No | |
| `agent_id` | BIGINT | No | FK → `users.id` (CASCADE) |
| `client_name` | NVARCHAR(200) | No | |
| `client_email` | NVARCHAR(255) | No | |
| `client_phone` | NVARCHAR(20) | Yes | |
| `client_id_number` | NVARCHAR(100) | Yes | |
| `notes` | NVARCHAR(500) | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Index:** unique on `[agent_id, client_email]`

---

### 3.8 Configuration & Security

---

#### `system_settings`
Platform-wide key-value configuration (feature flags, API URLs, operational toggles).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `setting_key` | NVARCHAR(100) UNIQUE | No | |
| `setting_value` | NVARCHAR(MAX) | Yes | |
| `value_type` | NVARCHAR(20) | No | `string` `number` `boolean` `json` |
| `description` | NVARCHAR(500) | Yes | |
| `is_sensitive` | BIT | No | Redacted in API responses if true |
| `category` | NVARCHAR(50) | Yes | Grouping label |
| `updated_by` | NVARCHAR(255) | Yes | Admin user who last changed value |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `aws_config`
AWS service configuration (regions, bucket names, confidence thresholds). Same structure as `system_settings` but AWS-specific.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `config_key` | NVARCHAR(100) UNIQUE | No | |
| `config_value` | NVARCHAR(MAX) | Yes | |
| `value_type` | NVARCHAR(20) | No | `string` `number` `boolean` `json` |
| `description` | NVARCHAR(500) | Yes | |
| `is_sensitive` | BIT | No | |
| `category` | NVARCHAR(50) | Yes | e.g. `rekognition`, `textract`, `s3` |
| `updated_by` | NVARCHAR(255) | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `aws_credentials`
AWS IAM credentials stored per service context (e.g. separate creds for Textract vs S3).

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `name` | VARCHAR(255) | Yes | Descriptive name |
| `access_key_id` | VARCHAR(255) | No | |
| `secret_access_key` | VARCHAR(512) | No | Encrypted at application layer |
| `region` | VARCHAR(50) | No | |
| `service` | VARCHAR(100) | No | e.g. `s3`, `textract`, `rekognition` |
| `is_active` | BIT | No | Default `1` |
| `rotated_at` | DATETIME2 | Yes | Last key rotation date |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `email_credentials`
Email provider credentials (SendGrid). Supports multiple named configurations.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `name` | VARCHAR(255) UNIQUE | No | |
| `api_key` | VARCHAR(512) | No | Encrypted with `sealSecret()` |
| `from_email` | VARCHAR(255) | No | |
| `from_name` | VARCHAR(255) | No | |
| `provider` | VARCHAR(50) | No | `sendgrid` — default |
| `is_active` | BIT | No | Only one should be active |
| `validated_at` | DATETIME2 | Yes | Last successful connection test |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `api_keys`
API keys for third-party integrations (RPA, partner systems). Key is stored hashed.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `name` | NVARCHAR(255) | No | Human-readable label |
| `key_hash` | NVARCHAR(255) UNIQUE | No | SHA-256 hash of full key |
| `key_prefix` | NVARCHAR(20) | No | First chars (for identification) |
| `scopes` | NVARCHAR(MAX) | No | JSON array of permission scopes |
| `is_active` | BIT | No | Default `1` |
| `last_used_at` | DATETIME2 | Yes | |
| `expires_at` | DATETIME2 | Yes | Null = no expiry |
| `created_by` | NVARCHAR(64) | Yes | Admin user ID |
| `revoked_at` | DATETIME2 | Yes | |
| `revoked_by` | NVARCHAR(64) | Yes | |
| `revoked_reason` | NVARCHAR(MAX) | Yes | |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Indexes:** `idx_api_keys_key_hash` (unique), `idx_api_keys_is_active`, `idx_api_keys_created_by`

---

#### `signature_templates`
HTML templates for e-signature blocks, keyed by product and document type.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `product_key` | VARCHAR(50) | No | |
| `template_key` | VARCHAR(50) | No | |
| `doc_key` | VARCHAR(50) | No | Target document type |
| `template_html` | TEXT | No | Handlebars HTML |
| `required_fields` | TEXT | Yes | JSON array of required field keys |
| `is_active` | BIT | No | Default `1` |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

**Indexes:** composite on `[product_key, is_active]`, unique on `[product_key, template_key]`

---

#### `common_passwords`
Blocklist of common/weak passwords. Checked at registration and password change.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `password_text` | VARCHAR(255) | No | Plain text (not sensitive — these are known-bad values) |
| `password_length` | INT | No | Pre-computed length for fast filtering |
| `created_at` | DATETIME2 | No | |

**Indexes:** `IX_common_passwords_password_text`, `idx_common_passwords_length`

---

### 3.9 Exports

---

#### `sftp_configurations`
SFTP target configurations for automated application data exports.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `name` | NVARCHAR(100) UNIQUE | No | |
| `product_key` | NVARCHAR(100) | Yes | Scope to a specific product |
| `host` | NVARCHAR(255) | No | |
| `port` | INT | No | Default `22` |
| `username` | NVARCHAR(100) | No | |
| `password` | NVARCHAR(255) | Yes | Encrypted |
| `private_key` | TEXT | Yes | Encrypted PEM |
| `root_path` | NVARCHAR(500) | No | Default `/` |
| `enabled` | BIT | No | Default `1` |
| `use_password_auth` | BIT | No | Default `1` |
| `retry_interval_minutes` | INT | No | Default `10` |
| `max_retry_attempts` | INT | No | Default `6` |
| `failure_notification_email` | NVARCHAR(255) | Yes | |
| `ip_whitelist` | TEXT | Yes | JSON array of allowed IPs |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

#### `sftp_exports`
Individual SFTP export run record. Tracks retry state and outcome.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `application_id` | BIGINT | No | FK → `applications.id` (CASCADE) |
| `product_key` | NVARCHAR(100) | No | |
| `sftp_config_id` | BIGINT | Yes | FK → `sftp_configurations.id` |
| `status` | NVARCHAR(50) | No | `PENDING` `UPLOADING` `SUCCESS` `FAILED` `RETRYING` |
| `csv_filename` | NVARCHAR(255) | No | |
| `zip_filename` | NVARCHAR(255) | No | |
| `remote_csv_path` | NVARCHAR(500) | Yes | Path on SFTP server after upload |
| `remote_zip_path` | NVARCHAR(500) | Yes | |
| `file_size_bytes` | BIGINT | Yes | |
| `attempt_count` | INT | No | Default `0` |
| `max_attempts` | INT | No | Default `6` |
| `last_attempt_at` | DATETIME2 | Yes | |
| `next_retry_at` | DATETIME2 | Yes | Scheduled next attempt |
| `error_message` | TEXT | Yes | |
| `exported_at` | DATETIME2 | Yes | Successful upload timestamp |
| `notification_sent` | BIT | No | Default `0` |
| `created_at` | DATETIME2 | No | |
| `updated_at` | DATETIME2 | No | |

---

### 3.10 Reference Data

---

#### `dropdown_values`
Centralised lookup values used by form fields. Synced from `dropdown_values.json` via `yarn sync:dropdowns`.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `category` | VARCHAR(120) | No | Lookup category e.g. `employment_status` |
| `value` | VARCHAR(120) | No | Machine value |
| `label` | VARCHAR(160) | No | Display text |
| `is_active` | BIT | No | Default `1` |
| `sort_order` | INT | No | Default `0` |
| `parent_category` | VARCHAR(120) | Yes | For cascading dropdowns |
| `parent_value` | VARCHAR(120) | Yes | Filter parent value |

**Indexes:** composite `[category, sort_order]`, unique `[category, value]`, `[parent_category, parent_value]`

---

## 4. Logs Database — Table Reference

Both tables are **append-only** and must never contain PII beyond IDs.

---

#### `audit_log`
Immutable record of every significant action performed on the platform.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | BIGINT PK | No | |
| `actor_id` | VARCHAR(64) | No | User ID who performed the action |
| `action` | VARCHAR(64) | No | e.g. `APPLICATION_SUBMITTED`, `KYC_APPROVED` |
| `resource_type` | VARCHAR(64) | No | e.g. `application`, `kyc_session` |
| `resource_id` | VARCHAR(64) | No | ID of the affected resource |
| `application_id` | BIGINT | Yes | Denormalised for quick filtering |
| `ip` | VARCHAR(64) | Yes | Client IP at time of action |
| `meta` | JSON | Yes | Additional context (no PII) |
| `created_at` | DATETIME2 | No | Append-only — no `updated_at` |

**Indexes:** `idx_audit_app` on `application_id`, `idx_audit_created` on `created_at`

---

#### `api_key_request_logs`
HTTP request log for all API key (third-party) requests. Designed for rate limit monitoring and billing.

| Column | Type | Nullable | Notes |
|--------|------|----------|-------|
| `id` | INT PK | No | |
| `timestamp` | DATETIME2 | No | |
| `api_key_id` | INT | Yes | Ref to `ops.api_keys.id` (no FK — cross-DB) |
| `api_key_prefix` | NVARCHAR(20) | Yes | |
| `api_key_name` | NVARCHAR(100) | Yes | |
| `method` | NVARCHAR(10) | No | HTTP method |
| `endpoint` | NVARCHAR(500) | No | Parameterised path |
| `scope_used` | NVARCHAR(50) | Yes | e.g. `applications:read` |
| `status_code` | INT | No | |
| `response_time_ms` | INT | No | |
| `response_size_bytes` | INT | Yes | |
| `ip_address_hash` | NVARCHAR(45) | Yes | SHA-256 hash — never raw IP |
| `ip_country` | NVARCHAR(10) | Yes | Country code |
| `user_agent` | NVARCHAR(200) | Yes | Truncated |
| `application_id` | INT | Yes | If request related to an application |
| `user_id` | NVARCHAR(50) | Yes | UUID only — no email |
| `is_error` | BIT | No | `status >= 400` |
| `error_code` | NVARCHAR(100) | Yes | |
| `error_message` | NVARCHAR(500) | Yes | Sanitised |
| `rate_limited` | BIT | No | |
| `requests_remaining` | INT | Yes | |
| `environment` | NVARCHAR(20) | No | `staging` `production` |
| `server_instance` | NVARCHAR(50) | Yes | PM2 instance identifier |

**Indexes:** `[api_key_id, timestamp]`, `[timestamp]`, `[endpoint]`, `[status_code]`

---

## 5. Key Design Decisions

### Application State in Workflow, Not Applications Table
The `applications` table has **no status column**. State is owned by `workflow_instances.current_state`. This enables product teams to define their own state machines without schema changes. State transitions are logged in `workflow_events`.

### Normalised User Profile
The old `user_profiles` table stored a `profile_json` blob. This was replaced with four normalised tables:
- `identities` — legal identity
- `addresses` — physical locations
- `contact_details` — communication channels + POPIA consent
- `employment_details` — income and employment

`user_profiles` now exists only as a shell/pivot row.

### Dual Database for Audit Separation
Audit and API request logs are in a separate database (`verifytoday_logs`). This ensures:
- Audit records cannot be modified even by the main app's DB user
- Logs can be retained independently on a different schedule
- PII is kept out of the logs DB by design

### Sparse Unique Indexes for Nullable Columns
`identities.id_number` and `identities.cis_number` use `WHERE IS NOT NULL` sparse unique indexes so that multiple users can have `NULL` while still enforcing uniqueness for assigned ID numbers.

### Document Storage: DB Blob vs S3 Path
`kyc_documents` and `application_documents` have both `file_content` (VARBINARY) and `file_path` (path/S3 key) columns. The platform prefers S3 storage (`file_path`) for all new uploads. The `file_content` column is retained for legacy data.

### No Cross-Database Foreign Keys
`api_key_request_logs.api_key_id` references `ops.api_keys.id` conceptually but there is no enforced FK — SQL Server does not support cross-database foreign key constraints. Referential integrity is maintained at application level.

---

## 6. Index Summary

### OPS Database — Key Indexes

| Table | Index | Columns | Type |
|-------|-------|---------|------|
| `users` | `idx_users_email` | `email` | Unique |
| `users` | `idx_users_agent_number` | `agent_number` | Unique |
| `identities` | `idx_identities_user_id` | `user_id` | Unique |
| `identities` | `idx_identities_id_number` | `id_number` | Unique, sparse |
| `kyc_sessions` | `idx_kyc_sessions_session_id` | `session_id` | Unique, sparse |
| `kyc_sessions` | `idx_kyc_sessions_status` | `status` | Standard |
| `liveness_verifications` | `idx_liveness_kyc_session` | `kyc_session_id` | Unique |
| `kyc_reviews` | `idx_kyc_reviews_session` | `kyc_session_id` | Unique |
| `products` | `idx_products_key_slug` | `key_slug` | Unique |
| `applications` | `idx_app_user` | `user_id` | Standard |
| `applications` | `idx_app_product` | `product_id` | Standard |
| `application_answers` | `idx_answer_app` | `application_id` | Standard |
| `document_ocr` | `idx_document_ocr_status` | `status` | Standard |
| `api_keys` | `idx_api_keys_key_hash` | `key_hash` | Unique |
| `dropdown_values` | `uq_dropdown_category_value` | `[category, value]` | Unique |
| `agent_clients` | — | `[agent_id, client_email]` | Unique |
| `agent_form_definitions` | — | `[product_id, version]` | Unique |

### Logs Database — Key Indexes

| Table | Index | Columns |
|-------|-------|---------|
| `audit_log` | `idx_audit_app` | `application_id` |
| `audit_log` | `idx_audit_created` | `created_at` |
| `api_key_request_logs` | — | `[api_key_id, timestamp]` |
| `api_key_request_logs` | — | `timestamp` |
| `api_key_request_logs` | — | `endpoint` |
| `api_key_request_logs` | — | `status_code` |
