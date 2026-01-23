import { useState, useEffect, type FC, type ReactNode, type ChangeEvent, type FormEvent, type MouseEvent, type KeyboardEvent, type ChangeEventHandler } from 'react';
import { 
  Typography, 
  Button, 
  Box, 
  Chip, 
  Skeleton, 
  Avatar,
  Paper,
  Divider,
  LinearProgress,
  List,
  ListItem,
  ListItemIcon,
  Stack,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Snackbar,
  Alert,
  CircularProgress
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
// import ProtectedLayout from '../components/ProtectedLayout'; // Now provided by router
import { useAuthStore } from '../app/auth';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApplicationsApi, ProfileApi, type ApplicationsResponse, type CompleteProfileResponse } from '../lib/api';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';
import { formatDateDMY, formatDateTimeDMY } from '../lib/date';
import { useKycStatus } from '../hooks/useKycStatus';
import logger from '../lib/logger';

import PersonIcon from '@mui/icons-material/Person';
import AssignmentIcon from '@mui/icons-material/Assignment';
import EditIcon from '@mui/icons-material/Edit';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PendingIcon from '@mui/icons-material/Pending';
import WarningIcon from '@mui/icons-material/Warning';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import AddIcon from '@mui/icons-material/Add';
import SecurityIcon from '@mui/icons-material/Security';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import CancelIcon from '@mui/icons-material/Cancel';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';

