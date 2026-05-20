# Nedbank Funeral Insurance API — Architecture Reference

This document describes how the Nedbank Funeral Insurance API integration works end-to-end: environment selection, credential management, request flow, payload templating, logging, and the admin tooling.

---

## 1. High-Level Overview

```
Browser / Mobile App
        │
        ▼
NedAccess Backend (Express)
        │
        ├─ /funeral/*             ← end-user facing routes
        ├─ /admin/funeral-api-test ← admin API test UI
        └─ FuneralInsuranceService ← single shared service instance
                │
                ├─ loadConfig()       ← reads api_configurations table
                ├─ buildHeaders()     ← IBM + Nedbank headers
                ├─ request()          ← wraps every HTTP call
                │       ├─ Template resolver  (payload templates)
                │       └─ External API logger
                │
                └─ Nedbank API (QA or PRODUCTION endpoint)
```

---

## 2. Environment Selection

### Problem it solves
Both staging and production servers run with `NODE_ENV=production`. Using `NODE_ENV` to decide which Nedbank credentials to load was ambiguous — staging incorrectly ended up using PRODUCTION credentials.

### Solution: `nedbank_api_environment` system setting
Each deployment's **own database** holds a `system_settings` row that explicitly declares which environment to use.

| Deployment | DB row value | Nedbank endpoint used |
|---|---|---|
| Staging | `QA` | Nedbank QA |
| Production | `PRODUCTION` | Nedbank PRODUCTION |

### Flow at startup (`server.ts`)

```
bootstrap()
    │
    ├─ AppDataSource.initialize()       ← connects to SQL Server
    │
    ├─ getSystemSetting('nedbank_api_environment')
    │       └─ returns 'QA' or 'PRODUCTION'
    │           (falls back to 'QA' if row missing or query fails)
    │
    └─ funeralInsuranceService.loadConfig('QA' | 'PRODUCTION')
            └─ reads api_configurations table
               for service_key = 'NEDBANK_FUNERAL' + environment
```

### Hot-reload (no restart needed)
When an admin changes `nedbank_api_environment` in the System Settings page:

```
PUT /admin/system-settings/nedbank_api_environment
        │
        ├─ updateSystemSetting() → saves to DB
        │
        └─ funeralInsuranceService.loadConfig(newEnv)
                └─ immediately re-reads api_configurations
                   and rebuilds headers/base URLs
```

---

## 3. Credential Storage (`api_configurations` table)

Credentials are stored per `(service_key, environment)` pair. Secret values are encrypted at rest with AES-256-GCM.

### Table structure
| Column | Description |
|---|---|
| `service_key` | e.g. `NEDBANK_FUNERAL` |
| `environment` | `QA` or `PRODUCTION` |
| `config_key` | e.g. `IBM_CLIENT_ID`, `BASE_URL` |
| `config_value` | plaintext or AES-256-GCM ciphertext |
| `is_secret` | whether to encrypt/decrypt the value |
| `updated_by` | who last changed it |

### Known config keys for `NEDBANK_FUNERAL`
| Key | Description |
|---|---|
| `BASE_URL` | Root URL of the Nedbank API gateway |
| `IBM_CLIENT_ID` | IBM API Gateway client ID |
| `IBM_CLIENT_SECRET` | IBM API Gateway client secret (encrypted) |
| `TENANT_CODE` | Nedbank tenant code |
| `CHANNEL_ID` | Channel identifier (default `10`) |
| `API_VERSION` | API version (default `1`) |
| `ACCEPT_LANGUAGE` | Accept-Language header (default `en-NA`) |
| `PRODUCT_CATEGORY_ID` | Product category (default `FUN`) |
| `EPC_PRODUCT_ID_TCS` | EPC product ID for TCS variant |
| `EPC_PRODUCT_ID_FIXED_10K` | EPC product ID for Fixed 10K |
| `EPC_PRODUCT_ID_FIXED_30K` | EPC product ID for Fixed 30K |

### Encryption (`secrets.ts`)
```
sealSecret(plaintext)
    → randomIV (12 bytes)
    → AES-256-GCM encrypt with key derived from SECRETS_ENC_KEY env var
    → base64url(IV + AuthTag + ciphertext)

openSecret(token)
    → base64url decode
    → AES-256-GCM decrypt
    → plaintext string
```

