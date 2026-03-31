# Funeral Cover — Agent Quote-First Flow: Project Scope

## Feature Summary

A new "Generate Quote" flow on the agent portal that:
1. Lets an agent capture only the product-relevant details to generate a premium quote (no KYC required)
2. Shows the client a quote summary with the calculated/API-returned premium
3. When the client accepts, triggers the KYC wizard
4. After KYC completes, automatically creates the application with all quote details pre-populated — agent only needs to complete banking, beneficiary, and declaration fields before submitting

---

## Affected Products

| Product | Product Key | Quote Engine |
|---|---|---|
| NNLA Funeral Plan | `funeral_cover` | Local calculation via `funeralPremiumService.ts` |
| MyCover Funeral | `funeral_cover_tcs` | Nedbank live API via `nedbankFuneralCoverOrchestrator.ts` |

Both products are in scope. The two differ in quote complexity (local maths vs. API call), but the overall flow is identical.

---

## Background: Why This Feature is Needed

### Current Agent Flow

```
Agent Dashboard
  → KYC Wizard (7 steps: ID upload, identity, address x2, employment, review)
  → KYC PASSED — identity stored in DB
  → Create Application (product selected)
  → Pre-fill from KYC data
  → Agent fills all product fields (plan, cover amounts, dependants, etc.)
  → Submit
```

**Problem:** The agent must complete the full 7-step KYC before the client has seen or agreed to any quote. If the client declines the product after seeing the premium, the KYC effort is wasted. Sales conversations naturally start with "how much will this cost me?" — not with document scanning.

---

## Proposed New Flow

```
Agent Dashboard
  → "Generate Quote" (no client selected, no KYC needed)
  → Agent captures product fields only (plan, cover amounts, DOBs for rating)
  → Real-time/API premium displayed to client
  → Client accepts the quote
  → KYC Wizard launched (quote ID passed as context)
  → KYC PASSED
  → Application auto-created and pre-filled from quote data
  → Agent completes remaining fields (banking, beneficiary, declaration)
  → Submit
```

### Flow Diagram

```
Agent Dashboard ──► Generate Quote
                         │
                         ▼
               Capture product fields
               (plan, covers, dependants)
                         │
                         ▼
               Premium calculated / returned
                         │
                    ┌────┴────┐
                    │ Accept? │
                    └────┬────┘
               Yes ──────┘──────── No ──► Adjust / Discard
                         │
                         ▼
               KYC Wizard (with quoteId context)
                         │
                         ▼
               KYC PASSED
                         │
                         ▼
               Auto-create application
               Pre-fill from quote data
                         │
                         ▼
               Agent completes payment/
               beneficiary/declaration
                         │
                         ▼
                       Submit
```

### Edge Case: Already-KYC'd Client

If the agent knows upfront that the client has a valid KYC, they can:
1. Select the client first (from client list)
2. Generate quote in context of that client
3. On accept, skip KYC entirely — application is created directly and pre-filled from both quote + existing KYC data

---

## Fields Captured in the Quote Phase

### `funeral_cover` (NNLA Funeral Plan)

| Section | Fields |
|---|---|
| `plan_selection` | `individual_plan`, `family_plan`, `parents_plan`, `extended_plan`, `individual_cover`, `family_cover` |
| `parents_details` | Per parent (father/mother/father-in-law/mother-in-law): `first_name`, `surname`, `date_of_birth`, `age_band`, include flag |
| `extended_members` *(repeater)* | `first_name`, `surname`, `date_of_birth`, `cover_amount`, `relationship` — up to 4 members |

**Quote output:** Individual, family, parents, and extended premiums; total monthly premium; policy split preview (policies exceeding N$30,000 cover are split).

### `funeral_cover_tcs` (MyCover Funeral)

| Section | Fields |
|---|---|
| `setup_plan` | `cover_plan` (myself / myself_and_dependants / dependants_only), `self_cover_amount` (N$5k–N$100k), `date_of_birth` |
| `dependants` *(repeater)* | `category`, `relationship`, `date_of_birth`, `cover_amount` — up to 29 dependants |
| `optional_benefits` | `main_family_supporter` + amount/period, `main_premium_waiver` + period, `main_cashback` |

**Quote output:** Nedbank API `quoteId` + total premium (including 5% digital discount + 5% Nedbank client discount).

### Fields Left for Post-KYC Completion

