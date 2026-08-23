import { Typography, Box, Stack, Skeleton, Card, CardContent, CardActions, Button, Dialog, DialogTitle, DialogContent, DialogActions, Alert, CircularProgress } from '@mui/material';
// import ProtectedLayout from '../components/ProtectedLayout'; // Now provided by router
import { useAuthStore } from '../app/auth';
import { ApplicationsApi, ProductsApi, FormsApi, FuneralApi } from '../lib/api';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import axios from 'axios';
import ProductCard from '../components/ProductCard';
import { useKycStatus } from '../hooks/useKycStatus';
import logger from '../lib/logger';
import { useLoading } from '../contexts/LoadingContext';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import { useState, useCallback } from 'react';

/** Shape of the `{ error, message, missing, details }` error body the applications/forms APIs return. */
interface ProductsApiErrorData {
  error?: string;
  message?: string;
  missing?: string[];
  details?: {
    applicationId?: number | string;
    status?: string;
  };
}

export function ProductsPage() {
  const setCurrentApplication = useAuthStore((s) => s.setCurrentApplication);
  const setCurrentProductKey = useAuthStore((s) => s.setCurrentProductKey);
  const navigate = useNavigate();
  const { showLoading, hideLoading } = useLoading();
  const { showWarning } = useNotificationHelpers();

  // Duplicate modal state
  const [dupOpen, setDupOpen] = useState(false);
  const [dupInfo, setDupInfo] = useState<{ applicationId: number; productName: string; status: string } | null>(null);

  // Funeral education content (fetched on expand, cached with 24h staleTime via local state)
  const [educationContent, setEducationContent] = useState<Record<string, string>>({});
  const fetchEducationContent = useCallback((productKey: string) => {
    if (educationContent[productKey]) return;
    FuneralApi.educationContent('1390', 'quote')
      .then(({ data }) => {
        const text = typeof data === 'string' ? data :
          (data?.content || data?.educationContent || JSON.stringify(data));
        setEducationContent(prev => ({ ...prev, [productKey]: text }));
      })
      .catch(() => {
        setEducationContent(prev => ({ ...prev, [productKey]: 'Education content not available.' }));
      });
  }, [educationContent]);

  // Use the custom KYC status hook
  const { isVerified, kycStatusLoading, kycStatusData } = useKycStatus();
  // 3-state gating model (PRD 03 §4.2/§4.3): unverified / pending review / verified.
  const isPending = kycStatusData?.kycStatus === 'PENDING';
  
  const productsQuery = useQuery({
    queryKey: ['products'],
    queryFn: () => ProductsApi.list(),
    staleTime: 0,
  });

  // Backend now handles all filtering - no frontend filtering needed!

  // KYC status is already checked by useKycStatus hook
  // legacy profile helpers removed; KYC gating uses forms/kyc_onboarding + profile.kyc

  async function handleDuplicateOrCreate(productKey: string, productName: string) {
    try {
      // Step 1: Fetch prefill data BEFORE creating app
      let prefilledData: Record<string, unknown> = {};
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
      } catch (prefillError) {
        // Log but don't block - allow user to fill manually
        const isAxiosErr = axios.isAxiosError<ProductsApiErrorData>(prefillError);
        const prefillStatus = isAxiosErr ? prefillError.response?.status : undefined;
        const prefillErrorMsg = isAxiosErr
          ? prefillError.response?.data?.message || prefillError.message
          : prefillError instanceof Error
            ? prefillError.message
            : undefined;
        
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
      
    } catch (error) {
      if (axios.isAxiosError<ProductsApiErrorData>(error)) {
        if (error.response?.status === 409 && error.response?.data?.error === 'draft_exists_for_product') {
          // Handle duplicate draft
          const existingAppId = Number(error.response.data.details?.applicationId);
          const status = 'DRAFT';

          logger.info('APPLICATION', 'Existing draft found', { existingAppId, productKey });

          setDupInfo({ applicationId: existingAppId, productName, status });
          setDupOpen(true);
          return;
        }

        if (error.response?.status === 409 && error.response?.data?.error === 'active_application_exists') {
          // Handle active application (SUBMITTED, APPROVED, etc.)
          const existingAppId = Number(error.response.data.details?.applicationId);
          const status = error.response.data.details?.status || 'SUBMITTED';

          logger.info('APPLICATION', 'Active application found', { existingAppId, productKey, status });

          setDupInfo({ applicationId: existingAppId, productName, status });
          setDupOpen(true);
          return;
        }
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
            fontWeight: 800,
            letterSpacing: '-0.02em',
            color: 'text.primary',
            mb: 0.75,
          }}>
            Banking Products
          </Typography>
          <Typography variant="body1" color="text.secondary" sx={{ mb: 3, maxWidth: '56ch', mx: { xs: 0, md: 'auto' } }}>
            Nedbank Namibia accounts, loans, credit facilities and cover — apply in one sitting once you're verified.
          </Typography>
        </Box>

        {!isVerified && !kycStatusLoading && (
          <Box
            sx={{
              bgcolor: (t) => t.palette.surfaces.warningBannerBg,
              border: '1px solid',
              borderColor: (t) => t.palette.surfaces.warningBannerBorder,
              borderRadius: '16px',
              p: { xs: 2, sm: 2.25 },
              display: 'flex',
              gap: 2,
              alignItems: 'center',
              flexWrap: 'wrap',
            }}
          >
            <Box
              sx={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                bgcolor: (t) => t.palette.surfaces.warningBannerIcon,
                color: 'common.white',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
                fontSize: 16,
                flexShrink: 0,
              }}
            >
              !
            </Box>
            <Box sx={{ flex: 1, minWidth: 220 }}>
              <Typography sx={{ fontWeight: 800, fontSize: 15 }}>
                {isPending ? 'Verification in review' : 'Complete KYC to apply'}
              </Typography>
              <Typography sx={{ fontSize: 13.5, color: (t) => t.palette.surfaces.warningBannerText, mt: 0.375 }}>
                {isPending
                  ? 'Applications open once your verification is approved — usually within one business day.'
                  : 'Verify your identity to unlock loans, cover and the other products below.'}
              </Typography>
            </Box>
            {!isPending && (
              <Button
                variant="contained"
                onClick={() => navigate('/kyc-verify')}
                sx={{ minHeight: 46, px: 2.5 }}
              >
                Verify now
              </Button>
            )}
          </Box>
        )}

        {productsQuery.data?.accreditationStatus?.error && (
          <Alert severity="warning" sx={{ mb: 1 }}>
            <strong>Some funeral products are unavailable:</strong> {productsQuery.data.accreditationStatus.error}
          </Alert>
        )}

        {kycStatusLoading && (
          <Box sx={{ textAlign: 'center', py: 4 }}>
            <Skeleton variant="rectangular" height={200} sx={{ mb: 2 }} />
            <Typography>Checking verification status...</Typography>
          </Box>
        )}

        {/* Full spinner + skeletons — only when there is no cached data at all */}
        {!kycStatusLoading && productsQuery.isLoading && (
          <Box sx={{ textAlign: 'center', py: 3 }}>
            <CircularProgress size={32} sx={{ mb: 1.5 }} />
            <Typography variant="body2" color="text.secondary">
              Checking available products and accreditation status...
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 2, mt: 3 }}>
              {Array.from({ length: 2 }).map((_, i) => (
                <Card key={`sk-${i}`} elevation={0} sx={{ borderRadius: '18px', boxShadow: (t) => t.palette.surfaces.cardShadowSoft, height: 220 }}>
                  <CardContent>
                    <Skeleton variant="text" width="40%" height={18} />
                    <Skeleton variant="text" width="60%" height={28} sx={{ mt: 1 }} />
                    <Skeleton variant="text" width="90%" />
                    <Skeleton variant="text" width="70%" />
                  </CardContent>
                  <CardActions>
                    <Skeleton variant="rectangular" width="100%" height={44} sx={{ borderRadius: '14px', mx: 2 }} />
                  </CardActions>
                </Card>
              ))}
            </Box>
          </Box>
        )}

        {/* Error state — only when idle and failed */}
        {!kycStatusLoading && productsQuery.isError && !productsQuery.isFetching && (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => productsQuery.refetch()}>
                Retry
              </Button>
            }
          >
            Failed to load available products. Click Retry, or log out and back in if the problem persists.
          </Alert>
        )}

        {/* Product grid — shown whenever cached data exists; never hidden during background refetch */}
        {!kycStatusLoading && !productsQuery.isLoading && (
          <>
            {productsQuery.isFetching && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                <CircularProgress size={14} />
                <Typography variant="caption" color="text.secondary">
                  Checking accreditation status...
                </Typography>
              </Box>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 2 }}>
              {(productsQuery.data?.products ?? []).map((p) => (
                <ProductCard
                  key={p.key}
                  name={p.name}
                  description={p.description}
                  category={p.category}
                  productKey={p.key}
                  isVerified={isVerified}
                  isPending={isPending}
                  educationContent={educationContent[p.key] || null}
                  onExpandEducation={() => fetchEducationContent(p.key)}
                  onApply={async () => {
                    logger.application('Product application started', { productKey: p.key, productName: p.name });

                    showLoading(`Checking existing applications...`, 'overlay', 'medium');
                    setCurrentProductKey(p.key);
                    try {
                      await handleDuplicateOrCreate(p.key, p.name);
                    } catch (error) {
                      const isAxiosErr = axios.isAxiosError<ProductsApiErrorData>(error);
                      if (isAxiosErr && error.response?.status === 422 && error.response?.data?.error === 'profile_incomplete') {
                        const missing = error.response?.data?.missing || [];
                        showWarning('KYC Incomplete', `Please complete KYC fields: ${missing.join(', ')}`);
                        navigate('/kyc-verify');
                        return;
                      }
                      logger.error('APP', 'Application creation failed', {
                        productKey: p.key,
                        error: isAxiosErr ? error.response?.data ?? error.message : error instanceof Error ? error.message : error,
                      });
                    } finally {
                      hideLoading();
                    }
                  }}
                />
              ))}
            </Box>
          </>
        )}

        <Dialog open={dupOpen} onClose={() => setDupOpen(false)} fullWidth maxWidth="sm">
          <DialogTitle>
            {['DRAFT', 'APPLICATION'].includes(dupInfo?.status || '') ? 'Existing Draft Application' : 'Active Application Exists'}
          </DialogTitle>
          <DialogContent>
            {['DRAFT', 'APPLICATION'].includes(dupInfo?.status || '') ? (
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
                             dupInfo?.status === 'CREDIT_DECLINED' ? 'error.light' : 'warning.light',
                    color: dupInfo?.status === 'SUBMITTED' ? 'info.dark' : 
                           dupInfo?.status === 'APPROVED' ? 'success.dark' : 
                           dupInfo?.status === 'CREDIT_DECLINED' ? 'error.dark' : 'warning.dark',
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
            {dupInfo && ['DRAFT', 'APPLICATION'].includes(dupInfo.status) && (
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
                  navigate(`/applications/${dupInfo.applicationId}/${dupInfo.status.toLowerCase()}`); 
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


