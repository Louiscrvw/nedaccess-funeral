# NedAccess — MyCover Funeral Insurance API Engine
## Implementation Guide: Backend Proxy Service (Node.js / Express / TypeScript)

**Product scope:** MyCover Funeral — BYO (EPC 1390), Individual R30 000 (EPC 4232), Family Cover R30 000 (EPC 4229), Individual R10 000 (EPC 4227 — TBC)  
**API version:** v2 (reference data) / v4 (quote & policy admin)  
**Environment:** QA — `https://api-q.nedsecure.co.za/nedbank2/qa`  
**Last updated:** 2026-03

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Configuration & Secrets Management](#2-configuration--secrets-management)
   - 2.1 [Design Principles](#21-design-principles)
   - 2.2 [Database Schema](#22-database-schema)
   - 2.3 [Encryption Service](#23-encryption-service)
   - 2.4 [Config Repository](#24-config-repository)
   - 2.5 [Updated Service Constructor](#25-updated-service-constructor)
3. [Shared Types & Headers](#3-shared-types--headers)
4. [API Engine Service](#4-api-engine-service)
5. [Endpoint Implementations](#5-endpoint-implementations)
   - 5.1 [Maximum Dependents](#51-maximum-dependents)
   - 5.2 [Cover Amount Ranges](#52-cover-amount-ranges)
   - 5.3 [Cover Amount Details](#53-cover-amount-details)
   - 5.4 [Policy Section Count](#54-policy-section-count)
   - 5.5 [Dependent List](#55-dependent-list)
   - 5.6 [Generate Quote](#56-generate-quote)
   - 5.7 [Issue Policy](#57-issue-policy)
   - 5.8 [Rejection Reasons](#58-rejection-reasons)
   - 5.9 [Get Banks](#59-get-banks)
   - 5.10 [Education Content](#510-education-content)
   - 5.11 [Track Consent](#511-track-consent)
   - 5.12 [Client Details (ICON)](#512-client-details-icon)
6. [Express Proxy Routes](#6-express-proxy-routes)
7. [Error Handling](#7-error-handling)
8. [Admin: API Configuration Management](#8-admin-api-configuration-management)
   - 8.1 [Overview](#81-overview)
   - 8.2 [Backend Routes](#82-backend-routes)
   - 8.3 [Frontend: API Configuration Panel](#83-frontend-api-configuration-panel-reacttypescript)
9. [Admin: Funeral Insurance API Testing Tab](#9-admin-funeral-insurance-api-testing-tab)
   - 9.1 [Overview](#91-overview)
   - 9.2 [Backend Test Route](#92-backend-test-route)
   - 9.3 [Test Payload Reference](#93-test-payload-reference)
   - 9.4 [Frontend: API Testing Tab](#94-frontend-api-testing-tab-reacttypescript)
   - 9.5 [Route Guard & Security Rules](#95-route-guard--security-rules)
10. [Open / TBC Items](#10-open--tbc-items)

---

## 1. Architecture Overview

All calls to the Nedbank funeral insurance APIs are made **server-side** from the NedAccess Node.js/Express backend. The React/TypeScript frontend never calls Nedbank directly — it calls NedAccess proxy routes, which forward to Nedbank with the required IBM API Gateway credentials loaded from the encrypted database configuration (see section 2).

```
React Frontend
    │
    │  POST /api/funeral/quote
    │  GET  /api/funeral/banks
    │  ...
    ▼
NedAccess Express (Node.js)
    │  funeralInsuranceService.ts  ← this document
    │  Injects: x-ibm-client-id, x-ibm-client-secret, x-ned-tenant-code
    │  Generates: x-ned-transaction-id (UUID v4 per request)
    ▼
Nedbank API Gateway (api-q.nedsecure.co.za)
    ├── /wealthservices/insurancereferencedata/v2          (Ref Data)
    ├── /wealthservices/insuranceclientsreferencedata/v2   (Client Ref Data)
    ├── /wealthmanagement/lifeinsurancepolicyadmin/...     (Generate Quote)
    └── /wealthmanagement/lifeinsurancequote/...           (Issue Policy)
```

**Two Swagger bases in scope:**

| Swagger | Base Path | Hosts |
|---|---|---|
| Insurance Reference Data | `/wealthservices/insurancereferencedata/v2` | PolicySectionCount, RejectedReasons, GetBanks, Education, TrackConsent |
| Insurance Clients Reference Data | `/wealthservices/insuranceclientsreferencedata/v2` | MaximumDependents, CoverAmountRanges, CoverAmountDetails, DependentList, ClientDetails |

---

## 2. Configuration & Secrets Management

### 2.1 Design Principles

All API credentials and integration configuration values are stored in the **NedAccess MSSQL database**, encrypted at rest. They are **never** stored in `.env` files, source code, or version control. The only value that may live in the environment is the `CONFIG_ENCRYPTION_KEY` — the master key used to decrypt the database values at runtime — and even that should be loaded from an environment secret (OS-level env var or AWS Parameter Store) only at process startup, never hardcoded.

This approach means:
- Credentials can be rotated via the Admin UI without a deployment or restart.
- All config changes are audit-logged with the acting admin user and timestamp.
- Secrets are never exposed in plaintext outside of the running Node.js process memory.
- QA and Production configs are stored as separate named environments within the same table.

### 2.2 Database Schema

```sql
-- MSSQL
CREATE TABLE api_configurations (
  id              INT IDENTITY(1,1) PRIMARY KEY,
  service_key     NVARCHAR(100) NOT NULL,        -- e.g. 'NEDBANK_FUNERAL'
  environment     NVARCHAR(20)  NOT NULL,        -- 'QA' | 'PRODUCTION'
  config_key      NVARCHAR(100) NOT NULL,        -- e.g. 'IBM_CLIENT_SECRET'
  config_value    NVARCHAR(MAX) NOT NULL,        -- AES-256-GCM encrypted ciphertext
  is_secret       BIT           NOT NULL DEFAULT 1,  -- 1 = mask in UI, 0 = show plaintext
  description     NVARCHAR(255) NULL,
  updated_by      NVARCHAR(100) NOT NULL,
  updated_at      DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
  CONSTRAINT UQ_api_config UNIQUE (service_key, environment, config_key)
);

CREATE TABLE api_configuration_audit (
  id              INT IDENTITY(1,1) PRIMARY KEY,
  service_key     NVARCHAR(100) NOT NULL,
  environment     NVARCHAR(20)  NOT NULL,
  config_key      NVARCHAR(100) NOT NULL,
  previous_value  NVARCHAR(MAX) NULL,            -- encrypted previous value
  new_value       NVARCHAR(MAX) NOT NULL,        -- encrypted new value
  changed_by      NVARCHAR(100) NOT NULL,
  changed_at      DATETIME2     NOT NULL DEFAULT GETUTCDATE(),
  change_reason   NVARCHAR(500) NULL
);
```

**Seed data (initial config keys for NEDBANK_FUNERAL):**

| `config_key` | `is_secret` | Description |
|---|---|---|
| `BASE_URL` | 0 | API Gateway base URL |
| `IBM_CLIENT_ID` | 1 | IBM API Gateway client ID |
| `IBM_CLIENT_SECRET` | 1 | IBM API Gateway client secret |
| `TENANT_CODE` | 0 | e.g. `NANNL` |
| `CHANNEL_ID` | 0 | e.g. `10` |
| `API_VERSION` | 0 | e.g. `1` |
| `ACCEPT_LANGUAGE` | 0 | e.g. `en-NA` ⚠️ TBC |

### 2.3 Encryption Service

```typescript
// src/services/configEncryptionService.ts
import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const KEY = Buffer.from(process.env.CONFIG_ENCRYPTION_KEY!, 'hex'); // 32-byte hex key from OS env only

if (!process.env.CONFIG_ENCRYPTION_KEY || KEY.length !== 32) {
  throw new Error('CONFIG_ENCRYPTION_KEY must be set as a 64-char hex string in the OS environment');
}

export function encrypt(plaintext: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // Format: iv(hex):tag(hex):ciphertext(hex)
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decrypt(ciphertext: string): string {
  const [ivHex, tagHex, dataHex] = ciphertext.split(':');
  const iv  = Buffer.from(ivHex, 'hex');
  const tag = Buffer.from(tagHex, 'hex');
  const data = Buffer.from(dataHex, 'hex');
  const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
  decipher.setAuthTag(tag);
  return decipher.update(data) + decipher.final('utf8');
}
```

> **Key generation (one-time, done by a sysadmin):**
> ```bash
> node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
> ```
> Store the output in the OS environment / AWS Parameter Store as `CONFIG_ENCRYPTION_KEY`. Never commit it.

### 2.4 Config Repository

```typescript
// src/repositories/apiConfigRepository.ts
import { pool } from '../db/mssql';          // your existing MSSQL pool
import { encrypt, decrypt } from '../services/configEncryptionService';

export interface ApiConfig {
  configKey: string;
  configValue: string;    // decrypted plaintext
  isSecret: boolean;
  description?: string;
  updatedBy: string;
  updatedAt: Date;
}

export async function getServiceConfig(
  serviceKey: string,
  environment: string
): Promise<Record<string, string>> {
  const result = await pool.request()
    .input('serviceKey', serviceKey)
    .input('environment', environment)
    .query(`
      SELECT config_key, config_value, is_secret
      FROM api_configurations
      WHERE service_key = @serviceKey AND environment = @environment
    `);

  const config: Record<string, string> = {};
  for (const row of result.recordset) {
    config[row.config_key] = row.is_secret ? decrypt(row.config_value) : row.config_value;
  }
  return config;
}

export async function upsertConfigValue(
  serviceKey: string,
  environment: string,
  configKey: string,
  plainValue: string,
  isSecret: boolean,
  updatedBy: string,
  changeReason?: string
): Promise<void> {
  const encryptedValue = isSecret ? encrypt(plainValue) : plainValue;

  // Capture previous value for audit trail
  const existing = await pool.request()
    .input('serviceKey', serviceKey)
    .input('environment', environment)
    .input('configKey', configKey)
    .query(`
      SELECT config_value FROM api_configurations
      WHERE service_key = @serviceKey AND environment = @environment AND config_key = @configKey
    `);

  const previousValue = existing.recordset[0]?.config_value ?? null;

  // Upsert
  await pool.request()
    .input('serviceKey', serviceKey)
    .input('environment', environment)
    .input('configKey', configKey)
    .input('configValue', encryptedValue)
    .input('isSecret', isSecret ? 1 : 0)
    .input('updatedBy', updatedBy)
    .query(`
      MERGE api_configurations AS target
      USING (SELECT @serviceKey AS sk, @environment AS env, @configKey AS ck) AS source
        ON target.service_key = source.sk AND target.environment = source.env AND target.config_key = source.ck
      WHEN MATCHED THEN
        UPDATE SET config_value = @configValue, updated_by = @updatedBy, updated_at = GETUTCDATE()
      WHEN NOT MATCHED THEN
        INSERT (service_key, environment, config_key, config_value, is_secret, updated_by)
        VALUES (@serviceKey, @environment, @configKey, @configValue, @isSecret, @updatedBy);
    `);

  // Write audit record
  await pool.request()
    .input('serviceKey', serviceKey)
    .input('environment', environment)
    .input('configKey', configKey)
    .input('previousValue', previousValue)
    .input('newValue', encryptedValue)
    .input('changedBy', updatedBy)
    .input('changeReason', changeReason ?? null)
    .query(`
      INSERT INTO api_configuration_audit
        (service_key, environment, config_key, previous_value, new_value, changed_by, change_reason)
      VALUES
        (@serviceKey, @environment, @configKey, @previousValue, @newValue, @changedBy, @changeReason)
    `);
}
```

### 2.5 Updated Service Constructor

The `FuneralInsuranceService` now loads its config from the database at startup (and can be refreshed on demand without restarting):

```typescript
// src/services/funeralInsuranceService.ts  (updated constructor)
import { getServiceConfig } from '../repositories/apiConfigRepository';

const SERVICE_KEY = 'NEDBANK_FUNERAL';

class FuneralInsuranceService {
  private client: AxiosInstance;
  private config: Record<string, string> = {};

  constructor() {
    this.client = axios.create({ timeout: 30000 });
  }

  /** Call once at app startup (and after admin config changes) */
  async loadConfig(environment: string = process.env.NODE_ENV === 'production' ? 'PRODUCTION' : 'QA') {
    this.config = await getServiceConfig(SERVICE_KEY, environment);
    // Rebuild the base URLs from DB config
    const base = this.config['BASE_URL'];
    // ... reassign REF_DATA_BASE, CLIENT_REF_BASE etc. using this.config['BASE_URL']
  }

  private buildHeaders(): NedbankRequestHeaders {
    return {
      'accept-language': this.config['ACCEPT_LANGUAGE'],
      'x-ned-transaction-id': uuidv4(),
      'x-ned-tenant-code': this.config['TENANT_CODE'],
      'x-ibm-client-id': this.config['IBM_CLIENT_ID'],
      'x-ibm-client-secret': this.config['IBM_CLIENT_SECRET'],
      'Content-Type': 'application/json',
    };
  }

  private defaultQueryParams() {
    return {
      channelid: this.config['CHANNEL_ID'],
      version: this.config['API_VERSION'],
    };
  }
}
```

> **App startup wiring:**
> ```typescript
> // src/app.ts
> await funeralInsuranceService.loadConfig();
> app.listen(PORT, () => console.log(`NedAccess started on :${PORT}`));
> ```

---

## 3. Shared Types & Headers

### 3.1 Common Header Interface

```typescript
// src/types/nedbank/funeral.types.ts

export interface NedbankRequestHeaders {
  'accept-language': string;           // e.g. 'en-NA'  ⚠️ TBC
  'x-ned-transaction-id': string;      // UUID v4, generated per request
  'x-ned-tenant-code': string;         // 'NANNL'
  'x-ibm-client-id': string;
  'x-ibm-client-secret': string;
  'Content-Type': 'application/json';
}
```

### 3.2 Standard Error / Result Type

All endpoints return this shape on non-2xx:

```typescript
export interface NedbankResultType {
  resultCode: string;
  resultDescription: string;
  resultSeverity?: string;
  resultSet?: {
    code: string;
    description: string;
    severity: string;
  }[];
}
```

### 3.3 Product & Category Constants

```typescript
export const FUNERAL_PRODUCT_CODES = {
  BYO: '1390',
  INDIVIDUAL_R30K: '4232',
  FAMILY_COVER_R30K: '4229',
  INDIVIDUAL_R10K: '4227',   // ⚠️ TBC — EPC code unconfirmed
} as const;

export type FuneralProductCode = typeof FUNERAL_PRODUCT_CODES[keyof typeof FUNERAL_PRODUCT_CODES];

export const PRODUCT_CATEGORY_ID = {
  FUNERAL: 'FUN',
} as const;

export const CATEGORY_TYPES = [
  'Spouse', 'Child', 'Parent', 'Grandparent',
  'Relatives', 'Sibling', 'Cousin', 'DomesticWorker', 'FamilyPackage',
] as const;

export type CategoryType = typeof CATEGORY_TYPES[number];

export const FEATURE_TYPE = {
  APPLICATION: '1',
} as const;
```

---

## 4. API Engine Service

```typescript
// src/services/funeralInsuranceService.ts

import axios, { AxiosInstance, AxiosResponse } from 'axios';
import { v4 as uuidv4 } from 'uuid';
import { NedbankRequestHeaders } from '../types/nedbank/funeral.types';

const BASE_URL = process.env.NEDBANK_BASE_URL!;
const REF_DATA_BASE    = `${BASE_URL}/wealthservices/insurancereferencedata/v2`;
const CLIENT_REF_BASE  = `${BASE_URL}/wealthservices/insuranceclientsreferencedata/v2`;
const QUOTE_ADMIN_BASE = `${BASE_URL}/wealthmanagement/lifeinsurancepolicyadmin/products/v4`;
const ISSUE_POLICY_BASE = `${BASE_URL}/wealthmanagement/lifeinsurancequote/products/v4`;

class FuneralInsuranceService {
  private client: AxiosInstance;

  constructor() {
    this.client = axios.create({ timeout: 30000 });
  }

  /** Builds required headers for every Nedbank call. Generates a fresh transaction ID each time. */
  private buildHeaders(): NedbankRequestHeaders {
    return {
      'accept-language': process.env.NEDBANK_ACCEPT_LANGUAGE!,
      'x-ned-transaction-id': uuidv4(),
      'x-ned-tenant-code': process.env.NEDBANK_TENANT_CODE!,
      'x-ibm-client-id': process.env.NEDBANK_IBM_CLIENT_ID!,
      'x-ibm-client-secret': process.env.NEDBANK_IBM_CLIENT_SECRET!,
      'Content-Type': 'application/json',
    };
  }

  /** Shared query params used on most reference data GET endpoints */
  private defaultQueryParams() {
    return {
      channelid: process.env.NEDBANK_CHANNEL_ID,
      version: process.env.NEDBANK_API_VERSION,
    };
  }

  // ── individual endpoint methods are defined below and imported here ──
}

export const funeralInsuranceService = new FuneralInsuranceService();
```

> **Note:** The individual method implementations in section 5 belong inside this class. They are shown separately for clarity.

---

## 5. Endpoint Implementations

---

### 5.1 Maximum Dependents

**Purpose:** Returns the maximum number of dependents allowed for a product. Used to cap the dependent-add UI.

**Swagger:** `insuranceclientsreferencedata/v2`  
**Method:** `GET`  
**URI:** `/products/{productId}/maximumdependents?isMMCovered={bool}`

#### Request Interface

```typescript
export interface MaximumDependentsRequest {
  productId: string;          // Path param — e.g. '1390'
  isMMCovered: boolean;       // Query param — true = main member covered
}
```

#### Response Interface

```typescript
export interface MaximumDependentsResponse {
  maximumDependents: number;
  // isMMCovered=false → 14
  // isMMCovered=true  → 29
}
```

#### Service Method

```typescript
async getMaximumDependents(productId: string, isMMCovered: boolean): Promise<MaximumDependentsResponse> {
  const url = `${CLIENT_REF_BASE}/products/${productId}/maximumdependents`;
  const response: AxiosResponse<MaximumDependentsResponse> = await this.client.get(url, {
    headers: this.buildHeaders(),
    params: { isMMCovered },
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// GET /api/funeral/products/:productId/maximumdependents?isMMCovered=true
router.get('/products/:productId/maximumdependents', async (req, res) => {
  const { productId } = req.params;
  const isMMCovered = req.query.isMMCovered === 'true';
  const data = await funeralInsuranceService.getMaximumDependents(productId, isMMCovered);
  res.json(data);
});
```

---

### 5.2 Cover Amount Ranges

**Purpose:** Returns minimum and maximum cover amounts for a specific dependent category, relative to the main member's cover amount.

**Swagger:** `insuranceclientsreferencedata/v2`  
**Method:** `POST`  
**URI:** `/products/{productId}/coveramountranges`

#### Request Interface

```typescript
export interface CoverAmountRangesRequest {
  CategoryType: CategoryType[];         // e.g. ['Spouse']
  mainMemberCoverAmount: number;        // Pass 0 to get absolute min/max
  dependentAge: number;
  dependentsCount: number;
}
```

**Business rules:**
- When `mainMemberCoverAmount = 0`, the API returns the absolute min/max for the category.
- `FamilyPackage` category **errors** when `mainMemberCoverAmount = 0` — main member must be covered first.
- `FamilyPackage` max = lower of 100% of main member cover and R40 000; min = R1 000.

#### Response Interface

```typescript
export interface CoverAmountRangeItem {
  categoryType: CategoryType;
  maximumCoverAmount: number;
  minimumCoverAmount: number;
}

export interface CoverAmountRangesResponse {
  coverAmountRanges: CoverAmountRangeItem[];
}
```

#### Service Method

```typescript
async getCoverAmountRanges(
  productId: string,
  payload: CoverAmountRangesRequest
): Promise<CoverAmountRangesResponse> {
  const url = `${CLIENT_REF_BASE}/products/${productId}/coveramountranges`;
  const response = await this.client.post<CoverAmountRangesResponse>(url, payload, {
    headers: this.buildHeaders(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// POST /api/funeral/products/:productId/coveramountranges
router.post('/products/:productId/coveramountranges', async (req, res) => {
  const { productId } = req.params;
  const data = await funeralInsuranceService.getCoverAmountRanges(productId, req.body);
  res.json(data);
});
```

---

### 5.3 Cover Amount Details

**Purpose:** Returns the cover amounts allowed for a specific client (by ID number) for a given product. Used to validate eligibility and pre-populate cover options.

**Swagger:** `insuranceclientsreferencedata/v2`  
**Method:** `POST`  
**URI:** `/products/{productId}/coveramountdetails`

#### Request Interface

```typescript
// Body is an array of ID number strings
export type CoverAmountDetailsRequest = string[];
// Example: ["9707230001392"]
```

#### Response Interface

```typescript
export interface CoverAmountDetailItem {
  idNumber: string;
  minimumCoverAmount: number;
  maximumCoverAmount: number;
  defaultCoverAmount?: number;
  coverAmountIncrement?: number;
}

export interface CoverAmountDetailsResponse {
  coverAmountDetails: CoverAmountDetailItem[];
}
```

> **Note:** The API documentation states the response shape "will change to include id number" — treat `idNumber` as a confirmed field per that note.

#### Service Method

```typescript
async getCoverAmountDetails(
  productId: string,
  idNumbers: string[]
): Promise<CoverAmountDetailsResponse> {
  const url = `${CLIENT_REF_BASE}/products/${productId}/coveramountdetails`;
  const response = await this.client.post<CoverAmountDetailsResponse>(url, idNumbers, {
    headers: this.buildHeaders(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// POST /api/funeral/products/:productId/coveramountdetails
router.post('/products/:productId/coveramountdetails', async (req, res) => {
  const { productId } = req.params;
  // req.body should be string[] of ID numbers
  const data = await funeralInsuranceService.getCoverAmountDetails(productId, req.body);
  res.json(data);
});
```

---

### 5.4 Policy Section Count

**Purpose:** Returns how many active policies a client already holds for a product category. Used to enforce the maximum active policies limit per product.

**Swagger:** `insurancereferencedata/v2`  
**Method:** `POST`  
**URI:** `/products/{productCategoryId}/policysectioncounts?channelid=10&version=1`

**Path param:**
- `productCategoryId` = `FUN` for funeral products

#### Request Interface

```typescript
export interface PolicySectionCountRequest {
  id: string;   // Client SA/Namibian ID number
}
```

#### Response Interface

```typescript
export interface PolicySectionCountItem {
  productCode: string;
  productDescription: string;
  policyCount: number;
  maximumPoliciesAllowed: number;
  maximumPoliciesReached: boolean;
}

export interface PolicySectionCountResponse {
  policySectionCounts: PolicySectionCountItem[];
}
```

#### Service Method

```typescript
async getPolicySectionCount(
  productCategoryId: string,
  clientId: string
): Promise<PolicySectionCountResponse> {
  const url = `${REF_DATA_BASE}/products/${productCategoryId}/policysectioncounts`;
  const response = await this.client.post<PolicySectionCountResponse>(
    url,
    { id: clientId },
    {
      headers: this.buildHeaders(),
      params: this.defaultQueryParams(),
    }
  );
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// POST /api/funeral/products/:productCategoryId/policysectioncounts
router.post('/products/:productCategoryId/policysectioncounts', async (req, res) => {
  const { productCategoryId } = req.params;
  const { id } = req.body;
  const data = await funeralInsuranceService.getPolicySectionCount(productCategoryId, id);
  res.json(data);
});
```

---

### 5.5 Dependent List

**Purpose:** Returns the allowed dependent life configurations for a product — relationship types, min/max entry ages, and count limits. Only applicable for BYO (1390) and Family Cover (4229).

**Swagger:** `insuranceclientsreferencedata/v2`  
**Method:** `POST`  
**URI:** `/products/dependentlists`

#### Request Interface

```typescript
export interface DependentListRequest {
  dependentAge: number;
  genderCode: '1' | '2' | '3' | '4';   // 1=MALE, 2=FEMALE, 3=NOTSPECIFIED, 4=OTHER
  relationCategory: string;              // e.g. 'SPOUSE', 'CHILD'
  productId: string;                     // e.g. '1390'
  isMMCovered: 'true' | 'false';
  featureType?: string;                  // '1' = FAMILY PACKAGE
}
```

#### Response Interface

```typescript
export interface DependentListItem {
  relationshipType: string;
  minimumEntryAge: number;
  maximumEntryAge: number;
  maximumDependentCount: number;
  dependentLives: {
    lifeType: string;
    minimumAge: number;
    maximumAge: number;
  }[];
}

export interface DependentListResponse {
  dependentList: DependentListItem[];
}
```

#### Service Method

```typescript
async getDependentList(payload: DependentListRequest): Promise<DependentListResponse> {
  const url = `${CLIENT_REF_BASE}/products/dependentlists`;
  const response = await this.client.post<DependentListResponse>(url, payload, {
    headers: this.buildHeaders(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// POST /api/funeral/products/dependentlists
router.post('/products/dependentlists', async (req, res) => {
  const data = await funeralInsuranceService.getDependentList(req.body);
  res.json(data);
});
```

---

### 5.6 Generate Quote

**Purpose:** Returns the calculated premium for the policy based on captured member and dependent details.

**Swagger:** `lifeinsurancepolicyadmin/products/v4`  
**Method:** `POST`  
**URI:** `/policies/{productCode}`

**Path param:**
- `productCode` = EPC code, e.g. `1390`

#### Request Interface

```typescript
export interface QuoteMainMember {
  idNumber: string;
  dateOfBirth: string;          // ISO date string e.g. "1990-01-15"
  age: number;
  gender: string;               // 'MALE' | 'FEMALE'
  coverAmount: number;
  title?: string;
  firstName?: string;
  lastName?: string;
}

export interface QuoteDependent {
  idNumber?: string;
  dateOfBirth: string;
  age: number;
  gender: string;
  relationshipType: string;     // CategoryType value
  coverAmount: number;
  firstName?: string;
  lastName?: string;
}

export interface QuotePolicyOwner {
  idNumber: string;
  title?: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  contactNumber?: string;
  emailAddress?: string;
}

export interface GenerateQuoteRequest {
  mainMember: QuoteMainMember;
  policyOwner?: QuotePolicyOwner;
  dependents?: QuoteDependent[];
  bankDetails?: {
    bankName: string;
    accountNumber: string;
    accountType: string;        // e.g. 'CHEQUE', 'SAVINGS'
    branchCode: string;
  };
  debitOrder?: {
    debitDay: number;
    commencementDate: string;   // ISO date string
  };
}
```

#### Response Interface

```typescript
export interface GenerateQuoteResponse {
  quoteReferenceNumber: string;
  premiumAmount: number;
  totalCoverAmount: number;
  mainMemberPremium?: number;
  dependentPremiums?: {
    relationshipType: string;
    coverAmount: number;
    premiumAmount: number;
  }[];
  resultCode?: string;
  resultDescription?: string;
}
```

#### Service Method

```typescript
async generateQuote(
  productCode: string,
  payload: GenerateQuoteRequest
): Promise<GenerateQuoteResponse> {
  const url = `${QUOTE_ADMIN_BASE}/policies/${productCode}`;
  const response = await this.client.post<GenerateQuoteResponse>(url, payload, {
    headers: this.buildHeaders(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// POST /api/funeral/quote/:productCode
router.post('/quote/:productCode', async (req, res) => {
  const { productCode } = req.params;
  const data = await funeralInsuranceService.generateQuote(productCode, req.body);
  res.json(data);
});
```

---

### 5.7 Issue Policy

**Purpose:** Issues (binds) the funeral policy after the client has accepted the quote. This is the final step in the application journey.

**Swagger:** `lifeinsurancequote/products/v4`  
**Method:** `POST`  
**URI:** `/quotes/{productCode}`

**Path param:**
- `productCode` = EPC code, e.g. `1390`

#### Request Interface

```typescript
// Same payload shape as GenerateQuoteRequest — full member + debit + consent details required for binding
export interface IssuePolicyRequest extends GenerateQuoteRequest {
  quoteReferenceNumber: string;    // Reference from GenerateQuote response
  consentTracked: boolean;         // Must be true — TrackConsent must be called first
  channelId?: string;              // Defaults to env NEDBANK_CHANNEL_ID
}
```

#### Response Interface

```typescript
export interface IssuePolicyResponse {
  policyNumber: string;
  quoteReferenceNumber: string;
  status: string;                  // e.g. 'ISSUED', 'PENDING', 'REJECTED'
  rejectionReasonCode?: string;
  rejectionReasonDescription?: string;
  resultCode: string;
  resultDescription: string;
}
```

#### Service Method

```typescript
async issuePolicy(
  productCode: string,
  payload: IssuePolicyRequest
): Promise<IssuePolicyResponse> {
  const url = `${ISSUE_POLICY_BASE}/quotes/${productCode}`;
  const response = await this.client.post<IssuePolicyResponse>(url, payload, {
    headers: this.buildHeaders(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// POST /api/funeral/issue/:productCode
router.post('/issue/:productCode', async (req, res) => {
  const { productCode } = req.params;
  const data = await funeralInsuranceService.issuePolicy(productCode, req.body);
  res.json(data);
});
```

---

### 5.8 Rejection Reasons

**Purpose:** Returns the list of possible rejection reason codes and descriptions for a given feature type. Used to display human-readable rejection messages to the agent.

**Swagger:** `insurancereferencedata/v2`  
**Method:** `GET`  
**URI:** `/products/{featureType}/rejectionreasons?channelid=10&version=1`

**Path param:**
- `featureType` = `1` (Application)

#### Response Interface

```typescript
export interface RejectionReason {
  rejectionCode: string;
  rejectionDescription: string;
  rejectionType?: string;
}

export interface RejectionReasonsResponse {
  rejectionReasons: RejectionReason[];
}
```

#### Service Method

```typescript
async getRejectionReasons(featureType: string = '1'): Promise<RejectionReasonsResponse> {
  const url = `${REF_DATA_BASE}/products/${featureType}/rejectionreasons`;
  const response = await this.client.get<RejectionReasonsResponse>(url, {
    headers: this.buildHeaders(),
    params: this.defaultQueryParams(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// GET /api/funeral/rejectionreasons
router.get('/rejectionreasons', async (req, res) => {
  const featureType = (req.query.featureType as string) ?? '1';
  const data = await funeralInsuranceService.getRejectionReasons(featureType);
  res.json(data);
});
```

---

### 5.9 Get Banks

**Purpose:** Returns the list of supported banks for debit order setup.

**Swagger:** `insurancereferencedata/v2`  
**Method:** `GET`  
**URI:** `/products/banks?channelid=10&version=1`

#### Response Interface

```typescript
export interface BankItem {
  bankCode: string;
  bankName: string;
  branchCode?: string;
}

export interface GetBanksResponse {
  banks: BankItem[];
}
```

#### Service Method

```typescript
async getBanks(): Promise<GetBanksResponse> {
  const url = `${REF_DATA_BASE}/products/banks`;
  const response = await this.client.get<GetBanksResponse>(url, {
    headers: this.buildHeaders(),
    params: this.defaultQueryParams(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// GET /api/funeral/banks
router.get('/banks', async (req, res) => {
  const data = await funeralInsuranceService.getBanks();
  res.json(data);
});
```

> **Caching note:** This is reference data that changes infrequently. Consider caching this response in-memory or via Redis with a TTL of 24 hours to reduce unnecessary upstream calls.

---

### 5.10 Education Content

**Purpose:** Returns marketing/education content to display on the relevant screen in the Agent Portal (e.g. on the quote initiation screen).

**Swagger:** `insurancereferencedata/v2`  
**Method:** `GET`  
**URI:** `/products/{productId}/education/educationtypes/{type}?channelid=10&version=1`

**Path params:**
- `productId` = EPC code e.g. `1390`
- `type` = `quote` | `claim` | `admin`

#### Response Interface

```typescript
export interface EducationContentItem {
  educationType: string;
  title: string;
  content: string;
  sortOrder?: number;
}

export interface EducationContentResponse {
  educationContent: EducationContentItem[];
}
```

#### Service Method

```typescript
async getEducationContent(
  productId: string,
  type: 'quote' | 'claim' | 'admin'
): Promise<EducationContentResponse> {
  const url = `${REF_DATA_BASE}/products/${productId}/education/educationtypes/${type}`;
  const response = await this.client.get<EducationContentResponse>(url, {
    headers: this.buildHeaders(),
    params: this.defaultQueryParams(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// GET /api/funeral/products/:productId/education/:type
router.get('/products/:productId/education/:type', async (req, res) => {
  const { productId, type } = req.params;
  const data = await funeralInsuranceService.getEducationContent(
    productId,
    type as 'quote' | 'claim' | 'admin'
  );
  res.json(data);
});
```

> **Caching note:** Same as GetBanks — education content is static per product. Cache with a 24-hour TTL keyed on `productId:type`.

---

### 5.11 Track Consent

**Purpose:** Records that the client has consented to Nedbank processing their personal information. **Must be called before Issue Policy.**

**Swagger:** `insurancereferencedata/v2`  
**Method:** `PUT`  
**URI:** `/products/{productId}/education/consents/{type}?channelid=10&version=1`

**Path params:**
- `productId` = EPC code e.g. `1390`
- `type` = `quote`

#### Request Interface

```typescript
export interface TrackConsentRequest {
  idNumber: string;
  consentGiven: boolean;
  consentDate: string;    // ISO datetime e.g. "2026-03-15T10:30:00"
  channelId?: string;
}
```

#### Response Interface

```typescript
export interface TrackConsentResponse {
  resultCode: string;
  resultDescription: string;
}
```

#### Service Method

```typescript
async trackConsent(
  productId: string,
  type: string,
  payload: TrackConsentRequest
): Promise<TrackConsentResponse> {
  const url = `${REF_DATA_BASE}/products/${productId}/education/consents/${type}`;
  const response = await this.client.put<TrackConsentResponse>(url, payload, {
    headers: this.buildHeaders(),
    params: this.defaultQueryParams(),
  });
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// PUT /api/funeral/products/:productId/consents/:type
router.put('/products/:productId/consents/:type', async (req, res) => {
  const { productId, type } = req.params;
  const data = await funeralInsuranceService.trackConsent(productId, type, req.body);
  res.json(data);
});
```

---

### 5.12 Client Details (ICON)

**Purpose:** Retrieves full client profile from the ICON system by ID number. Used to pre-populate the application form for existing Nedbank clients.

**Swagger:** `insuranceclientsreferencedata/v2`  
**Method:** `POST`  
**URI:** `/getclientdetails`

#### Request Interface

```typescript
export interface ClientDetailsRequest {
  idnumber: string;   // e.g. "97072300015"
}
```

#### Response Interface

```typescript
export interface ClientAddress {
  addressType: string;
  addressLine1?: string;
  addressLine2?: string;
  suburb?: string;
  city?: string;
  postalCode?: string;
  country?: string;
}

export interface ClientContactDetail {
  contactType: string;   // e.g. 'MOBILE', 'EMAIL', 'HOME'
  contactValue: string;
}

export interface ClientDetailsResponse {
  idNumber: string;
  title?: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  maritalStatus?: string;
  nationality?: string;
  addresses?: ClientAddress[];
  contactDetails?: ClientContactDetail[];
  employmentStatus?: string;
  occupation?: string;
  resultCode: string;
  resultDescription: string;
}
```

#### Service Method

```typescript
async getClientDetails(idNumber: string): Promise<ClientDetailsResponse> {
  const url = `${CLIENT_REF_BASE}/getclientdetails`;
  const response = await this.client.post<ClientDetailsResponse>(
    url,
    { idnumber: idNumber },
    { headers: this.buildHeaders() }
  );
  return response.data;
}
```

#### NedAccess Express Route

```typescript
// POST /api/funeral/clientdetails
router.post('/clientdetails', async (req, res) => {
  const { idnumber } = req.body;
  const data = await funeralInsuranceService.getClientDetails(idnumber);
  res.json(data);
});
```

---

## 6. Express Proxy Routes

All routes above are mounted under a single router. Wire it into your main Express app as follows:

```typescript
// src/routes/funeral.routes.ts
import express from 'express';
import { funeralInsuranceService } from '../services/funeralInsuranceService';
import { handleServiceError } from '../middleware/errorHandler';

const router = express.Router();

// All route handlers follow the same try/catch pattern:
const wrap = (fn: Function) => (req: express.Request, res: express.Response, next: express.NextFunction) =>
  Promise.resolve(fn(req, res, next)).catch(next);

// Mount all routes using wrap() for consistent async error capture
// ... (individual routes as documented in section 5)

export default router;
```

```typescript
// src/app.ts
import funeralRoutes from './routes/funeral.routes';

app.use('/api/funeral', funeralRoutes);
```

---

## 7. Error Handling

Nedbank API Gateway returns structured errors. The service layer should catch Axios errors and normalise them before returning to the frontend.

```typescript
// src/middleware/errorHandler.ts

import { AxiosError } from 'axios';

export interface NedAccessApiError {
  statusCode: number;
  resultCode: string;
  resultDescription: string;
  transactionId?: string;
  upstream?: unknown;
}

export function handleNedbankError(error: unknown): NedAccessApiError {
  if (error instanceof AxiosError) {
    const status = error.response?.status ?? 500;
    const body = error.response?.data;

    return {
      statusCode: status,
      resultCode: body?.resultCode ?? 'UPSTREAM_ERROR',
      resultDescription: body?.resultDescription ?? error.message,
      transactionId: error.config?.headers?.['x-ned-transaction-id'],
      upstream: body,
    };
  }
  return {
    statusCode: 500,
    resultCode: 'INTERNAL_ERROR',
    resultDescription: 'Unexpected error in funeral insurance service',
  };
}
```

```typescript
// In each route handler:
router.get('/banks', async (req, res) => {
  try {
    const data = await funeralInsuranceService.getBanks();
    res.json(data);
  } catch (err) {
    const apiError = handleNedbankError(err);
    res.status(apiError.statusCode).json(apiError);
  }
});
```

**HTTP status codes returned by Nedbank:**

| Code | Meaning |
|---|---|
| 200 | Success |
| 201 | Created (used by some POST endpoints) |
| 204 | No Content (e.g. RejectedReasons with no data) |
| 4xx | Client error — check `resultCode` / `resultDescription` |
| 5xx | Upstream error — log `x-ned-transaction-id` for Nedbank support trace |

---

## 8. Admin: API Configuration Management

### 8.1 Overview

The NedAccess Admin Portal exposes an **API Integrations** settings page (accessible only to users with the `ADMIN` or `SUPERADMIN` role) where all `NEDBANK_FUNERAL` configuration values can be viewed and updated without touching the server. When values are saved, the service reloads its config from the database automatically — no restart required.

**Admin route:** `/admin/settings/api-integrations`  
**Keycloak role guard:** `ADMIN` | `SUPERADMIN`

### 8.2 Backend Routes

```typescript
// src/routes/admin/apiConfig.routes.ts
import express from 'express';
import { requireRole } from '../../middleware/auth';
import { getServiceConfig, upsertConfigValue } from '../../repositories/apiConfigRepository';
import { funeralInsuranceService } from '../../services/funeralInsuranceService';
import { decrypt } from '../../services/configEncryptionService';
import { pool } from '../../db/mssql';

const router = express.Router();

// GET /api/admin/config/:serviceKey/:environment
// Returns all config keys for a service. Secret values are masked — never returned in plaintext.
router.get('/:serviceKey/:environment', requireRole(['ADMIN', 'SUPERADMIN']), async (req, res) => {
  const { serviceKey, environment } = req.params;
  const result = await pool.request()
    .input('serviceKey', serviceKey)
    .input('environment', environment)
    .query(`
      SELECT config_key, is_secret, description, updated_by, updated_at
      FROM api_configurations
      WHERE service_key = @serviceKey AND environment = @environment
      ORDER BY config_key
    `);

  // Secret values are NEVER returned to the frontend — only the key names and metadata
  const rows = result.recordset.map(r => ({
    configKey:   r.config_key,
    isSecret:    r.is_secret === 1,
    description: r.description,
    updatedBy:   r.updated_by,
    updatedAt:   r.updated_at,
    value:       r.is_secret ? '••••••••' : null,  // non-secret values returned separately below
  }));

  // For non-secret values, return the plaintext so the UI can show current values
  const nonSecrets = await pool.request()
    .input('serviceKey', serviceKey)
    .input('environment', environment)
    .query(`
      SELECT config_key, config_value
      FROM api_configurations
      WHERE service_key = @serviceKey AND environment = @environment AND is_secret = 0
    `);

  const nonSecretMap: Record<string, string> = {};
  for (const r of nonSecrets.recordset) {
    nonSecretMap[r.config_key] = r.config_value;
  }

  res.json(rows.map(r => ({
    ...r,
    value: r.isSecret ? '••••••••' : nonSecretMap[r.configKey] ?? '',
  })));
});

// PUT /api/admin/config/:serviceKey/:environment/:configKey
// Updates a single config value. Triggers a service config reload.
router.put('/:serviceKey/:environment/:configKey', requireRole(['ADMIN', 'SUPERADMIN']), async (req, res) => {
  const { serviceKey, environment, configKey } = req.params;
  const { value, isSecret, changeReason } = req.body as {
    value: string;
    isSecret: boolean;
    changeReason?: string;
  };

  if (!value || value.trim() === '') {
    return res.status(400).json({ error: 'value is required' });
  }

  const updatedBy = (req as any).user?.username ?? 'unknown';

  await upsertConfigValue(serviceKey, environment, configKey, value, isSecret, updatedBy, changeReason);

  // Reload the live service config so the change takes effect immediately
  if (serviceKey === 'NEDBANK_FUNERAL') {
    await funeralInsuranceService.loadConfig(environment);
  }

  res.json({ success: true, message: `${configKey} updated and service config reloaded.` });
});

// GET /api/admin/config/:serviceKey/:environment/audit
// Returns the audit trail for a service configuration
router.get('/:serviceKey/:environment/audit', requireRole(['ADMIN', 'SUPERADMIN']), async (req, res) => {
  const { serviceKey, environment } = req.params;
  const result = await pool.request()
    .input('serviceKey', serviceKey)
    .input('environment', environment)
    .query(`
      SELECT TOP 100
        config_key, changed_by, changed_at, change_reason
      FROM api_configuration_audit
      WHERE service_key = @serviceKey AND environment = @environment
      ORDER BY changed_at DESC
    `);
  // Note: previous_value and new_value (encrypted ciphertext) are intentionally excluded from this response
  res.json(result.recordset);
});

export default router;
```

```typescript
// src/app.ts — mount admin config routes
import apiConfigAdminRoutes from './routes/admin/apiConfig.routes';
app.use('/api/admin/config', apiConfigAdminRoutes);
```

### 8.3 Frontend: API Configuration Panel (React/TypeScript)

**Component:** `src/components/admin/ApiConfigPanel.tsx`

The panel renders a table of all config keys for a selected service and environment. Secret fields show `••••••••` and reveal an input only when the user explicitly clicks **Edit**. A change reason is required for secret value updates.

```typescript
interface ConfigRow {
  configKey: string;
  isSecret: boolean;
  description: string;
  updatedBy: string;
  updatedAt: string;
  value: string;        // '••••••••' for secrets, plaintext for non-secrets
}

// Key UI behaviours:
// - Environment toggle: QA | PRODUCTION (defaults to QA)
// - Inline edit per row — clicking "Edit" replaces the masked value with a password input for secrets,
//   or a text input for non-secrets
// - Save requires a changeReason textarea for secret fields
// - On successful save, show a toast: "IBM_CLIENT_SECRET updated. Config reloaded."
// - Audit log tab within the panel shows last 100 changes (config_key, changed_by, changed_at, reason)
// - All PUT calls go to: PUT /api/admin/config/NEDBANK_FUNERAL/{environment}/{configKey}
```

**Route guard on the frontend:**

```typescript
// Only render the admin settings route if the Keycloak token contains the ADMIN or SUPERADMIN role
<Route
  path="/admin/settings/api-integrations"
  element={
    <RoleGuard roles={['ADMIN', 'SUPERADMIN']}>
      <ApiConfigPanel serviceKey="NEDBANK_FUNERAL" />
    </RoleGuard>
  }
/>
```

---

## 9. Admin: Funeral Insurance API Testing Tab

### 9.1 Overview

A dedicated **API Testing** tab in the Admin Portal (`/admin/api-testing/funeral`) allows administrators to fire individual Nedbank API calls, inspect the raw request and response, and verify that the configured credentials are working — without needing Postman or direct server access.

**Admin route:** `/admin/api-testing/funeral`  
**Keycloak role guard:** `ADMIN` | `SUPERADMIN`  
**Important:** The testing tab calls the **same backend proxy routes** documented in section 5. It does not call Nedbank directly from the browser. All credentials remain server-side.

### 9.2 Backend Test Route

A single passthrough test route accepts any of the 12 endpoint identifiers with overridable inputs, executes the call, and returns a structured test result including the request that was sent (with secrets masked) and the raw upstream response.

```typescript
// src/routes/admin/funeralApiTest.routes.ts
import express from 'express';
import { requireRole } from '../../middleware/auth';
import { funeralInsuranceService } from '../../services/funeralInsuranceService';
import { handleNedbankError } from '../../middleware/errorHandler';

const router = express.Router();

export type FuneralTestEndpoint =
  | 'maximumDependents'
  | 'coverAmountRanges'
  | 'coverAmountDetails'
  | 'policySectionCount'
  | 'dependentList'
  | 'generateQuote'
  | 'issuePolicy'
  | 'rejectionReasons'
  | 'getBanks'
  | 'educationContent'
  | 'trackConsent'
  | 'clientDetails';

export interface TestPayload {
  endpoint: FuneralTestEndpoint;
  params: Record<string, unknown>;   // Endpoint-specific inputs — see section 10.3
}

export interface TestResult {
  endpoint: FuneralTestEndpoint;
  timestamp: string;
  durationMs: number;
  success: boolean;
  httpStatus: number;
  requestSummary: {
    method: string;
    url: string;
    headers: Record<string, string>;   // Secrets replaced with '••••••••'
    body?: unknown;
  };
  response: unknown;
  error?: string;
}

// POST /api/admin/funeral-test
router.post('/', requireRole(['ADMIN', 'SUPERADMIN']), async (req, res) => {
  const { endpoint, params } = req.body as TestPayload;
  const start = Date.now();
  let result: unknown;
  let httpStatus = 200;
  let success = true;
  let errorMsg: string | undefined;

  try {
    result = await dispatchTestCall(endpoint, params);
  } catch (err) {
    success = false;
    const apiError = handleNedbankError(err);
    httpStatus = apiError.statusCode;
    errorMsg = apiError.resultDescription;
    result = apiError;
  }

  const testResult: TestResult = {
    endpoint,
    timestamp: new Date().toISOString(),
    durationMs: Date.now() - start,
    success,
    httpStatus,
    requestSummary: buildRequestSummary(endpoint, params),
    response: result,
    error: errorMsg,
  };

  // Log test execution for audit trail
  console.info(`[ADMIN_API_TEST] ${endpoint} by ${(req as any).user?.username} — ${httpStatus} in ${testResult.durationMs}ms`);

  res.json(testResult);
});

async function dispatchTestCall(endpoint: FuneralTestEndpoint, params: Record<string, unknown>): Promise<unknown> {
  switch (endpoint) {
    case 'maximumDependents':
      return funeralInsuranceService.getMaximumDependents(
        params.productId as string,
        params.isMMCovered as boolean
      );
    case 'coverAmountRanges':
      return funeralInsuranceService.getCoverAmountRanges(
        params.productId as string,
        params.payload as any
      );
    case 'coverAmountDetails':
      return funeralInsuranceService.getCoverAmountDetails(
        params.productId as string,
        params.idNumbers as string[]
      );
    case 'policySectionCount':
      return funeralInsuranceService.getPolicySectionCount(
        params.productCategoryId as string,
        params.clientId as string
      );
    case 'dependentList':
      return funeralInsuranceService.getDependentList(params.payload as any);
    case 'generateQuote':
      return funeralInsuranceService.generateQuote(
        params.productCode as string,
        params.payload as any
      );
    case 'issuePolicy':
      return funeralInsuranceService.issuePolicy(
        params.productCode as string,
        params.payload as any
      );
    case 'rejectionReasons':
      return funeralInsuranceService.getRejectionReasons(params.featureType as string);
    case 'getBanks':
      return funeralInsuranceService.getBanks();
    case 'educationContent':
      return funeralInsuranceService.getEducationContent(
        params.productId as string,
        params.type as 'quote' | 'claim' | 'admin'
      );
    case 'trackConsent':
      return funeralInsuranceService.trackConsent(
        params.productId as string,
        params.type as string,
        params.payload as any
      );
    case 'clientDetails':
      return funeralInsuranceService.getClientDetails(params.idNumber as string);
    default:
      throw new Error(`Unknown test endpoint: ${endpoint}`);
  }
}

function buildRequestSummary(endpoint: FuneralTestEndpoint, params: Record<string, unknown>) {
  // Build a human-readable request summary — mask all secret header values
  return {
    method: getMethodForEndpoint(endpoint),
    url: `[proxied via NedAccess backend — see service logs for x-ned-transaction-id]`,
    headers: {
      'x-ned-tenant-code': 'NANNL',
      'x-ibm-client-id': '••••••••',
      'x-ibm-client-secret': '••••••••',
      'x-ned-transaction-id': '[generated per call]',
    },
    body: ['maximumDependents', 'getBanks', 'rejectionReasons', 'educationContent'].includes(endpoint)
      ? undefined
      : params.payload ?? params,
  };
}

function getMethodForEndpoint(endpoint: FuneralTestEndpoint): string {
  const methods: Record<FuneralTestEndpoint, string> = {
    maximumDependents: 'GET',
    coverAmountRanges: 'POST',
    coverAmountDetails: 'POST',
    policySectionCount: 'POST',
    dependentList: 'POST',
    generateQuote: 'POST',
    issuePolicy: 'POST',
    rejectionReasons: 'GET',
    getBanks: 'GET',
    educationContent: 'GET',
    trackConsent: 'PUT',
    clientDetails: 'POST',
  };
  return methods[endpoint];
}

export default router;
```

```typescript
// src/app.ts
import funeralApiTestRoutes from './routes/admin/funeralApiTest.routes';
app.use('/api/admin/funeral-test', funeralApiTestRoutes);
```

### 9.3 Test Payload Reference

For each endpoint, this is the `params` shape the admin frontend should send:

| Endpoint | `params` shape |
|---|---|
| `maximumDependents` | `{ productId: "1390", isMMCovered: true }` |
| `coverAmountRanges` | `{ productId: "1390", payload: { CategoryType: ["Spouse"], mainMemberCoverAmount: 5000, dependentAge: 34, dependentsCount: 1 } }` |
| `coverAmountDetails` | `{ productId: "1390", idNumbers: ["9707230001392"] }` |
| `policySectionCount` | `{ productCategoryId: "FUN", clientId: "9707230001392" }` |
| `dependentList` | `{ payload: { dependentAge: 25, genderCode: "2", relationCategory: "SPOUSE", productId: "1390", isMMCovered: "true" } }` |
| `generateQuote` | `{ productCode: "1390", payload: { mainMember: { idNumber: "...", coverAmount: 10000, ... }, dependents: [] } }` |
| `issuePolicy` | `{ productCode: "1390", payload: { quoteReferenceNumber: "...", consentTracked: true, mainMember: { ... } } }` |
| `rejectionReasons` | `{ featureType: "1" }` |
| `getBanks` | `{}` |
| `educationContent` | `{ productId: "1390", type: "quote" }` |
| `trackConsent` | `{ productId: "1390", type: "quote", payload: { idNumber: "...", consentGiven: true, consentDate: "2026-03-30T10:00:00" } }` |
| `clientDetails` | `{ idNumber: "97072300015" }` |

### 9.4 Frontend: API Testing Tab (React/TypeScript)

**Component:** `src/components/admin/FuneralApiTestTab.tsx`

```
┌─────────────────────────────────────────────────────────────┐
│  🔧  Funeral Insurance — API Test Console          [QA ▾]   │
├──────────────────────┬──────────────────────────────────────┤
│  Endpoint            │  Parameters                          │
│  ─────────────────   │  ─────────────────────────────────   │
│  ○ Maximum Dependents│  productId      [ 1390        ]      │
│  ○ Cover Amt Ranges  │  isMMCovered    [ true   ▾   ]      │
│  ● Cover Amt Details │                                      │
│  ○ Policy Sec Count  │                                      │
│  ○ Dependent List    │                                      │
│  ○ Generate Quote    │  ┌─ Raw JSON Body ──────────────┐    │
│  ○ Issue Policy      │  │ {                            │    │
│  ○ Rejection Reasons │  │   "idNumbers": ["970723..."] │    │
│  ○ Get Banks         │  │ }                            │    │
│  ○ Education Content │  └──────────────────────────────┘    │
│  ○ Track Consent     │                                      │
│  ○ Client Details    │         [ ▶ Run Test ]               │
├──────────────────────┴──────────────────────────────────────┤
│  Result  ✅ 200 OK  •  143ms  •  2026-03-30T10:42:01Z       │
│  ─────────────────────────────────────────────────────────  │
│  Request  │  Response  │  Headers                           │
│  ─────────────────────────────────────────────────────────  │
│  {                                                          │
│    "coverAmountDetails": [                                  │
│      { "idNumber": "9707230001392",                         │
│        "minimumCoverAmount": 5000,                          │
│        "maximumCoverAmount": 100000 }                       │
│    ]                                                        │
│  }                                                          │
│                                         [ Copy ] [ Clear ]  │
└─────────────────────────────────────────────────────────────┘
```

**Key UI implementation notes:**

- Endpoint list on the left renders as a radio group, one item per endpoint.
- Selecting an endpoint on the left renders a **parameter form** on the right. Simple endpoints (getBanks, rejectionReasons) get plain input fields. Complex endpoints (generateQuote, issuePolicy, dependentList) expose a **raw JSON textarea** pre-populated with the sample payload from section 10.3 so the admin can edit and fire.
- The **environment toggle** (QA / PRODUCTION) is passed as a query param to the backend, which switches which config row is loaded for that call. Default is QA.
- On **Run Test**, the frontend POSTs to `POST /api/admin/funeral-test` with `{ endpoint, params }`.
- The result panel shows three sub-tabs: **Response** (pretty-printed JSON), **Request** (the masked request summary), and **Headers** (the non-secret headers).
- HTTP status badge: green for 2xx, amber for 4xx, red for 5xx.
- **Copy** button copies the raw response JSON to clipboard.
- **Clear** resets the result panel.
- A **Test History** section below the result panel shows the last 10 test calls made in the current session (endpoint name, status, duration, timestamp) — stored in component state only, not persisted.
- `issuePolicy` endpoint shows a **confirmation modal** before firing: _"This will attempt to issue a live policy. Only use on QA. Are you sure?"_ The Run button for issuePolicy is styled in amber to signal caution.

```typescript
// Core state shape for the testing tab component
interface TestTabState {
  selectedEndpoint: FuneralTestEndpoint;
  params: Record<string, unknown>;
  rawJsonMode: boolean;          // true for complex endpoints
  rawJsonText: string;           // editable JSON string for complex payloads
  environment: 'QA' | 'PRODUCTION';
  loading: boolean;
  result: TestResult | null;
  history: TestResult[];         // last 10, session-only
  confirmIssuePolicy: boolean;   // show confirmation modal
}

// On endpoint change, reset params to the default sample from section 10.3
function getDefaultParams(endpoint: FuneralTestEndpoint): Record<string, unknown> {
  const defaults: Record<FuneralTestEndpoint, Record<string, unknown>> = {
    maximumDependents:  { productId: '1390', isMMCovered: true },
    coverAmountRanges:  { productId: '1390', payload: { CategoryType: ['Spouse'], mainMemberCoverAmount: 5000, dependentAge: 34, dependentsCount: 1 } },
    coverAmountDetails: { productId: '1390', idNumbers: [''] },
    policySectionCount: { productCategoryId: 'FUN', clientId: '' },
    dependentList:      { payload: { dependentAge: 25, genderCode: '2', relationCategory: 'SPOUSE', productId: '1390', isMMCovered: 'true' } },
    generateQuote:      { productCode: '1390', payload: {} },
    issuePolicy:        { productCode: '1390', payload: { quoteReferenceNumber: '', consentTracked: true } },
    rejectionReasons:   { featureType: '1' },
    getBanks:           {},
    educationContent:   { productId: '1390', type: 'quote' },
    trackConsent:       { productId: '1390', type: 'quote', payload: { idNumber: '', consentGiven: true, consentDate: new Date().toISOString() } },
    clientDetails:      { idNumber: '' },
  };
  return defaults[endpoint];
}
```

### 9.5 Route Guard & Security Rules

- The test route `POST /api/admin/funeral-test` is protected by `requireRole(['ADMIN', 'SUPERADMIN'])` on the backend — a missing or insufficient Keycloak token returns `403`.
- The `issuePolicy` endpoint is **additionally checked** server-side: if the active config environment is `PRODUCTION`, the test route returns `403` with the message _"Issue Policy cannot be executed via the test console in PRODUCTION. Use QA only."_
- All test executions are logged at `INFO` level with the admin's username and the transaction ID so they are traceable in CloudWatch / your log aggregator.
- Secret header values (`x-ibm-client-id`, `x-ibm-client-secret`) are **never** included in the `TestResult.requestSummary` returned to the browser — only `••••••••` is sent.

---

## 10. Open / TBC Items

The following items were flagged as unconfirmed in the source API documentation and must be resolved with the Nedbank integration team before go-live:

| # | Item | Current assumption | Action required |
|---|---|---|---|
| 1 | `accept-language` code for Namibia | `en-NA` | Confirm correct IETF tag with Nedbank |
| 2 | Channel ID for NedWebPortal | `10` | Confirm with Nedbank — doc shows `10 = NedWebPortal ???` |
| 3 | EPC code for Individual R10 000 | `4227` | Confirm — highlighted as uncertain in source doc |
| 4 | Maximum active policies for Individual R10 000 | `1??` | Confirm limit with Nedbank product team |
| 5 | Generate Quote — full request/response schema | Inferred from page renders | Obtain definitive Swagger or JSON samples from Nedbank |
| 6 | Issue Policy — full request/response schema | Inferred from page renders | Obtain definitive Swagger or JSON samples from Nedbank |
| 7 | `x-ibm-client-id` / `x-ibm-client-secret` values | Not in docs — via secure channel | Obtain from Nedbank API team |
| 8 | Production base URL | `api-q` = QA only | Obtain production URL from Nedbank before UAT sign-off |
