# PRD 02 — Dashboard Restyle

**Source design:** `Access Revamp.dc.html`, `isDash` screen
**Scope:** `frontend/src/pages/DashboardPage.tsx`
**Type:** Visual + light structural restyle. Reuses existing data sources; closes one real behavioral gap (pending-review state, §4).
**Rollout:** Replace in place.
**Depends on:** PRD 01 (theme tokens), existing `useKycStatus()`, `ProfileApi.getComplete()`, `ApplicationsApi` queries — no backend changes required.

## 1. Background

The current `DashboardPage.tsx` is a generic MUI card-grid dashboard (profile card, verification widget, submitted-applications summary, draft list, quick actions). The mockup reframes this as a single hero-led page: a full-width green hero banner with headline + subtext driven by verification state, a combined "status + CTA" card, a compact profile summary card, a contextual "what's next" card, and a row of product teaser tiles gated by verification.

Functionally, almost everything the mockup needs already exists in the current page (draft applications, offered applications, submitted-applications summary, KYC status/profile data). This PRD is primarily a layout and visual-hierarchy restyle, with one gap-closure item.

## 2. Goals

- Replace the current card-grid layout with the mockup's hero + status-card layout, using existing data queries (no new endpoints).
- Correctly branch UI on **three** verification states — not verified / pending review / verified — matching the mockup's `unverified` / `pending` / `approved` distinction.
- Keep all existing interactive behavior: draft cancel dialog, snackbar, offer banner, navigation to `/products`, `/vault`, `/profile`, `/kyc-verify`, `/applications/submitted`.

## 3. Out of scope

- No new dashboard-level "continue on my phone" QR entry point (confirmed — mobile handoff stays inside the KYC flow only; see PRD 06).
- No changes to `useKycStatus`, `ApplicationsApi`, or `ProfileApi` contracts beyond consuming the already-present `kycStatus` field (see §4).
- The mockup's "Demo: approve now" button is a design-tool-only simulation control — **not implemented** in the real app.

## 4. Gap to close: pending-review state

`useKycStatus()` already returns `kycStatusData.kycStatus: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED'` from the backend, but `DashboardPage.tsx` currently only branches on binary `isVerified`, with a hardcoded `const hasFailed = false;` and a comment stating "the API only returns verified: true/false, no failure state" — this is stale; the field already exists.

