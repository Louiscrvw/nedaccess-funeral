# PRD 01 — Global Theme & Navigation Restyle

**Source design:** `frontend/docs/User side REVAMP/Dashboard and KYC revamp/Access Revamp.dc.html` (Claude Design export)
**Scope:** `frontend/src/theme.ts`, `frontend/src/branding.ts`, `frontend/src/components/AppHeader.tsx`, `frontend/src/components/ProtectedLayout.tsx`, `frontend/src/components/AppFooter.tsx`
**Type:** Visual restyle only — no IA, routing, or auth/permission changes.
**Rollout:** Replace in place (no feature flag, no parallel routes).

## 1. Background

The mockup rebrands the consumer-facing portal to **"Access"**, "Powered by Nedbank Namibia," with a distinct dark-green visual language that differs from the current Nedbank-green MUI theme. The existing tab structure (`AppHeader.tsx`) already matches the mockup's information architecture almost exactly:

| Mockup nav item | Current tab (`userTabs` in `AppHeader.tsx`) | Route |
|---|---|---|
| Dashboard | Dashboard | `/dashboard` |
| Banking Products | Banking Products | `/products` |
| Documents | Documents Vault | `/vault` |
| Applications | Submitted Applications | `/applications/submitted` |

No IA changes are needed. This PRD is scoped to the visual system: color tokens, typography, header/footer chrome, and the mobile nav drawer.

## 2. Goals

- Update `theme.ts` palette/gradient tokens to the Access green palette so every page that already consumes theme tokens (`t.palette.gradients.primary`, `t.palette.header.bg`, etc.) picks up the new look with no per-page hardcoding.
- Restyle `AppHeader` (desktop tab bar + mobile drawer) and `AppFooter` to match the mockup's chrome.
- Preserve 100% of existing behavior: role-based tab sets (user/agent/ops/admin), avatar dropdown (Profile Settings, Agent Profile, Logout), responsive breakpoints, active-tab highlighting.

## 3. Out of scope

- Admin/ops/agent portal styling (`AdminLayout.tsx` and admin tab sets are untouched — mockup only covers the end-user portal).
- `ProfileSettingsPage.tsx` redesign (tracked separately, not in this revamp round).
- Any change to auth, route guards, or role logic in `AppHeader.tsx`.
- Adding new nav items or removing existing ones.

## 4. Theme token changes (`theme.ts` / `branding.ts`)

Derived from the mockup's inline styles:

| Token | Current | New (from mockup) |
|---|---|---|
| `branding.colors.primary` (`NB_DARK`) | `#006341` | `#00452F` |
| Body/page background (`palette.background.default`) | `NB_TINT` (`#e7f7f1`) | `#EAF5EF` |
| `palette.header.bg` | `NB_DARK` | `#00452F` (with a `180deg #00452F → #005A3D` gradient available for hero sections) |
| Primary text | `NB_CONTRAST` (`#003a29`) | `#12291F` |
| Muted/secondary text | — | `#4F6B60` / `#6B857A` / `#5C7268` / `#7E9589` (use as new `text.secondary` / caption tones) |
| Primary CTA button | `NB_DARK` | `#00654A`, hover `#004E38` |
| Success accent (progress bars, ticks, "verified" pill) | `palette.success.main` | `#00A06B` |
| Warning / "action needed" banner | `gradients.warning` | bg `#FFF8EE`, border `#F3DFC2`, text `#6C5836`, icon badge `#E1780C` |
| Success pill/badge | — | bg `#E9F6EF`, text `#00654A` |
| Card border / divider | — | `#EDF3EF`, `#E1EFE7`, `#DDEBE3`, `#D9EBE1` |
| Avatar accent (header initials) | — | bg `#7FD3AE`, text `#00402C` |
| Card shadow | `elevation` default | soft `rgba(0,58,38,0.06–0.13)` box-shadows, larger radii (16–20px) |
| Font family | `Inter, Roboto, Helvetica, Arial, sans-serif` | `Manrope` (weights 400/500/600/700/800), same fallback stack |

