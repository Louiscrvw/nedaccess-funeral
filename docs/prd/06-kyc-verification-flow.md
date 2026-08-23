# PRD 06 — KYC Verification Flow Restyle & Consolidation

**Source design:** `Access Revamp.dc.html`, `isKyc` screen (`kycConsent` / `kycCapture` / `kycLive` / `kycDone` sub-states) + camera modal (`camOpen`)
**Scope:** `frontend/src/components/kyc/KycFlow.tsx` (primary), `frontend/src/components/CameraCapture.tsx` (visual only), `frontend/src/components/kyc/AmplifyLivenessCheck.tsx` (visual wrapper only), `frontend/src/components/kyc/MobileHandoffQR.tsx` (visual only)
**Type:** Visual restyle + **real step consolidation** (fewer screens, same data collected). This is the highest-risk PRD in the revamp — it touches a regulated identity-verification flow.
**Rollout:** Replace in place.
**Explicitly NOT touched:** `MobileKycPage.tsx` (the phone-side continuation UI) — out of scope unless its steps change as a side effect of consent-merging (see §5.1); `IdentityEntryStep.tsx`, `AddressEntryStep.tsx`, `PostalAddressEntryStep.tsx`, `ContactEntryStep.tsx`, `EmploymentEntryStep.tsx` (restyled but not restructured — see §5.4).

## 1. Background & key finding

The mockup depicts a 4-screen KYC flow: consent → one capture screen (4 photo tiles) → liveness → done. The real flow (`KycFlow.tsx`, `FlowState` type) has **13 states**: `consent → biometric_consent → id_front → id_back → selfie → selfie_with_id → liveness → identity_entry → address_entry → postal_address_entry → contact_entry → employment_entry → review → submitting/processing → result_success | result_pending_review | result_error`.

This is a real compliance-sensitive flow (NAMFISA/POPIA-style identity verification, AWS Rekognition biometric processing, address/employment data for credit-risk purposes — see `docs/PersonalLoan_Agent_Guide.md`, `docs/BIOMETRIC_VERIFICATION_OVERVIEW.md`). Decisions below preserve every piece of data currently collected; only the screen count and consent presentation change.

## 2. Goals

- Merge the two consent screens (`consent` + `biometric_consent`) into one.
- Replace the 4 sequential photo-capture screens (`id_front`, `id_back`, `selfie`, `selfie_with_id`) with a single screen showing 4 tappable tiles, matching the mockup.
- Restyle every remaining screen (liveness, identity/address/postal/contact/employment entry, review, submitting, all 3 result states, mobile-handoff) to the new visual language — **no removal of the data-entry or review steps.**
- Restyle the camera capture modal to the mockup's dark, cinematic look (corner/oval framing guide, scanline) while keeping the real `getUserMedia` capture pipeline unchanged.
- Preserve the existing mobile QR handoff (`MobileHandoffQR`) exactly as a functional flow; restyle its container only.

## 3. Out of scope / explicitly not changed

- No change to `useKycSession`, `useKycPolling`, `useKycStatus`, or any backend/API contract (`KycApi.*`, `MobileHandoffApi.*`, `LookupsApi`).
- No change to the daily-attempt-limit, session-expiry, or `startVerification` submission payload shape.
- No change to `AmplifyLivenessCheck`'s actual AWS Amplify Face Liveness integration — restyle its surrounding `Shell`/container only, not the AWS-provided capture UI itself (which has limited styling surface).
- No new Dashboard-level QR entry point (confirmed in PRD 02 — mobile handoff stays triggered only from within this flow, exactly as today: camera-unavailable auto-trigger, or explicit "Use my phone instead" button).
- No change to feature flags `kyc_automated_enabled` / `enable_liveness_verification` — the redesigned flow must continue to branch on both exactly as today (e.g., skipping `liveness` when disabled, showing the "automated checks offline" notice when `kyc_automated_enabled` is false).
- Does **not** implement the mockup's "Demo: approve now" control (design-tool simulation only).

## 4. Step-by-step mapping (old → new)

| # | Current state(s) | New screen | Change type |
|---|---|---|---|
| 1 | `consent` + `biometric_consent` | **Consent** (single screen) | **Consolidate** — see §5.1 |
| 2 | `id_front`, `id_back`, `selfie`, `selfie_with_id` | **Capture** (single screen, 4 tiles) | **Consolidate** — see §5.2 |
| 3 | `liveness` | **Liveness** | Restyle only |
| 4 | `identity_entry` | Identity details | Restyle only |
| 5 | `address_entry` | Residential address | Restyle only |
| 6 | `postal_address_entry` | Postal address | Restyle only |
| 7 | `contact_entry` | Contact info | Restyle only |
| 8 | `employment_entry` | Employment info | Restyle only |
| 9 | `review` | Review | Restyle only |
| 10 | `submitting` / `processing` | Submitting | Restyle only |
| 11 | `result_success` | Success | Restyle, shares template with #12 — see §5.5 |
| 12 | `result_pending_review` | Pending review | Restyle, shares template with #11 — see §5.5 |
| 13 | `result_error` | Error (per-document breakdown) | Restyle only, keep distinct layout |

