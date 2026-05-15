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
import { FuneralApi } from '../lib/api';
import logger from '../lib/logger';

/** Returns true only for the two Nedbank MyCover funeral products. */
function isFuneralApiProduct(pk?: string): boolean {
  return pk === 'funeral_cover_tcs' || pk === 'funeral_fixed';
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
  showError: (title: string, message: string) => void;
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

  // Consent field keys used in JSX onClick
  FUNERAL_EDUCATION_CONSENT_KEY: string;
  FUNERAL_EDUCATION_CONSENT_AT_KEY: string;

  // Async validation called on "Add Dependant" press before committing the row
  validateDependantRow: (
    row: Record<string, any>,
    existingRows: Record<string, any>[],
    editIndex?: number | null,
  ) => Promise<string | null>;

  // Called in handleFieldChange when a signature field is completed
  trackFuneralConsent: (idNumber: string) => void;

  // Called in confirmSubmit; returns true = proceed, false = block (rejected policy)
  issueFuneralPolicy: () => Promise<boolean>;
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
  showError,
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
      if (packageType === 'individual_10k') return productConfig?.epcProductIdFixed10k ?? '4232';
      // individual_30k is the default/first option in the package dropdown
      return productConfig?.epcProductIdFixed30k ?? '4229';
    }
    return productConfig?.epcProductIdTcs ?? '1390'; // funeral_cover_tcs
  })();
  const productCategoryId = productConfig?.productCategoryId ?? 'FUN';

  // ── State ────────────────────────────────────────────────────────────────
  const [funeralPolicySections, setFuneralPolicySections] = useState<any[] | null>(null);
  const [funeralMaxDependents, setFuneralMaxDependents] = useState<number | null>(null);
  const [funeralMaxDependentsLoading, setFuneralMaxDependentsLoading] = useState<boolean>(false);
  const [funeralRejectionReasons, setFuneralRejectionReasons] = useState<
    Array<{ code: string; description: string }> | null
  >(null);
  const [funeralEducation, setFuneralEducation] = useState<any | null>(null);
  const [funeralEducationLoading, setFuneralEducationLoading] = useState<boolean>(false);
  const [funeralDependentErrors, setFuneralDependentErrors] = useState<string[]>([]);
  // ── Refs (prevent duplicate fetches) ────────────────────────────────────
  const funeralEducationFetchedRef = useRef<boolean>(false);
  const funeralPolicySectionFetchedRef = useRef<string | null>(null);
  const funeralMaxDepsFetchKeyRef = useRef<string | null>(null);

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

  // ── funeralConsentGateActive ─────────────────────────────────────────────
  const funeralConsentGateActive = useMemo(
    () => active && currentSectionIndex === 0 && !funeralEducationConsentGiven,
    [active, currentSectionIndex, funeralEducationConsentGiven]
  );

  // ── funeralQuoteGateActive ────────────────────────────────────────────────
  // Blocks navigation away from review_quote when the agent has not confirmed
  // that the client can afford the premiums (accept_tcs !== true).
  const funeralQuoteGateActive = useMemo(() => {
    if (!active) return false;
    const onReviewQuote = visibleSections[currentSectionIndex]?.key === 'review_quote';
    if (!onReviewQuote) return false;
    return formData?.['review_quote.accept_tcs'] !== true;
  }, [active, currentSectionIndex, visibleSections, formData]);

  // ── Utility callbacks ────────────────────────────────────────────────────

  const mapGenderFieldToNedbankCode = useCallback((g: any): 'M' | 'F' | null => {
    if (!g) return null;
    const s = String(g).trim().toUpperCase();
    if (s === 'M' || s === 'MALE') return 'M';
    if (s === 'F' || s === 'FEMALE') return 'F';
    return null;
  }, []);

  const ageFromDob = useCallback((dob: string | undefined): number | null => {
    if (!dob) return null;
    const d = new Date(dob);
    if (Number.isNaN(d.getTime())) return null;
    return Math.floor((Date.now() - d.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
  }, []);

  const mapRowCategoryToNedbank = useCallback((row: any): string | null => {
    const raw =
      row?.category_all ||
      row?.category_restricted ||
      row?.category ||
      row?.relationship_to_you;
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
  }, []);

  // ── 3a. EducationContent — once when form step opens ────────────────────
  // NOTE: Nedbank type 'quote' = educational content shown during the quoting flow
  // (not a price quote). Other types are 'claim' and 'admin'.
  useEffect(() => {
    if (!isOnFormStep || !applicationId || !active) return;
    if (funeralEducationFetchedRef.current) return;
    funeralEducationFetchedRef.current = true;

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
  }, [isOnFormStep, applicationId, active]);

  // ── 3b. PolicySectionCount — once when client ID number is available ────
  useEffect(() => {
    if (!isOnFormStep || !applicationId || !active) return;

    const idNumber = formData?.['personal_details.id_number'] || formData?.['id_number'];
    if (!idNumber) return;
    if (funeralPolicySectionFetchedRef.current === idNumber) return;
    funeralPolicySectionFetchedRef.current = idNumber;

    let cancelled = false;
    FuneralApi.policySectionCount(productCategoryId, idNumber)
      .then(({ data }) => {
        if (!cancelled && data?.policySectionCounts) {
          setFuneralPolicySections(data.policySectionCounts);
          logger.info('FUNERAL_API', 'PolicySectionCount loaded', {
            counts: data.policySectionCounts.length,
          });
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
    formData?.['personal_details.id_number'],
    formData?.['id_number'],
  ]);

  // ── 3d. MaximumDependents — when navigating to dependants/children section ──
  useEffect(() => {
    if (!isOnFormStep || !applicationId || !active) return;

    const currentSection = visibleSections?.[currentSectionIndex];
    const sectionKey = currentSection?.key;
    if (sectionKey !== 'dependants' && sectionKey !== 'children') return;

    const coverPlan =
      formData?.['setup_plan.cover_plan'] || formData?.['package_selection.package_type'];
    if (!coverPlan) return;

    const isMMCovered = coverPlan !== 'dependants_only';
    const fetchKey = `${pk}|${epcProductId}|${coverPlan}|${isMMCovered}`;
    if (funeralMaxDepsFetchKeyRef.current === fetchKey) return;
    funeralMaxDepsFetchKeyRef.current = fetchKey;

    let cancelled = false;
    setFuneralMaxDependentsLoading(true);
    FuneralApi.maximumDependents(epcProductId, isMMCovered)
      .then(({ data }) => {
        if (cancelled) return;
        const max = data?.maximumDependents ?? data?.data ?? null;
        if (max != null) {
          setFuneralMaxDependents(max);
          logger.info('FUNERAL_API', 'MaximumDependents loaded', { max });
        }
      })
      .catch(() => { /* non-blocking */ })
      .finally(() => {
        setFuneralMaxDependentsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOnFormStep,
    applicationId,
    active,
    pk,
    epcProductId,
    currentSectionIndex,
    visibleSections,
    formData?.['setup_plan.cover_plan'],
    formData?.['package_selection.package_type'],
  ]);

  // ── 3c. RejectionReasons — lazy, on demand ───────────────────────────────
  const fetchRejectionReasonsIfNeeded = useCallback(async () => {
    if (funeralRejectionReasons) return funeralRejectionReasons;
    try {
      const { data } = await FuneralApi.rejectionReasons('1');
      if (data?.rejectionReasons) {
        setFuneralRejectionReasons(data.rejectionReasons);
        return data.rejectionReasons as Array<{ code: string; description: string }>;
      }
    } catch { /* non-blocking */ }
    return null;
  }, [funeralRejectionReasons]);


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
  ): Promise<string | null> => {
    if (!active) return null;

    const category = mapRowCategoryToNedbank(row);
    const age = ageFromDob(row?.date_of_birth);
    const gender = mapGenderFieldToNedbankCode(row?.gender);
    if (!category || age == null || !gender) return null;

    const coverPlan =
      formData?.['setup_plan.cover_plan'] || formData?.['package_selection.package_type'];
    const isMMCovered = coverPlan ? coverPlan !== 'dependants_only' : true;
    const mmCoverAmount = Number(
      formData?.['setup_plan.self_cover_amount'] || formData?.['self_cover_amount'] || 0
    );
    const enteredCoverAmount = Number(row?.cover_amount ?? 0);

    try {
      const [depListResp, rangesResp] = await Promise.all([
        FuneralApi.dependentList({
          productId: epcProductId,
          categoryType: category,
          age,
          gender,
          isMMCovered,
        }),
        FuneralApi.coverAmountRanges(epcProductId, {
          categoryType: [category],
          mainMemberCoverAmount: mmCoverAmount,
          dependentAge: age,
          dependentsCount: 1,
        }),
      ]);

      // ── dependentList: age range + max count ─────────────────────────────
      const depResultCode = depListResp.data?.resultSet?.resultCode ?? 'R00';
      const depResultDesc = depListResp.data?.resultSet?.resultDescription ?? '';
      if (depResultCode !== 'R00') {
        // Nedbank explicitly rejected this combination — surface the message
        return depResultDesc || `${category} dependant is not valid for the entered age (${age})`;
      }

      const depItems: any[] = depListResp.data?.data ?? [];
      const depEntry = depItems.find(
        (e: any) => String(e.relationCategory ?? '').toLowerCase() === category.toLowerCase()
      );

      if (depEntry) {
        if (age < depEntry.ageRangeMin || age > depEntry.ageRangeMax) {
          return `${depEntry.relationCategory} dependant age must be between ${depEntry.ageRangeMin} and ${depEntry.ageRangeMax} years (calculated age: ${age})`;
        }
        const existingCount = existingRows.filter((r, idx) => {
          if (editIndex !== null && idx === editIndex) return false;
          return String(mapRowCategoryToNedbank(r) ?? '').toLowerCase() === category.toLowerCase();
        }).length;
        if (existingCount >= depEntry.maxCountsAllowed) {
          return `You can only add ${depEntry.maxCountsAllowed} ${depEntry.relationCategory} dependant(s)`;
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
          return `Minimum cover amount for ${category} is N$${minCover.toLocaleString()}`;
        }
        if (enteredCoverAmount > maxCover) {
          return `Maximum cover amount for ${category} is N$${maxCover.toLocaleString()}`;
        }
        if (enteredCoverAmount % 1000 !== 0) {
          return `Cover amount for ${category} must be in multiples of N$1,000 (e.g. N$${(Math.round(enteredCoverAmount / 1000) * 1000).toLocaleString()})`;
        }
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
  }, [active, epcProductId, formData, mapRowCategoryToNedbank, ageFromDob, mapGenderFieldToNedbankCode]);

  // ── issueFuneralPolicy ───────────────────────────────────────────────────
  const issueFuneralPolicy = useCallback(async (): Promise<boolean> => {
    if (!active || !applicationId) return true; // not a funeral product — pass through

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
        const reasonCode = policyData.rejectionReasonCode;
        const reasons = await fetchRejectionReasonsIfNeeded();
        const matchedReason = reasons?.find((r: any) => r.code === reasonCode);
        const reasonText =
          matchedReason?.description ||
          policyData.rejectionReasonDescription ||
          'The policy could not be issued. Please review the application details.';
        showError('Policy Rejected', reasonText);
        return false;
      }
    } catch (err: any) {
      // Non-blocking — log and allow internal submission to proceed
      logger.warn('FUNERAL_API', 'IssuePolicy failed — proceeding with internal submission', {
        error: err?.message,
      });
    }
    return true;
  }, [active, applicationId, epcProductId, fetchRejectionReasonsIfNeeded, showError]);

  return {
    funeralEducation,
    funeralEducationLoading,
    funeralConsentGateActive,
    funeralQuoteGateActive,
    funeralMaxDependents,
    funeralMaxDependentsLoading,
    funeralPolicySections,
    funeralDependentErrors,
    FUNERAL_EDUCATION_CONSENT_KEY,
    FUNERAL_EDUCATION_CONSENT_AT_KEY,
    validateDependantRow,
    trackFuneralConsent,
    issueFuneralPolicy,
  };
}
