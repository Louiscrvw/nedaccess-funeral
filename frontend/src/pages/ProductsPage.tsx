import { Typography, Box, Stack, Skeleton, Card, CardContent, CardActions, Button, Dialog, DialogTitle, DialogContent, DialogActions } from '@mui/material';
// import ProtectedLayout from '../components/ProtectedLayout'; // Now provided by router
import { useAuthStore } from '../app/auth';
import { ApplicationsApi, ProductsApi, ProfileApi, FormsApi } from '../lib/api';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import ProductCard from '../components/ProductCard';
import { useKycStatus } from '../hooks/useKycStatus';
import logger from '../lib/logger';
import { useLoading } from '../contexts/LoadingContext';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useState, useEffect, useRef } from 'react';

const mockProducts = [
  { key: 'loan_basic', name: 'Basic Loan', description: 'Quick loan application', requiresKyc: true },
  { key: 'loan_premium', name: 'Premium Loan', description: 'Higher limits and benefits', requiresKyc: true },
];

export function ProductsPage() {
  const setCurrentApplication = useAuthStore((s) => s.setCurrentApplication);
  const setCurrentProductKey = useAuthStore((s) => s.setCurrentProductKey);
  const navigate = useNavigate();
  const { showLoading, hideLoading } = useLoading();
  const { showWarning } = useNotificationHelpers();

  // Duplicate modal state
  const [dupOpen, setDupOpen] = useState(false);
  const [dupInfo, setDupInfo] = useState<{ applicationId: number; productName: string; status: string } | null>(null);

  // Use the custom KYC status hook
  const { isVerified, kycStatusLoading } = useKycStatus();
  
  console.log('[PRODUCTS] isVerified:', isVerified, 'loading:', kycStatusLoading);
  
  const productsQuery = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list(),
  });

  // Fetch forms for each product and filter by visibility/targetAudience
  const userRoles = (useAuthStore.getState().user?.roles || ['user']) as string[];
  const formsCacheRef = useRef<Record<string, { v: string; form: any }>>({});
  const [visibleProducts, setVisibleProducts] = useState<any[]>([]);

  useEffect(() => {
    let cancelled = false;
    async function loadFormsAndFilter() {
      const products = productsQuery.data ?? mockProducts;
      const out: any[] = [];
      const ver = (() => { try { return localStorage.getItem('formsCacheVersion') || '0'; } catch { return '0'; } })();
      for (const p of products) {
        try {
          const cached = formsCacheRef.current[p.key];
          const form = (cached && cached.v === ver) ? cached.form : (await ProductsApi.form(p.key)).data;
          formsCacheRef.current[p.key] = { v: ver, form };
          const vis = form?.visibility || {};
          const audience = form?.targetAudience || 'both';
          const canSee = (vis.user && userRoles.includes('user'))
            || (vis.agent && userRoles.includes('agent'))
            || (vis.admin && userRoles.includes('admin'))
            || (vis.ops && userRoles.includes('ops'));
          const audienceOk = !audience
            || audience === 'both'
            || (audience === 'agent' && (userRoles.includes('agent') || userRoles.includes('admin') || userRoles.includes('ops')))
            || (audience === 'user' && userRoles.includes('user'));
          if (canSee && audienceOk) {
            out.push({ ...p, form });
          }
        } catch (e) {
          // ignore forms that fail to load
        }
      }
      if (!cancelled) setVisibleProducts(out);
    }
    if (productsQuery.data) {
      loadFormsAndFilter();
    }
    return () => { cancelled = true; };
  }, [productsQuery.data]);

  // KYC status is already checked by useKycStatus hook
  // legacy profile helpers removed; KYC gating uses forms/kyc_onboarding + profile.kyc

  async function handleDuplicateOrCreate(productKey: string, productName: string) {
    try {
      // Step 1: Fetch prefill data BEFORE creating app
      let prefilledData: Record<string, any> = {};
      try {
        logger.info('PREFILL', 'Fetching prefill data before creating application', { productKey });
        const prefillResponse = await FormsApi.getPrefill(productKey);
        prefilledData = prefillResponse.data.prefilled || {};
        const appliedFields = prefillResponse.data.applied || [];
        
        logger.info('PREFILL', 'Prefill data fetched successfully', { 
          productKey, 
          fieldsCount: Object.keys(prefilledData).length,
          appliedFields 
        });
      } catch (prefillError: any) {
        // Log but don't block - allow user to fill manually
        const prefillStatus = prefillError?.response?.status;
        const prefillErrorMsg = prefillError?.response?.data?.message || prefillError?.message;
        
        logger.warn('PREFILL', 'Prefill failed, continuing with empty form', { 
          productKey, 
          status: prefillStatus,
          error: prefillErrorMsg 
        });
      }
      
      // Step 2: Create application
      logger.info('APPLICATION', 'Creating application', { productKey });
      const { data } = await ApplicationsApi.create(productKey);
      const appId = Number(data.id);
      
      logger.info('APPLICATION', 'Application created successfully', { appId, productKey });
      
      // Step 3: If we have prefilled data, patch it immediately
      if (Object.keys(prefilledData).length > 0) {
        logger.info('PREFILL', 'Saving prefilled data to application', { 
          appId, 
          fieldsCount: Object.keys(prefilledData).length 
        });
        
        // Pass prefilledData directly - patchAnswers will wrap it in { answers: ... }
        await ApplicationsApi.patchAnswers(appId, prefilledData);
        
        logger.info('PREFILL', 'Prefilled data saved successfully', { appId });
      } else {
        logger.info('PREFILL', 'No prefill data to save, proceeding with empty form', { appId });
      }
      
      // Step 4: Navigate to form
      setCurrentProductKey(productKey);
      setCurrentApplication(appId);
      navigate(`/applications/${appId}/form`);
      
    } catch (error: any) {
      if (error?.response?.status === 409 && error?.response?.data?.error === 'draft_exists_for_product') {
        // Handle duplicate draft
        const existingAppId = Number(error.response.data.details.applicationId);
        const status = 'DRAFT';
        
        logger.info('APPLICATION', 'Existing draft found', { existingAppId, productKey });
        
        setDupInfo({ applicationId: existingAppId, productName, status });
        setDupOpen(true);
        return;
      }
      
      if (error?.response?.status === 409 && error?.response?.data?.error === 'active_application_exists') {
        // Handle active application (SUBMITTED, APPROVED, etc.)
        const existingAppId = Number(error.response.data.details.applicationId);
        const status = error.response.data.details.status || 'SUBMITTED';
        
        logger.info('APPLICATION', 'Active application found', { existingAppId, productKey, status });
        
        setDupInfo({ applicationId: existingAppId, productName, status });
        setDupOpen(true);
        return;
      }
      
      // Re-throw other errors to be caught by the outer try-catch
      throw error;
    }
  }

  return (
    <Stack spacing={3}>
        <Box sx={{ textAlign: { xs: 'left', md: 'center' } }}>
          <Typography sx={{ 
            typography: { xs: 'h5', md: 'h4' }, 
            fontWeight: 700,
            background: (t) => t.palette.gradients.primary,
            backgroundClip: 'text',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            mb: 1
          }}>
            Banking Products
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ mb: 3 }}>
            Choose from Nedbank Namibia's range of banking products including loans, credit facilities, and other financial services
          </Typography>
        </Box>

        {!isVerified && !kycStatusLoading && (
          <Card sx={{ 
            background: (t) => t.palette.gradients.highlight,
            color: 'white',
            p: 3,
            textAlign: 'center',
            mb: 3
          }}>
            <Typography variant="h6" sx={{ mb: 1, fontWeight: 600 }}>
              Complete KYC Verification
            </Typography>
            <Typography variant="body2" sx={{ mb: 2, opacity: 0.9 }}>
              Please complete your KYC verification to apply for products.
            </Typography>
            <Button 
              variant="contained" 
              size="large"
              sx={{ 
                background: 'rgba(255,255,255,0.2)',
                color: 'white',
                '&:hover': {
                  background: 'rgba(255,255,255,0.3)',
                }
              }}
              onClick={() => navigate('/kyc-verify')}
            >
              Go to KYC Profile
            </Button>
          </Card>
        )}

        {kycStatusLoading && (
          <Box sx={{ textAlign: 'center', py: 4 }}>
            <Skeleton variant="rectangular" height={200} sx={{ mb: 2 }} />
            <Typography>Checking verification status...</Typography>
          </Box>
        )}

        {!kycStatusLoading && (
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)' }, gap: 3 }}>
            {(visibleProducts.length > 0 ? visibleProducts : (productsQuery.data ?? mockProducts)).map((p) => (
            <ProductCard
              key={p.key}
              name={p.name}
              description={p.description}
              productKey={p.key}
              isVerified={isVerified}
              onApply={async () => {
                logger.application('Product application started', { productKey: p.key, productName: p.name });
                
                // Show loading screen
                showLoading(`Checking existing applications...`, 'overlay', 'medium');
                setCurrentProductKey(p.key);
                try {
                  await handleDuplicateOrCreate(p.key, p.name);
                } catch (error: any) {
                    if (error?.response?.status === 422 && error?.response?.data?.error === 'profile_incomplete') {
                      const missing = error?.response?.data?.missing || [];
                      showWarning('KYC Incomplete', `Please complete KYC fields: ${missing.join(', ')}`);
                      navigate('/kyc-verify');
                      return;
                    }
                  logger.error('APP', 'Application creation failed', { productKey: p.key, error: error?.response?.data || error?.message });
                } finally {
                  hideLoading();
                }
              }}
            />
          ))}
          {productsQuery.isLoading && Array.from({ length: 2 }).map((_, i) => (
            <Card key={`sk-${i}`} sx={{ 
              background: (t) => t.palette.gradients.neutral,
              height: 200
            }}>
              <CardContent>
                <Skeleton variant="text" width="60%" height={28} />
                <Skeleton variant="text" width="90%" />
                <Skeleton variant="text" width="70%" />
              </CardContent>
              <CardActions>
                <Skeleton variant="rectangular" width={120} height={40} />
              </CardActions>
            </Card>
          ))}
          </Box>
        )}

        <Dialog open={dupOpen} onClose={() => setDupOpen(false)} fullWidth maxWidth="sm">
          <DialogTitle>
            {dupInfo?.status === 'DRAFT' ? 'Existing Draft Application' : 'Active Application Exists'}
          </DialogTitle>
          <DialogContent>
            {dupInfo?.status === 'DRAFT' ? (
              <Typography>
                You already have a draft application for <strong>{dupInfo?.productName}</strong>. 
                Would you like to continue editing it?
              </Typography>
            ) : (
              <Box>
                <Typography sx={{ mb: 2 }}>
                  You already have an active application for <strong>{dupInfo?.productName}</strong> with status: 
                  <Box component="span" sx={{ 
                    ml: 1, 
                    px: 1.5, 
                    py: 0.5, 
                    borderRadius: 1, 
                    bgcolor: dupInfo?.status === 'SUBMITTED' ? 'info.light' : 
                             dupInfo?.status === 'APPROVED' ? 'success.light' : 
                             dupInfo?.status === 'REJECTED' ? 'error.light' : 'warning.light',
                    color: dupInfo?.status === 'SUBMITTED' ? 'info.dark' : 
                           dupInfo?.status === 'APPROVED' ? 'success.dark' : 
                           dupInfo?.status === 'REJECTED' ? 'error.dark' : 'warning.dark',
                    fontWeight: 600,
                    fontSize: '0.875rem'
                  }}>
                    {dupInfo?.status}
                  </Box>
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {dupInfo?.status === 'SUBMITTED' 
                    ? 'Please wait for your application to be reviewed before starting a new one for the same product.'
                    : dupInfo?.status === 'APPROVED'
                    ? 'Your application has been approved. Contact support if you need to apply again.'
                    : 'You cannot start a new application for this product while there is an active one.'}
                </Typography>
              </Box>
            )}
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setDupOpen(false)}>Close</Button>
            {dupInfo && dupInfo.status === 'DRAFT' && (
              <Button 
                variant="contained" 
                onClick={() => { 
                  setDupOpen(false); 
                  setCurrentApplication(dupInfo.applicationId); 
                  navigate(`/applications/${dupInfo.applicationId}/form`); 
                }}
              >
                Continue Draft
              </Button>
            )}
            {dupInfo && dupInfo.status === 'SUBMITTED' && (
              <Button 
                variant="contained" 
                onClick={() => { 
                  setDupOpen(false); 
                  navigate(`/applications/${dupInfo.applicationId}/submitted`); 
                }}
              >
                View Application
              </Button>
            )}
          </DialogActions>
        </Dialog>
      </Stack>
  );
}


