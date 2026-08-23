# PRD 04 — Documents (Vault) Page Restyle

**Source design:** `Access Revamp.dc.html`, `isVault` screen
**Scope:** `frontend/src/pages/VaultPage.tsx`
**Type:** Visual restyle. Both existing sections retained (mockup only shows one of them).
**Rollout:** Replace in place.

## 1. Background

The mockup's "Documents" screen shows a single card listing only KYC identity photos (ID front/back, selfie, selfie+ID) with a status chip per item, plus an empty state prompting KYC start. The real `VaultPage.tsx` has two sections: **KYC Documents** (matches the mockup) and **Application Documents** (payslips, bank statements, proof of address, employment letters — grouped per draft application, each with its own refresh/loading/empty state). Per decision, both sections stay — the mockup's simplification is treated as incomplete coverage, not a scope cut.

## 2. Goals

- Restyle both sections to match the mockup's flat list-row visual language (icon chip, label + meta line, status/type badge, view action) instead of the current nested `Card`/`List`/`ListItem` MUI look.
- Keep the document viewer (`DocumentViewer`) integration and both document-type view code paths (`KycApi.viewDocument` / `ApplicationsApi.viewDocument`) unchanged.
- Match the mockup's simpler page chrome: centered header with icon avatar, single-column max-width layout.

## 3. Out of scope

- No changes to document upload flows (uploads happen inside KYC flow / application form, not on this page).
- No changes to `KycApi.listDocuments()` / `ApplicationsApi.listDocuments()` contracts.
- No removal of the Application Documents section (explicitly decided to keep).

## 4. Layout changes

### 4.1 Page header
- Restyle to mockup's centered icon-avatar + title + subtitle pattern (already present in current page — `Avatar` with `FolderIcon`), just apply new theme tokens/typography. Copy: "Documents" (mockup) vs. current "Documents Vault" — either is acceptable; keep current copy unless design explicitly wants the shorter title (not a functional decision, implementer's call).

### 4.2 KYC Documents section
- Restyle the existing gradient-header card to the mockup's simpler white-card-with-row-list look: icon + document type label + captured date on the left, status badge on the right (map current statuses — there is currently no explicit "Verified"/"In review"/"Captured" distinction visible in `getDocumentTypeLabel`/list rendering; if the API doesn't return a per-document review status, keep today's behavior of just showing the date, and treat the mockup's status badges as **cosmetic only** until/unless a real per-document status field exists — see §6).
- Keep "Refresh" icon button and its behavior.
- Keep the existing empty state (icon + "No KYC Documents" + explanatory copy), restyled.
- Keep `getDocumentTypeLabel`/`getDocumentIcon` mapping logic unchanged.

### 4.3 Application Documents section
- Restyle `ApplicationDocumentsCard` the same way — flat row list per document (icon, label, file size + date, "Application" chip, view action) instead of nested bordered `ListItem`s.
- Keep per-application grouping, per-application refresh, and the "Browse Products" empty-state CTA when there are no draft applications.
- Keep loading/error states per application card.

### 4.4 Document viewer
- No changes — `DocumentViewer` dialog and its `onViewDocument` resolution logic (`isKyc` vs `applicationId` branching) stay exactly as implemented.

## 5. Preserved behaviors (must not regress)

- Both KYC and per-application document lists, their independent refresh buttons, and independent loading/error/empty states.
- Document viewer opening for both KYC and application document types.
- "Browse Products" CTA linking to `/products` when there are no draft applications with documents.

## 6. Open questions

- Does the backend expose a genuine per-document review/verification status (the mockup's "Verified"/"In review"/"Captured" badges implies one)? If not, this is a backend gap outside this PRD's scope — flag to backend team; frontend should not fabricate a status client-side.

## 7. Acceptance criteria

- [ ] Both KYC Documents and Application Documents sections render with the new flat-row visual style.
- [ ] All existing refresh, empty-state, loading, and error behaviors work unchanged per section.
- [ ] Document viewer opens correctly for both document types.
- [ ] No document-status badges are shown unless backed by a real API field (avoid fabricating data).
