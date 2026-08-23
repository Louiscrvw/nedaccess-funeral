# PRD 03 — Banking Products Page Restyle

**Source design:** `Access Revamp.dc.html`, `isProducts` screen
**Scope:** `frontend/src/pages/ProductsPage.tsx`, `frontend/src/components/ProductCard.tsx`
**Type:** Visual restyle of an already-dynamic page. No product catalog changes.
**Rollout:** Replace in place.

## 1. Background

The mockup shows 4 fixed marketing cards (Transactional account, Personal loan, Credit facility, Savings pocket) with hardcoded pricing copy. The real `ProductsPage.tsx` already renders a **dynamic** grid from `ProductsApi.list()` (today: personal loan products, funeral cover products, filtered/gated server-side, including accreditation-status handling for funeral products). Per decision, the mockup's specific product names/copy are **not** a roadmap item for this PRD — they're illustrative only. This page restyles the existing dynamic product grid; it does not add, remove, or rename products.

## 2. Goals

- Restyle the product grid and `ProductCard` to match the mockup's card visual language (rounded 18px cards, category eyebrow label, bold product name, one-line description, "from X" pricing line, full-width CTA button).
- Restyle the "complete KYC to unlock" banner to match the mockup's amber warning-banner pattern.
- Preserve all existing gating, duplicate-application handling, prefill, and funeral-accreditation-error logic exactly as implemented today.

## 3. Out of scope

- No changes to `ProductsApi`, product catalog, pricing, or which products are surfaced.
- No changes to the duplicate-application dialog logic, prefill flow, or funeral education-content expansion — restyle only, if touched at all.
- Does not introduce the mockup's 4 named products as new sellable products (explicitly ruled out per product-scope decision).

## 4. Layout changes

### 4.1 Header
- Keep centered/left-aligned (responsive) title + subtitle pattern already present; restyle typography/gradient text per PRD 01 tokens. Copy can stay ("Banking products" / existing subtitle) or be lightly refreshed — not a functional change either way.

### 4.2 "Complete KYC" banner
- Currently a `Card` with `gradients.highlight` background and centered text/button.
- Restyle to match mockup's inline amber banner: left icon badge (`!`), title + body text, right-aligned "Verify now" button — same condition (`!isVerified && !kycStatusLoading`), same `navigate('/kyc-verify')` target.
- When **pending** review (see PRD 02 §4 for the 3-state model this revamp introduces elsewhere), the mockup shows a *different* banner copy ("In review — applications open once approved") with **no** "Verify now" CTA (`showVerifyCta: !pending`). Extend this page's gating to also read the pending state (via `useKycStatus()`'s `kycStatusData.kycStatus`) so users mid-review see accurate copy instead of being told to "complete KYC" when they already have a submission in flight. This is a small real behavior improvement, not present in today's binary `isVerified` check.

### 4.3 Product grid / `ProductCard`
- Keep the existing responsive grid (`repeat(auto-fit, minmax(280px,1fr))` already used, mockup uses the same pattern).
- Restyle each card: category eyebrow (uppercase, small, muted), bold product name, description, and CTA button that is either:
  - Enabled primary style when `isVerified`
  - Disabled/locked style with label like "Locked until verified" when not, and "Available once approved" copy variant when pending (see above).
- Preserve `ProductCard`'s existing props/behavior (`onApply`, `onExpandEducation`, `educationContent`, funeral-specific expandable education section) — this is a styling pass on an existing, working component, not a rewrite. Read `ProductCard.tsx` before making changes to confirm exact prop surface.

### 4.4 Accreditation error alert
- Keep the existing `Alert severity="warning"` for `productsQuery.data?.accreditationStatus?.error` unchanged in behavior; restyle only.

### 4.5 Loading/error/skeleton states
- Keep all existing skeleton, spinner, and retry-on-error states; restyle visuals only.

## 5. Preserved behaviors (must not regress)

- `handleDuplicateOrCreate` flow (prefill fetch → create application → patch prefilled answers → navigate to form), including its 409 duplicate-draft and duplicate-active-application dialogs.
- `profile_incomplete` 422 handling → warning notification + redirect to `/kyc-verify`.
- Funeral product education-content expand-on-demand behavior.
- Accreditation-status warning banner.

## 6. Open questions

- Should the "from N$X / month" style pricing line be sourced from real product metadata (if available in `ProductsApi.list()` response) or omitted if the current API doesn't return pricing copy per product? Needs a quick check of the `ProductsApi.list()` response shape before implementation — if no pricing field exists, drop that line rather than hardcode mockup figures.

## 7. Acceptance criteria

- [ ] Product grid and cards visually match the new design language using real product data only.
- [ ] KYC-gating banner shows 3 distinct states (unverified / pending / verified-so-hidden) with correct copy and CTA visibility per state.
- [ ] All existing apply/duplicate/prefill/education flows work unchanged.
- [ ] No hardcoded product names, prices, or descriptions from the mockup are introduced.