These sections are **not** captured in the quote phase and remain for the agent to fill after KYC:

| Section | Why deferred |
|---|---|
| `payment` | Banking details — not relevant to quoting |
| `beneficiary` | Personal decision — not needed for premium |
| `declaration` | Signature — requires client to be formally onboarded |
| `consultant` | Auto-prefills from agent profile |
| All KYC-sourced fields | Name, ID number, address, employment — sourced from KYC data |

---

## Technical Design

### Data Model: `quote_sessions` Table

A new table stores quote sessions between creation and conversion to an application.

```sql
CREATE TABLE quote_sessions (
  id                INT IDENTITY PRIMARY KEY,
  agent_id          INT NOT NULL REFERENCES users(id),
  product_key       VARCHAR(100) NOT NULL,
  quote_data        NVARCHAR(MAX) NOT NULL,   -- JSON: inputs + calculated output
  nedbank_quote_id  VARCHAR(100) NULL,         -- populated for funeral_cover_tcs
  status            VARCHAR(20) NOT NULL DEFAULT 'PENDING',
                    -- PENDING | ACCEPTED | EXPIRED | CONVERTED
  created_at        DATETIME NOT NULL DEFAULT GETUTCDATE(),
  expires_at        DATETIME NOT NULL,
  application_id    INT NULL REFERENCES applications(id)  -- set on conversion
);
```

The `quote_data` JSON stores both the raw inputs (for re-use in prefill) and the calculated/returned premium summary (for display in the application form).

For `funeral_cover_tcs`, the Nedbank `quoteId` is stored but treated as non-authoritative — at conversion time the quote is **re-generated** using the stored inputs to avoid relying on an expired API quote ID.

---

### Backend: New Files and Changes

#### New Files

| File | Purpose |
|---|---|
| `backend/src/migrations/ops/<timestamp>-AddQuoteSessions.ts` | Creates `quote_sessions` table |
| `backend/src/queries/quoteSession.ts` | CRUD queries for quote sessions |
| `backend/src/routes/agent.quotes.ts` | REST endpoints for quote lifecycle |
| `backend/src/services/prefillFromQuote.ts` | Maps quote JSON fields → `application_answers` / `application_section_answers` |

#### Modified Files

| File | Change |
|---|---|
| `backend/src/routes/index.ts` | Register `agent.quotes.ts` routes under `/agents/quotes` |
| `backend/src/routes/agent.ts` | Minor: expose quote endpoints from agent router |

