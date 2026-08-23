import { Card, CardContent, CardActions, Typography, Button, Box, Collapse, IconButton } from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useState } from 'react';

type Props = {
  name: string;
  description?: string;
  category?: string | null;
  productKey?: string;
  isVerified?: boolean;
  /** True when the user's KYC submission is under review (see PRD 03 §4.2/§4.3 3-state gating model). */
  isPending?: boolean;
  onApply?: () => void;
  educationContent?: string | null;
  onExpandEducation?: () => void;
};

const FUNERAL_PRODUCT_KEYS = ['funeral_cover_tcs', 'funeral_fixed'];

export function ProductCard({
  name,
  description,
  category,
  productKey,
  isVerified = false,
  isPending = false,
  onApply,
  educationContent,
  onExpandEducation,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const isFuneralProduct = !!productKey && FUNERAL_PRODUCT_KEYS.includes(productKey);

  const handleExpand = () => {
    if (!expanded && onExpandEducation) {
      onExpandEducation();
    }
    setExpanded(!expanded);
  };

  const ctaLabel = isVerified ? 'Apply Now' : isPending ? 'Available once approved' : 'Locked until verified';

  return (
    <Card
      elevation={0}
      sx={{
        borderRadius: '18px',
        boxShadow: (t) => t.palette.surfaces.cardShadowSoft,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        p: { xs: 2.5, sm: 3 },
        transition: 'transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out',
        '&:hover': {
          transform: 'translateY(-3px)',
          boxShadow: (t) => t.palette.surfaces.cardShadowMedium,
        },
      }}
    >
      <CardContent sx={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 1.25, p: 0, '&:last-child': { pb: 0 } }}>
        {!!category && (
          <Typography sx={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.07em', textTransform: 'uppercase', color: 'text.secondary' }}>
            {category}
          </Typography>
        )}
        <Typography sx={{ fontWeight: 800, fontSize: 19, letterSpacing: '-0.01em' }}>{name}</Typography>
        {!!description && (
          <Typography noWrap title={description} sx={{ fontSize: 14, color: 'text.secondary', lineHeight: 1.55, flex: 1 }}>
            {description}
          </Typography>
        )}
      </CardContent>

      <CardActions sx={{ p: 0, pt: 2, gap: 1 }}>
        <Button
          variant={isVerified ? 'contained' : 'outlined'}
          fullWidth
          size="large"
          onClick={onApply}
          disabled={!isVerified}
          startIcon={!isVerified ? <LockOutlinedIcon sx={{ fontSize: 18 }} /> : undefined}
          sx={{
            minHeight: 48,
            ...(isVerified
              ? {}
              : {
                  borderColor: (t) => t.palette.surfaces.cardBorderStrong,
                  color: 'text.secondary',
                  '&.Mui-disabled': {
                    borderColor: (t) => t.palette.surfaces.cardBorderStrong,
                    color: 'text.secondary',
                  },
                }),
          }}
        >
          {ctaLabel}
        </Button>
        {isFuneralProduct && (
          <IconButton
            onClick={handleExpand}
            size="small"
            aria-label={expanded ? 'Hide product information' : 'Show product information'}
            sx={{
              color: 'text.secondary',
              transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.3s',
              flexShrink: 0,
            }}
          >
            <ExpandMoreIcon />
          </IconButton>
        )}
      </CardActions>

      {isFuneralProduct && (
        <Collapse in={expanded} timeout="auto" unmountOnExit>
          <Box sx={{ pt: 1.5 }}>
            <Typography variant="body2" color="text.secondary" sx={{ whiteSpace: 'pre-line', lineHeight: 1.55 }}>
              {educationContent || 'Loading product information...'}
            </Typography>
          </Box>
        </Collapse>
      )}
    </Card>
  );
}

export default ProductCard;
