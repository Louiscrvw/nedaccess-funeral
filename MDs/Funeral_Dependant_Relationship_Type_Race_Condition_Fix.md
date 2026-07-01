# Funeral Dependant "Relationship Type" Race Condition — Fix Write-up

**Date**: July 1, 2026
**Status**: ROOT CAUSE CONFIRMED — fix not yet applied
**Priority**: HIGH (affects Nedbank quote/issue payload accuracy for all `funeral_cover_tcs` dependants)
**Affected product**: `funeral_cover_tcs` (BYO Funeral Cover)

---

## Symptom

A dependant added with category `sibling` was saved to `application_section_answers` **without** `relationship_code` / `relationship_description`:

```json
[{
  "relationship_to_you": "sibling",
  "id_number": "92051600170",
  "date_of_birth": "1992-05-16",
  "gender": "M",
  "title": "Mr",
  "initials": "bf",
  "first_name": "BAREND",
  "surname": "DE VILLIERS",
  "cover_amount": 20000
}]
```

Re-opening the same row for edit and saving again (without changing anything the user was aware of) added the missing fields:

```json
[{
  "relationship_to_you": "sibling",
  ...
  "dependant_id": "DEPENDENT1",
  "relationship_code": "7",
  "relationship_description": "Brother"
}]
```

Downstream effect: when `relationship_code` is missing, the Nedbank `generateQuote` payload builder falls back to a **generic category-level** `RelationDescription` (e.g. `SIBLING` / `tc: 1000000010`) instead of the Nedbank-specific type (`Brother` / `tc: 7`). This is inaccurate data sent to Nedbank and was the original complaint that led to this investigation.

---

## Root Cause

The "Add/Update" button for a dependant row does **not wait for the Nedbank `DependentList` relationship-type fetch to finish**, and the validation that requires a relationship type to be selected is **conditional on that fetch already having completed** — so if the user clicks "Add" while the fetch is still in flight, the row commits silently with no relationship type at all.

### Where this lives (confirmed by tracing which component actually renders)

`frontend/src/components/RepeaterEditor.tsx` is **dead code** — it is not imported anywhere in the app (verified via grep across `frontend/src`). The dependants repeater that is actually rendered is a **locally-defined `RepeaterEditor` function inside `frontend/src/pages/UnifiedApplicationFormPage.tsx`** (starts at line 472). Any fix must be applied there. The dead file has the identical bug pattern and should either be fixed too (for hygiene) or deleted to stop it from misleading future debugging — recommend confirming it's truly unused, then deleting it.

### The mechanism, step by step

1. When category (`relationship_to_you`), date of birth, and gender are all filled, this effect fires:

    ```472:583:frontend/src/pages/UnifiedApplicationFormPage.tsx
    function RepeaterEditor({ ... }) {
      ...
      const [relationTypeOptions, setRelationTypeOptions] = useState<Array<{ code: string; description: string }>>([]);
      const [relationTypeLoading, setRelationTypeLoading] = useState(false);
      ...
      useEffect(() => {
        if (!onFetchRelationTypes) return;

        setRelationTypeOptions([]);
        setRelationTypeError(null);
        const existingCode = getValues(`${sectionKey}Editor.relationship_code`) || '';
        setValue(`${sectionKey}Editor.relationship_code`, '');
        setValue(`${sectionKey}Editor.relationship_description`, '');

        if (!watchedCategory || !watchedDob || !watchedGender) return;

        let cancelled = false;
        setRelationTypeLoading(true);
        onFetchRelationTypesRef.current!({ category: watchedCategory, dob: watchedDob, gender: watchedGender })
          .then((result) => { ... setRelationTypeOptions(opts); ... })
          .catch(() => { ... })
          .finally(() => { if (!cancelled) setRelationTypeLoading(false); });

        return () => { cancelled = true; };
      }, [watchedCategory, watchedDob, watchedGender, sectionKey]);
    ```

    The moment the third of the three watched fields is filled in (usually gender, entered last), this effect:
    - Immediately resets `relationTypeOptions` to `[]`
    - Immediately clears `relationship_code` / `relationship_description` on the in-progress editor row
    - Kicks off an **async** call to Nedbank's `DependentList` API (network round trip — hundreds of ms, longer under load or timeout retries)

2. The "Add Dependant" button's `disabled` prop does **not** check `relationTypeLoading`:

    ```1435:1459:frontend/src/pages/UnifiedApplicationFormPage.tsx
    disabled={saveLoading || (() => {
      // Standard maxItems check
      const maxReached = editIndex === null && !!maxItems && savedRows.length >= maxItems;
      if (maxReached) return true;

      // Special check for dependants section: limit domestic workers to 5
      if (sectionKey === 'dependants') {
        ...
      }

      return false;
    })()}
    ```

    `saveLoading` is only set while the separate `onValidateDependant` cover-limit check runs — it has nothing to do with `relationTypeLoading`. So the button remains clickable while the relationship-type fetch is still in flight.