Every write to `api_configurations` also appends a row to `api_configuration_audit` (masked for secrets).

---

## 4. `FuneralInsuranceService` — Core Service

Singleton (`funeralInsuranceService`) instantiated once at module load, configured via `loadConfig()`.

### Base URL structure
After `loadConfig()` the service builds four base paths:

| Property | Path |
|---|---|
| `refDataBase` | `{BASE_URL}/wealthservices/insurancereferencedata/v2` |
| `clientRefBase` | `{BASE_URL}/wealthservices/insuranceclientsreferencedata/v2` |
| `quoteAdminBase` | `{BASE_URL}/wealthmanagement/lifeinsurancepolicyadmin/products/v4` |
| `issuePolicyBase` | `{BASE_URL}/wealthmanagement/lifeinsurancequote/products/v4` |

### Request headers (every call)
```json
{
  "accept-language": "en-NA",
  "x-ned-transaction-id": "<UUID v4>",
  "x-ned-tenant-code": "<TENANT_CODE>",
  "x-ibm-client-id": "<IBM_CLIENT_ID>",
  "x-ibm-client-secret": "<IBM_CLIENT_SECRET>",
  "Content-Type": "application/json"
}
```

### The `request()` wrapper

Every API method routes through the internal `request()` method, which handles:

1. **Template resolution** (POST/PUT only) — looks up a payload template from the in-memory cache, resolves `{{placeholder}}` values, then sends the resolved JSON instead of the raw body
2. **HTTP call** — via Axios with 30s timeout
3. **External API logging** — writes to `external_api_call_logs` (if feature flag enabled), including PII-masked request/response bodies

```
service.getCoverAmountRanges(productId, payload, applicationId)
        │
        └─ request({ operation: 'getCoverAmountRanges', method: 'POST', ... })
                │
                ├─ getPayloadTemplateJson()   ← cache lookup / DB fallback
                │
                ├─ buildTemplateContext()     ← aggregates application data
                │
                ├─ resolveTemplateJson()      ← replaces {{placeholders}}
                │
                ├─ axios.post(url, resolvedBody, { headers })
                │
                └─ logExternalApiCall()       ← async, non-blocking
```

---

## 5. All 12 API Operations

| # | Method name | HTTP | Endpoint path | Base |
|---|---|---|---|---|
| 1 | `getMaximumDependents` | GET | `/products/{productId}/maximumdependents` | clientRefBase |
| 2 | `getCoverAmountRanges` | POST | `/products/{productId}/coveramountranges` | clientRefBase |
| 3 | `getCoverAmountDetails` | POST | `/products/{productId}/coveramountdetails` | clientRefBase |
| 4 | `getPolicySectionCount` | POST | `/products/{productCategoryId}/policysectioncounts` | refDataBase |
| 5 | `getDependentList` | POST | `/products/dependentlists` | clientRefBase |
| 6 | `generateQuote` | POST | `/policies/{productCode}` | quoteAdminBase |
| 7 | `issuePolicy` | POST | `/quotes/{productCode}` | issuePolicyBase |
| 8 | `getRejectionReasons` | GET | `/products/{featureType}/rejectionreasons` | refDataBase |
| 9 | `getBanks` | GET | `/products/banks` | refDataBase |
| 10 | `getEducationContent` | GET | `/products/{productId}/education/educationtypes/{type}` | refDataBase |
| 11 | `trackConsent` | PUT | `/products/{productId}/education/consents/{type}` | refDataBase |
| 12 | `getClientDetails` | POST | `/getclientdetails` | clientRefBase |

GET operations do **not** use payload templates or log request bodies. POST/PUT operations use both.

---

## 6. Payload Template System

Allows custom JSON request bodies to be stored in the database and resolved at runtime with application data. This means the Nedbank API payloads can be changed without code deployments.

### Storage (`api_payload_templates` table)
| Column | Description |
|---|---|
| `service_key` | `NEDBANK_FUNERAL` |
| `environment` | `QA` or `PRODUCTION` |
| `operation` | e.g. `getCoverAmountRanges` |
| `template_json` | JSON string with `{{placeholder}}` expressions |
| `description` | Human-readable label |