#### API Endpoints (`/agents/quotes`)

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/agents/quotes` | Create a new quote session; for `funeral_cover` runs `funeralPremiumService`; for `funeral_cover_tcs` calls Nedbank `generateQuote` |
| `GET` | `/agents/quotes/:quoteId` | Retrieve quote session (for resuming) |
| `PUT` | `/agents/quotes/:quoteId` | Update quote inputs and recalculate premium |
| `POST` | `/agents/quotes/:quoteId/accept` | Mark quote as `ACCEPTED` |
| `POST` | `/agents/quotes/:quoteId/convert` | After KYC passes: create application, run `prefillFromQuote`, return `applicationId` |

#### Quote Session Query Functions (`quoteSession.ts`)

```typescript
createQuoteSession(agentId, productKey, quoteData, nedbankQuoteId?, expiresAt): Promise<QuoteSession>
getQuoteSession(quoteId, agentId): Promise<QuoteSession | null>
updateQuoteSession(quoteId, quoteData, nedbankQuoteId?): Promise<void>
acceptQuoteSession(quoteId): Promise<void>
convertQuoteSession(quoteId, applicationId): Promise<void>
expireOldQuoteSessions(): Promise<void>   // called by a scheduled task or on-demand
```

#### Pre-fill from Quote Service (`prefillFromQuote.ts`)

Mirrors the existing `prefillFromKyc.ts` pattern:

1. Reads quote JSON from the `quote_sessions` row
2. For each section in the quote data, writes values into `application_answers` (flat key-value) and `application_section_answers` (structured JSON for repeater sections)
3. For `funeral_cover`: writes `plan_selection`, `parents_details`, `extended_members`, `premium_summary`, `generated_policies`
4. For `funeral_cover_tcs`: writes `setup_plan`, `dependants`, `optional_benefits`, `review_quote` (regenerates Nedbank quote to get fresh premium)

---

### Frontend: New Files and Changes

#### New Files

| File | Purpose |
|---|---|
| `frontend/src/pages/AgentQuotePage.tsx` | The new quote generation page |

#### Modified Files

| File | Change |
|---|---|
| `frontend/src/app/router.tsx` | Add routes for `/agent/quote` and `/agent/quote/:productKey` |
| `frontend/src/pages/AgentKycWizardPage.tsx` | Accept `quoteId` query param; call convert endpoint after KYC success |
| `frontend/src/pages/UnifiedApplicationFormPage.tsx` | Accept `sourceQuoteId` param; render quote-sourced sections as read-only with a "pre-filled from quote" badge |
| `frontend/src/lib/api.ts` | Add `AgentQuoteApi` methods |
| `frontend/src/pages/AgentClientDetailPage.tsx` | Add "Generate Quote" button for existing clients |

#### `AgentQuotePage.tsx` — Key Behaviour

- **Product selector**: Initially limited to `funeral_cover` and `funeral_cover_tcs`
- **Dynamic form sections**: Renders only the quote-relevant sections from the form JSON (whitelist: `plan_selection`, `parents_details`, `extended_members` for NNLA; `setup_plan`, `dependants`, `optional_benefits` for TCS)
- **Real-time premium** (NNLA): Uses `funeralPremiumCalculator.ts` on every data change — zero API calls until save
- **API-driven premium** (TCS): Calls `POST /agents/quotes` (or `PUT /agents/quotes/:id`) when agent clicks "Get Quote"; shows Nedbank-returned premium with discounts
- **Quote summary card**: Displays plan type, cover amounts, premium breakdown, total monthly premium
- **CTAs**:
  - "Client Accepts" → marks quote as ACCEPTED, navigates to `/agent/kyc-wizard?quoteId=xxx`
  - "Adjust" → returns to form inputs
  - "Discard" → confirms and returns to dashboard

#### KYC Wizard Modifications (`AgentKycWizardPage.tsx`)

- Read `quoteId` from URL query string
- If present: show a context banner at the top — "Completing KYC to finalise accepted quote"
- On KYC success (after `AgentApi.runKyc()` resolves):
  1. Call `POST /agents/quotes/:quoteId/convert` with `{ clientUserId }`
  2. Receive `{ applicationId }` back
  3. Navigate to `/agent/applications/:applicationId/edit`

#### Application Form Modifications (`UnifiedApplicationFormPage.tsx`)

- Detect `sourceQuoteId` in URL or application metadata
- Sections that were pre-filled from the quote are rendered with:
  - Fields set to `readOnly`
  - A labelled chip: "Pre-filled from accepted quote — review only"
- Remaining sections (payment, beneficiary, declaration) are editable as normal

#### New API Client (`api.ts` addition)

```typescript
export const AgentQuoteApi = {
  create: (data: CreateQuotePayload) =>
    post<QuoteSession>('/agents/quotes', data),
  get: (quoteId: number) =>
    get<QuoteSession>(`/agents/quotes/${quoteId}`),
  update: (quoteId: number, data: UpdateQuotePayload) =>
    put<QuoteSession>(`/agents/quotes/${quoteId}`, data),
  accept: (quoteId: number) =>
    post<void>(`/agents/quotes/${quoteId}/accept`),
  convert: (quoteId: number, clientUserId: number) =>
    post<{ applicationId: number }>(`/agents/quotes/${quoteId}/convert`, { clientUserId }),
};
```

#### New Routes

```typescript
// router.tsx additions
{ path: '/agent/quote', element: <AgentQuotePage /> },
{ path: '/agent/quote/:productKey', element: <AgentQuotePage /> },
```

---

### Form JSON Changes

Minimal. No new fields are required since the quote phase captures a subset of the existing form sections.

**Optional enhancement**: Add `"includeInQuote": true` to relevant sections in `Funeral Cover.json` and `Funeral Cover_TCS.json`. The `AgentQuotePage` can then dynamically determine which sections to render without a hardcoded whitelist. This makes the quote form automatically respect future form schema changes.

---

## Work Breakdown & Time Estimates

### Backend

| Task | Detail | Estimate |
|---|---|---|
| DB migration | Create `quote_sessions` table | 0.5 day |
| Query file | `quoteSession.ts` — CRUD + expire functions | 0.5 day |
| Quote routes | `agent.quotes.ts` — create, get, update, accept, convert (5 endpoints) | 1.5 days |
| Pre-fill from quote service | `prefillFromQuote.ts` — map quote JSON → application answers for both products | 1 day |
| NNLA quote endpoint logic | Wrap `funeralPremiumService` in the create/update route | 0.5 day |
| TCS quote endpoint logic | Call Nedbank `generateQuote` via orchestrator + handle errors | 1 day |
| Route registration | Register in `index.ts`, auth middleware, basic smoke test | 0.5 day |
| **Backend Subtotal** | | **5.5 days** |

### Frontend

| Task | Detail | Estimate |
|---|---|---|
| `AgentQuotePage.tsx` | New page — product selector, section rendering, CTAs | 2 days |
| Real-time premium (NNLA) | Wire `funeralPremiumCalculator.ts` to form state | 0.5 day |
| API-driven premium (TCS) | Nedbank quote call, response display, loading/error states | 1 day |
| KYC wizard modifications | `quoteId` param, context banner, post-KYC convert + redirect | 1 day |
| Application form lock logic | Read-only sections, "pre-filled from quote" badge | 1 day |
| `AgentQuoteApi` in `api.ts` | 5 API methods | 0.25 day |
| Router + navigation | New routes, dashboard button, client detail button | 0.5 day |
| **Frontend Subtotal** | | **6.25 days** |

### Testing & Integration

| Task | Estimate |
|---|---|
| End-to-end test: NNLA quote → KYC → application fill → submit | 1 day |
| End-to-end test: TCS quote → KYC → application fill → submit | 1 day |
| Edge case: Already-KYC'd client (skip KYC path) | 0.5 day |
| Edge case: Quote expiry, mid-flow client decline, multiple quotes | 0.5 day |
| UAT fix buffer | 1 day |
| **Testing Subtotal** | | **4 days** |

---

### Total Estimate Summary

| Area | Days |
|---|---|
| Backend | 5.5 |
| Frontend | 6.25 |
| Testing & Integration | 4 |
| **Total** | **~15.75 days** |

Rounded estimate: **3–4 weeks** for a single developer, assuming no blocking dependencies on Nedbank API availability for TCS testing.

---

## Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **Nedbank quote API not accessible in staging** | TCS quote testing blocked | Build with a mock/stub mode toggled by feature flag; test NNLA path first |
| **Nedbank quoteId expiry** | Quote accepted, KYC takes too long, API rejects quote at convert time | Store quote inputs, not the quoteId; re-call `generateQuote` at conversion |
| **Form JSON schema changes after quote saved** | Stored quote field keys no longer match form definition | Store form definition version hash in `quote_sessions`; add a compatibility check at conversion |
| **Client drops out mid-KYC** | Quote stays PENDING indefinitely | `expires_at` field; background job or on-demand cleanup of stale PENDING quotes |
| **Multiple agents quoting the same client** | Application created twice | `convert` endpoint checks for existing `APPLICATION`-status draft for the same client+product before creating |
| **Field mapping complexity (TCS dependants)** | Repeater section pre-fill logic is non-trivial | `prefillFromQuote.ts` handles section JSON separately from flat answers — mirrors existing `prefillFromKyc.ts` pattern |

---

## Out of Scope

The following are explicitly excluded from this feature:

- Sending the quote to the client by email or SMS (a separate notification feature)
- Generating a quote PDF for printing or sharing
- Multi-product quotes in a single session
- Quote management UI (list, search, filter of past quotes)
- Changes to the Personal Loan or any other product flows
- Admin-side visibility of quote sessions

---

## Dependencies

| Dependency | Notes |
|---|---|
| Nedbank Funeral Cover API access in staging | Required to test `funeral_cover_tcs` end-to-end |
| `funeralPremiumService.ts` (backend) | Already implemented — reused as-is |
| `funeralPremiumCalculator.ts` (frontend) | Already implemented — reused as-is |
| `nedbankFuneralCoverOrchestrator.ts` | Already implemented — `generateQuote` action reused |
| `prefillFromKyc.ts` pattern | Already implemented — `prefillFromQuote.ts` mirrors this pattern |
| Existing agent KYC wizard | Modified (not replaced) — backwards-compatible change |
| Existing `UnifiedApplicationFormPage` | Modified (not replaced) — `sourceQuoteId` is an additive prop |
