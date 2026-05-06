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
  funeralMaxDependents: number | null;
  funeralMaxDependentsLoading: boolean;
  funeralPolicySections: any[] | null;
  funeralDepRelationshipOptionsByRow: Record<number, Array<{ value: string; label: string }>>;
  funeralDependentErrors: string[];

  // Consent field keys used in JSX onClick
  FUNERAL_EDUCATION_CONSENT_KEY: string;
  FUNERAL_EDUCATION_CONSENT_AT_KEY: string;

  // Callbacks passed to child components
  handleDependantCellSaved: (params: {
    rowIndex: number;
    fieldKey: string;
    row: Record<string, any>;
  }) => void;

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
  const [funeralDepRelationshipOptionsByRow, setFuneralDepRelationshipOptionsByRow] = useState<
    Record<number, Array<{ value: string; label: string }>>
  >({});

  // ── Refs (prevent duplicate fetches) ────────────────────────────────────
  const funeralEducationFetchedRef = useRef<boolean>(false);
  const funeralPolicySectionFetchedRef = useRef<string | null>(null);
  const funeralMaxDepsFetchKeyRef = useRef<string | null>(null);
  const funeralDependentListDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const funeralCoverRangesDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
    const raw = row?.category_all || row?.category_restricted || row?.category;
    if (!raw) return null;
    return String(raw);
  }, []);

  // ── 3a. EducationContent — once when form step opens ────────────────────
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

  // ── handleDependantCellSaved ─────────────────────────────────────────────
  const handleDependantCellSaved = useCallback(
    (params: { rowIndex: number; fieldKey: string; row: Record<string, any> }) => {
      if (!active) return;

      const { rowIndex, fieldKey, row } = params;
      const triggers = ['category_all', 'category_restricted', 'category', 'date_of_birth', 'gender'];
      if (!triggers.includes(fieldKey)) return;

      const category = mapRowCategoryToNedbank(row);
      const age = ageFromDob(row?.date_of_birth);
      const gender = mapGenderFieldToNedbankCode(row?.gender);

      const coverPlan =
        formData?.['setup_plan.cover_plan'] || formData?.['package_selection.package_type'];
      const isMMCovered = coverPlan ? coverPlan !== 'dependants_only' : true;
      const mainMemberCoverAmount = Number(
        formData?.['setup_plan.self_cover_amount'] || formData?.['self_cover_amount'] || 0
      );

      // CoverAmountRanges — fire when category changes
      if (
        (fieldKey === 'category_all' ||
          fieldKey === 'category_restricted' ||
          fieldKey === 'category') &&
        category
      ) {
        if (funeralCoverRangesDebounceRef.current)
          clearTimeout(funeralCoverRangesDebounceRef.current);
        funeralCoverRangesDebounceRef.current = setTimeout(() => {
          const payload: any = {
            categoryType: [category],
            mainMemberCoverAmount: mainMemberCoverAmount || 0,
            dependentAge: age ?? 30,
            dependentsCount: 1,
          };
          FuneralApi.coverAmountRanges(epcProductId, payload)
            .then(({ data }) => {
              const ranges = data?.coverAmountRanges ?? data?.data ?? null;
              if (ranges) {
                logger.info('FUNERAL_API', 'CoverAmountRanges loaded', {
                  rowIndex,
                  category,
                  count: Array.isArray(ranges) ? ranges.length : 0,
                });
              }
            })
            .catch((err) => {
              logger.warn('FUNERAL_API', 'CoverAmountRanges failed (non-blocking)', {
                error: err?.message,
              });
            });
        }, 400);
      }

      // DependentList — fire only when category + DOB + gender are ALL present
      if (category && age != null && gender) {
        if (funeralDependentListDebounceRef.current)
          clearTimeout(funeralDependentListDebounceRef.current);
        funeralDependentListDebounceRef.current = setTimeout(() => {
          const payload: any = {
            productId: epcProductId,
            categoryType: category,
            age,
            gender,
            isMMCovered,
          };
          FuneralApi.dependentList(payload)
            .then(({ data }) => {
              const list = data?.dependentList ?? data?.data ?? null;
              if (Array.isArray(list)) {
                const opts = list
                  .map((entry: any) => {
                    const value = String(
                      entry?.relationshipCode ?? entry?.value ?? entry
                    ).trim();
                    const label = String(
                      entry?.relationshipDescription ?? entry?.label ?? value
                    ).trim();
                    return value ? { value, label: label || value } : null;
                  })
                  .filter(Boolean) as Array<{ value: string; label: string }>;

                if (opts.length) {
                  setFuneralDepRelationshipOptionsByRow((prev) => ({
                    ...prev,
                    [rowIndex]: opts,
                  }));
                  logger.info('FUNERAL_API', 'DependentList loaded', {
                    rowIndex,
                    count: opts.length,
                  });
                }
                setFuneralDependentErrors([]);
              } else if (data?.errors) {
                setFuneralDependentErrors(data.errors);
              }
            })
            .catch((err) => {
              logger.warn('FUNERAL_API', 'DependentList failed (non-blocking)', {
                error: err?.message,
              });
            });
        }, 400);
      }
    },
    [
      active,
      epcProductId,
      formData?.['setup_plan.cover_plan'],
      formData?.['package_selection.package_type'],
      formData?.['setup_plan.self_cover_amount'],
      formData?.['self_cover_amount'],
      mapRowCategoryToNedbank,
      ageFromDob,
      mapGenderFieldToNedbankCode,
    ]
  );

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
    funeralMaxDependents,
    funeralMaxDependentsLoading,
    funeralPolicySections,
    funeralDepRelationshipOptionsByRow,
    funeralDependentErrors,
    FUNERAL_EDUCATION_CONSENT_KEY,
    FUNERAL_EDUCATION_CONSENT_AT_KEY,
    handleDependantCellSaved,
    trackFuneralConsent,
    issueFuneralPolicy,
  };
}