### In-memory cache (`funeralPayloadTemplateCache.ts`)
All templates for a `(serviceKey, environment)` pair are loaded together and cached for **24 hours**. Writing a new template via the admin UI calls `invalidatePayloadTemplates()` to force an immediate reload on the next request.

### Template resolution flow

```
buildTemplateContext({ applicationId, base: { params, body } })
        │
        ├─ getApplicationAnswers(applicationId)     → answers.*
        ├─ getApplicationSection('dependants')      → sections.dependants.*
        ├─ getApplicationMetadata(applicationId)    → apiMetadata.*
        ├─ getIdentityDetailsByUserId(userId)       → identity.*
        ├─ getUserForIntegration(userId)            → user.*
        ├─ getContactDetailsForIntegration(userId)  → contact.*
        └─ getAddressesByUserId(userId)             → address.residential.*, address.postal.*

Runtime params (base.params) override identity-derived params.
```

### Placeholder namespaces
| Syntax | Source |
|---|---|
| `{{answers.field_key}}` | Saved form answer from `application_answers` |
| `{{identity.id_number}}` | KYC identity row |
| `{{user.email}}` | User account row |
| `{{contact.phone}}` | Contact details row |
| `{{address.residential.street}}` | Address row |
| `{{sections.dependants}}` | Dependants section data |
| `{{apiMetadata.someKey}}` | JSON stored in `api_metadata` column |
| `{{params.productId}}` | Runtime param (from calling code) |
| `{{body.someField}}` | Live form data passed at call time |

### Type preservation
If a template value is **exactly** `{{placeholder}}` (no surrounding text), the resolved value keeps its original type (number, boolean, object). If it appears inside a string (e.g. `"prefix {{placeholder}}"`) it becomes a string.

---

## 7. External API Logging

Controlled by the `external_api_logging_enabled` feature flag in `system_settings`.

### What is logged
Every request/response pair in `external_api_call_logs` (in the **logs** database):

| Field | Description |
|---|---|
| `service_key` | `NEDBANK_FUNERAL` |
| `environment` | `QA` / `PRODUCTION` |
| `operation` | e.g. `getCoverAmountRanges` |
| `method` | GET / POST / PUT |
| `url` | Full URL called |
| `correlation_id` | `x-ned-transaction-id` UUID |
| `application_id` | If the call was for a specific application |
| `query_json` | Query string params (PII masked) |
| `request_headers_json` | Headers sent (PII masked) |
| `request_body_json` | Resolved request payload (PII masked) |
| `status_code` | HTTP response code |
| `duration_ms` | Round-trip time |
| `response_body_json` | Response body (PII masked) |
| `error_json` | Error details if the call failed |

Logging is **non-blocking** — failures never break the API call flow.

---

## 8. Frontend Routes (user-facing, `/funeral/*`)

All under `requireAuth` middleware. These are thin pass-throughs from the frontend to `FuneralInsuranceService`.

| Route | Operation |
|---|---|
| GET `/funeral/product-config` | Returns product IDs from loaded config |
| GET `/funeral/products/:productId/maximumdependents` | Max dependants lookup |
| POST `/funeral/products/:productId/coveramountranges` | Cover range validation |
| POST `/funeral/products/:productId/coveramountdetails` | Cover details |
| POST `/funeral/products/:productCategoryId/policysectioncounts` | Policy section count |
| POST `/funeral/products/dependentlists` | Dependent list / validation |
| POST `/funeral/quote/:productCode` | Generate quote |
| POST `/funeral/issue/:productCode` | Issue policy |
| GET `/funeral/products/rejectionreasons` | Rejection reasons lookup |
| GET `/funeral/products/banks` | Banks lookup |
| GET `/funeral/products/:productId/education/:type` | Education content |
| PUT `/funeral/products/:productId/consents/:type` | Track consent |
| POST `/funeral/getclientdetails` | ICON client lookup |

---

## 9. Admin Routes (`/admin/*`, role: `admin`)

