/**
 * Loan Calculations Service
 * 
 * Provides financial calculation functions for loan offers
 */

/**
 * Calculate monthly payment for a loan using the standard amortization formula
 * 
 * Formula: M = P * [r(1+r)^n] / [(1+r)^n - 1]
 * Where:
 *   M = monthly payment
 *   P = principal (loan amount)
 *   r = monthly interest rate (annual rate / 12 / 100)
 *   n = number of months
 * 
 * @param principal - Loan amount
 * @param annualInterestRate - Annual interest rate as percentage (e.g., 12.5 for 12.5%)
 * @param months - Loan term in months
 * @returns Monthly payment amount rounded to 2 decimal places
 */
export function calculateMonthlyPayment(
  principal: number,
  annualInterestRate: number,
  months: number
): number {
  // Handle edge cases
  if (principal <= 0 || months <= 0) {
    return 0;
  }
  
  // If interest rate is 0, just divide principal by months
  if (annualInterestRate === 0) {
    return Math.round((principal / months) * 100) / 100;
  }
  
  // Convert annual rate to monthly rate (as decimal)
  const monthlyRate = annualInterestRate / 12 / 100;
  
  // Calculate using amortization formula
  const numerator = monthlyRate * Math.pow(1 + monthlyRate, months);
  const denominator = Math.pow(1 + monthlyRate, months) - 1;
  const monthlyPayment = principal * (numerator / denominator);
  
  // Round to 2 decimal places
  return Math.round(monthlyPayment * 100) / 100;
}

/**
 * Calculate total interest paid over the loan term
 * 
 * @param principal - Loan amount
 * @param monthlyPayment - Monthly payment amount
 * @param months - Loan term in months
 * @returns Total interest amount
 */
export function calculateTotalInterest(
  principal: number,
  monthlyPayment: number,
  months: number
): number {
  const totalPaid = monthlyPayment * months;
  const totalInterest = totalPaid - principal;
  return Math.round(totalInterest * 100) / 100;
}

/**
 * Calculate total amount to be repaid
 * 
 * @param monthlyPayment - Monthly payment amount
 * @param months - Loan term in months
 * @returns Total repayment amount
 */
export function calculateTotalRepayment(
  monthlyPayment: number,
  months: number
): number {
  return Math.round(monthlyPayment * months * 100) / 100;
}

