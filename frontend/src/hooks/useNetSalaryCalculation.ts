import { useEffect } from 'react';
import logger from '../lib/logger';

interface UseNetSalaryCalculationProps {
  formData: Record<string, any>;
  formSchema: any;
  setFormData: React.Dispatch<React.SetStateAction<Record<string, any>>>;
}

/**
 * Custom hook to automatically calculate net salary based on gross income,
 * allowances, and payslip deductions.
 * 
 * Formula: Net Salary = Gross Income + Allowances - Total Payslip Deductions
 */
export function useNetSalaryCalculation({
  formData,
  formSchema,
  setFormData
}: UseNetSalaryCalculationProps) {
  useEffect(() => {
    if (!formData || !formSchema?.schema?.sections) return;
    
    // Check if this form has income and payslip sections
    const hasIncome = formSchema.schema.sections.some((s: any) => s.key === 'income');
    const hasPayslip = formSchema.schema.sections.some((s: any) => s.key === 'payslip');
    if (!hasIncome || !hasPayslip) return;
    
    // Get income values (treat undefined/empty as 0)
    const grossSalary = parseFloat(formData['income.gross_monthly_salary']) || 0;
    const permanentAllowances = parseFloat(formData['income.permanent_allowances']) || 0;
    const pensionAnnuities = parseFloat(formData['income.pension_or_retirement_annuities']) || 0;
    const thirteenthCheque = parseFloat(formData['income.thirteenth_cheque_bonus']) || 0;
    const disabilityGrant = parseFloat(formData['income.disability_grant']) || 0;
    const overtime = parseFloat(formData['income.overtime_and_non_recurring_income']) || 0;
    const commission = parseFloat(formData['income.commission_six_months_average']) || 0;
    const maintenance = parseFloat(formData['income.maintenance']) || 0;
    
    // Get payslip deductions
    const taxation = parseFloat(formData['payslip.taxation']) || 0;
    const unionFees = parseFloat(formData['payslip.union_fees']) || 0;
    const pensionProvident = parseFloat(formData['payslip.pension_provident']) || 0;
    const medicalAid = parseFloat(formData['payslip.medical_aid']) || 0;
    const assurance = parseFloat(formData['payslip.assurance']) || 0;
    const adminOrders = parseFloat(formData['payslip.payslip_admin_orders']) || 0;
    const garnisheeOrders = parseFloat(formData['payslip.garnishee_orders']) || 0;
    const otherDeductions = parseFloat(formData['payslip.other_deductions']) || 0;
    const housingDeductions = parseFloat(formData['payslip.housing_deductions']) || 0;
    const vehicleDeductions = parseFloat(formData['payslip.vehicle_deductions']) || 0;
    const nonCurrentMonth = parseFloat(formData['payslip.non_current_month_deductions']) || 0;
    
    // Calculate total income
    const totalIncome = grossSalary + permanentAllowances + pensionAnnuities + 
                        thirteenthCheque + disabilityGrant + overtime + 
                        commission + maintenance;
    
    // Calculate total deductions
    const totalDeductions = taxation + unionFees + pensionProvident + medicalAid + 
                           assurance + adminOrders + garnisheeOrders + otherDeductions + 
                           housingDeductions + vehicleDeductions + nonCurrentMonth;
    
    // Calculate net salary
    const calculatedNetSalary = totalIncome - totalDeductions;
    
    // Only update if the calculated value differs from current value (avoid unnecessary re-renders)
    const currentNetSalary = parseFloat(formData['income.net_salary']) || 0;
    if (Math.abs(calculatedNetSalary - currentNetSalary) > 0.01) {
      logger.info('NET_SALARY_CALC', 'Auto-calculating net salary', {
        totalIncome,
        totalDeductions,
        calculatedNetSalary,
        breakdown: {
          grossSalary,
          allowances: permanentAllowances + pensionAnnuities + thirteenthCheque + disabilityGrant + overtime + commission + maintenance,
          deductions: totalDeductions
        }
      });
      
      setFormData(prev => ({
        ...prev,
        'income.net_salary': calculatedNetSalary
      }));
    }
  }, [
    // Income fields
    formData['income.gross_monthly_salary'],
    formData['income.permanent_allowances'],
    formData['income.pension_or_retirement_annuities'],
    formData['income.thirteenth_cheque_bonus'],
    formData['income.disability_grant'],
    formData['income.overtime_and_non_recurring_income'],
    formData['income.commission_six_months_average'],
    formData['income.maintenance'],
    // Payslip deduction fields
    formData['payslip.taxation'],
    formData['payslip.union_fees'],
    formData['payslip.pension_provident'],
    formData['payslip.medical_aid'],
    formData['payslip.assurance'],
    formData['payslip.payslip_admin_orders'],
    formData['payslip.garnishee_orders'],
    formData['payslip.other_deductions'],
    formData['payslip.housing_deductions'],
    formData['payslip.vehicle_deductions'],
    formData['payslip.non_current_month_deductions'],
    // Dependencies
    formSchema?.schema?.sections,
    setFormData
  ]);
}
