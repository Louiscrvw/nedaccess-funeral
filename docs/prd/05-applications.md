# PRD 05 — Applications Page Restyle

**Source design:** `Access Revamp.dc.html`, `isApps` screen
**Scope:** `frontend/src/pages/SubmittedApplicationsPage.tsx` (user-facing one — note there is a same-named file under `pages/admin/`, not in scope)
**Type:** Visual restyle. Existing tabs/pagination retained (mockup only shows a flat single-status list).
**Rollout:** Replace in place.

## 1. Background

The mockup's "Applications" screen shows one flat list with a single item card (product icon, name, "Submitted today · Reference AC-40218", one status chip) and a simple empty state. The real page (`SubmittedApplicationsPage.tsx`) already does more: Active/Cancelled tabs, a responsive card grid (not a list), pagination, skeleton loading, a demo-status override (`getDemoStatus`), and an "Open" action that routes to a status-specific detail page. Per decision, the tabs and pagination stay — this PRD restyles the existing richer implementation rather than flattening it to match the mockup exactly.

## 2. Goals

- Restyle the card grid to match the mockup's visual language (rounded card, icon tile, product name, reference/date meta line, status chip) using the new theme tokens.
- Keep Active/Cancelled tabs and pagination exactly as implemented.
- Keep the existing empty states per tab.

## 3. Out of scope

- No change to `ApplicationsApi.list()` usage, query params, or pagination size (`size = 25`).
- No change to routing on "Open" (`/applications/:id/:status`).
- No change to `getDemoStatus`/`getStatusColor`/`getStatusLabel` helpers.
- Does not adopt the mockup's single-reference-number-only card content unless that data is already available (see §5).

## 4. Layout changes

### 4.1 Header
- Keep "My Applications" title + total count chip + refresh button; restyle to new theme tokens/typography (mockup uses a plainer "Applications" heading with a one-line subtitle — cosmetic choice, not a functional requirement, implementer's call whether to add a subtitle).

### 4.2 Tabs
- Keep `Active` / `Cancelled` `Tabs`/`Tab` exactly as-is; restyle only (indicator color, tab text weight per PRD 01 tokens).

### 4.3 Card grid
- Keep the existing responsive grid (`1fr` / `1fr 1fr` / `repeat(3,1fr)`), restyle each card:
  - Icon tile (product-category color, currently a plain `Avatar` with initials — the mockup uses a solid dark-green square tile; can keep initials-avatar approach or switch to a plain icon tile per product type if one is easily derivable, otherwise keep initials) + product name + short description.
  - Status chip restyled to match new palette (map `getStatusColor` results — e.g. "In review" → amber `#A8560A`/`#FDF0E0` per mockup — but only change the **visual mapping**, not the underlying status logic).
  - "Submitted {date}" meta line — keep current `formatDateTimeDMY(it.updated_at || it.created_at)`.
  - Keep the `product_key` secondary line if present (existing behavior).
  - "Open" button restyled, same navigation target.

### 4.4 Empty states
- Keep both "No applications yet" / "No cancelled applications" empty-state cards, restyled to the mockup's centered icon + heading + body + CTA pattern (CTA: "Browse products" → `/products`, matching mockup — currently there's no CTA in the empty state, this is a small useful addition, not a functional risk).

### 4.5 Pagination
- Keep MUI `Pagination` component and its behavior unchanged; restyle only if needed for visual consistency (likely no change needed).

## 5. Open questions

- Mockup shows a human-readable "Reference AC-40218" per application — confirm whether `ApplicationsApi.list()` already returns an application reference/number distinct from the internal numeric `id`. If not, keep using `#{id}` as today (`Application #${id}` fallback pattern already exists) rather than fabricating a reference format.

## 6. Acceptance criteria

- [ ] Card grid restyled to new visual language; Active/Cancelled tabs and pagination unchanged functionally.
- [ ] Status chip colors map correctly to the new palette without changing status logic.
- [ ] Empty states restyled, with a "Browse products" CTA added.
- [ ] "Open" action still routes to `/applications/:id/:status` correctly for every status.
