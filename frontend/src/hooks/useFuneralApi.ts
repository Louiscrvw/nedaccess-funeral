/**
 * useFuneralApi Hook
 *
 * Encapsulates all Nedbank MyCover Funeral API state, effects, and callbacks
 * that were previously scattered across UnifiedApplicationFormPage.tsx.
 *
 * Only active for `funeral_cover_tcs` and `funeral_fixed` products.
 * `funeral_cover` (legacy NNLA product) must NOT call Nedbank APIs.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FuneralApi, LookupsApi } from '../lib/api';
import { resolveFuneralMaxDependentsCap } from '../lib/funeralMaxDependents';
import logger from '../lib/logger';
import { useNotificationHelpers } from '../contexts/NotificationContext';

function isTimeoutError(err: any): boolean {
  return err?.code === 'ECONNABORTED' || String(err?.message ?? '').toLowerCase().includes('timeout');
}

/** Returns true only for the two Nedbank MyCover funeral products. */
function isFuneralApiProduct(pk?: string): boolean {
  return pk === 'funeral_cover_tcs' || pk === 'funeral_fixed';
}

/**
 * DEPENDANTS FINGERPRINT CONTRACT
 * ─────────────────────────────────────────────────────────────────────────────
 * Produces a stable string identifying the set of insured lives for a quote.
 * Used to detect when dependants change after a quote has been generated.
 *
 * Shape: sorted JSON array of tuples.
 *   Regular dependants + domestic workers:
 *     { rel: string, cover: number, dob: string }
 *     sorted ascending by rel, then dob.
 *   Family packages:
 *     { rel: "family_package", cover: number, memberCount: number }
 *     sorted ascending by cover.
 *
 * Only relationship type, cover amount, and DOB affect pricing.
 * Cosmetic fields (name, surname) are intentionally excluded.
 *
 * ⚠️  The backend (backend/src/routes/funeral.ts buildDependantsFingerprint)
 *     must implement the identical algorithm. Update both if you change this.
 */
function buildDependantsFingerprint(depRows: any[], fpRows: any[]): string {
  const regular = (depRows ?? [])
    .map((d: any) => ({
      rel: String(d?.relationship_to_you ?? d?.category ?? '').toLowerCase(),
      cover: Number(d?.cover_amount ?? 0),
      dob: String(d?.date_of_birth ?? d?.dob ?? ''),
    }))
    .sort((a, b) => a.rel.localeCompare(b.rel) || a.dob.localeCompare(b.dob));

  const packages = (fpRows ?? [])
    .map((p: any) => ({
      rel: 'family_package' as const,
      cover: Number(p?.cover_amount ?? 0),
      memberCount: Array.isArray(p?.members) ? p.members.length : 0,
    }))
    .sort((a, b) => a.cover - b.cover);

  return JSON.stringify([...regular, ...packages]);
}

// ── Public types ─────────────────────────────────────────────────────────────

export interface UseFuneralApiOptions {
  productKey: string | undefined;
  applicationId: number | null;
  isOnFormStep: boolean;
  formData: Record<string, any>;
  formSchema: any;
  selectedProduct: { key: string } | null;
  currentSectionIndex: number;
  visibleSections: any[];
  sectionDataMap?: Record<string, any[]>;
  showError: (title: string, message: string) => void;
  onFieldChange?: (key: string, value: any) => void;
  /** Pre-fetched from the pre-creation eligibility gate — skips the in-form API call */
  preFetchedCisCheck?: { passed: true } | null;
  /** Pre-fetched from the pre-creation eligibility gate — skips the in-form API call */
  preFetchedSectionEligibility?: FixedSectionEligibility | null;
  /** Navigate to a visible section by index — used by clearAndReturnToQuote */
  navigateToSection?: (index: number) => void;
  /**
   * Silently persist the current form state (scalar answers + repeater sections)
   * to the DB before the quote is generated, so the backend's dependants fingerprint
   * is always computed from current data. Called without user-facing toasts.
   */
  saveDraft?: () => Promise<void>;
}

export interface ConsumerCoverConstraints {
  existingAmount: number;
  minAmount: number;
  maxAmount: number;
  allowedAmount: number;
}

export interface FixedSectionEligibility {
  individual30k: { existingCount: number; maximumCount: number; allowed: boolean };
  familyCover:   { existingCount: number; maximumCount: number; allowed: boolean };
}

export interface UseFuneralApiReturn {
  // State consumed by JSX
  funeralEducation: any | null;
  funeralEducationLoading: boolean;
  funeralConsentGateActive: boolean;
  funeralQuoteGateActive: boolean;
  funeralMaxDependents: number | null;
  funeralMaxDependentsLoading: boolean;
  funeralPolicySections: any[] | null;
  funeralDependentErrors: string[];
  funeralQuoteLoading: boolean;
  funeralQuoteError: string | null;
  funeralQuoteIsTimeout: boolean;
  retryQuote: () => void;

  // Stale dependants cover gate (funeral_cover_tcs only)
  dependantsCoverStale: boolean;
  revalidateDependants: () => Promise<void>;
  revalidateDependantsLoading: boolean;
  // Cover amount at which dependants were last validated (the "old" amount before the change)
  dependantsCoverSnapshot: number | null;
  // Per-row errors from the last revalidateDependants() call — shown inside the stale banner
  revalidationErrors: string[];

  // Stale quote gate — dependants changed after last quote was generated (both funeral products)
  dependantsQuoteStale: boolean;
  clearAndReturnToQuote: () => Promise<void>;
  clearAndReturnToQuoteLoading: boolean;

  // CIS check (funeral_fixed only)
  cisCheckLoading: boolean;
  cisCheckPassed: boolean;
  cisCheckError: string | null;

  // Fixed section eligibility check (funeral_fixed only)
  fixedSectionCheckLoading: boolean;
  fixedSectionCheckError: string | null;
  fixedSectionEligibility: FixedSectionEligibility | null;
  retryFixedSectionCheck: () => void;

  // The consent gate section index and current epcProductId are exposed so the
  // page component can use them without re-deriving them.
  consentGateSectionIndex: number;
  epcProductId: string;

  // Consumer cover check (BYO / funeral_cover_tcs only)
  consumerCoverCheckLoading: boolean;
  consumerCoverCheckError: string | null;
  consumerCoverConstraints: ConsumerCoverConstraints | null;
  retryConsumerCoverCheck: () => void;

  // Per-category max allowed counts from Nedbank DependentList (e.g. { Spouse: 1, Child: 7 })
  funeralCategoryLimits: Record<string, number>;

  // Per-category minimum age from Nedbank DependentList (e.g. { Sibling: 0, DomesticWorker: 15 })
  funeralCategoryAgeRangeMin: Record<string, number>;

  // Consent field keys used in JSX onClick
  FUNERAL_EDUCATION_CONSENT_KEY: string;
  FUNERAL_EDUCATION_CONSENT_AT_KEY: string;

  // Async validation called on "Add Dependant" press before committing the row.
  // Pass skipSnapshot=true when calling in a batch (revalidateDependants) to
  // prevent the snapshot from updating mid-loop and prematurely clearing the stale flag.
  validateDependantRow: (
    row: Record<string, any>,
    existingRows: Record<string, any>[],
    editIndex?: number | null,
    skipSnapshot?: boolean,
  ) => Promise<string | null>;

  // Fetches valid relationship types from Nedbank for a given category + DOB + gender.
  // Called from the repeater when those three fields are all filled.
  fetchDependantRelationTypes: (params: {
    category: string;
    dob: string;
    gender: string;
  }) => Promise<Array<{ code: string; description: string }> | { error: string } | null>;

  // Returns hardcoded family package relationship types filtered by gender.
  // Spouse (max 1) and Child (max 5) only — no API call needed.
  fetchFamilyPackageRelationTypes: (params: {
    category: string;
    dob: string;
    gender: string;
  }) => Promise<Array<{ code: string; description: string }> | { error: string } | null>;

  // Checks one insured life's requested cover against their remaining Nedbank
  // allowance. Used by the family package editor, where all members share the
  // package cover amount. Returns an error string, or null to allow.
  validateMemberCover: (
    idNumber: string,
    coverAmount: number,
    label?: string,
  ) => Promise<string | null>;

  // Computed max items for the dependants repeater, accounting for the shared pool.
  regularDependantsMaxItems: number | null;

  // Family package cover amount range from Nedbank (FamilyPackage CategoryType).
  familyPackageCoverRange: { min: number; max: number } | null;
  familyPackageCoverRangeLoading: boolean;

  // Available slots remaining across all dependants + family package members.
  familyPackageAvailableSlots: number | null;

  // Called in handleFieldChange when a signature field is completed
  trackFuneralConsent: (idNumber: string) => void;

