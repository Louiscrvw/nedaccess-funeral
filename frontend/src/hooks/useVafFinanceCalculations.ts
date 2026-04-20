import { useEffect } from 'react';
import logger from '../lib/logger';

const VAT_RATE = 0.15;

interface UseVafFinanceCalculationsProps {
  formData: Record<string, any>;
  formSchema: any;
  setFormData: React.Dispatch<React.SetStateAction<Record<string, any>>>;
}

/**
 * Auto-calculates VAF finance_details derived fields:
 *   total_cash_price_including_vat = cash_price * (1 + 15% VAT)
 *   principal_debt                 = total_cash_price_including_vat + extras - deposit_trade_in
 */
export function useVafFinanceCalculations({
  formData,
  formSchema,
  setFormData,
}: UseVafFinanceCalculationsProps) {
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;

    const hasFinance = formSchema.sections.some((s: any) => s.key === 'finance_details');
    if (!hasFinance) return;

    const cashPrice = parseFloat(formData['finance_details.cash_price']) || 0;
    const extras = parseFloat(formData['finance_details.extras']) || 0;
    const deposit = parseFloat(formData['finance_details.deposit_trade_in']) || 0;

    const totalIncVat = Math.round(cashPrice * (1 + VAT_RATE) * 100) / 100;
    const principal = Math.round((totalIncVat + extras - deposit) * 100) / 100;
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
}