Implementation notes:
- Keep the existing `declare module '@mui/material/styles'` token shape (`header`, `gradients`, `footer`, `paytoday`) — only update the hex values and derived gradients, not the shape, so every consuming page (`t.palette.gradients.primary`, etc.) needs zero code changes.
- `branding.colors.*` are env-driven (`VITE_BRAND_PRIMARY`, etc.) — update the **defaults** in `branding.ts`; do not hardcode in `theme.ts` in a way that breaks env overrides used for other white-label deployments (confirm with the team whether "Access" is the only brand on this codebase or whether other tenants still need Nedbank-green — if others exist, gate the new palette behind the same env-driven mechanism rather than replacing defaults outright).
- Add the Manrope Google Font `<link>` (or self-host, per existing font-loading convention) and set `typography.fontFamily`.
- `branding.brandName` / `brandShort` default and header logo asset (`NedAccess_Logo_head.svg`) — confirm with design/marketing whether the logo asset itself changes to an "Access" mark (the mockup uses a simple inline diamond glyph, not the real logo) or whether the existing Nedbank/NedAccess logo stays and only the surrounding chrome color changes. **Flagged as an open question — see §7.**

## 5. Header (`AppHeader.tsx`)

- Desktop: keep the `Tabs`/`Tab` structure and `navTabs` role-based arrays unchanged; restyle only `sx` colors/typography to the new palette (bold Manrope tab labels, bottom-indicator in the new accent, `header.bg` background).
- Mobile (`< md`): keep the existing `Drawer` + `ListItemButton` nav list; restyle to the mockup's dark-green slide-in drawer look (rounded avatar + name + status pill header block inside the drawer, as shown in the mockup's `<aside>` block), while keeping the current click targets and `onClose` behavior.
- Avatar: switch from the generic `PersonIcon` avatar to initials-based avatar (first + last name initials) matching the mockup's `{{ initials }}` pattern, sourced from the same identity data already used elsewhere (`kycProfileData?.identity` / `user?.kyc`). Keep the existing dropdown menu items and their behavior (Profile Settings, Agent Profile, Logout) unchanged — only restyle the avatar's visual treatment.
- Do not add a verification-status pill/badge to the header itself unless it's trivial — the mockup only shows this inside the *mobile drawer*, not the desktop tab bar. Mobile drawer should show it (bg `#7FD3AE`/text `#00402C` when verified, `#E1780C`/white otherwise), matching current `useKycStatus()` data.

## 6. Footer (`AppFooter.tsx`)

- Restyle to dark green (`#00452F`) background, muted mint text (`#A9D6C2`), matching mockup's "POWERED BY NEDBANK NAMIBIA" + support email + Privacy/Terms links row.
- Reuse existing footer links/content; only restyle.

## 7. Open questions / risks

- **Logo asset**: does "Access" replace the Nedbank/NedAccess logo mark, or is this purely a color/typography refresh with the existing logo retained? Needs a design asset decision before implementation (not resolvable from the code alone).
- **Multi-tenant/white-label impact**: if `branding.ts` env vars are used for more than one deployment target, confirm the new palette should be the new *default* vs. an additional configurable brand.
- **Font licensing/loading**: confirm Manrope can be pulled from Google Fonts in production (same mechanism as the existing font, if any) or needs self-hosting per infra/security policy.

## 8. Acceptance criteria

- [ ] `theme.ts` tokens updated; no page needs inline color overrides to pick up the new look (dashboard, products, vault, applications, KYC all pick up new palette automatically via existing `t.palette.*` usage).
- [ ] `AppHeader` desktop tabs and mobile drawer visually match the mockup's chrome; all four user tabs still navigate correctly; role-based tab sets for agent/ops/admin unaffected.
- [ ] Avatar shows initials; dropdown menu (Profile Settings / Agent Profile / Logout) unchanged functionally.
- [ ] `AppFooter` restyled; links unchanged.
- [ ] No regressions in `frontend/.cursor/rules/theming.mdc` compliance — no new hardcoded colors introduced outside `theme.ts`.
- [ ] No regressions in `frontend/.cursor/rules/60-mobile-first.mdc` — mobile drawer and responsive header behavior preserved.