  // Called in confirmSubmit; returns true = proceed, false = block (rejected policy)
  issueFuneralPolicy: () => Promise<boolean>;
  isPolicyIssuing: boolean;
}

// ── Exported standalone utilities ────────────────────────────────────────────
// These are pure functions extracted from the hook so they can be imported
// directly by components that need them outside of hook context.

/** Maps a form gender value ('M', 'F', 'MALE', 'FEMALE', etc.) to the
 *  Nedbank DependentList genderCode (1=MALE, 2=FEMALE, 3=NOTSPECIFIED, 4=OTHER). */
export function mapGenderToNedbankCode(g: any): '1' | '2' | '3' | '4' | null {
  if (!g) return null;
  const s = String(g).trim().toUpperCase();
  if (s === 'M' || s === 'MALE') return '1';
  if (s === 'F' || s === 'FEMALE') return '2';
  return null;
}

/** Maps a dependent row's category/relationship_to_you field to the
 *  capitalised Nedbank category string expected by the DependentList API. */
export function mapCategoryToNedbank(raw: any): string | null {
  if (!raw) return null;
  const NEDBANK_CATEGORY_MAP: Record<string, string> = {
    spouse: 'Spouse',
    child: 'Child',
    parent: 'Parent',
    grandparent: 'Grandparent',
    relatives: 'Relatives',
    sibling: 'Sibling',
    cousin: 'Cousin',
    domestic_worker: 'DomesticWorker',
  };
  const key = String(raw).toLowerCase();
  return NEDBANK_CATEGORY_MAP[key] ?? String(raw);
}

/** Calculates age in whole years from an ISO date-of-birth string. */
export function calculateAgeFromDob(dob: string | undefined): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  return Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
}

// ── Hook ─────────────────────────────────────────────────────────────────────