The redesigned dashboard must derive three states instead of two:
```
const status = kycStatusData?.kycStatus ?? 'NONE';
const isVerified = status === 'PASSED'; // keep existing isVerified semantics (requires hasIdentity too)
const isPending  = status === 'PENDING';
const isFailed   = status === 'FAILED';
const isUnverified = !isVerified && !isPending; // covers NONE and FAILED-but-treated-as-restart
```
Confirm with backend/QA whether `FAILED` should visually fold into the "unverified — needs to (re)start verification" bucket (most likely, matching today's `hasFailed` dead code path) or needs its own distinct card copy. Default recommendation: fold `FAILED` into the "unverified" bucket, matching the mockup's two-state simplicity (unverified vs. pending vs. approved) — flag as an assumption, not a locked decision.

## 5. Layout

### 5.1 Hero banner (new)
Full-width dark-green gradient hero (`180deg #00452F → #005A3D`), replacing the current plain `<Typography>` header:
- Eyebrow label: "Your account"
- Headline: state-driven, e.g. "Hi {firstName} — let's get you verified" / "...your verification is in review" / "...you are verified"
- Subtext: state-driven one-liner (see mockup's `heroSub` logic for exact copy per state)
- First name sourced the same way the current header derives it (`kycProfileData?.identity?.first_name` → legacy `kyc.first_names` → `user.email` fallback chain) — keep existing fallback logic verbatim, just relocate into the hero.

### 5.2 Status/CTA card (replaces "Verification Status Widget" + inline verified/new-user banners)
White card overlapping the hero (negative margin, per mockup), containing:
- Status pill (verified = green "Verified"; pending = amber "In review"; unverified = amber "Verification needed")
- Title + body copy per state (see mockup `ctaTitle`/`ctaBody`)
- Primary CTA button, state-driven:
  - Unverified → "Start verification · 3 min" / "Continue verification" (if a KYC session is in progress) → navigates to `/kyc-verify` (same as today)
  - Pending → "View what you submitted" → navigate to `/vault` (matches today's existing pending-adjacent behavior)
  - Verified → "Browse products" → navigate to `/products`
- **Only when unverified**, a 4-item verification checklist (Agree to checks / Photograph ID / Selfie / Liveness check) with a progress fraction ("X of 4 done") and a progress bar. This requires exposing incremental KYC session progress (staged photo/consent/liveness completion) on the dashboard — confirm whether this data is cheaply available (e.g. via `KycApi.getCurrentSession()` / `useKycSession`) without starting a full session fetch on every dashboard load, or whether this checklist should only show a static "0 of 4" until the user is inside the flow. **Open question — see §8.**
- Do **not** include the "Demo: approve now" simulation button.

### 5.3 Profile summary card (replaces existing profile `Paper`)
- Avatar/initials + full name + "National ID · {masked or full ID number}" — reuse existing identity-resolution logic from the current profile card.
- 2×2 grid: Date of Birth, Country, Mobile (masked, e.g. `+264 81 ••• 4412` — confirm masking rule with backend/compliance if not already implemented elsewhere), Member since.
- "Edit my details" button → navigates to `/profile` (existing `ProfileSettingsPage`, unchanged — see PRD 01 §"Out of scope").

### 5.4 Contextual "what's next" card
State-driven third card:
- Unverified → "Ready to have nearby" checklist (ID card, good light, ~3 minutes) — static content, no new data needed.
- Pending → "What happens next" (reviewer checks ID vs selfie, SMS on outcome, applications open once approved) — static content.
- Verified → "Verified on {date}" summary + "View my documents" → `/vault`. Verified date sourced from `identity.verified_at` / `kycStatusData.passedAt` (already fetched).

### 5.5 Product teaser row
- Heading: "Open to you now" (verified) / "Unlocks after verification" (not verified).
- "See all products →" link → `/products`.
- Row of teaser tiles pulling from the **same live product list** used on `/products` (`ProductsApi.list()`) rather than the mockup's 3 hardcoded tiles — show name + one-line description per real product, dimmed (`opacity`) when not verified. Cap to first 3 for layout parity with the mockup, "See all" link covers the rest.

### 5.6 Offer / new-user banners
- Keep the existing "You have N offers waiting!" banner and "You're verified, browse products" new-user banner logic as-is — restyle to the new palette, no behavioral change.

### 5.7 Sections dropped from the current page
- The commented-out "Applications" quick-stat card is already dead code — remove it entirely rather than port it.
- The 4-tile "Quick Actions" grid (Browse Products / Complete KYC / Profile Settings) is superseded by the hero CTA + product row + profile card; confirm removal is acceptable or whether "Profile Settings" needs a surviving entry point on the dashboard (currently only reachable via header avatar dropdown once this page's quick action is gone).

## 6. Data sources (all existing, no backend changes)

- `useKycStatus()` — verification state (extended per §4)
- `ProfileApi.getComplete()` (+ legacy fallback) — identity/profile fields
- `ApplicationsApi.getDrafts()`, `.list('SUBMITTED', ...)`, `.list('OFFERED', ...)` — draft/submitted/offered summaries
- `ProductsApi.list()` — product teaser row (new usage on this page, already used on `/products`)

## 7. Preserved behaviors (must not regress)

- Cancel-draft confirmation dialog + success/error snackbar.
- Draft applications list with "Continue"/cancel actions (retained below the fold, restyled — mockup doesn't show a full draft list, so this is an addition beyond the mockup to avoid losing functionality).
- Offer notification banner and its "View Offer" navigation.
- Loading/error/skeleton states for drafts and submitted-applications queries.

## 8. Open questions

- Is per-step KYC progress (consent/docs/selfie/liveness done-count) cheaply available for the dashboard checklist, or should that checklist only appear once inside `/kyc-verify`?
- Should `FAILED` KYC status get its own distinct dashboard card copy, or fold into "unverified"?
- Confirm mobile-number masking rule/format for the profile summary card.
- Where does "Profile Settings" get a durable entry point if the Quick Actions grid is removed (header dropdown only, or keep a slimmed-down quick actions row)?

## 9. Acceptance criteria

- [ ] Dashboard renders hero + status card + profile card + contextual card + product teaser row for all three verification states (unverified/pending/verified), matching mockup layout and new theme tokens.
- [ ] All existing navigation targets (`/kyc-verify`, `/vault`, `/products`, `/profile`, `/applications/submitted`) still work.
- [ ] Draft cancel flow, offer banner, and loading/error states unchanged functionally.
- [ ] Product teaser row reflects real `ProductsApi.list()` data, not hardcoded product names.
- [ ] No new backend endpoints required.