3. The validation inside the click handler only blocks the save **if options have already loaded**:

    ```1338:1342:frontend/src/pages/UnifiedApplicationFormPage.tsx
    // Relationship type required when funeral dropdown has loaded options
    if (onFetchRelationTypes && relationTypeOptions.length > 0 && !coerced.relationship_code) {
      setSaveError('Please select a relationship type');
      return;
    }
    ```

    If the fetch hasn't resolved yet, `relationTypeOptions.length` is still `0` (it was just reset in step 1), so this guard is a no-op. Combined with:

    ```1292:1298:frontend/src/pages/UnifiedApplicationFormPage.tsx
    // Include relationship fields set by the dynamic dropdown (not in schema fields)
    if (onFetchRelationTypes) {
      const code = draft.relationship_code || '';
      const desc = draft.relationship_description || '';
      if (code) coerced.relationship_code = code;
      if (desc) coerced.relationship_description = desc;
    }
    ```

    `code` is `''` (just cleared in step 1), so `relationship_code` is never attached to `coerced` — the row commits with no relationship-type information at all.

4. On re-opening the row for edit, the same effect re-fires. This time the user (having already seen the row once) waited long enough for the fetch to resolve before clicking "Update", so `relationTypeOptions` populated and a manual selection could be made — which is why the second save has `relationship_code` / `relationship_description` populated.

### Why the fallback still "worked" (i.e. didn't error) downstream

`buildDependentRelation` in the quote payload builder treats a missing `relationship_code` as a normal case and silently falls back to a generic per-category default instead of failing/flagging it:

```177:214:backend/src/services/payloadTemplateResolver.ts
function buildDependentRelation(dependent: any, id: string): DependentRelation {
  const category = String(dependent.relationship_to_you || dependent.relationship || 'child').toLowerCase();
  ...
  const tc = dependent.relationship_code
    ? Number(dependent.relationship_code)
    : (RELATIONSHIP_TO_TC[category] || 1000000007);

  const relDescValue = dependent.relationship_description
    ? String(dependent.relationship_description).toUpperCase()
    : category.toUpperCase().replace(/_/g, ' ');

  const oliCode = RELATIONSHIP_TO_OLI_CODE[category] || 'CHILD';

  return {
    id,
    RelationDescription: { tc, value: relDescValue },   // <- generic "SIBLING" / 1000000010 when relationship_code absent
    RelationRoleCode: { tc: 40, value: oliCode },        // <- this one is *supposed* to be the category, so "SIBLING" here is correct
  };
}
```

`RelationRoleCode: SIBLING` is correct by design (category bucket). `RelationDescription: SIBLING / tc: 1000000010` is the bug symptom — it should have been the Nedbank-specific type (e.g. `Brother`, `tc: 7`).

The equivalent Family Package builder has the same silent-fallback shape, but falls back to `tc: 0` (arguably worse, though currently unreachable — see below):

```306:318:backend/src/services/funeralQuoteBuilder.ts
function buildFamilyPackageMemberRelation(member: any, index: number, packageId: string): RelationBlock {
  const id = `IMMPCKLIFE${index}`;
  const tc = member.relationship_code ? Number(member.relationship_code) : 0;
  const relDescValue = member.relationship_description
    ? String(member.relationship_description).toUpperCase()
    : '';
  ...
}
```

### Why `family_packages` is NOT affected by this specific race

`FamilyPackageEditor.tsx` does this correctly — `relationship_code` is a hard-required field in its save validation, independent of whether the type list has finished loading:

```236:246:frontend/src/components/FamilyPackageEditor.tsx
const handleSave = async () => {
  // Basic required field check — id_number skipped when no_id_available
  const requiredFields: (keyof FamilyPackageMember)[] = member.no_id_available
    ? ['title', 'initials', 'first_name', 'surname', 'date_of_birth', 'gender', 'relationship_to_you', 'relationship_code']
    : ['id_number', 'title', 'initials', 'first_name', 'surname', 'date_of_birth', 'gender', 'relationship_to_you', 'relationship_code'];
  for (const f of requiredFields) {
    if (!member[f]) {
      onError(`Please fill in all required fields (missing: ${f.replace(/_/g, ' ')})`);
      return;
    }
  }
  ...
```

Since `relationship_code` is reset to `''` whenever category/gender changes (line 196-199 of the same file) and this check runs unconditionally (not gated on whether the type list has loaded), a family package member can never be saved without a relationship type — even if the user clicks Save mid-fetch. **This is the pattern the dependants fix should copy.**

---

## Fix Plan

### 1. Frontend — `frontend/src/pages/UnifiedApplicationFormPage.tsx` (the live `RepeaterEditor`)

**A. Disable the Add/Update button while the relationship-type fetch is in flight.**

In the `disabled` prop (around line 1435), add `relationTypeLoading` to the disable condition:

```tsx
disabled={saveLoading || relationTypeLoading || (() => { ... })()}
```

**B. Make the relationship-type requirement unconditional, not conditional on `relationTypeOptions.length > 0`.**

Replace the current guard (line ~1339):

```tsx
// BEFORE
if (onFetchRelationTypes && relationTypeOptions.length > 0 && !coerced.relationship_code) {
  setSaveError('Please select a relationship type');
  return;
}
```