export function useFuneralApi({
  productKey,
  applicationId,
  isOnFormStep,
  formData,
  formSchema,
  selectedProduct,
  currentSectionIndex,
  visibleSections,
  sectionDataMap,
  showError,
  onFieldChange,
  preFetchedCisCheck,
  preFetchedSectionEligibility,
  navigateToSection,
  saveDraft,
}: UseFuneralApiOptions): UseFuneralApiReturn {
  const pk = formSchema?.productKey || selectedProduct?.key || productKey;
  const active = isFuneralApiProduct(pk);

  // ── Product config (from api_configurations via backend, in-memory on server) ──
  const { data: productConfig } = useQuery({
    queryKey: ['funeral-product-config'],
    queryFn: () => FuneralApi.getProductConfig().then((r) => r.data),
    staleTime: Infinity,
    enabled: active,
  });

  // Derive the correct EPC product code from product key + selected package type.
  // funeral_fixed has two individual packages; funeral_cover_tcs always uses its own code.
  const packageType = formData?.['package_selection.package_type'] as string | undefined;
  const epcProductId = (() => {
    if (pk === 'funeral_fixed') {
      if (packageType === 'family_package') return productConfig?.epcProductIdFixedFamily ?? '4229';
      // individual_30k is the default/first option in the package dropdown
      return productConfig?.epcProductIdFixed30k ?? '4232';
    }
    return productConfig?.epcProductIdTcs ?? '1390'; // funeral_cover_tcs
  })();
  const productCategoryId = productConfig?.productCategoryId ?? 'FUN';

  // ── Debounced cover amount ────────────────────────────────────────────────
  // Prevents maximumDependents + coverAmountRanges from firing on every keystroke
  // while the user is typing into the self_cover_amount field.
  const rawCoverAmount = Number(formData?.['setup_plan.self_cover_amount'] || 0);
  const [debouncedCoverAmount, setDebouncedCoverAmount] = useState<number>(rawCoverAmount);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedCoverAmount(rawCoverAmount), 500);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawCoverAmount]);

  // ── State ────────────────────────────────────────────────────────────────
  const [funeralPolicySections, setFuneralPolicySections] = useState<any[] | null>(null);
  const [funeralMaxDependents, setFuneralMaxDependents] = useState<number | null>(null);
  const [funeralMaxDependentsLoading, setFuneralMaxDependentsLoading] = useState<boolean>(false);
  const [funeralEducation, setFuneralEducation] = useState<any | null>(null);
  const [funeralEducationLoading, setFuneralEducationLoading] = useState<boolean>(false);
  const [funeralDependentErrors, setFuneralDependentErrors] = useState<string[]>([]);
  const [funeralCategoryLimits, setFuneralCategoryLimits] = useState<Record<string, number>>({});
  const [funeralCategoryAgeRangeMin, setFuneralCategoryAgeRangeMin] = useState<Record<string, number>>({});
  const [funeralQuoteLoading, setFuneralQuoteLoading] = useState<boolean>(false);
  const [funeralQuoteError, setFuneralQuoteError] = useState<string | null>(null);
  const [funeralQuoteIsTimeout, setFuneralQuoteIsTimeout] = useState<boolean>(false);
  const [funeralQuoteRetryCounter, setFuneralQuoteRetryCounter] = useState<number>(0);

  const [consumerCoverConstraints, setConsumerCoverConstraints] = useState<{
    existingAmount: number;
    minAmount: number;
    maxAmount: number;
    allowedAmount: number;
  } | null>(null);
  const [consumerCoverCheckLoading, setConsumerCoverCheckLoading] = useState<boolean>(false);
  const [consumerCoverCheckError, setConsumerCoverCheckError] = useState<string | null>(null);

  // CIS check state (funeral_fixed only)
  const [cisCheckLoading, setCisCheckLoading] = useState<boolean>(false);
  const [cisCheckPassed, setCisCheckPassed] = useState<boolean>(false);
  const [cisCheckError, setCisCheckError] = useState<string | null>(null);

  // Fixed section eligibility state (funeral_fixed only)
  const [fixedSectionCheckLoading, setFixedSectionCheckLoading] = useState<boolean>(false);
  const [fixedSectionCheckError, setFixedSectionCheckError] = useState<string | null>(null);
  const [fixedSectionEligibility, setFixedSectionEligibility] = useState<FixedSectionEligibility | null>(null);

  const [familyPackageCoverRange, setFamilyPackageCoverRange] = useState<{ min: number; max: number } | null>(null);
  const [familyPackageCoverRangeLoading, setFamilyPackageCoverRangeLoading] = useState<boolean>(false);
  const [isPolicyIssuing, setIsPolicyIssuing] = useState<boolean>(false);

  // Stale dependants cover gate
  const coverAmountSnapshotRef = useRef<number | null>(null);
  const [dependantsCoverStale, setDependantsCoverStale] = useState<boolean>(false);
  const [revalidateDependantsLoading, setRevalidateDependantsLoading] = useState<boolean>(false);
  const [revalidationErrors, setRevalidationErrors] = useState<string[]>([]);

  // Stale quote gate — tracks whether dependants changed after the last quote was generated
  const [dependantsQuoteStale, setDependantsQuoteStale] = useState<boolean>(false);
  const [clearAndReturnToQuoteLoading, setClearAndReturnToQuoteLoading] = useState<boolean>(false);

  const { showError: showToastError } = useNotificationHelpers();

  // ── Refs (prevent duplicate fetches) ────────────────────────────────────
  // funeralEducationFetchedRef tracks the last fetched key:
  //   - 'TCS' for funeral_cover_tcs (fetched once)
  //   - the packageType value for funeral_fixed (re-fetched when package changes)
  const funeralEducationFetchedRef = useRef<string | null>(null);
  const funeralPolicySectionFetchedRef = useRef<string | null>(null);
  const funeralMaxDepsFetchKeyRef = useRef<string | null>(null);
  // Tracks the applicationId for which a quote has already been fetched this session
  const funeralQuoteFetchedRef = useRef<number | null>(null);
  // Tracks the `applicationId|cover_plan` for which a consumer cover check has
  // been resolved this session. cover_plan is part of the key because changing it
  // changes whether the check applies at all.
  const consumerCoverFetchedRef = useRef<string | null>(null);
  // Tracks the applicationId for which a CIS check has been fetched this session
  const cisCheckFetchedRef = useRef<number | null>(null);
  // Tracks the applicationId for which a fixed section check has been fetched this session
  const fixedSectionCheckFetchedRef = useRef<number | null>(null);

  // ── Education consent keys ───────────────────────────────────────────────
  // TCS stores under setup_plan.*; Fixed (no setup_plan) stores under privacy_consent.*.
  const FUNERAL_EDUCATION_CONSENT_KEY =
    formSchema?.productKey === 'funeral_fixed'
      ? 'privacy_consent.education_consent'
      : 'setup_plan.education_consent';

  const FUNERAL_EDUCATION_CONSENT_AT_KEY =
    formSchema?.productKey === 'funeral_fixed'
      ? 'privacy_consent.education_consent_at'
      : 'setup_plan.education_consent_at';

  const funeralEducationConsentGiven =
    formData?.[FUNERAL_EDUCATION_CONSENT_KEY] === true ||
    formData?.['funeral_education_consent'] === true; // legacy fallback

  // ── Consent gate section index ───────────────────────────────────────────
  // TCS: gate is at section 0 (before user sees the form)
  // Fixed: gate is at section 1 (after package selection on section 0)
  const consentGateSectionIndex = pk === 'funeral_fixed' ? 1 : 0;

  // ── funeralConsentGateActive ─────────────────────────────────────────────
  const funeralConsentGateActive = useMemo(
    () => active && currentSectionIndex === consentGateSectionIndex && !funeralEducationConsentGiven,
    [active, consentGateSectionIndex, currentSectionIndex, funeralEducationConsentGiven]
  );

  // ── funeralQuoteGateActive ────────────────────────────────────────────────
  // Blocks navigation away from review_quote while the quote is loading OR
  // when the agent has not confirmed the client can afford the premiums.
  const funeralQuoteGateActive = useMemo(() => {
    if (!active) return false;
    const onReviewQuote = visibleSections[currentSectionIndex]?.key === 'review_quote';
    if (!onReviewQuote) return false;
    return funeralQuoteLoading || !!funeralQuoteError || formData?.['review_quote.accept_tcs'] !== true;
  }, [active, currentSectionIndex, visibleSections, formData, funeralQuoteLoading, funeralQuoteError]);

  // ── Utility callbacks (delegate to module-level exported fns) ───────────

  const mapGenderFieldToNedbankCode = useCallback((g: any): 'M' | 'F' | null => {
    if (!g) return null;
    const s = String(g).trim().toUpperCase();
    if (s === 'M' || s === 'MALE') return 'M';
    if (s === 'F' || s === 'FEMALE') return 'F';
    return null;
  }, []);

  const ageFromDob = useCallback((dob: string | undefined): number | null => {
    return calculateAgeFromDob(dob);
  }, []);

  const mapRowCategoryToNedbank = useCallback((row: any): string | null => {
    const raw =
      row?.category_all ||
      row?.category_restricted ||
      row?.category ||
      row?.relationship_to_you;
    return mapCategoryToNedbank(raw);
  }, []);

  // ── 3a. EducationContent — once when form step opens (TCS) or when package changes (Fixed) ──
  // NOTE: Nedbank type 'quote' = educational content shown during the quoting flow
  // (not a price quote). Other types are 'claim' and 'admin'.
  useEffect(() => {
    if (!isOnFormStep || !applicationId || !active) return;

    // For funeral_fixed: wait until the user has selected a package, then fetch
    // the product-specific education content. Re-fetch (and reset consent) if package changes.
    const fetchKey = pk === 'funeral_fixed' ? (packageType ?? null) : 'TCS';
    if (!fetchKey) return; // funeral_fixed waiting for package selection

    if (funeralEducationFetchedRef.current === fetchKey) return;

    const prev = funeralEducationFetchedRef.current;
    funeralEducationFetchedRef.current = fetchKey;

    // If the package changed (not the first load), reset the education consent
    if (prev !== null) {
      setFuneralEducation(null);
      onFieldChange?.(FUNERAL_EDUCATION_CONSENT_KEY, false);
      onFieldChange?.(FUNERAL_EDUCATION_CONSENT_AT_KEY, null);
    }

    let cancelled = false;
    setFuneralEducationLoading(true);
    FuneralApi.educationContent(epcProductId, 'quote')
      .then(({ data: resp }) => {
        if (cancelled) return;
        const edu = resp?.data ?? resp;
        if (edu) {
          setFuneralEducation(edu);
          logger.info('FUNERAL_API', 'EducationContent loaded', { identifier: edu.identifier });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFuneralEducation({
            title: 'Acknowledge product information',
            description:
              'Product information could not be loaded from Nedbank. Please confirm with the customer that they understand this is a funeral cover product before continuing.',
            button: { title: "Let's get started" },
          });
        }
      })
      .finally(() => {
        setFuneralEducationLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOnFormStep, applicationId, active, pk, packageType, epcProductId]);

  // ── 3b. PolicySectionCount — once when client ID number is available ────
  // Intentional deviation (FUNERAL_API_TIMING_ANSWERS §1 "on create/draft open"):
  // • funeral_fixed — satisfied by fixedSectionCheck (same Nedbank PolicySectionCount
  //   under the hood; maps sectionIds → individual_30k / family_package eligibility).
  // • funeral_cover_tcs (BYO) — no fixed plan sections; main-member eligibility uses
  //   consumerCoverCheck (CoverAmountDetails) instead.
  // Kept for any future non-API product that exposes personal_details.id_number.
  useEffect(() => {
    if (!isOnFormStep || !applicationId || !active) return;
    if (pk === 'funeral_cover_tcs' || pk === 'funeral_fixed') return;

    const idNumber = formData?.['personal_details.id_number'] || formData?.['id_number'];
    if (!idNumber) return;
    if (funeralPolicySectionFetchedRef.current === idNumber) return;
    funeralPolicySectionFetchedRef.current = idNumber;

    let cancelled = false;
    FuneralApi.policySectionCount(productCategoryId, idNumber, applicationId ?? undefined)
      .then(({ data }) => {
        if (!cancelled) {
          const sections = data?.data?.[0]?.policyType ?? [];
          if (sections.length > 0) {
            setFuneralPolicySections(sections);
            logger.info('FUNERAL_API', 'PolicySectionCount loaded', { counts: sections.length });
          }
        }
      })
      .catch(() => { /* non-blocking */ });

    return () => {
      cancelled = true;
    };
  }, [
    isOnFormStep,
    applicationId,
    active,
    pk,
    formData?.['personal_details.id_number'],
    formData?.['id_number'],
  ]);

  // ── 3f. CIS Check — funeral_fixed only, fires once on form open ─────────
  // Verifies the client has a Nedbank CIS number. Hard-blocks the form if not.
  // Skipped if a pre-fetched result was provided (pre-creation eligibility gate).
  useEffect(() => {
    if (!isOnFormStep || !applicationId || pk !== 'funeral_fixed') return;
    if (cisCheckFetchedRef.current === applicationId) return;
    // Skip API call if the pre-creation gate already confirmed CIS
    if (preFetchedCisCheck?.passed === true) {
      cisCheckFetchedRef.current = applicationId;
      setCisCheckPassed(true);
      return;
    }
    cisCheckFetchedRef.current = applicationId;

    let cancelled = false;
    setCisCheckLoading(true);
    setCisCheckError(null);

    FuneralApi.cisCheck({ applicationId })
      .then(() => {
        if (!cancelled) setCisCheckPassed(true);
      })
      .catch(() => {
        if (!cancelled) {
          setCisCheckError(
            'The client could not be verified as a Nedbank client. This product is only available to existing Nedbank clients. Please speak to a consultant.'
          );
        }
      })
      .finally(() => {
        if (!cancelled) setCisCheckLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOnFormStep, applicationId, pk, preFetchedCisCheck]);

  // ── 3g. Fixed Section Eligibility Check — funeral_fixed only, fires once on form open ──
  // Resolves which packages (individual_30k / family_package) the client is still
  // eligible to take. Result is used to disable ineligible options in the package
  // selection radio field. Fail-closed: error blocks the form until retried.
  // Skipped if a pre-fetched result was provided (pre-creation eligibility gate).
  useEffect(() => {
    if (!isOnFormStep || !applicationId || pk !== 'funeral_fixed') return;
    if (fixedSectionCheckFetchedRef.current === applicationId) return;
    // Skip API call if the pre-creation gate already has eligibility data
    if (preFetchedSectionEligibility) {
      fixedSectionCheckFetchedRef.current = applicationId;
      setFixedSectionEligibility(preFetchedSectionEligibility);
      return;
    }
    fixedSectionCheckFetchedRef.current = applicationId;

    let cancelled = false;
    setFixedSectionCheckLoading(true);
    setFixedSectionCheckError(null);

    FuneralApi.fixedSectionCheck({ applicationId })
      .then(({ data }) => {
        if (!cancelled) {
          setFixedSectionEligibility(data);
          logger.info('FUNERAL_API', 'FixedSectionCheck loaded', {
            individual30kAllowed: data.individual30k?.allowed,
            familyCoverAllowed:   data.familyCover?.allowed,
          });
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          fixedSectionCheckFetchedRef.current = null; // allow retry
          const msg =
            err?.response?.data?.error ||
            err?.response?.data?.resultDescription ||
            err?.message ||
            'Policy eligibility check failed';
          setFixedSectionCheckError(msg);
          logger.warn('FUNERAL_API', 'FixedSectionCheck failed', { error: msg });
        }
      })
      .finally(() => {
        if (!cancelled) setFixedSectionCheckLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOnFormStep, applicationId, pk]);

  // ── 3e. Consumer Cover Check — BYO only, fires once cover_plan is chosen ──
  // Form-facing CoverAmountDetails path (FUNERAL_API_TIMING_ANSWERS §3).
  // Backend looks up the onboarded client ID and calls CoverAmountDetails.
  // Slight delay vs "when identity available": cover_plan lives in the same
  // setup_plan section this check gates, and dependants_only skips the call
  // (main-member ceiling is irrelevant). Dependant IDs use consumerCoverCheckById
  // on Add / validateMemberCover instead.
  const coverPlanForCoverCheck = String(formData?.['setup_plan.cover_plan'] ?? '');
  useEffect(() => {
    if (!isOnFormStep || !applicationId || pk !== 'funeral_cover_tcs') return;

    const fetchKey = `${applicationId}|${coverPlanForCoverCheck}`;
    if (consumerCoverFetchedRef.current === fetchKey) return;

    // No selection yet, or the main member isn't covered. Drop any result from a
    // previous selection so a stale allowance can't reach the quote payload or
    // the Family Supporter cap check. Also cleans up drafts saved as
    // dependants_only before this check was made conditional.
    if (!coverPlanForCoverCheck || coverPlanForCoverCheck === 'dependants_only') {
      consumerCoverFetchedRef.current = fetchKey;
      setConsumerCoverConstraints(null);
      setConsumerCoverCheckLoading(false);
      setConsumerCoverCheckError(null);
      if (coverPlanForCoverCheck === 'dependants_only' && onFieldChange) {
        // Only write when there's something to clear, so reopening an already
        // dependants_only draft doesn't mark the form dirty on every load.
        if (formData?.['setup_plan.allowed_cover_amount'] != null) {
          onFieldChange('setup_plan.allowed_cover_amount', null);
        }
        if (formData?.['setup_plan.self_cover_amount'] != null) {
          onFieldChange('setup_plan.self_cover_amount', null);
        }
      }
      return;
    }

    consumerCoverFetchedRef.current = fetchKey;

    let cancelled = false;
    setConsumerCoverCheckLoading(true);
    setConsumerCoverCheckError(null);

    FuneralApi.consumerCoverCheck(applicationId)
      .then(({ data }) => {
        if (cancelled) return;

        // Unlike a dependant, the main member's ID comes from a completed KYC
        // check, so Nedbank not recognising it is anomalous rather than routine.
        // Block and let the agent retry instead of guessing at an allowance.
        if (!data.checked) {
          consumerCoverFetchedRef.current = null; // allow retry
          setConsumerCoverCheckError(data.resultDescription || 'cover_check_failed');
          logger.warn('FUNERAL_API', 'No Nedbank cover record for main member', {
            resultCode: data.resultCode,
          });
          return;
        }

        setConsumerCoverConstraints({
          existingAmount: data.existingAmount,
          minAmount:      data.minAmount,
          maxAmount:      data.maxAmount,
          allowedAmount:  data.allowedAmount,
        });
        if (onFieldChange) {
          onFieldChange('setup_plan.allowed_cover_amount', data.allowedAmount);
        }
        logger.info('FUNERAL_API', 'ConsumerCoverCheck loaded', {
          existingAmount: data.existingAmount,
          allowedAmount:  data.allowedAmount,
        });
      })
      .catch((err: any) => {
        if (!cancelled) {
          consumerCoverFetchedRef.current = null; // allow retry
          const msg =
            err?.response?.data?.error ||
            err?.response?.data?.resultDescription ||
            err?.message ||
            'Cover limit check failed';
          setConsumerCoverCheckError(msg);
          logger.warn('FUNERAL_API', 'ConsumerCoverCheck failed', { error: msg });
        }
      })
      .finally(() => {
        if (!cancelled) setConsumerCoverCheckLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOnFormStep, applicationId, pk, coverPlanForCoverCheck]);

  // ── 3d. MaximumDependents + FamilyPackage CoverAmountRanges ──────────────
  // Timing (plan + misfiled answer under DependentList in FUNERAL_API_TIMING_ANSWERS §5):
  // fire once cover_plan / package_type is known so isMMCovered is correct.
  // API value replaces schema maxItems:29; on failure use Nedbank documented defaults.
  useEffect(() => {
    if (!isOnFormStep || !applicationId || !active) return;

    const coverPlan =
      formData?.['setup_plan.cover_plan'] || formData?.['package_selection.package_type'];
    if (!coverPlan) return;

    const mainCoverAmount = debouncedCoverAmount;
    const isMMCovered = coverPlan !== 'dependants_only';
    const fetchKey = `${pk}|${epcProductId}|${coverPlan}|${isMMCovered}|${mainCoverAmount}`;
    if (funeralMaxDepsFetchKeyRef.current === fetchKey) return;
    funeralMaxDepsFetchKeyRef.current = fetchKey;

    let cancelled = false;
    setFuneralMaxDependentsLoading(true);
    setFamilyPackageCoverRangeLoading(true);

    const maxDepsPromise = FuneralApi.maximumDependents(epcProductId, isMMCovered)
      .then(({ data }) => {
        if (cancelled) return;
        const raw = data?.maximumDependents ?? data?.data ?? null;
        const max = resolveFuneralMaxDependentsCap(raw, isMMCovered);
        setFuneralMaxDependents(max);
        logger.info('FUNERAL_API', 'MaximumDependents loaded', { max, fromApi: raw != null });
      })
      .catch(() => {
        if (cancelled) return;
        // Non-blocking: fall back so the dependants section does not hang on null.
        const max = resolveFuneralMaxDependentsCap(null, isMMCovered);
        setFuneralMaxDependents(max);
        logger.warn('FUNERAL_API', 'MaximumDependents failed — using Nedbank default', { max });
      })
      .finally(() => { if (!cancelled) setFuneralMaxDependentsLoading(false); });

    // Only fetch FamilyPackage cover range when main member is covered and amount is known
    const coverRangePromise = (isMMCovered && mainCoverAmount > 0)
      ? FuneralApi.coverAmountRanges(epcProductId, {
          CategoryType: ['FamilyPackage'],
          mainMemberCoverAmount: mainCoverAmount,
        }, applicationId ?? undefined)
          .then(({ data }) => {
            if (cancelled) return;
            const ranges: any[] = data?.coverAmountRanges ?? data?.data ?? [];
            const entry = ranges.find((r: any) =>
              String(r.dependentType ?? r.categoryType ?? '').toLowerCase() === 'familypackage'
            );
            if (entry) {
              setFamilyPackageCoverRange({
                min: Number(entry.minCoverAmount ?? entry.minimumCoverAmount ?? 1000),
                max: Number(entry.maxCoverAmount ?? entry.maximumCoverAmount ?? mainCoverAmount),
              });
              logger.info('FUNERAL_API', 'FamilyPackage cover range loaded', { entry });
            }
          })
          .catch(() => { /* non-blocking */ })
          .finally(() => { if (!cancelled) setFamilyPackageCoverRangeLoading(false); })
      : Promise.resolve().then(() => { if (!cancelled) setFamilyPackageCoverRangeLoading(false); });

    void maxDepsPromise;
    void coverRangePromise;

    return () => {
      cancelled = true;
    };
  }, [
    isOnFormStep,
    applicationId,
    active,
    pk,
    epcProductId,
    formData?.['setup_plan.cover_plan'],
    formData?.['package_selection.package_type'],
    debouncedCoverAmount,
  ]);

  // ── retryConsumerCoverCheck ──────────────────────────────────────────────
  const retryConsumerCoverCheck = useCallback(() => {
    consumerCoverFetchedRef.current = null;
    setConsumerCoverCheckError(null);
    setConsumerCoverConstraints(null);
  }, []);

  // ── Stale dependants cover detection (funeral_cover_tcs only) ───────────
  // Fires whenever the debounced cover amount changes or the dependants list
  // changes. If dependants exist and the current cover amount no longer matches
  // the amount at which they were last validated, raise the stale flag.
  useEffect(() => {
    if (!active || pk !== 'funeral_cover_tcs') return;
    const coverPlan = formData?.['setup_plan.cover_plan'] as string | undefined;
    if (coverPlan === 'dependants_only') return;

    const regularRows = sectionDataMap?.['dependants'] ?? sectionDataMap?.['children'] ?? [];
    const familyMembers = (sectionDataMap?.['family_packages'] ?? []).flatMap((p: any) => p?.members ?? []);
    const totalDeps = regularRows.length + familyMembers.length;

    if (totalDeps === 0) {
      setDependantsCoverStale(false);
      coverAmountSnapshotRef.current = null;
      return;
    }

    if (coverAmountSnapshotRef.current === null) return; // no validated snapshot yet

    setDependantsCoverStale(debouncedCoverAmount !== coverAmountSnapshotRef.current);
  }, [
    debouncedCoverAmount,
    sectionDataMap,
    active,
    pk,
    formData?.['setup_plan.cover_plan'],
  ]);

  // ── retryFixedSectionCheck ───────────────────────────────────────────────
  const retryFixedSectionCheck = useCallback(() => {
    fixedSectionCheckFetchedRef.current = null;
    setFixedSectionCheckError(null);
    setFixedSectionEligibility(null);
  }, []);

  // ── Stale quote detection (both funeral products) ────────────────────────
  // Fires when sectionDataMap changes. If a quote tracking_id already exists
  // and the current dependants fingerprint no longer matches the one stored at
  // quote time, raise the stale flag so the agent is blocked from submitting.
  // Missing fingerprint (quote generated before this feature was deployed) is
  // also treated as stale — the agent must regenerate the quote.
  useEffect(() => {
    if (!active || !isFuneralApiProduct(pk)) return;

    const trackingId = formData?.['review_quote.tracking_id'];
    if (!trackingId) {
      setDependantsQuoteStale(false);
      return;
    }

    const storedFp: string | undefined = formData?.['review_quote.dependants_fingerprint'];
    const currentFp = buildDependantsFingerprint(
      sectionDataMap?.['dependants'] ?? sectionDataMap?.['children'] ?? [],
      sectionDataMap?.['family_packages'] ?? [],
    );

    // No stored fingerprint (pre-deploy quote) → treat as stale
    setDependantsQuoteStale(!storedFp || storedFp !== currentFp);
  }, [
    sectionDataMap,
    active,
    pk,
    formData?.['review_quote.tracking_id'],
    formData?.['review_quote.dependants_fingerprint'],
  ]);

  // ── retryQuote ───────────────────────────────────────────────────────────
  const retryQuote = useCallback(() => {
    funeralQuoteFetchedRef.current = null;
    setFuneralQuoteError(null);
    setFuneralQuoteIsTimeout(false);
    setFuneralQuoteRetryCounter((c) => c + 1);
  }, []);

  // ── clearAndReturnToQuote ─────────────────────────────────────────────────
  // Called by the stale-quote banner's "Return to Review Quote" button.
  // 1. Clears stale quote + signature answers in the DB.
  // 2. Wipes the same keys from local formData so the form reflects the change.
  // 3. Navigates the agent back to the review_quote section.
  const clearAndReturnToQuote = useCallback(async () => {
    if (!applicationId) return;
    setClearAndReturnToQuoteLoading(true);
    try {
      await FuneralApi.clearQuoteForApplication(applicationId);

      const keysToWipe = [
        'review_quote.tracking_id',
        'review_quote.accept_tcs',
        'review_quote.total_premium',
        'review_quote.gross_premium',
        'review_quote.discount_amount',
        'review_quote.discount_percentage',
        'review_quote.admin_fee',
        'review_quote.dependants_fingerprint',
        'declaration.signature',
        'declaration.signature_date',
        'declaration.confirm',
        'consultant.signature',
        'consultant.signature_date',
      ];
      keysToWipe.forEach(k => onFieldChange?.(k, null));

      setDependantsQuoteStale(false);

      const reviewQuoteIdx = visibleSections.findIndex((s: any) => s.key === 'review_quote');
      if (reviewQuoteIdx !== -1) {
        navigateToSection?.(reviewQuoteIdx);
      }
    } catch (err) {
      logger.warn('[useFuneralApi]', 'Failed to clear stale quote — ' + (err as Error).message);
    } finally {
      setClearAndReturnToQuoteLoading(false);
    }
  }, [applicationId, visibleSections, onFieldChange, navigateToSection]);

  // ── trackFuneralConsent ──────────────────────────────────────────────────
  const trackFuneralConsent = useCallback(
    (idNumber: string) => {
      if (!active || !idNumber) return;
      FuneralApi.trackConsent(epcProductId, 'quote', {
        idNumber,
        consentGiven: true,
        consentDate: new Date().toISOString().split('T')[0],
      }).catch(() => { /* non-blocking */ });
    },
    [active, epcProductId]
  );

  // ── fetchDependantRelationTypes ──────────────────────────────────────────
  /**
   * Calls Nedbank DependentList for the given category + DOB + gender.
   * Returns the array of valid relationship types ({ code, description }), or null on failure.
   * Also caches maxCountsAllowed per category in funeralCategoryLimits state.
   * Prefetches CoverAmountRanges for the selected category (timing: dependant
   * section open + category selected; age from DOB). Authoritative re-check
   * still runs in validateDependantRow on Add.
   */
  const fetchDependantRelationTypes = useCallback(async ({
    category,
    dob,
    gender,
  }: {
    category: string;
    dob: string;
    gender: string;
  }): Promise<Array<{ code: string; description: string }> | { error: string } | null> => {
    if (!active) return null;

    const nedbankCategory = mapCategoryToNedbank(category);
    const rawAge = calculateAgeFromDob(dob);
    const genderCode = mapGenderToNedbankCode(gender);

    if (!nedbankCategory || rawAge == null || !genderCode) return null;

    // Nedbank rejects age=0; clamp infants to 1
    const age = Math.max(1, rawAge);

    const coverPlan =
      formData?.['setup_plan.cover_plan'] || formData?.['package_selection.package_type'];
    const isMMCovered = coverPlan ? coverPlan !== 'dependants_only' : true;
    const mmCoverAmount = Number(
      formData?.['setup_plan.self_cover_amount'] || formData?.['self_cover_amount'] || 0
    );
    const existingRows = sectionDataMap?.['dependants'] ?? sectionDataMap?.['children'] ?? [];
    const existingCount = existingRows.filter(
      (r) => String(mapCategoryToNedbank(r?.relationship_to_you ?? r?.category) ?? '').toLowerCase()
        === nedbankCategory.toLowerCase()
    ).length;

    // Prefetch cover ranges as soon as category (+ DOB for age) is selected.
    // Non-blocking — relation-type UX must not wait on ranges.
    void FuneralApi.coverAmountRanges(epcProductId, {
      CategoryType: [nedbankCategory],
      mainMemberCoverAmount: mmCoverAmount,
      dependentAge: age,
      dependentsCount: existingCount,
    }, applicationId ?? undefined)
      .then(({ data }) => {
        const ranges: any[] = data?.coverAmountRanges ?? data?.data ?? [];
        const entry = ranges.find(
          (r: any) =>
            String(r.dependentType ?? r.categoryType ?? '').toLowerCase() === nedbankCategory.toLowerCase()
        );
        if (entry) {
          logger.info('FUNERAL_API', 'CoverAmountRanges prefetched on category select', {
            category: nedbankCategory,
            min: entry.minCoverAmount ?? entry.minimumCoverAmount,
            max: entry.maxCoverAmount ?? entry.maximumCoverAmount,
          });
        }
      })
      .catch(() => { /* non-blocking prefetch */ });

    try {
      const { data } = await FuneralApi.dependentList({
        productId: epcProductId,
        age,
        gender: nedbankCategory === 'DomesticWorker' ? '0' : genderCode,
        category: nedbankCategory,
        isMainMemberCovered: isMMCovered,
      }, applicationId ?? undefined);

      if (data?.resultSet?.resultCode !== 'R00') {
        const msg = data?.resultSet?.resultDescription ?? 'No relationship types available.';
        logger.warn('FUNERAL_API', 'fetchDependantRelationTypes non-R00', { resultSet: data?.resultSet });
        return { error: msg };
      }

      const items: any[] = data?.data ?? [];

      if (items.length === 0) {
        const msg = data?.resultSet?.resultDescription ?? 'No dependents found for this combination.';
        return { error: msg };
      }

      // Cache maxCountsAllowed and ageRangeMin for every category Nedbank returned
      items.forEach((item: any) => {
        if (item.relationCategory) {
          if (item.maxCountsAllowed != null) {
            setFuneralCategoryLimits((prev) => ({
              ...prev,
              [item.relationCategory]: item.maxCountsAllowed,
            }));
          }
          if (item.ageRangeMin != null) {
            setFuneralCategoryAgeRangeMin((prev) => ({
              ...prev,
              [item.relationCategory]: item.ageRangeMin,
            }));
          }
        }
      });

      // Collect all relation types from the response — Nedbank already filtered by category
      const allRelationTypes = items.flatMap((item: any) => item.relationTypes ?? []);
      if (allRelationTypes.length === 0) {
        return { error: 'No relationship types available for this combination.' };
      }
      return allRelationTypes;
    } catch (err: any) {
      logger.warn('FUNERAL_API', 'fetchDependantRelationTypes failed', { error: err?.message });
      return null;
    }
  }, [active, epcProductId, formData, applicationId, sectionDataMap]);

  // ── fetchFamilyPackageRelationTypes ─────────────────────────────────────
  /**
   * Returns hardcoded relationship types for family package members (Spouse and Child only).
   * Gender-filtered — no Nedbank API call is made.
   */
  const FAMILY_PACKAGE_CATEGORY_LIMITS: Record<string, number> = {
    Spouse: 1,
    Child: 5,
  };

  const fetchFamilyPackageRelationTypes = useCallback(async ({
    category,
    gender,
  }: {
    category: string;
    dob: string;
    gender: string;
  }): Promise<Array<{ code: string; description: string }> | { error: string } | null> => {
    const categoryKey = (category ?? '').toLowerCase();
    const genderCode = mapGenderToNedbankCode(gender);
    if (!genderCode) return { error: 'Please select a gender first.' };
    const genderLabel = genderCode === '1' ? 'male' : 'female';
    const lookupCategory = `family_package_${categoryKey}_${genderLabel}`;
    try {
      const response = await LookupsApi.list(lookupCategory);
      const rows: any[] = response.data ?? [];
      if (!rows.length) return { error: 'No relationship types available for this combination.' };
      return rows.map((r) => ({ code: String(r.value), description: r.label }));
    } catch {
      return { error: 'Failed to load relationship types. Please try again.' };
    }
  }, []);

  // Shared dependant pool — family package members + regular dependants + main member (if covered)
  // all count against the same Nedbank maximum.
  const regularDependantsCount = (sectionDataMap?.['dependants'] ?? sectionDataMap?.['children'] ?? []).length;
  const totalFamilyPackageMembersCount = (sectionDataMap?.['family_packages'] ?? [])
    .flatMap((p: any) => p?.members ?? []).length;

  const familyPackageAvailableSlots =
    funeralMaxDependents != null
      ? Math.max(0, funeralMaxDependents - regularDependantsCount - totalFamilyPackageMembersCount)
      : null;

  const regularDependantsMaxItems =
    funeralMaxDependents != null
      ? Math.max(0, funeralMaxDependents - totalFamilyPackageMembersCount)
      : null;

  // ── fetchDependantCover ──────────────────────────────────────────────────
  /**
   * Looks up one insured life's remaining Nedbank funeral cover allowance.
   *
   * Distinguishes the two ways a lookup can come back without an allowance:
   * `no_record` means Nedbank answered but holds nothing for that identifier
   * (routine for passports and birth certificates, so callers allow it), while
   * `failed` means we never got an answer and callers must block rather than
   * assume the life is unencumbered.
   */
  const fetchDependantCover = useCallback(async (
    idNumber: string,
  ): Promise<
    | { status: 'ok'; constraints: ConsumerCoverConstraints }
    | { status: 'no_record' }
    | { status: 'failed'; message: string }
  > => {
    try {
      const { data } = await FuneralApi.consumerCoverCheckById(idNumber);
      if (!data.checked) {
        logger.info('FUNERAL_API', 'No Nedbank cover record for identifier — allowing', {
          resultCode: data.resultCode,
        });
        return { status: 'no_record' };
      }
      return { status: 'ok', constraints: data };
    } catch (err: any) {
      const message =
        err?.response?.data?.resultDescription ||
        err?.response?.data?.error ||
        err?.message ||
        'Cover limit check failed';
      logger.warn('FUNERAL_API', 'Dependant cover check failed', { error: message });
      return { status: 'failed', message };
    }
  }, []);

  // ── validateMemberCover ──────────────────────────────────────────────────
  /**
   * Checks one insured life's requested cover against their remaining Nedbank
   * allowance. Used by the family package editor, where every member is covered
   * for the package's shared cover amount rather than a per-member amount.
   * Returns a user-facing error string, or null to allow.
   */
  const validateMemberCover = useCallback(async (
    idNumber: string,
    coverAmount: number,
    label: string = 'This member',
  ): Promise<string | null> => {
    if (pk !== 'funeral_cover_tcs') return null;
    const trimmed = String(idNumber ?? '').trim();
    if (!trimmed) return null;

    const lookup = await fetchDependantCover(trimmed);
    if (lookup.status === 'no_record') return null;
    if (lookup.status === 'failed') {
      return `Unable to verify this member's existing Nedbank cover: ${lookup.message}. Please try again.`;
    }

    const cover = lookup.constraints;
    if (cover.allowedAmount <= 0) {
      return `${label} already has the maximum allowable Nedbank funeral cover of N$${cover.maxAmount.toLocaleString()}. No additional cover can be added.`;
    }
    if (coverAmount > 0 && coverAmount > cover.allowedAmount) {
      return `${label} already has N$${cover.existingAmount.toLocaleString()} of Nedbank funeral cover. Maximum additional cover allowed is N$${cover.allowedAmount.toLocaleString()}.`;
    }
    return null;
  }, [pk, fetchDependantCover]);

  // ── validateDependantRow ─────────────────────────────────────────────────
  /**
   * Called on "Add Dependant" press. Fetches Nedbank constraints for the
   * selected category and validates age range + max count before committing.
   * Returns a user-facing error string, or null if the row is valid.
   * Never throws — API failures are non-blocking (returns null).
   */
  const validateDependantRow = useCallback(async (
    row: Record<string, any>,
    existingRows: Record<string, any>[],
    editIndex: number | null = null,
    skipSnapshot: boolean = false,
  ): Promise<string | null> => {
    if (!active) return null;

    // Duplicate ID number check — runs before any API calls
    const enteredId = String(row?.id_number ?? '').trim();
    if (enteredId) {
      const isDuplicate = existingRows.some((r, idx) => {
        if (editIndex !== null && idx === editIndex) return false;
        return String(r?.id_number ?? '').trim() === enteredId;
      });
      if (isDuplicate) {
        return 'This ID number is already added as a dependant';
      }
    }

    const category = mapRowCategoryToNedbank(row);
    const rawAge = ageFromDob(row?.date_of_birth);
    const gender = mapGenderFieldToNedbankCode(row?.gender);
    if (!category || rawAge == null || !gender) return null;

    // Nedbank rejects age=0; clamp infants to 1
    const age = Math.max(1, rawAge);

    const coverPlan =
      formData?.['setup_plan.cover_plan'] || formData?.['package_selection.package_type'];
    const isMMCovered = coverPlan ? coverPlan !== 'dependants_only' : true;
    const mmCoverAmount = Number(
      formData?.['setup_plan.self_cover_amount'] || formData?.['self_cover_amount'] || 0
    );
    const enteredCoverAmount = Number(row?.cover_amount ?? 0);

    // ── Consumer cover check — BYO only ─────────────────────────────────────
    // Runs before the other Nedbank calls so cover-limit errors take priority.
    // The dependant identifier field accepts passports and birth certificate
    // numbers, which Nedbank can't match to an existing policy — those come back
    // as no_record and must not block the add. A failed lookup still blocks:
    // not knowing the allowance is not the same as there being none.
    let consumerCoverData: ConsumerCoverConstraints | null = null;
    if (pk === 'funeral_cover_tcs') {
      const dependantIdNumber = String(row?.id_number ?? '').trim();
      if (dependantIdNumber) {
        const lookup = await fetchDependantCover(dependantIdNumber);
        if (lookup.status === 'failed') {
          return `Unable to verify this dependant's existing cover: ${lookup.message}. Please try again.`;
        }
        if (lookup.status === 'ok') {
          consumerCoverData = lookup.constraints;
          if (consumerCoverData.allowedAmount <= 0) {
            return `This dependant already has the maximum allowable Nedbank funeral cover of N$${consumerCoverData.maxAmount.toLocaleString()}. No additional cover can be added.`;
          }
          if (enteredCoverAmount > 0 && enteredCoverAmount > consumerCoverData.allowedAmount) {
            return `This dependant already has N$${consumerCoverData.existingAmount.toLocaleString()} cover. Maximum additional cover allowed is N$${consumerCoverData.allowedAmount.toLocaleString()}.`;
          }
        }
      }
    }

    // Count existing dependants of the same category (excluding the row being edited).
    // Used both for dependentsCount in the coverAmountRanges call and for max count validation.
    const existingCount = existingRows.filter((r, idx) => {
      if (editIndex !== null && idx === editIndex) return false;
      return String(mapRowCategoryToNedbank(r) ?? '').toLowerCase() === category.toLowerCase();
    }).length;

    try {
      type RangesResponse = { data?: { resultSet?: { resultCode?: string; resultDescription?: string }; coverAmountRanges?: unknown[]; data?: unknown[] } };
      let rangesResp: RangesResponse;

      const [depListResp, rangesRespParallel] = await Promise.all([
        FuneralApi.dependentList({
          productId: epcProductId,
          age,
          gender: category === 'DomesticWorker' ? '0' : mapGenderToNedbankCode(row?.gender) ?? '3',
          category,
          isMainMemberCovered: isMMCovered,
        }, applicationId ?? undefined),
        FuneralApi.coverAmountRanges(epcProductId, {
          CategoryType: [category],
          mainMemberCoverAmount: mmCoverAmount,
          dependentAge: age,
          dependentsCount: existingCount,
        }, applicationId ?? undefined),
      ]);
      rangesResp = rangesRespParallel as RangesResponse;

      // ── dependentList: age range + max count ───────────────────────────
      const depListData = (depListResp as { data?: { resultSet?: { resultCode?: string; resultDescription?: string }; data?: unknown[] } }).data;
      const depResultCode = depListData?.resultSet?.resultCode ?? 'R00';
      const depResultDesc = depListData?.resultSet?.resultDescription ?? '';
      if (depResultCode !== 'R00') {
        // Nedbank explicitly rejected this combination — surface the message
        return depResultDesc || `${category} dependant is not valid for the entered age (${age})`;
      }

      // Nedbank already filtered by category — use the first returned entry
      const depItems: Record<string, unknown>[] = (depListData?.data ?? []) as Record<string, unknown>[];
      const depEntry = depItems[0];

      if (depEntry) {
        const ageRangeMin = Number(depEntry.ageRangeMin ?? 0);
        const ageRangeMax = Number(depEntry.ageRangeMax ?? 999);
        const maxCountsAllowed = Number(depEntry.maxCountsAllowed ?? 999);
        const relationCategory = String(depEntry.relationCategory ?? category);
        if (age < ageRangeMin || age > ageRangeMax) {
          return `${relationCategory} dependant age must be between ${ageRangeMin} and ${ageRangeMax} years (calculated age: ${age})`;
        }
        if (existingCount >= maxCountsAllowed) {
          return `You can only add ${maxCountsAllowed} ${relationCategory} dependant(s)`;
        }
      }

      // ── coverAmountRanges: min/max cover amount ───────────────────────────
      const rangesResultCode = rangesResp.data?.resultSet?.resultCode ?? 'R00';
      const rangesResultDesc = rangesResp.data?.resultSet?.resultDescription ?? '';
      if (rangesResultCode !== 'R00') {
        return rangesResultDesc || `Cover amount is not valid for a ${category} dependant`;
      }

      const ranges: any[] = rangesResp.data?.coverAmountRanges ?? rangesResp.data?.data ?? [];
      const rangeEntry = ranges.find(
        (r: any) =>
          String(r.dependentType ?? r.categoryType ?? '').toLowerCase() === category.toLowerCase()
      );
      if (rangeEntry && enteredCoverAmount > 0) {
        const minCover = Number(rangeEntry.minCoverAmount ?? rangeEntry.minimumCoverAmount ?? 0);
        const maxCover = Number(rangeEntry.maxCoverAmount ?? rangeEntry.maximumCoverAmount ?? Infinity);
        if (enteredCoverAmount < minCover) {
          return `Minimum cover amount for a ${category} dependant is N$${minCover.toLocaleString()}`;
        }
        if (enteredCoverAmount > maxCover) {
          return `Maximum cover amount for a ${category} dependant is N$${maxCover.toLocaleString()}`;
        }
        if (enteredCoverAmount % 1000 !== 0) {
          return `Cover amount for ${category} must be in multiples of N$1,000 (e.g. N$${(Math.round(enteredCoverAmount / 1000) * 1000).toLocaleString()})`;
        }
      }

      // ── Cross-check: consumer cover allowedAmount vs range ───────────────
      // If a consumer cover check was done, ensure cover amount doesn't exceed
      // the remaining allowance even if it's within the product range.
      if (consumerCoverData && enteredCoverAmount > 0 && enteredCoverAmount > consumerCoverData.allowedAmount) {
        return `This dependant already has N$${consumerCoverData.existingAmount.toLocaleString()} cover. Maximum additional cover allowed is N$${consumerCoverData.allowedAmount.toLocaleString()}.`;
      }

      // Snapshot the current main cover amount so the stale-detection effect
      // knows the cover amount at which this row was last validated.
      // Skipped when called in batch from revalidateDependants (caller updates snapshot after all pass).
      if (!skipSnapshot) {
        coverAmountSnapshotRef.current = mmCoverAmount;
      }

      return null;
    } catch (err: any) {
      // Surface Nedbank upstream errors so the add is blocked with a meaningful message
      const upstreamDesc =
        err?.response?.data?.upstream?.resultSet?.resultDescription ||
        err?.response?.data?.upstream?.metadata?.result?.[0]?.description ||
        err?.response?.data?.resultDescription;
      if (upstreamDesc) return String(upstreamDesc);
      // Network/auth errors remain non-blocking — don't prevent the add for connectivity issues
      logger.warn('FUNERAL_API', 'validateDependantRow failed (non-blocking)', { error: err?.message });
      return null;
    }
  }, [active, pk, epcProductId, formData, fetchDependantCover, mapRowCategoryToNedbank, ageFromDob, mapGenderFieldToNedbankCode]);

  // ── revalidateDependants ─────────────────────────────────────────────────
  // Called by the "Re-validate Dependants" button in the stale-cover banner.
  // Re-runs validateDependantRow for every existing regular dependant and family
  // package member against the current main cover amount. If all pass, the
  // snapshot is updated and the stale flag is cleared. If any fail, per-row
  // errors are written to funeralDependentErrors for display.
  const revalidateDependants = useCallback(async (): Promise<void> => {
    setRevalidateDependantsLoading(true);
    setRevalidationErrors([]);

    const regularRows: Record<string, any>[] =
      sectionDataMap?.['dependants'] ?? sectionDataMap?.['children'] ?? [];
    const familyRows: Record<string, any>[] =
      (sectionDataMap?.['family_packages'] ?? []).flatMap((p: any) => p?.members ?? []);
    const allRows = [...regularRows, ...familyRows];

    const buildErrorEntry = (row: Record<string, any>, err: string): string => {
      const name = [row?.first_name, row?.last_name].filter(Boolean).join(' ') || 'Dependant';
      const currentCover = Number(row?.cover_amount ?? 0);
      const coverNote = currentCover > 0
        ? ` (current cover: N$${currentCover.toLocaleString()})`
        : '';
      return `${name}${coverNote} — ${err}`;
    };

    const errors: string[] = [];
    // Regular rows: pass editIndex=i so the duplicate-ID check skips the row itself
    for (let i = 0; i < regularRows.length; i++) {
      const row = regularRows[i];
      const err = await validateDependantRow(row, regularRows, i, true);
      if (err) errors.push(buildErrorEntry(row, err));
    }
    // Family package members: not part of the regular duplicate pool, editIndex=null is fine
    for (const row of familyRows) {
      const err = await validateDependantRow(row, regularRows, null, true);
      if (err) errors.push(buildErrorEntry(row, err));
    }

    if (errors.length === 0) {
      // All rows valid — update snapshot to current cover and clear stale flag
      coverAmountSnapshotRef.current = debouncedCoverAmount;
      setDependantsCoverStale(false);
      setRevalidationErrors([]);
    } else {
      setRevalidationErrors(errors);
    }

    setRevalidateDependantsLoading(false);
  }, [sectionDataMap, validateDependantRow, debouncedCoverAmount]);

  // ── issueFuneralPolicy ───────────────────────────────────────────────────
  const issueFuneralPolicy = useCallback(async (): Promise<boolean> => {
    if (!active || !applicationId) return true; // not a funeral product — pass through

    setIsPolicyIssuing(true);
    try {
      const { data: policyData } = await FuneralApi.issuePolicyForApplication(
        applicationId,
        epcProductId
      );

      if (policyData?.policyNumber) {
        logger.info('FUNERAL_API', 'Policy issued', {
          policyNumber: policyData.policyNumber,
          status: policyData.status,
        });
      }

      if (policyData?.status === 'REJECTED') {
        const reasonText =
          policyData.rejectionReasonDescription ||
          'The policy could not be issued. Please review the application details.';
        showError('Policy Rejected', reasonText);
        return false;
      }
    } catch (err: any) {
      if (isTimeoutError(err)) {
        logger.warn('FUNERAL_API', 'IssuePolicy timed out', { error: err?.message });
        showError(
          'Connection timed out',
          'The Nedbank server took too long to respond. Please use the Submit button to try again.'
        );
        return false;
      }
      const apiData = err?.response?.data;
      const resultDesc: string =
        apiData?.resultDescription ||
        apiData?.upstream?.resultSet?.resultDescription ||
        err?.message ||
        'The policy could not be issued. Please try again.';
      const ibrvalDetails: string[] = (apiData?.details ?? [])
        .map((d: any) => [d.field, d.message].filter(Boolean).join(': '))
        .filter(Boolean);
      const fullMessage = ibrvalDetails.length
        ? `${resultDesc}\n\n${ibrvalDetails.join('\n')}`
        : resultDesc;
      logger.warn('FUNERAL_API', 'IssuePolicy failed — blocking submission', {
        error: err?.message,
        resultCode: apiData?.resultCode,
      });
      showError('Policy Issue Failed', fullMessage);
      return false;
    } finally {
      setIsPolicyIssuing(false);
    }
    return true;
  }, [active, applicationId, epcProductId, showError]);

  // ── Reset quote state when leaving review_quote ──
  // Ensures every re-entry triggers a fresh API call and clears any prior error.
  useEffect(() => {
    const isOnReviewQuote = visibleSections[currentSectionIndex]?.key === 'review_quote';
    if (!isOnReviewQuote) {
      if (funeralQuoteFetchedRef.current !== null) funeralQuoteFetchedRef.current = null;
      if (funeralQuoteError) setFuneralQuoteError(null);
      if (funeralQuoteIsTimeout) setFuneralQuoteIsTimeout(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSectionIndex, visibleSections]);

  // ── Quote generation — fires once when review_quote section becomes active ──
  // Saves the current draft to DB first so the backend's dependants fingerprint is
  // always computed from current data (fixes the case where the user navigated to
  // review_quote via the tab bar, bypassing the handleSectionForward draft save).
  // After saving, calls the backend to get Nedbank premiums and writes the parsed
  // values back into the form via onFieldChange so the fields pre-fill automatically.
  useEffect(() => {
    if (!active || !applicationId || !isOnFormStep) return;
    if (visibleSections[currentSectionIndex]?.key !== 'review_quote') return;
    if (funeralQuoteFetchedRef.current === applicationId) return;

    funeralQuoteFetchedRef.current = applicationId;

    // Immediately write fields derivable from existing formData — no API wait needed
    if (onFieldChange) {
      onFieldChange('review_quote.plan_label',            formData?.['setup_plan.cover_plan'] ?? '');
      onFieldChange('review_quote.self_cover_amount_view', Number(formData?.['setup_plan.self_cover_amount'] ?? 0));
      const depCount = sectionDataMap?.['dependants']?.length ?? 0;
      const pkgMemberCount = (sectionDataMap?.['family_packages'] ?? [])
        .flatMap((p: any) => p?.members ?? []).length;
      onFieldChange('review_quote.dependants_count_view', String(depCount + pkgMemberCount));
    }

    // `stale` is set by the effect cleanup when deps change due to a re-render
    // (e.g. onFieldChange above updating formData → visibleSections gets a new ref).
    // We still want to reset loading when the API resolves — only skip stale
    // *data writes* to avoid overwriting newer state.
    let stale = false;

    // Start loading immediately — it covers both the silent pre-save and the API
    // call that follows, so there is no unresponsive gap visible to the user.
    setFuneralQuoteLoading(true);
    setFuneralQuoteIsTimeout(false);

    // Persist current sectionDataMap to DB before generating the quote.
    // The backend builds the dependants fingerprint from DB rows, so without this
    // save the fingerprint will be computed from stale data when the user navigated
    // here via the tab bar (which does not call handleSectionForward / saveDraft).
    // On failure we surface an error and abort — do not attempt to quote with
    // mismatched data. The existing "Try again" / retryQuote path handles retry.
    (saveDraft ? saveDraft() : Promise.resolve())
      .then(() => FuneralApi.generateQuoteForApplication(applicationId, epcProductId))
      .then(({ data }) => {
        setFuneralQuoteError(null);
        setFuneralQuoteIsTimeout(false);
        if (onFieldChange) {
          onFieldChange('review_quote.total_premium',              data.netPremium);
          onFieldChange('review_quote.gross_premium',             data.grossPremium);
          onFieldChange('review_quote.discount_amount',           data.discountAmount);
          onFieldChange('review_quote.discount_percentage',       String(data.discountPercentage));
          onFieldChange('review_quote.admin_fee',                 data.adminFee);
          onFieldChange('review_quote.tracking_id',               data.trackingId ?? '');
          onFieldChange('review_quote.coverages',                 data.coverages ?? []);
          // Sync the freshly-computed fingerprint into local formData so the
          // staleness-detection effect immediately clears dependantsQuoteStale.
          onFieldChange('review_quote.dependants_fingerprint',    data.dependantsFingerprint ?? '');
        }
        logger.info('FUNERAL_API', 'Quote prefilled', {
          trackingId: data.trackingId,
          netPremium: data.netPremium,
        });
      })
      .catch((err: any) => {
        // Do NOT check stale here — errors must always be handled regardless of
        // re-renders caused by the pre-fill onFieldChange calls above.
        const isSaveError = err?.message === 'No application ID' || err?._isSaveDraftError;
        const timeout = !isSaveError && isTimeoutError(err);
        const code = err?.response?.data?.resultCode ?? '';
        const desc = err?.response?.data?.resultDescription ?? err?.message ?? 'Unknown error';
        const msg = isSaveError
          ? 'We couldn\'t save your changes before generating the quote. Please try again.'
          : timeout
            ? 'The Nedbank server took too long to respond. Please try again.'
            : code ? `${code}: ${desc}` : desc;
        logger.warn('FUNERAL_API', isSaveError ? 'preSave failed before generateQuote' : 'generateQuote failed', { error: msg, timeout });

        setFuneralQuoteIsTimeout(timeout);
        setFuneralQuoteError(msg);

        if (timeout) {
          showToastError(
            'Connection timed out',
            'The Nedbank server took too long to respond. Please use the "Try again" button to retry the quote.'
          );
        }

        // Clear stale premium values so old data is not displayed or submitted
        if (onFieldChange) {
          const premiumFields = [
            'review_quote.total_premium',
            'review_quote.gross_premium',
            'review_quote.discount_amount',
            'review_quote.discount_percentage',
            'review_quote.admin_fee',
            'review_quote.tracking_id',
            'review_quote.accept_tcs',
            'review_quote.coverages',
            'review_quote.dependants_fingerprint',
          ];
          premiumFields.forEach((key) => onFieldChange(key, null));
        }

        // Do NOT reset funeralQuoteFetchedRef here — the onFieldChange calls above
        // change formData which re-triggers this effect; resetting the ref would
        // cause an infinite retry loop. The leave-section effect resets the ref
        // when the user navigates away, which is the correct retry trigger.
      })
      .finally(() => {
        // Always reset loading — the component is still mounted even when deps
        // cause cleanup to run.  Skipping this would leave the spinner forever.
        setFuneralQuoteLoading(false);
      });

    return () => {
      stale = true;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, applicationId, isOnFormStep, currentSectionIndex, visibleSections, funeralQuoteRetryCounter]);

  return {
    funeralEducation,
    funeralEducationLoading,
    funeralConsentGateActive,
    consentGateSectionIndex,
    epcProductId,
    funeralQuoteGateActive,
    funeralMaxDependents,
    funeralMaxDependentsLoading,
    funeralPolicySections,
    funeralDependentErrors,
    funeralQuoteLoading,
    funeralQuoteError,
    funeralQuoteIsTimeout,
    retryQuote,
    cisCheckLoading,
    cisCheckPassed,
    cisCheckError,
    fixedSectionCheckLoading,
    fixedSectionCheckError,
    fixedSectionEligibility,
    retryFixedSectionCheck,
    consumerCoverCheckLoading,
    consumerCoverCheckError,
    consumerCoverConstraints,
    retryConsumerCoverCheck,
    funeralCategoryLimits,
    funeralCategoryAgeRangeMin,
    FUNERAL_EDUCATION_CONSENT_KEY,
    FUNERAL_EDUCATION_CONSENT_AT_KEY,
    validateDependantRow,
    validateMemberCover,
    fetchDependantRelationTypes,
    fetchFamilyPackageRelationTypes,
    regularDependantsMaxItems,
    familyPackageCoverRange,
    familyPackageCoverRangeLoading,
    familyPackageAvailableSlots,
    trackFuneralConsent,
    issueFuneralPolicy,
    isPolicyIssuing,
    dependantsCoverStale,
    revalidateDependants,
    revalidateDependantsLoading,
    dependantsCoverSnapshot: coverAmountSnapshotRef.current,
    revalidationErrors,
    dependantsQuoteStale,
    clearAndReturnToQuote,
    clearAndReturnToQuoteLoading,
  };
}
