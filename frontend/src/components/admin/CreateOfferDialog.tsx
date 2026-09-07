import React, { useState, useEffect } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  Typography,
  Alert,
  CircularProgress,
} from '@mui/material';

interface CreateOfferDialogProps {
  open: boolean;
  onClose: () => void;
  applicationId: number;
  onSuccess: () => void;
  productKey?: string;
}

// Loan calculation function (matches backend)
function calculateMonthlyPayment(
  principal: number,
  annualRate: number,
  months: number
): number {
  if (principal <= 0 || months <= 0) return 0;
  if (annualRate === 0) return Math.round((principal / months) * 100) / 100;
  
  const monthlyRate = annualRate / 12 / 100;
  const numerator = monthlyRate * Math.pow(1 + monthlyRate, months);
  const denominator = Math.pow(1 + monthlyRate, months) - 1;
  const monthlyPayment = principal * (numerator / denominator);
  
  return Math.round(monthlyPayment * 100) / 100;
}

export function CreateOfferDialog({ open, onClose, applicationId, onSuccess, productKey }: CreateOfferDialogProps) {
  const isOverdraft = productKey === 'overdraft';
  const [approvedAmount, setApprovedAmount] = useState<string>('');
  const [interestRate, setInterestRate] = useState<string>('');
  const [loanTermMonths, setLoanTermMonths] = useState<string>('');
  const [expiresAt, setExpiresAt] = useState<string>(() => {
    // Default to 7 days from now
    const date = new Date();
    date.setDate(date.getDate() + 7);
    return date.toISOString().slice(0, 16); // Format for datetime-local input
  });
  const [monthlyPayment, setMonthlyPayment] = useState<number>(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Calculate monthly payment when inputs change (term products only)
  useEffect(() => {
    if (isOverdraft) {
      setMonthlyPayment(0);
      return;
    }
    const amount = parseFloat(approvedAmount);
    const rate = parseFloat(interestRate);
    const months = parseInt(loanTermMonths);

    if (!isNaN(amount) && !isNaN(rate) && !isNaN(months) && amount > 0 && months > 0) {
      const payment = calculateMonthlyPayment(amount, rate, months);
      setMonthlyPayment(payment);
    } else {
      setMonthlyPayment(0);
    }
  }, [approvedAmount, interestRate, loanTermMonths, isOverdraft]);

  const handleSubmit = async () => {
    setError(null);
    
    // Validation
    const amount = parseFloat(approvedAmount);
    const rate = parseFloat(interestRate);
    const months = parseInt(loanTermMonths);

    if (isNaN(amount) || amount <= 0) {
      setError('Please enter a valid approved amount');
      return;
    }

    if (isNaN(rate) || rate < 0 || rate > 100) {
      setError('Interest rate must be between 0 and 100');
      return;
    }

    if (!isOverdraft && (isNaN(months) || months <= 0)) {
      setError('Please enter a valid loan term in months');
      return;
    }

    if (!expiresAt) {
      setError('Please select an expiry date and time');
      return;
    }

    const expiryDate = new Date(expiresAt);
    if (expiryDate <= new Date()) {
      setError('Expiry date must be in the future');
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(`/api/admin/applications/${applicationId}/offer`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify({
          approved_amount: amount,
          interest_rate: rate,
          expires_at: new Date(expiresAt).toISOString(),
          ...(isOverdraft ? {} : { loan_term_months: months }),
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to create offer');
      }

      onSuccess();
      handleClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create offer');
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) {
      setApprovedAmount('');
      setInterestRate('');
      setLoanTermMonths('');
      const date = new Date();
      date.setDate(date.getDate() + 7);
      setExpiresAt(date.toISOString().slice(0, 16));
      setMonthlyPayment(0);
      setError(null);
      onClose();
    }
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle>{isOverdraft ? 'Create Overdraft Offer' : 'Create Loan Offer'}</DialogTitle>
      <DialogContent>
        <Box sx={{ pt: 2, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {error && (
            <Alert severity="error" onClose={() => setError(null)}>
              {error}
            </Alert>
          )}

          <TextField
            label={isOverdraft ? 'Approved Limit (N$)' : 'Approved Amount (N$)'}
            type="number"
            fullWidth
            value={approvedAmount}
            onChange={(e) => setApprovedAmount(e.target.value)}
            placeholder="e.g., 50000"
            inputProps={{ min: 0, step: 1000 }}
          />

          <TextField
            label="Interest Rate (% per annum)"
            type="number"
            fullWidth
            value={interestRate}
            onChange={(e) => setInterestRate(e.target.value)}
            placeholder="e.g., 12.5"
            inputProps={{ min: 0, max: 100, step: 0.1 }}
          />

          {!isOverdraft && (
          <TextField
            label="Loan Term (months)"
            type="number"
            fullWidth
            value={loanTermMonths}
            onChange={(e) => setLoanTermMonths(e.target.value)}
            placeholder="e.g., 60"
            inputProps={{ min: 1, step: 1 }}
          />
          )}

          <TextField
            label="Offer Expires At"
            type="datetime-local"
            fullWidth
            value={expiresAt}
            onChange={(e) => setExpiresAt(e.target.value)}
            helperText="Select when this offer should expire"
            slotProps={{ inputLabel: { shrink: true } }}
          />

          {!isOverdraft && monthlyPayment > 0 && (
            <Box
              sx={{
                p: 2,
                bgcolor: 'primary.light',
                borderRadius: 1,
                border: '2px solid',
                borderColor: 'primary.main',
              }}
            >
              <Typography variant="subtitle2" color="text.secondary">
                Calculated Monthly Payment:
              </Typography>
              <Typography variant="h5" color="primary.main" fontWeight="bold">
                N$ {monthlyPayment.toLocaleString('en-NA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ mt: 1, display: 'block' }}>
                Total repayment: N${' '}
                {(monthlyPayment * parseInt(loanTermMonths || '0')).toLocaleString('en-NA', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </Typography>
            </Box>
          )}
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose} disabled={loading}>
          Cancel
        </Button>
        <Button
          onClick={handleSubmit}
          variant="contained"
          disabled={loading || (isOverdraft ? !approvedAmount || !interestRate : monthlyPayment === 0)}
          startIcon={loading && <CircularProgress size={16} />}
        >
          {loading ? 'Creating...' : 'Create Offer'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