### API Configuration
| Route | Description |
|---|---|
| GET `/admin/api-configurations` | List service keys |
| GET `/admin/api-configurations/:key/:env` | Get config (secrets masked) |
| PUT `/admin/api-configurations/:key/:env/:configKey` | Upsert a config value |
| GET `/admin/api-configurations/:key/:env/audit` | Audit trail |

Writing a config value via this endpoint also calls `funeralInsuranceService.loadConfig()` to hot-reload immediately.

### API Testing
| Route | Description |
|---|---|
| POST `/admin/funeral-api-test` | Run any Nedbank operation from the UI |

Body: `{ endpoint, params, environment, applicationId }`. `issuePolicy` is blocked against PRODUCTION. Loads the config for the requested environment before dispatching.

### Payload Templates
| Route | Description |
|---|---|
| GET `/admin/funeral-payload-templates/:env` | List all templates |
| PUT `/admin/funeral-payload-templates/:env/:operation` | Create/update a template |
| POST `/admin/funeral-payload-templates/:env/:operation/preview` | Preview resolved payload |

Preview accepts `{ applicationId, body }` and returns both the raw template and the fully resolved JSON.

### External API Logs
| Route | Description |
|---|---|
| GET `/admin/external-api-logs` | Paginated log viewer (filter by service, env, operation) |

### System Settings
| Route | Description |
|---|---|
| GET `/admin/system-settings` | List all settings (optionally filtered by category) |
| GET `/admin/system-settings/:key` | Get single setting |
| PUT `/admin/system-settings/:key` | Update a setting (triggers hot-reload for `nedbank_api_environment`) |
| DELETE `/admin/system-settings/:key` | Delete a setting |

---

## 10. Database Tables Summary

| Table | Database | Purpose |
|---|---|---|
| `api_configurations` | ops | Nedbank API credentials per `(service_key, environment)` |
| `api_configuration_audit` | ops | Full change history for credentials |
| `api_payload_templates` | ops | JSON payload templates per `(service_key, environment, operation)` |
| `system_settings` | ops | Feature flags and global settings including `nedbank_api_environment` |
| `external_api_call_logs` | logs | Every Nedbank HTTP request/response, PII-masked |

---

## 11. End-to-End Request Flow (Example: `getCoverAmountRanges`)

```
1. Frontend (useFuneralApi.ts)
   POST /funeral/products/{productId}/coveramountranges
   Body: { category, dateOfBirth, ... }

2. funeral.ts route
   funeralInsuranceService.getCoverAmountRanges(productId, req.body)

3. FuneralInsuranceService.request()
   ├─ getPayloadTemplateJson('NEDBANK_FUNERAL', 'QA', 'getCoverAmountRanges')
   │       └─ cache hit or DB lookup → template JSON string
   │
   ├─ buildTemplateContext({ applicationId, base: { params: {productId}, body: req.body } })
   │       └─ queries application_answers, identities, users, contact_details, addresses
   │
   ├─ resolveTemplateJson(parsedTemplate, ctx)
   │       └─ replaces all {{placeholder}} → final request payload
   │
   ├─ axios.POST(url, resolvedPayload, { headers })
   │       └─ Nedbank API returns cover ranges
   │
   └─ logExternalApiCall(...)   ← async, non-blocking

4. Response flows back to frontend
```

---

## 12. Key Design Decisions

| Decision | Rationale |
|---|---|
| Singleton service with `loadConfig()` | Allows hot-reload without restart; only one Axios instance |
| `system_settings.nedbank_api_environment` controls env | Decouples from `NODE_ENV`; staging DB says QA, prod DB says PRODUCTION |
| Payload templates in DB with in-memory cache | Change payloads without code deployments; 24h cache avoids DB hits on every request |
| `issuePolicy` blocked from admin test UI in PRODUCTION | Prevents accidental live policy issuance during testing |
| Secrets encrypted with AES-256-GCM | IBM credentials never stored in plaintext; `SECRETS_ENC_KEY` env var is the root secret |
| Logging in separate `logs` database | Log volume doesn't affect main DB performance; can be truncated independently |
| Non-blocking logging | API failures in the logging layer never degrade the user-facing API call |
