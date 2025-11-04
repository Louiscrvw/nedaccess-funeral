import { Chip, Tooltip } from '@mui/material';
import { AutoAwesome, VerifiedUser } from '@mui/icons-material';

interface PreFilledFieldBadgeProps {
  confidence?: number;
  source?: string;
}

export function PreFilledFieldBadge({ confidence, source }: PreFilledFieldBadgeProps) {
  // Different handling for KYC vs OCR sources
  const isKycSource = source === 'kyc';
  
  const tooltipTitle = isKycSource
    ? 'This field was auto-filled from your verified KYC identity data'
    : [
        'This field was auto-filled from your uploaded document',
        confidence !== undefined && `Confidence: ${confidence.toFixed(0)}%`,
        source && `Source: ${source}`,
      ]
        .filter(Boolean)
        .join('\n');

  const chipColor = isKycSource
    ? 'success' // KYC is always verified (100% confidence)
    : confidence !== undefined
    ? confidence >= 95
      ? 'success'
      : confidence >= 80
      ? 'info'
      : 'warning'
    : 'success';

  const chipLabel = isKycSource
    ? 'Verified'
    : confidence !== undefined 
    ? `Auto-filled (${confidence.toFixed(0)}%)` 
    : 'Auto-filled';

  const ariaLabel = isKycSource
    ? 'Verified from KYC identity data'
    : [
        'Auto-filled from document',
        confidence !== undefined && `${confidence.toFixed(0)}% confidence`,
        source && `from ${source}`,
      ]
        .filter(Boolean)
        .join(', ');

  const icon = isKycSource 
    ? <VerifiedUser sx={{ fontSize: '14px !important' }} aria-hidden="true" />
    : <AutoAwesome sx={{ fontSize: '14px !important' }} aria-hidden="true" />;

  return (
    <Tooltip title={tooltipTitle} arrow enterDelay={500}>
      <Chip
        icon={icon}
        label={chipLabel}
        size="small"
        color={chipColor}
        variant="filled"
        className={isKycSource ? 'kyc-verified-badge' : 'prefill-badge-enter'}
        role="status"
        aria-label={ariaLabel}
        sx={{
          height: 20,
          fontSize: '0.6875rem',
          fontWeight: 600,
          '& .MuiChip-label': {
            px: 1,
          },
          '& .MuiChip-icon': {
            ml: 0.5,
          },
        }}
      />
    </Tooltip>
  );
}

