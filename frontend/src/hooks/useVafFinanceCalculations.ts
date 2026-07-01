import { useEffect } from 'react';
import logger from '../lib/logger';

const VAT_RATE = 0.15;

interface UseVafFinanceCalculationsProps {
  formData: Record<string, any>;
  formSchema: any;
  setFormData: React.Dispatch<React.SetStateAction<Record<string, any>>>;
  primeRate?: number;
}

/**
 * Auto-calculates VAF derived fields:
 *   total_cash_price_including_vat = (cash_price + extras) × 1.15
 *   principal_debt                 = total_cash_price_including_vat − deposit_trade_in
 *   trade_value                    = retail_value  (when vehicle_condition = "new")
 *   balloon_payment_amount         = principal_debt × (balloon_percentage / 100)
 *   interest_rate                  = primeRate + interest_rate_offset
 *   proposed_monthly_instalment    = PMT(principal, balloon, rate, term) — reducing balance
 *   application_date               = today (YYYY-MM-DD) on first load if empty
 */
export function useVafFinanceCalculations({
  formData,
  formSchema,
  setFormData,
  primeRate = 11.25,
}: UseVafFinanceCalculationsProps) {
  // ── Price / principal calculations ─────────────────────────────────────────
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;

    const hasFinance = formSchema.sections.some((s: any) => s.key === 'finance_details');
    if (!hasFinance) return;

    const cashPrice = parseFloat(formData['finance_details.cash_price']) || 0;
    const extras = parseFloat(formData['finance_details.extras']) || 0;
    const deposit = parseFloat(formData['finance_details.deposit_trade_in']) || 0;

    const totalIncVat = Math.round((cashPrice + extras) * (1 + VAT_RATE) * 100) / 100;
    const principal = Math.round((totalIncVat - deposit) * 100) / 100;
    const principalSafe = principal < 0 ? 0 : principal;

    const currentTotal = parseFloat(formData['finance_details.total_cash_price_including_vat']) || 0;
    const currentPrincipal = parseFloat(formData['finance_details.principal_debt']) || 0;

    const updates: Record<string, number> = {};
    if (Math.abs(totalIncVat - currentTotal) > 0.01) {
      updates['finance_details.total_cash_price_including_vat'] = totalIncVat;
    }
    if (Math.abs(principalSafe - currentPrincipal) > 0.01) {
      updates['finance_details.principal_debt'] = principalSafe;
    }

    if (Object.keys(updates).length > 0) {
      logger.info('VAF_FINANCE_CALC', 'Auto-calculating finance_details totals', {
        cashPrice,
        extras,
        deposit,
        totalIncVat,
        principalDebt: principalSafe,
      });
      setFormData(prev => ({ ...prev, ...updates }));
    }
  }, [
    formData['finance_details.cash_price'],
    formData['finance_details.extras'],
    formData['finance_details.deposit_trade_in'],
    formSchema?.sections,
    setFormData,
  ]);

  // ── Trade value = retail value for new vehicles ─────────────────────────────
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;
    const condition = formData['vehicle_details.vehicle_condition'];
    if (condition !== 'new') return;

    const retailValue = parseFloat(formData['vehicle_details.retail_value']) || 0;
    const currentTradeValue = parseFloat(formData['vehicle_details.trade_value']) || 0;

    if (Math.abs(retailValue - currentTradeValue) > 0.01) {
      logger.info('VAF_FINANCE_CALC', 'Auto-setting trade_value = retail_value for new vehicle', { retailValue });
      setFormData(prev => ({ ...prev, 'vehicle_details.trade_value': retailValue }));
    }
  }, [
    formData['vehicle_details.vehicle_condition'],
    formData['vehicle_details.retail_value'],
    formSchema?.sections,
    setFormData,
  ]);

  // ── Balloon payment amount ──────────────────────────────────────────────────
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;
    if (!formData['finance_details.has_balloon_payment']) return;

    const principal = parseFloat(formData['finance_details.principal_debt']) || 0;
    const pctRaw = formData['finance_details.balloon_payment_percentage'];
    const pct = parseFloat(pctRaw) || 0;
    if (pct <= 0) return;

    const balloonAmount = Math.round(principal * (pct / 100) * 100) / 100;
    const currentBalloon = parseFloat(formData['finance_details.balloon_payment_amount']) || 0;

    if (Math.abs(balloonAmount - currentBalloon) > 0.01) {
      logger.info('VAF_FINANCE_CALC', 'Auto-calculating balloon_payment_amount', { principal, pct, balloonAmount });
      setFormData(prev => ({ ...prev, 'finance_details.balloon_payment_amount': balloonAmount }));
    }
  }, [
    formData['finance_details.has_balloon_payment'],
    formData['finance_details.principal_debt'],
    formData['finance_details.balloon_payment_percentage'],
    formSchema?.sections,
    setFormData,
  ]);

  // ── Effective interest rate = prime + offset ────────────────────────────────
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;

    const offsetRaw = formData['finance_details.interest_rate_offset'];
    if (offsetRaw === undefined || offsetRaw === null || offsetRaw === '') return;

    const offset = parseFloat(offsetRaw) || 0;
    const effectiveRate = Math.round((primeRate + offset) * 100) / 100;
    const currentRate = parseFloat(formData['finance_details.interest_rate']) || 0;

    if (Math.abs(effectiveRate - currentRate) > 0.001) {
      logger.info('VAF_FINANCE_CALC', 'Auto-calculating effective interest_rate', { primeRate, offset, effectiveRate });
      setFormData(prev => ({ ...prev, 'finance_details.interest_rate': effectiveRate }));
    }
  }, [
    formData['finance_details.interest_rate_offset'],
    primeRate,
    formSchema?.sections,
    setFormData,
  ]);

  // ── Proposed monthly instalment (reducing-balance PMT) ──────────────────────
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;

    const principal = parseFloat(formData['finance_details.principal_debt']) || 0;
    const annualRate = parseFloat(formData['finance_details.interest_rate']) || 0;
    const term = parseFloat(formData['finance_details.term_of_loan_months']) || 0;
    if (principal <= 0 || term <= 0) return;

    const hasBalloon = formData['finance_details.has_balloon_payment'];
    const balloon = hasBalloon ? (parseFloat(formData['finance_details.balloon_payment_amount']) || 0) : 0;

    const pmt = calculatePMT(principal, annualRate, term, balloon);
    const currentPMT = parseFloat(formData['finance_details.proposed_monthly_instalment']) || 0;

    if (pmt > 0 && Math.abs(pmt - currentPMT) > 0.01) {
      logger.info('VAF_FINANCE_CALC', 'Auto-calculating proposed_monthly_instalment', {
        principal, annualRate, term, balloon, pmt,
      });
      setFormData(prev => ({ ...prev, 'finance_details.proposed_monthly_instalment': pmt }));
    }
  }, [
    formData['finance_details.principal_debt'],
    formData['finance_details.interest_rate'],
    formData['finance_details.term_of_loan_months'],
    formData['finance_details.has_balloon_payment'],
    formData['finance_details.balloon_payment_amount'],
    formSchema?.sections,
    setFormData,
  ]);

  // ── Application date — prefill to today on first load ───────────────────────
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;
    if (formData['banker_info.application_date']) return;

    const hasBankerInfo = formSchema.sections.some((s: any) => s.key === 'banker_info');
    if (!hasBankerInfo) return;

    const today = new Date().toISOString().split('T')[0];
    logger.info('VAF_FINANCE_CALC', 'Pre-filling application_date with today', { today });
    setFormData(prev => ({ ...prev, 'banker_info.application_date': today }));
  }, [
    formSchema?.sections,
    setFormData,
  ]);
}

/**
 * Reducing-balance PMT formula with optional balloon payment.
 *
 *   r   = annualRate / 100 / 12  (monthly rate)
 *   PMT = (P − B/(1+r)^n) × r×(1+r)^n / ((1+r)^n − 1)
 *
 * When r = 0 (zero-interest loan):
 *   PMT = (P − B) / n
 */
function calculatePMT(principal: number, annualRatePct: number, termMonths: number, balloon: number): number {
  const r = annualRatePct / 100 / 12;
  const n = termMonths;
  const B = balloon;
  const P = principal;

  if (r === 0) {
    return Math.round(((P - B) / n) * 100) / 100;
  }

  const pow = Math.pow(1 + r, n);
  const presentValueOfBalloon = B / pow;
  const adjustedPrincipal = P - presentValueOfBalloon;
  const pmt = (adjustedPrincipal * r * pow) / (pow - 1);

  return Math.round(pmt * 100) / 100;
}