with something that requires a selection whenever the fetch is applicable (category/dob/gender are all set) and no code has been picked, and that explicitly surfaces the "still loading" / "no options returned" cases rather than silently passing:

```tsx
// AFTER
if (onFetchRelationTypes && watchedCategory && watchedDob && watchedGender) {
  if (relationTypeLoading) {
    setSaveError('Please wait for relationship types to finish loading.');
    return;
  }
  if (!coerced.relationship_code) {
    setSaveError(
      relationTypeOptions.length > 0
        ? 'Please select a relationship type'
        : (relationTypeError || 'No relationship types available for this combination. Please check the category, date of birth, and gender.')
    );
    return;
  }
}
```

This closes the race regardless of click timing — the button is disabled during the fetch, and even if it were somehow clicked, the validation now blocks on "no code selected" unconditionally rather than only when options happen to already be populated.

**C. Apply the identical fix to `frontend/src/components/RepeaterEditor.tsx`** (dead code today, but if it's ever wired in it will carry the same bug) — or delete the file if a repo-wide search on the target branch confirms it's unused there too. Search command to re-verify on the branch you fix this on:

```
grep -rn "from .*components/RepeaterEditor" frontend/src
```

If nothing matches (other than the file itself), it's safe to delete.

### 2. Backend — defense in depth for existing bad data / future edge cases

Even with the frontend fix, there will be dependants already saved in prod without `relationship_code` (like the one that triggered this investigation), and it's good practice not to trust the frontend exclusively.

**A. `backend/src/services/payloadTemplateResolver.ts` — `buildDependentRelation`**: log a warning (and optionally flag the application) when a non-domestic-worker dependant is missing `relationship_code`, so this doesn't fail silently in production again:

```ts
if (!dependent.relationship_code) {
  logger.warn('FUNERAL_QUOTE', 'Dependant missing relationship_code — using generic category fallback for RelationDescription', {
    dependantId: dependent.dependant_id,
    category,
  });
}
```

**B. `backend/src/services/funeralQuoteBuilder.ts` — `buildFamilyPackageMemberRelation`**: same warning when `member.relationship_code` is falsy (currently falls back to `tc: 0`, which should never reach Nedbank silently).

**C. Optional stronger guard**: reject `generateQuoteForApplication` / `issuePolicyProgrammatic` with a clear 422 if any *dependant* (not domestic worker) lacks `relationship_code`, forcing the user back to the dependants section to fix it, rather than sending Nedbank a payload with defaulted/generic relationship data. This is the most robust option but changes behavior for any currently-in-flight applications with legacy rows — recommend pairing with a data backfill/audit query first (see below).

### 3. Data cleanup (prod)

Before/after deploying the fix, audit existing `funeral_cover_tcs` applications for dependants missing `relationship_code`:

```sql
SELECT application_id, section_data
FROM application_section_answers
WHERE section_key = 'dependants'
  AND section_data LIKE '%relationship_to_you%'
  AND section_data NOT LIKE '%relationship_code%';
```

Any applications still in `APPLICATION` status can simply be re-opened and re-saved by the user/agent once the fix is live. Applications already `SUBMITTED`/quoted with generic relationship descriptions may need a manual review with Nedbank if accuracy matters for issued policies.

---

## Summary Table

| Component | File | Bug present? | Action |
|---|---|---|---|
| Dependants repeater (live) | `frontend/src/pages/UnifiedApplicationFormPage.tsx` (local `RepeaterEditor`, line 472) | **Yes — root cause** | Fix disable condition + validation gate (Section 1A/1B) |
| Dependants repeater (dead code) | `frontend/src/components/RepeaterEditor.tsx` | Yes, but unused | Fix or delete (Section 1C) |
| Family package editor | `frontend/src/components/FamilyPackageEditor.tsx` | No — already requires `relationship_code` unconditionally | None (reference pattern) |
| Quote payload builder (dependants) | `backend/src/services/payloadTemplateResolver.ts` → `buildDependentRelation` | Silent fallback, no logging | Add warning log (Section 2A) |
| Quote payload builder (family packages) | `backend/src/services/funeralQuoteBuilder.ts` → `buildFamilyPackageMemberRelation` | Silent fallback to `tc: 0`, no logging | Add warning log (Section 2B) |
| Prod data | `application_section_answers` (`dependants` sections) | Unknown count of affected rows | Audit query (Section 3) |

---

## Not in scope for this fix

While investigating, a **separate, pre-existing data-quality issue** was found in `backend/src/Funeral Cover_TCS.json` (`optionsCategories.dependant_category_restricted`, lines 643–651): it lists 7 category values (spouse, child, parent, grandparent, relatives, sibling, cousin) that disagree with both the in-form "dependants only" notice (spouse/parents/grandparents/domestic workers only) and the authoritative `backend/src/scripts/seedDependantCategories.ts` (which only allows spouse/parent/grandparent/domestic_worker and explicitly deactivates the rest). This is unrelated to the race condition above and should be tracked/fixed separately.
