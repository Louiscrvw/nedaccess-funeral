import { Card, CardContent, CardActions, Typography, Button, Box, Chip, Collapse, IconButton } from '@mui/material';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import CreditCardIcon from '@mui/icons-material/CreditCard';
import BusinessIcon from '@mui/icons-material/Business';
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { useState } from 'react';

type Props = {
  name: string;
  description?: string;
  productKey?: string;
  isVerified?: boolean;
  onApply?: () => void;
  educationContent?: string | null;
  onExpandEducation?: () => void;
};

const getProductIcon = (productKey?: string) => {
  switch (productKey) {
    case 'personal_loan':
      return <CreditCardIcon sx={{ fontSize: 40, opacity: 0.7 }} />;
    case 'business_loan':
      return <BusinessIcon sx={{ fontSize: 40, opacity: 0.7 }} />;
    default:
      return <AccountBalanceIcon sx={{ fontSize: 40, opacity: 0.7 }} />;
  }
};

const getProductGradient = (_productKey?: string, isVerified?: boolean) => {
  return (t: any) => (isVerified ? t.palette.gradients.info : t.palette.gradients.neutral);
};

export function ProductCard({ name, description, productKey, isVerified = false, onApply, educationContent, onExpandEducation }: Props) {
  const gradient = getProductGradient(productKey, isVerified);
  const icon = getProductIcon(productKey);
  const [expanded, setExpanded] = useState(false);
  
  const handleExpand = () => {
    if (!expanded && onExpandEducation) {
      onExpandEducation();
    }
    setExpanded(!expanded);
  };
  
  return (
    <Card sx={{ 
      background: gradient as any,
      color: isVerified ? 'common.white' : 'text.primary',
      position: 'relative',
      overflow: 'hidden',
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      transition: 'transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out',
      '&:hover': {
        transform: 'translateY(-4px)',
        boxShadow: 6,
      }
    }}>
      <Box sx={{ 
        position: 'absolute', 
        top: -20, 
        right: -20, 
        width: 100, 
        height: 100, 
        borderRadius: '50%', 
        background: isVerified ? 'rgba(255,255,255,0.1)' : 'rgba(255,255,255,0.3)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
      }}>
        {icon}
      </Box>
      
      <CardContent sx={{ position: 'relative', zIndex: 1, flex: 1, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, flex: 1 }}>
            {name}
          </Typography>
          {!isVerified && (
            <Chip 
              size="small" 
              label="Verification Required" 
              sx={{ 
                background: 'rgba(255,255,255,0.2)',
                color: 'common.white',
                fontSize: '0.75rem'
              }} 
            />
          )}
        </Box>
        
        {!!description && (
          <Typography 
            variant="body2" 
            sx={{ 
              opacity: isVerified ? 0.9 : 0.8,
              mb: 2,
              flex: 1
            }}
          >
            {description}
          </Typography>
        )}
        
        {isVerified && (
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <VerifiedUserIcon sx={{ fontSize: 16, mr: 0.5, opacity: 0.8 }} />
            <Typography variant="caption" sx={{ opacity: 0.8 }}>
              Identity verified
            </Typography>
          </Box>
        )}
      </CardContent>
      
      <CardActions sx={{ position: 'relative', zIndex: 1, p: 2, pt: 0 }}>
        <Button 
          variant={isVerified ? "contained" : "outlined"}
          fullWidth
          size="large"
          onClick={onApply}
          disabled={!isVerified}
          sx={{ 
            background: isVerified ? 'rgba(255,255,255,0.2)' : 'transparent',
            color: isVerified ? 'common.white' : 'text.primary',
            borderColor: isVerified ? 'rgba(255,255,255,0.3)' : 'text.primary',
            '&:hover': {
              background: isVerified ? 'rgba(255,255,255,0.3)' : 'action.hover',
            },
            '&:disabled': {
              background: 'rgba(255,255,255,0.1)',
              color: 'rgba(255,255,255,0.5)',
            }
          }}
        >
          {isVerified ? 'Apply Now' : 'Complete Verification First'}
        </Button>
        {(productKey === 'funeral_cover_tcs' || productKey === 'funeral_fixed') && (
          <IconButton
            onClick={handleExpand}
            size="small"
            sx={{
              color: isVerified ? 'common.white' : 'text.primary',
              transform: expanded ? 'rotate(180deg)' : 'rotate(0deg)',
              transition: 'transform 0.3s',
            }}
          >
            <ExpandMoreIcon />
          </IconButton>
        )}
      </CardActions>

      {(productKey === 'funeral_cover_tcs' || productKey === 'funeral_fixed') && (
        <Collapse in={expanded} timeout="auto" unmountOnExit>
          <Box sx={{ px: 2, pb: 2 }}>
            <Typography variant="body2" sx={{ opacity: 0.85, whiteSpace: 'pre-line' }}>
              {educationContent || 'Loading product information...'}
            </Typography>
          </Box>
        </Collapse>
      )}
    </Card>
  );
}

export default ProductCard;