export function DashboardPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();

  // Cancel dialog state
  const [cancelDialog, setCancelDialog] = useState<{ open: boolean; applicationId: number | null }>({
    open: false,
    applicationId: null,
  });
  const [isCancelling, setIsCancelling] = useState(false);
  const [snackbar, setSnackbar] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({
    open: false,
    message: '',
    severity: 'success',
  });
  
  // Fetch draft applications
  const { data: draftsData, isLoading: draftsLoading, error: draftsError } = useQuery<ApplicationsResponse>({
    queryKey: ['draftApplications'],
    queryFn: async () => {
      const { data } = await ApplicationsApi.getDrafts();
      return data;
    },
    refetchOnWindowFocus: false,
    refetchOnMount: true,
    refetchOnReconnect: false,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });

  // Use the custom KYC status hook
  const { kycStatusData, kycStatusLoading, isVerified, verificationStatus } = useKycStatus();

  // Fetch KYC profile details when user is logged in
  // Note: Always enabled when user exists - backend returns empty/404 if not verified
  // This fixes race condition where isVerified might be undefined initially
  const { data: kycProfileData, isLoading: kycProfileLoading, error: kycProfileError } = useQuery<CompleteProfileResponse>({
    queryKey: ['kycProfile', user?.id],
    queryFn: async () => {
      logger.debug('DASHBOARD', 'Fetching KYC profile', { userId: user?.id, isVerified });
      try {
        const { data } = await ProfileApi.getComplete();
        logger.debug('DASHBOARD', 'Profile fetched successfully', { 
          userId: data.user?.id,
          hasIdentity: !!data.identity,
          hasContact: !!data.contact,
          addressCount: data.addresses?.length || 0
        });
        return data as CompleteProfileResponse;
      } catch (normalizedErr: any) {
        // Fallback to legacy endpoint
        logger.warn('DASHBOARD', 'Normalized API failed, using legacy', { error: normalizedErr?.message });
        
        const { data: legacyProfile } = await ProfileApi.get();
        
        // Parse kyc_data JSON string if it exists
        let parsedKycData: any = {};
        if (legacyProfile.profile?.kyc_data && typeof legacyProfile.profile.kyc_data === 'string') {
          try {
            parsedKycData = JSON.parse(legacyProfile.profile.kyc_data);
            console.log('[DASHBOARD] Parsed KYC Data:', parsedKycData);
          } catch (parseError) {
            logger.error('DASHBOARD', 'Failed to parse kyc_data JSON', { error: parseError });
          }
        }
        
        // Convert legacy format to CompleteProfileResponse format
        const mockCompleteProfile: CompleteProfileResponse = {
          user: {
            id: String(legacyProfile.id),
            email: legacyProfile.email,
            cellPhone: legacyProfile.cellPhone || null,
            roles: ['user'], // Default role
            kycStatus: 'NONE', // Will be updated by useKycStatus hook
            kycPassedAt: null,
            kycValidUntil: null,
            emailVerifiedAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          },
          identity: (parsedKycData && Object.keys(parsedKycData).length > 0) ? {
            id: '0', // Mock ID for legacy data (string)
            title: parsedKycData.title || undefined,
            first_name: parsedKycData.first_name || parsedKycData.firstName || '',
            middle_name: parsedKycData.middle_name || parsedKycData.middleName || parsedKycData.middle_names || undefined,
            last_name: parsedKycData.last_name || parsedKycData.lastName || parsedKycData.surname || '',
            date_of_birth: parsedKycData.date_of_birth || parsedKycData.dateOfBirth || '',
            sex: parsedKycData.sex || parsedKycData.gender || 'Other',
            nationality: parsedKycData.nationality || 'ZA',
            id_type: parsedKycData.id_type || parsedKycData.idType || 'ID_CARD',
            id_number: parsedKycData.id_number || parsedKycData.idNumber || '',
            verification_source: 'AGENT', // Default to AGENT for legacy data
            verified_at: new Date().toISOString(),
            confidence_score: undefined,
            created_at: new Date().toISOString(), // Mock timestamps
            updated_at: new Date().toISOString()
          } : null,
          contact: null,
          addresses: [],
          employment: null
        };
        
        logger.debug('DASHBOARD', 'Profile fetched from legacy endpoint', { 
          userId: mockCompleteProfile.user?.id,
          hasIdentity: !!mockCompleteProfile.identity
        });
        
        console.log('[DASHBOARD] Final identity object:', mockCompleteProfile.identity);
        
        return mockCompleteProfile;
      }
    },
    enabled: !!user?.id, // Fetch whenever user is logged in
    refetchOnWindowFocus: true, // Refetch when window gains focus
    refetchOnMount: true,
    refetchOnReconnect: true,
    staleTime: 0, // Always treat as stale - fetch fresh data
    gcTime: 1 * 60 * 1000, // Keep in cache for 1 minute
  });

  // Debug logging for KYC profile query
  useEffect(() => {
    logger.debug('DASHBOARD', 'Profile Query State', {
      hasUser: !!user,
      userId: user?.id,
      queryEnabled: !!user?.id,
      isLoading: kycProfileLoading,
      hasData: !!kycProfileData,
      hasError: !!kycProfileError,
      hasIdentity: !!kycProfileData?.identity,
      hasContact: !!kycProfileData?.contact,
      addressCount: kycProfileData?.addresses?.length || 0
    });
    
    console.log('[DASHBOARD] kycProfileData changed:', kycProfileData);
  }, [user, kycProfileLoading, kycProfileData, kycProfileError]);

  const draftApplications = draftsData?.items || [];

  // Cancel handlers
  const handleCancelClick = (applicationId: number) => {
    setCancelDialog({ open: true, applicationId });
  };

  const handleCancelConfirm = async () => {
    if (!cancelDialog.applicationId) return;

    setIsCancelling(true);
    try {
      await ApplicationsApi.cancel(cancelDialog.applicationId);

      setSnackbar({
        open: true,
        message: 'Application cancelled successfully',
        severity: 'success',
      });

      setCancelDialog({ open: false, applicationId: null });

      // Refresh application data
      queryClient.invalidateQueries({ queryKey: ['draftApplications'] });
      queryClient.invalidateQueries({ queryKey: ['applications'] });
    } catch (error: any) {
      setSnackbar({
        open: true,
        message: error.response?.data?.message || 'Failed to cancel application',
        severity: 'error',
      });
    } finally {
      setIsCancelling(false);
    }
  };

  const handleCancelDialogClose = () => {
    if (!isCancelling) {
      setCancelDialog({ open: false, applicationId: null });
    }
  };

  // Fetch submitted applications count for summary card
  const { data: submittedData } = useQuery<ApplicationsResponse>({
    queryKey: ['submittedApplicationsSummary'],
    queryFn: async () => {
      const { data } = await ApplicationsApi.list('SUBMITTED', 1, 6);
      return data;
    },
    refetchOnWindowFocus: false,
    staleTime: 5 * 60 * 1000,
  });
  const submittedItems = submittedData?.items || [];

  // Fetch applications with offers
  const { data: offeredApps } = useQuery<ApplicationsResponse>({
    queryKey: ['offeredApplications'],
    queryFn: async () => {
      const { data } = await ApplicationsApi.list('OFFERED', 1, 10);
      return data;
    },
    refetchOnWindowFocus: true,
    staleTime: 1 * 60 * 1000, // 1 minute
  });
  const offeredItems = offeredApps?.items || [];

  // Determine verification status from KYC status data
  const verificationProgress = isVerified ? 100 : 0;
  const hasFailed = false; // The API only returns verified: true/false, no failure state

  // Check if user has any applications at all (new user check)
  const totalApplicationCount = (draftsData?.items?.length || 0) + (submittedData?.items?.length || 0) + (offeredApps?.items?.length || 0);
  const isNewUser = totalApplicationCount === 0;

  return (
    <Box sx={{ maxWidth: { xs: '100%', lg: 1200 }, width: '100%', mx: 'auto', p: { xs: 2, sm: 3 } }}>
        {/* Header Section */}
        <Box sx={{ mb: 4 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Box>
          <Typography sx={{ 
                typography: { xs: 'h4', md: 'h3' }, 
            fontWeight: 700,
            background: (t) => t.palette.gradients.primary,
            backgroundClip: 'text',
            WebkitBackgroundClip: 'text',
            WebkitTextFillColor: 'transparent',
            mb: 1
          }}>
                Dashboard
              </Typography>
          <Typography variant="h6" color="text.secondary">
            Welcome back{
              (() => {
                // Try normalized structure first, then legacy flat structure
                const identity = kycProfileData?.identity;
                if (identity?.first_name) return `, ${String(identity.first_name).split(' ')[0]}`;
                
                const kyc = (kycProfileData as any)?.kyc;
                if (kyc?.first_names || kyc?.first_name) {
                  const name = kyc.first_names || kyc.first_name;
                  return `, ${String(name).split(' ')[0]}`;
                }
                
                if (user?.kyc?.first_names) return `, ${String(user.kyc.first_names).split(' ')[0]}`;
                return user?.email ? `, ${user.email.split('@')[0]}` : '';
              })()
            }
          </Typography>
            </Box>
          </Box>
        </Box>

      

      {/* Offer Notification Banner */}
      {offeredItems.length > 0 && (
        <Paper sx={{ p: 3, mb: 3, background: (t) => t.palette.gradients.success, color: 'white', border: '2px solid', borderColor: 'success.dark' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <LocalOfferIcon sx={{ color: 'white', fontSize: 32 }} />
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                  🎉 You have {offeredItems.length} {offeredItems.length === 1 ? 'offer' : 'offers'} waiting!
                </Typography>
                <Typography variant="body2" sx={{ opacity: 0.9 }}>
                  {offeredItems.length === 1 
                    ? `Your ${offeredItems[0].product_name} application has been approved with an offer.`
                    : 'Multiple applications have been approved. Review and respond to your offers.'
                  }
                </Typography>
              </Box>
            </Box>
            <Button
              variant="contained"
              onClick={() => navigate(`/applications/${offeredItems[0].id}/${offeredItems[0].status.toLowerCase()}`)}
              sx={{
                bgcolor: 'rgba(255,255,255,0.15)',
                color: 'white',
                '&:hover': { bgcolor: 'rgba(255,255,255,0.25)' }
              }}
            >
              View Offer
            </Button>
          </Box>
        </Paper>
      )}

      {/* Verified prompt to apply for products - only show for new users with no applications */}
      {isVerified && isNewUser && (
        <Paper sx={{ p: 3, mb: 3, background: (t) => t.palette.gradients.success, color: 'white' }}>
          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <AccountBalanceIcon sx={{ color: 'white' }} />
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.3 }}>You're verified! You can now apply for Nedbank Namibia banking products.</Typography>
                <Typography variant="body2" sx={{ opacity: 0.9 }}>Browse our loans, credit facilities, and other financial products.</Typography>
              </Box>
            </Box>
            <Button
              variant="contained"
              onClick={() => navigate('/products')}
              sx={{
                bgcolor: 'rgba(255,255,255,0.15)',
                color: 'white',
                '&:hover': { bgcolor: 'rgba(255,255,255,0.25)' }
              }}
            >
              Browse Products
            </Button>
          </Box>
        </Paper>
      )}

        {/* Main Dashboard Grid */}
        <Box sx={{ 
          display: 'grid', 
          gridTemplateColumns: { xs: '1fr', md: 'repeat(3, 1fr)' }, 
          gap: 3,
          mb: 4
        }}>
          {/* User Profile Section */}
          <Paper sx={{ p: 3, height: '100%', background: (t) => t.palette.gradients.primary, color: 'white' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 3 }}>
              <Avatar 
                sx={{ 
                  width: 60, 
                  height: 60, 
                  mr: 2,
                  bgcolor: 'rgba(255,255,255,0.2)',
                  fontSize: '1.5rem'
                }}
              >
                {/* Get first letter of name from identity or email */}
                {(() => {
                  const identity = kycProfileData?.identity;
                  if (identity?.first_name) return String(identity.first_name)[0]?.toUpperCase();
                  
                  const kyc = (kycProfileData as any)?.kyc;
                  if (kyc?.first_names || kyc?.first_name) {
                    const name = kyc.first_names || kyc.first_name;
                    return String(name)[0]?.toUpperCase();
                  }
                  
                  if (user?.kyc?.first_names) return String(user.kyc.first_names)[0]?.toUpperCase();
                  return user?.email ? String(user.email)[0]?.toUpperCase() : 'U';
                })()}
              </Avatar>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {/* Get full name from normalized identity or legacy kyc */}
                  {(() => {
                    const identity = kycProfileData?.identity;
                    if (identity?.first_name || identity?.last_name) {
                      return `${identity.first_name ?? ''} ${identity.last_name ?? ''}`.trim() || (user?.email ? user.email.split('@')[0] : 'User');
                    }
                    
                    const kyc = (kycProfileData as any)?.kyc;
                    if (kyc?.first_names || kyc?.surname || kyc?.first_name || kyc?.last_name) {
                      const firstName = kyc.first_names || kyc.first_name || '';
                      const lastName = kyc.surname || kyc.last_name || '';
                      return `${firstName} ${lastName}`.trim() || (user?.email ? user.email.split('@')[0] : 'User');
                    }
                    
                    if (user?.kyc?.first_names || user?.kyc?.surname) {
                      return `${user.kyc.first_names ?? ''} ${user.kyc.surname ?? ''}`.trim();
                    }
                    
                    return user?.email ? user.email.split('@')[0] : 'User';
                  })()}
                </Typography>
                <Typography variant="body2" sx={{ opacity: 0.9 }}>
                  {/* Get ID info from identity or kyc */}
                  {(() => {
                    const identity = kycProfileData?.identity;
                    if (identity?.id_number) return `${identity.id_type || 'ID'} • ${identity.id_number}`;
                    
                    const kyc = (kycProfileData as any)?.kyc;
                    if (kyc?.id_number) return `${kyc?.id_type || 'ID'} • ${kyc.id_number}`;
                    
                    return user?.email || 'No email provided';
                  })()}
                </Typography>
              </Box>
            </Box>
            
            <Divider sx={{ borderColor: 'rgba(255,255,255,0.2)', mb: 2 }} />
            
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <Box sx={{ display: 'flex', alignItems: 'center' }}>
                {kycStatusLoading ? (
                  <Skeleton variant="circular" width={20} height={20} sx={{ mr: 1 }} />
                ) : isVerified ? (
                  <CheckCircleIcon color="success" sx={{ mr: 1 }} />
                ) : hasFailed ? (
                  <WarningIcon color="error" sx={{ mr: 1 }} />
                ) : (
                  <PendingIcon color="warning" sx={{ mr: 1 }} />
                )}
                <Typography variant="body2">
                  {kycStatusLoading 
                    ? 'Loading...' 
                    : isVerified 
                      ? 'Verified' 
                      : hasFailed
                        ? 'Verification Failed'
                        : 'Pending Verification'
                  }
                </Typography>
              </Box>
              <Chip 
                label={kycStatusLoading 
                  ? 'Loading...' 
                  : isVerified 
                    ? 'Active' 
                    : hasFailed
                      ? 'Failed'
                      : 'Incomplete'
                } 
                size="small" 
                sx={{ 
                  bgcolor: kycStatusLoading 
                    ? 'rgba(255,255,255,0.1)' 
                    : isVerified 
                      ? (t) => t.palette.success.main + '33'
                      : hasFailed
                        ? (t) => t.palette.error.main + '33'
                        : (t) => t.palette.warning.main + '33',
                  color: 'white',
                  border: '1px solid rgba(255,255,255,0.3)'
                }} 
              />
            </Box>
            
            {/* Additional Profile Details for Verified Users (from normalized endpoint) */}
            {(() => {
              const identity = kycProfileData?.identity;
              if (!identity) return null;

              const dob = identity.date_of_birth;
              const gender = identity.sex;
              const country = identity.nationality;
              const verifiedAt = identity.verified_at;

              return (
              <>
                <Divider sx={{ borderColor: 'rgba(255,255,255,0.2)', my: 2 }} />
                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                  <Box>
                    <Typography variant="caption" sx={{ opacity: 0.7, display: 'block' }}>
                      Date of Birth
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                      {dob ? formatDateDMY(dob) : '-'}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ opacity: 0.7, display: 'block' }}>
                      Country
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                      {country || '-'}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ opacity: 0.7, display: 'block' }}>
                      Gender
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                      {gender || '-'}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" sx={{ opacity: 0.7, display: 'block' }}>
                      Verified
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                      {verifiedAt ? formatDateDMY(verifiedAt) : '-'}
                    </Typography>
                  </Box>
                </Box>
              </>
              );
            })()}
          </Paper>

          {/* Verification Status Widget */}
          <Paper sx={{ p: 3, height: '100%' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
              <SecurityIcon sx={{ color: isVerified ? 'success.main' : 'warning.main', mr: 1 }} />
              <Typography variant="h6" sx={{ fontWeight: 600 }}>
                Identity Verification
              </Typography>
            </Box>
            
            {kycStatusLoading ? (
              <Box sx={{ mb: 2 }}>
                <Skeleton variant="text" width="60%" height={20} />
                <Skeleton variant="rectangular" height={8} sx={{ borderRadius: 4, mt: 1 }} />
              </Box>
            ) : (
              <Box sx={{ mb: 2 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                  <Typography variant="body2" color="text.secondary">
                    Verification Status
                  </Typography>
                  <Chip 
                    label={verificationStatus.replace('_', ' ')} 
                    size="small"
                    color={isVerified ? 'success' : hasFailed ? 'error' : 'warning'}
                    variant="outlined"
                  />
                </Box>
                <LinearProgress 
                  variant="determinate" 
                  value={verificationProgress} 
                  sx={{ 
                    height: 8, 
                    borderRadius: 4,
                    bgcolor: 'action.hover',
                                      '& .MuiLinearProgress-bar': {
                    bgcolor: (theme) => (isVerified ? theme.palette.success.main : hasFailed ? theme.palette.error.main : theme.palette.warning.main)
                  }
                  }} 
                />
              </Box>
            )}
            
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {kycStatusLoading 
                ? 'Loading verification status...'
                : isVerified 
                  ? `Your identity has been successfully verified${kycStatusData?.lastPassedAt ? ` on ${formatDateDMY(kycStatusData.lastPassedAt)}` : ''}. You can now apply for Nedbank Namibia banking products.`
                  : (kycStatusData?.kycStatus === 'PASSED' && !kycStatusData?.hasIdentity)
                    ? 'Your verification status shows as passed, but identity data is missing. Please retry verification.'
                    : hasFailed
                      ? 'Verification failed. Please try again with clearer documents.'
                      : 'Complete your identity verification to access all banking services.'
              }
            </Typography>
            
            <Button
              variant={isVerified ? "outlined" : "contained"}
              fullWidth
              onClick={() => {
                // Allow retry if PASSED but no identity (orphaned state)
                const canRetryKyc = kycStatusData?.kycStatus === 'PASSED' && !kycStatusData?.hasIdentity;
                navigate(isVerified ? '/vault' : '/kyc-verify');
              }}
              sx={{
                ...(isVerified ? {
                  borderColor: 'success.main',
                  color: 'success.main',
                  '&:hover': {
                    borderColor: 'success.dark',
                    backgroundColor: (t) => t.palette.success.light,
                  }
                } : (kycStatusData?.kycStatus === 'PASSED' && !kycStatusData?.hasIdentity) ? {
                  background: (t) => t.palette.gradients.warning,
                  '&:hover': {
                    background: (t) => t.palette.gradients.warning,
                  }
                } : {
                  background: (t) => t.palette.gradients.warning,
                  '&:hover': {
                    background: (t) => t.palette.gradients.warning,
                  }
                })
              }}
            >
              {isVerified 
                ? 'View Certificate' 
                : (kycStatusData?.kycStatus === 'PASSED' && !kycStatusData?.hasIdentity)
                  ? 'Retry Verification'
                  : 'Complete Verification'
              }
            </Button>
          </Paper>

          {/* Applications Overview */}
          {/* <Paper sx={{ p: 3, height: '100%' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
              <AccountBalanceIcon sx={{ color: '#2196f3', mr: 1 }} />
              <Typography variant="h6" sx={{ fontWeight: 600 }}>
                Applications
              </Typography>
            </Box>
            
            <Box sx={{ textAlign: 'center', mb: 2 }}>
              <Typography variant="h3" sx={{ fontWeight: 700, color: '#2196f3' }}>
                {draftsLoading ? '...' : draftApplications.length}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {draftApplications.length === 1 ? 'Draft Application' : 'Draft Applications'}
              </Typography>
            </Box>
            
            <Button
              variant="contained"
              fullWidth
              startIcon={<AddIcon />}
              onClick={() => navigate('/products')}
              sx={{
                background: 'linear-gradient(135deg, #2196f3 0%, #1976d2 100%)',
                '&:hover': {
                  background: 'linear-gradient(135deg, #1976d2 0%, #1565c0 100%)',
                }
              }}
            >
              New Application
            </Button>
          </Paper> */}

          {/* Submitted Applications Summary (render only when some exist) */}
          {submittedItems.length > 0 && (
            <Paper sx={{ p: 3, height: '100%' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
                <AccountBalanceIcon sx={{ color: 'primary.main', mr: 1 }} />
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  Submitted Applications
                </Typography>
              </Box>
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr', gap: 1.5 }}>
                {submittedItems.slice(0, 3).map((app: any) => (
                  <Box key={app.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {app.product_name ?? app.product_key ?? `Application #${app.id}`}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        {formatDateTimeDMY(app.updated_at || app.created_at)}
                      </Typography>
                    </Box>
                    <Chip size="small" label={getStatusLabel(app.status)} color={getStatusColor(app.status)} variant="outlined" />
                  </Box>
                ))}
              </Box>
              <Box sx={{ mt: 2, display: 'flex', gap: 1 }}>
                <Button variant="contained" fullWidth onClick={() => navigate('/applications/submitted')}>
                  View All
                </Button>
              </Box>
            </Paper>
          )}
        </Box>

        {/* Draft Applications Section */}
        {draftApplications.length > 0 && (
          <Box sx={{ mt: 4 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
              <Typography variant="h5" sx={{ fontWeight: 600 }}>
                Recent Applications
              </Typography>
              <Button 
                variant="outlined" 
                size="small"
                onClick={() => navigate('/products')}
                startIcon={<AddIcon />}
              >
                New Application
              </Button>
            </Box>
            
            <Paper sx={{ overflow: 'hidden' }}>
              <List sx={{ p: 0 }}>
                {draftApplications.map((draft, index) => (
                  <ListItem 
                    key={draft.id}
                    sx={{ 
                      borderBottom: index < draftApplications.length - 1 ? '1px solid' : 'none',
                      borderColor: 'divider',
                      '&:hover': {
                        bgcolor: 'action.hover'
                      }
                    }}
                  >
                    <ListItemIcon>
                      <AssignmentIcon sx={{ color: 'primary.main' }} />
                    </ListItemIcon>
                    <Box sx={{ flex: 1 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                          {draft.product_name}
                        </Typography>
                        <Chip 
                          label={draft.status} 
                          size="small" 
                          color="warning" 
                          variant="outlined"
                        />
                      </Box>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                        {draft.product_short_description}
                      </Typography>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <AccessTimeIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
                        <Typography variant="caption" color="text.secondary">
                          Last updated: {formatDate(draft.updated_at)}
                        </Typography>
                      </Box>
                    </Box>
                    <Stack direction="row" spacing={1} sx={{ ml: 'auto' }}>
                      <Tooltip title="Cancel Application">
                        <IconButton
                          size="small"
                          color="error"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCancelClick(Number(draft.id));
                          }}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Button 
                        variant="contained" 
                        size="small"
                        startIcon={<EditIcon />}
                        onClick={() => navigate(`/applications/${draft.id}/form`)}
                        sx={{ 
                          background: (t) => t.palette.gradients.primary,
                          '&:hover': {
                            background: (t) => t.palette.gradients.primary,
                          }
                        }}
                      >
                        Continue
                      </Button>
                    </Stack>
                  </ListItem>
                ))}
              </List>
            </Paper>
          </Box>
        )}

        {/* Loading state for drafts */}
        {draftsLoading && (
          <Box sx={{ mt: 4 }}>
            <Typography variant="h5" sx={{ mb: 2, fontWeight: 600 }}>
              Recent Applications
            </Typography>
            <Paper sx={{ p: 2 }}>
              {[1, 2, 3].map((i) => (
                <Box key={i} sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
                  <Skeleton variant="circular" width={40} height={40} sx={{ mr: 2 }} />
                  <Box sx={{ flexGrow: 1 }}>
                    <Skeleton variant="text" width="60%" />
                    <Skeleton variant="text" width="40%" />
                  </Box>
                  <Skeleton variant="rectangular" width={100} height={32} />
                </Box>
              ))}
            </Paper>
          </Box>
        )}

        {/* Error state for drafts */}
        {draftsError && (
          <Box sx={{ mt: 4 }}>
            <Typography variant="h5" sx={{ mb: 2, fontWeight: 600 }}>
              Recent Applications
            </Typography>
            <Paper sx={{ p: 3, bgcolor: 'error.light', color: 'error.contrastText' }}>
              <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <WarningIcon sx={{ mr: 1 }} />
                <Typography variant="body2">
                  Failed to load draft applications. Please try again later.
                </Typography>
              </Box>
            </Paper>
          </Box>
        )}

        {/* Quick Actions Section */}
        <Box sx={{ mt: 4 }}>
          <Typography variant="h5" sx={{ mb: 3, fontWeight: 600 }}>
            Quick Actions
          </Typography>
          <Box sx={{ 
            display: 'grid', 
            gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, 
            gap: 2 
          }}>
            <Paper 
              sx={{ 
                p: 3, 
                textAlign: 'center', 
                cursor: 'pointer',
                transition: 'all 0.2s ease-in-out',
                '&:hover': {
                  transform: 'translateY(-2px)',
                  boxShadow: 3,
              }
            }}
            onClick={() => navigate('/products')}
          >
              <AccountBalanceIcon sx={{ fontSize: 40, color: 'primary.main', mb: 1 }} />
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
            Browse Products
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Explore our financial products
              </Typography>
            </Paper>
            

            <Paper 
            sx={{ 
                p: 3, 
                textAlign: 'center', 
                cursor: 'pointer',
                transition: 'all 0.2s ease-in-out',
              '&:hover': {
                  transform: 'translateY(-2px)',
                  boxShadow: 3,
              }
            }}
            onClick={() => navigate('/vault')}
          >
              <SecurityIcon sx={{ fontSize: 40, color: isVerified ? 'success.main' : 'warning.main', mb: 1 }} />
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
                {isVerified ? 'View Certificate' : 'Complete KYC'}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {isVerified ? 'Download your verification certificate' : 'Verify your identity'}
              </Typography>
            </Paper>
            
            <Paper 
              sx={{ 
                p: 3, 
                textAlign: 'center', 
                cursor: 'pointer',
                transition: 'all 0.2s ease-in-out',
                '&:hover': {
                  transform: 'translateY(-2px)',
                  boxShadow: 3,
                }
              }}
              onClick={() => navigate('/profile')}
            >
              <PersonIcon sx={{ fontSize: 40, color: 'error.main', mb: 1 }} />
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
                Profile Settings
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Manage your account settings
              </Typography>
            </Paper>
          </Box>
        </Box>

        {/* Cancel Confirmation Dialog */}
        <Dialog
          open={cancelDialog.open}
          onClose={handleCancelDialogClose}
          maxWidth="xs"
          fullWidth
        >
          <DialogTitle>Cancel Application?</DialogTitle>
          <DialogContent>
            <Typography variant="body2">
              Are you sure you want to cancel this draft application? This action cannot be undone.
            </Typography>
          </DialogContent>
          <DialogActions>
            <Button onClick={handleCancelDialogClose} disabled={isCancelling}>
              No, Keep It
            </Button>
            <Button
              onClick={handleCancelConfirm}
              color="error"
              variant="contained"
              disabled={isCancelling}
              startIcon={isCancelling ? <CircularProgress size={20} /> : <CancelIcon />}
            >
              {isCancelling ? 'Cancelling...' : 'Yes, Cancel'}
            </Button>
          </DialogActions>
        </Dialog>

        {/* Success/Error Snackbar */}
        <Snackbar
          open={snackbar.open}
          autoHideDuration={6000}
          onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert
            onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))}
            severity={snackbar.severity}
            sx={{ width: '100%' }}
          >
            {snackbar.message}
          </Alert>
        </Snackbar>
      </Box>
  );
}

// Helper function for date formatting
const formatDate = (dateString: string) => formatDateDMY(dateString);