Net effect: 13 states → 10 states (two consolidations), all data previously collected is still collected.

## 5. Screen-by-screen detail

### 5.1 Consolidated consent screen
Merge `consent` and `biometric_consent` into one screen:
- Single headline/body per mockup's "Let's check it's really you" framing, or keep current copy — implementer's call on exact wording, but must **disclose both**: (a) the general identity-verification process (photos + liveness) and (b) biometric/AWS Rekognition processing, data location, and retention — currently two separate disclosure blocks; combine into the mockup's pattern of an always-visible summary + a collapsible "What happens to my photos and face data" `<details>`-style section for the fuller AWS/legal language.
- **Single checkbox / single consent record**, replacing the two separate consent actions today (`onPrimary` on the first screen just advances state; the real consent-recording API call, `DataSubjectRightsApi.createConsent({ consentType: 'biometric', consentVersion })`, currently fires only on the *second* screen). Decide and document: does the merged screen need to record **two** consent rows (identity + biometric) via two API calls behind one checkbox, or is a single consent type sufficient? **Confirm with compliance/legal before implementation — this directly affects auditable consent records.** Default recommendation: keep firing both consent-relevant calls (if a general "identity verification" consent call exists separately from `DataSubjectRightsApi.createConsent`; if it doesn't today, only the biometric consent call is real and should still fire).
- Keep the existing `kycAutomatedEnabled` info banner ("Automated KYC verification is currently unavailable...") and the "use your phone camera" tip banner — both restyled, logic unchanged.
- "I Agree to Verification" primary action must perform, in order, everything currently split across two screens' `onPrimary` handlers: `session.commitAllStaged?.()`, `session.selectType('id')`, biometric consent API call, then advance directly to the capture screen (skipping the old intermediate `biometric_consent` state entirely).
- Cancel action unchanged (`setState('exit')` / `onCancel`).

### 5.2 Consolidated capture screen
Single screen with 4 tiles (ID front, ID back, selfie, selfie+ID), matching mockup's `kycCapture` layout:
- Each tile: thumbnail (placeholder pattern until captured, then the actual captured preview image), a completion checkmark, label, and status text ("Tap to capture" / "Looks good · retake").
- Tapping an **uncaptured** tile opens the camera modal for that specific capture type; tapping an **already-captured** tile re-opens the camera to retake it (replacing the old per-step "Remove Photo" pattern — retake replaces immediately rather than requiring remove-then-recapture).
- Auto-advance logic: after a successful capture, if there's an outstanding uncaptured tile, no forced auto-navigation between tiles is required (unlike the old sequential screens); the user can capture in any order, matching the mockup's tap-any-tile pattern (mockup's own auto-advance-to-next-empty-slot behavior is a nice-to-have, not required).
- Keep existing per-capture logic exactly: `session.queueFront/queueBack/queueSelfie/queueHold`, the 10-minute photo-freshness check (`MAX_PHOTO_AGE_MS`), `commitFront`/`commitBack`/`commitSelfie`/`commitHold` — these still need to be called at the appropriate point (either per-capture as today, or batched via `commitAllStaged` when leaving the screen — implementer's choice, but must not silently drop the freshness check or per-type staging).
- Primary "Continue" button disabled until all 4 tiles are captured (`captureAll` equivalent), then advances to `liveness` (or `identity_entry` if `livenessEnabled` is false, matching today's `selfie_with_id`→liveness/identity_entry branch).
- "Use my phone instead" / camera-unavailable auto-handoff: keep exactly as today, just relocated to trigger from this single capture screen instead of from the old `id_front` screen specifically. The existing `MobileHandoffQR` completion handler (hydrating uploaded docs/images, then advancing to `identity_entry`) needs its target adjusted since there's no longer a separate liveness screen gap to fill from mobile — **confirm**: does mobile handoff also complete the liveness step remotely today, or does desktop still need to run `AmplifyLivenessCheck` locally after a mobile photo handoff? Read `MobileKycPage.tsx`'s full step list (it includes a `liveness` step) to confirm before changing the post-handoff transition target — likely still `identity_entry` is correct since liveness is done phone-side per `MobileKycPage`'s `ALL_CAPTURE_STEPS` including `liveness`, but verify against current `onComplete` behavior rather than assuming.

### 5.3 Camera capture modal
- Restyle `CameraCapture`'s dialog chrome to the mockup's dark (`#0B1F17`) modal with a corner/oval dashed framing guide (card outline for ID shots, oval for face shots) and an animated scanline overlay — purely additive visual polish over the existing live video feed.
- Keep the real camera pipeline unchanged: `getUserMedia`, HTTPS check, facing-mode flip button, actual frame capture to `File`. Do not replace with the mockup's fake `repeating-conic-gradient` placeholder.
- `disableFileUpload` behavior for KYC (no gallery upload, live capture only) stays enforced.

### 5.4 Liveness + data-entry steps (identity/address/postal/contact/employment) + review
- Restyle only: same fields, same validation rules (see `isValid` checks in `KycFlow.tsx` for each state — e.g. identity requires title/first/last/DOB/nationality/ID number/marital status/residence status/qualification level/compliance flags), same auto-prefill-from-OCR behavior (`extractedData` success banner), same back-navigation chain.
- `AmplifyLivenessCheck`: restyle the `Shell` wrapper (title/description/back button) to new theme; leave the AWS Amplify liveness component's internal UI as provided by the library (limited theming surface — confirm with AWS Amplify UI theming docs if brand-color overrides are desired, but do not attempt to rebuild it as a custom oval/pulse-ring animation like the mockup's fake liveness screen, since that would mean forking a regulated biometric capture UX).
- Review screen: keep full photo + identity + address + postal + contact + employment summary sections, restyled to card style consistent with the rest of the flow; keep "Edit Information" and "Retake Photos" actions.

### 5.5 Result screens
- **Success** and **Pending review**: share one visual template (icon badge, headline, body copy, a "Submitted" checklist card) differing only in icon color/copy/CTAs — mirroring the mockup's single `kycDone` screen, but kept as two logically distinct states since they have different real-world meaning and different CTAs today (success → Done/Download Certificate/Do Later; pending → Continue to Dashboard only).
- **Error**: keep its distinct, more detailed layout — per-document failure breakdown (`KycDocumentFailureCard`), "what to do next" guidance, and photo-quality tips. Do not attempt to force this into the shared success/pending template; the mockup has no equivalent screen for this state at all.
- `processing` (async polling in-progress) screen: restyle only, keep "Continue in Background" / "Start New Verification" actions.

## 6. Preserved behaviors checklist (must not regress)

- Expiry gate: if `isKycValid` and state is the (now-merged) consent screen, show "KYC Already Verified" short-circuit screen instead of the flow.
- Daily verification attempt limit (429 `kyc_daily_limit_exceeded`) handling on "Start Fresh Session."
- Data-mismatch (422) error handling with field-level mismatch messaging.
- Profile data save chain on completion (contact → residential address → postal address → employment → `refreshProfile()`), including its own error path that still calls `onComplete` with a warning toast if saving fails.
- Precompute face-match fire-and-forget call after liveness passes.
- KYC certificate download action on the success screen.
- All `back()` transitions, updated only where consolidation changes the state graph (§5.1, §5.2).

## 7. Open questions (must resolve before implementation)

1. **Consent recording**: does merging the two consent screens require firing one or two consent-audit API calls? (Compliance/legal input needed — see §5.1.)
2. **Mobile-handoff → liveness interaction**: does `MobileKycPage`'s remote flow already complete liveness phone-side, or does desktop still need a local liveness step after a photo-only handoff? (Needs confirmation against `MobileKycPage.tsx`'s full implementation before wiring the new capture screen's handoff completion handler.)
3. **AWS Amplify Liveness theming**: how much of the mockup's visual language (colors, corner radius) can realistically be applied to the Amplify-provided liveness UI without forking it?
4. Exact tile auto-advance UX (jump to next empty tile vs. stay put) — nice-to-have, not blocking.

## 8. Acceptance criteria

- [ ] Flow reduced from 13 to 10 states per §4, with zero data fields dropped from what's currently collected/submitted.
- [ ] Single consent screen records all consent(s) previously recorded across two screens (confirmed with compliance).
- [ ] Single capture screen with 4 independently-retakeable tiles replaces the 4 sequential screens; all existing staging/commit/freshness-check logic still runs.
- [ ] Camera modal visually restyled (dark theme, framing guide, scanline) with zero change to actual capture mechanics.
- [ ] Liveness, all 5 data-entry steps, and review screen restyled with identical validation and data collected.
- [ ] All 3 result states present and correctly triggered; success/pending share a visual template, error keeps its detailed breakdown.
- [ ] Mobile QR handoff still functions end-to-end (desktop shows QR → phone completes steps via `MobileKycPage` → desktop resumes with hydrated documents).
- [ ] Feature-flag branching (`kyc_automated_enabled`, `enable_liveness_verification`) still works identically.
- [ ] Daily limit, expiry gate, and error/mismatch handling all regression-tested.
