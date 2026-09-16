/**
 * MyCover Life quote/issue hook. Active only for productKey life_cover.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { LifeApi } from '../lib/api';
import logger from '../lib/logger';
import { useNotificationHelpers } from '../contexts/NotificationContext';

function isTimeoutError(err: any): boolean {
  return err?.code === 'ECONNABORTED' || String(err?.message ?? '').toLowerCase().includes('timeout');
}

export function isLifeCoverProduct(pk?: string): boolean {
  return pk === 'life_cover';
}

const COVER_OVER_MAX_SECTIONS = new Set([
  'death_cover',
  'funeral_main',
  'funeral_family_cover',
  'review_quote',
]);

interface UseLifeCoverApiOptions {
  productKey: string | undefined;
  applicationId: number | null;
  formSchema: any;
  selectedProduct: { key: string } | null;
  currentSectionIndex: number;
  visibleSections: any[];
  onFieldChange?: (key: string, value: any) => void;
  saveDraft?: () => Promise<unknown>;
}

export function useLifeCoverApi({
  productKey,
  applicationId,
  formSchema,
  selectedProduct,
  currentSectionIndex,
  visibleSections,
  onFieldChange,
  saveDraft,
}: UseLifeCoverApiOptions) {
  const { showError } = useNotificationHelpers();
  const pk = formSchema?.productKey || selectedProduct?.key || productKey;
  const active = isLifeCoverProduct(pk);

  const [lifeQuoteLoading, setLifeQuoteLoading] = useState(false);
  const [lifeQuoteError, setLifeQuoteError] = useState<string | null>(null);
  const [lifeQuoteIsTimeout, setLifeQuoteIsTimeout] = useState(false);
  const [isPolicyIssuing, setIsPolicyIssuing] = useState(false);
  const [coverOverMaxFailures, setCoverOverMaxFailures] = useState<Array<{ path: string; message: string }>>([]);
  const [coverOverMaxChecking, setCoverOverMaxChecking] = useState(false);
  const fetchedRef = useRef<number | null>(null);
  const coverCheckKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const isOnReviewQuote = visibleSections[currentSectionIndex]?.key === 'review_quote';
    if (!isOnReviewQuote) {
      fetchedRef.current = null;
      if (lifeQuoteError) setLifeQuoteError(null);
      if (lifeQuoteIsTimeout) setLifeQuoteIsTimeout(false);
    }
  }, [currentSectionIndex, visibleSections, lifeQuoteError, lifeQuoteIsTimeout]);

  const runCoverOverMaxCheck = useCallback(async (): Promise<boolean> => {
    if (!active || !applicationId) return true;
    setCoverOverMaxChecking(true);
    try {
      const { data } = await LifeApi.validateCoverOverMax(applicationId);
      const failures = Array.isArray(data?.failures) ? data.failures : [];
      setCoverOverMaxFailures(failures);
      if (!data?.valid && failures.length > 0) {
        const msg = failures
          .map((f: { message: string }) => {
            if (f.message === 'life_cover_exceeds_max_across_policies') {
              return 'Combined Death cover across MyCover Life policies cannot exceed N$3,000,000.';
            }
            if (f.message === 'funeral_cover_exceeds_max_across_products') {
              return 'Combined Funeral cover (Life funeral rider/main + Funeral BYO) cannot exceed N$100,000. Fixed funeral products are excluded from this limit.';
            }
            return f.message;
          })
          .join(' ');
        showError('Cover limit exceeded', msg);
        return false;
      }
      return true;
    } catch (err: any) {
      logger.warn('LIFE_API', 'Cover-over-max check failed', { error: err?.message });
      // Non-blocking on transport errors — backend submit still re-validates rules.
      return true;
    } finally {
      setCoverOverMaxChecking(false);
    }
  }, [active, applicationId, showError]);

  // Fire when entering cover / review sections so agents see cross-policy limits early.
  useEffect(() => {
    if (!active || !applicationId) return;
    const sectionKey = visibleSections[currentSectionIndex]?.key;
    if (!sectionKey || !COVER_OVER_MAX_SECTIONS.has(sectionKey)) return;
    const key = `${applicationId}|${sectionKey}`;
    if (coverCheckKeyRef.current === key) return;
    coverCheckKeyRef.current = key;
    void runCoverOverMaxCheck();
  }, [active, applicationId, currentSectionIndex, visibleSections, runCoverOverMaxCheck]);

  const runQuote = useCallback(() => {
    if (!active || !applicationId) return;
    setLifeQuoteLoading(true);
    setLifeQuoteError(null);
    setLifeQuoteIsTimeout(false);

    (saveDraft ? saveDraft() : Promise.resolve())
      .then(() => runCoverOverMaxCheck())
      .then((ok) => {
        if (!ok) {
          setLifeQuoteError('Cover amounts exceed the maximum allowed across existing policies.');
          return null;
        }
        return LifeApi.generateQuoteForApplication(applicationId);
      })
      .then((resp) => {
        if (!resp) return;
        const { data } = resp;
        setLifeQuoteError(null);
        setLifeQuoteIsTimeout(false);
        if (onFieldChange) {
          onFieldChange('review_quote.total_premium', data.netPremium);
          onFieldChange('review_quote.gross_premium', data.grossPremium);
          onFieldChange('review_quote.discount_amount', data.discountAmount);
          onFieldChange('review_quote.discount_percentage', String(data.discountPercentage));
          onFieldChange('review_quote.admin_fee', data.adminFee);
          onFieldChange('review_quote.tracking_id', data.trackingId ?? '');
          onFieldChange('review_quote.coverages', data.coverages ?? []);
          onFieldChange('review_quote.policy_name', 'MyCover Life');
        }
        logger.info('LIFE_API', 'Quote generated', { applicationId, trackingId: data.trackingId });
      })
      .catch((err: any) => {
        const message =
          err?.response?.data?.resultDescription ||
          err?.response?.data?.message ||
          err?.message ||
          'Could not generate a MyCover Life quote.';
        setLifeQuoteError(message);
        setLifeQuoteIsTimeout(isTimeoutError(err));
        logger.warn('LIFE_API', 'Quote failed', { error: err?.message });
      })
      .finally(() => setLifeQuoteLoading(false));
  }, [active, applicationId, onFieldChange, saveDraft, runCoverOverMaxCheck]);

  useEffect(() => {
    if (!active || !applicationId) return;
    const isOnReviewQuote = visibleSections[currentSectionIndex]?.key === 'review_quote';
    if (!isOnReviewQuote) return;
    if (fetchedRef.current === applicationId) return;
    fetchedRef.current = applicationId;
    runQuote();
  }, [active, applicationId, currentSectionIndex, visibleSections, runQuote]);

  const issueLifePolicy = useCallback(async (): Promise<boolean> => {
    if (!active || !applicationId) return true;
    setIsPolicyIssuing(true);
    try {
      const { data } = await LifeApi.issuePolicyForApplication(applicationId);
      if (data?.status === 'REJECTED') {
        showError('Policy Rejected', data.resultDescription || 'The policy could not be issued.');
        return false;
      }
      return true;
    } catch (err: any) {
      if (isTimeoutError(err)) {
        showError(
          'Connection timed out',
          'The insurer took too long to respond. Please use Submit to try again.',
        );
        return false;
      }
      const message =
        err?.response?.data?.resultDescription ||
        err?.response?.data?.message ||
        err?.message ||
        'The policy could not be issued.';
      showError('Policy Issue Failed', message);
      return false;
    } finally {
      setIsPolicyIssuing(false);
    }
  }, [active, applicationId, showError]);

  return {
    active,
    lifeQuoteLoading,
    lifeQuoteError,
    lifeQuoteIsTimeout,
    retryQuote: runQuote,
    issueLifePolicy,
    isPolicyIssuing,
    coverOverMaxFailures,
    coverOverMaxChecking,
    runCoverOverMaxCheck,
  };
}
