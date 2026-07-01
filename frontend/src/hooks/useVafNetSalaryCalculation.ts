import { useEffect } from 'react';
import logger from '../lib/logger';

interface UseVafNetSalaryCalculationProps {
  formData: Record<string, any>;
  formSchema: any;
  setFormData: React.Dispatch<React.SetStateAction<Record<string, any>>>;
}

/**
 * Auto-calculates net salary for VehicleFinance applications.
 *
 * VehicleFinance keeps income AND deductions together in the `income` section
 * (unlike PersonalLoan which has a separate `payslip` section).
 *
 * Formula:
 *   Net Salary = gross_monthly_salary
 *              + permanent_allowances
 *              + pension_or_retirement_annuities
 *              + thirteenth_cheque_bonus
 *              + overtime_and_non_recurring_income
 *              + commission_six_months_average
 *              + rental_income
 *              + other_income
 *              − taxation
 *              − union_fees
 *              − pension_provident
 *              − medical_aid_deduction
 *              − assurance
 *              − payslip_admin_orders
 *              − garnishee_orders
 *              − other_deductions
 *              − housing_deductions
 *              − vehicle_deductions
 *              − non_current_month_deductions
 */
export function useVafNetSalaryCalculation({
  formData,
  formSchema,
  setFormData,
}: UseVafNetSalaryCalculationProps) {
  useEffect(() => {
    if (!formData || !formSchema?.sections) return;

    // Only run for forms that have a finance_details section (VAF identifier)
    const hasFinanceDetails = formSchema.sections.some(
      (s: any) => s.key === 'finance_details'
    );
    const hasIncome = formSchema.sections.some((s: any) => s.key === 'income');
    if (!hasFinanceDetails || !hasIncome) return;

    // Income sources (all in `income` section)
    const grossSalary       = parseFloat(formData['income.gross_monthly_salary']) || 0;
    const allowances        = parseFloat(formData['income.permanent_allowances']) || 0;
    const pension           = parseFloat(formData['income.pension_or_retirement_annuities']) || 0;
    const thirteenth        = parseFloat(formData['income.thirteenth_cheque_bonus']) || 0;
    const overtime          = parseFloat(formData['income.overtime_and_non_recurring_income']) || 0;
    const commission        = parseFloat(formData['income.commission_six_months_average']) || 0;
    const rental            = parseFloat(formData['income.rental_income']) || 0;
    const otherIncome       = parseFloat(formData['income.other_income']) || 0;

    // Payslip deductions (also in `income` section for VAF)
    const taxation          = parseFloat(formData['income.taxation']) || 0;
    const unionFees         = parseFloat(formData['income.union_fees']) || 0;
    const pensionProvident  = parseFloat(formData['income.pension_provident']) || 0;
    const medicalAid        = parseFloat(formData['income.medical_aid_deduction']) || 0;
    const assurance         = parseFloat(formData['income.assurance']) || 0;
    const adminOrders       = parseFloat(formData['income.payslip_admin_orders']) || 0;
    const garnishee         = parseFloat(formData['income.garnishee_orders']) || 0;
    const otherDeductions   = parseFloat(formData['income.other_deductions']) || 0;
    const housingDeductions = parseFloat(formData['income.housing_deductions']) || 0;
    const vehicleDeductions = parseFloat(formData['income.vehicle_deductions']) || 0;
    const nonCurrentMonth   = parseFloat(formData['income.non_current_month_deductions']) || 0;

    const totalIncome =
      grossSalary + allowances + pension + thirteenth +
      overtime + commission + rental + otherIncome;

    const totalDeductions =
      taxation + unionFees + pensionProvident + medicalAid +
      assurance + adminOrders + garnishee + otherDeductions +
      housingDeductions + vehicleDeductions + nonCurrentMonth;

    const calculatedNetSalary = totalIncome - totalDeductions;

    const currentNetSalary = parseFloat(formData['income.net_salary']) || 0;
    if (Math.abs(calculatedNetSalary - currentNetSalary) > 0.01) {
      logger.info('VAF_NET_SALARY_CALC', 'Auto-calculating net salary', {
        totalIncome,
        totalDeductions,
        calculatedNetSalary,
      });
      setFormData(prev => ({
        ...prev,
        'income.net_salary': calculatedNetSalary,
      }));
    }
  }, [
    formData['income.gross_monthly_salary'],
    formData['income.permanent_allowances'],
    formData['income.pension_or_retirement_annuities'],
    formData['income.thirteenth_cheque_bonus'],
    formData['income.overtime_and_non_recurring_income'],
    formData['income.commission_six_months_average'],
    formData['income.rental_income'],
    formData['income.other_income'],
    formData['income.taxation'],
    formData['income.union_fees'],
    formData['income.pension_provident'],
    formData['income.medical_aid_deduction'],
    formData['income.assurance'],
    formData['income.payslip_admin_orders'],
    formData['income.garnishee_orders'],
    formData['income.other_deductions'],
    formData['income.housing_deductions'],
    formData['income.vehicle_deductions'],
    formData['income.non_current_month_deductions'],
    formSchema?.sections,
    setFormData,
  ]);
}
