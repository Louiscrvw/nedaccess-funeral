import { useState, type ReactNode } from 'react';
import {
  Typography,
  Button,
  Box,
  Chip,
  Skeleton,
  Avatar,
  Paper,
  Stack,
  IconButton,
  Tooltip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Snackbar,
  Alert,
  CircularProgress,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../app/auth';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApplicationsApi, ProfileApi, ProductsApi, KycApi, type ApplicationsResponse, type CompleteProfileResponse, type ProductSummary } from '../lib/api';
import { getStatusColor, getStatusLabel } from '../lib/statusHelpers';
import { formatDateDMY, formatDateTimeDMY, formatDateLong, formatMonthYear } from '../lib/date';
import { useKycStatus } from '../hooks/useKycStatus';
import logger from '../lib/logger';

import EditIcon from '@mui/icons-material/Edit';
import AccessTimeIcon from '@mui/icons-material/AccessTime';
import WarningIcon from '@mui/icons-material/Warning';
import AddIcon from '@mui/icons-material/Add';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import CancelIcon from '@mui/icons-material/Cancel';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import LocalOfferIcon from '@mui/icons-material/LocalOffer';
import CheckIcon from '@mui/icons-material/Check';

/** Shape of the legacy flat `kyc_data` blob some profiles still carry instead of a normalized `identity`. */
interface LegacyKycBlob {
  first_names?: string;
  first_name?: string;
  last_name?: string;
  surname?: string;
  id_type?: string;
  idType?: string;
  id_number?: string;
  idNumber?: string;
}

/** Resolved display identity, derived once from the same fallback chain the page has always used:
 *  normalized identity -> normalized-but-legacy `kyc` blob -> auth user's `kyc` -> email. */
interface ResolvedIdentity {
  firstName: string;
  fullName: string;
  initials: string;
  idType?: string;
  idNumber?: string;
}

function resolveIdentity(kycProfileData: CompleteProfileResponse | undefined, user: ReturnType<typeof useAuthStore.getState>['user']): ResolvedIdentity {
  const identity = kycProfileData?.identity;
  const legacyKyc = (kycProfileData as (CompleteProfileResponse & { kyc?: LegacyKycBlob }) | undefined)?.kyc;

  let first = '';
  let last = '';
  if (identity?.first_name || identity?.last_name) {
    first = identity.first_name ?? '';
    last = identity.last_name ?? '';
  } else if (legacyKyc?.first_names || legacyKyc?.surname || legacyKyc?.first_name || legacyKyc?.last_name) {
    first = legacyKyc.first_names || legacyKyc.first_name || '';
    last = legacyKyc.surname || legacyKyc.last_name || '';
  } else if (user?.kyc?.first_names || user?.kyc?.surname) {
    first = user.kyc.first_names ?? '';
    last = user.kyc.surname ?? '';
  }

  const emailLocalPart = user?.email ? user.email.split('@')[0] : 'User';
  const fullName = `${first} ${last}`.trim() || emailLocalPart;
  const firstName = first ? first.split(' ')[0] : emailLocalPart;

  let initials = 'U';
  if (first && last) initials = `${first[0]}${last[0]}`.toUpperCase();
  else if (first) initials = first.slice(0, 2).toUpperCase();
  else if (user?.email) initials = user.email[0]!.toUpperCase();

  const idType = identity?.id_type || legacyKyc?.id_type || legacyKyc?.idType;
  const idNumber = identity?.id_number || legacyKyc?.id_number || legacyKyc?.idNumber;

  return { firstName, fullName, initials, idType, idNumber };
}

/**
 * Masks a mobile number as "{country code} {first 2 digits} ••• {last 4 digits}",
 * matching the mockup's "+264 81 ••• 4412" pattern. Exact masking rule is an assumption
 * pending compliance sign-off (PRD 02 §8 open question) -- adjust here if a rule is confirmed.
 */
function maskMobile(countryCode: string | undefined, mobileNumber: string | undefined): string | null {
  if (!mobileNumber) return null;
  const digits = mobileNumber.replace(/\D/g, '');
  if (digits.length < 6) return `${countryCode ?? ''} ${digits}`.trim();
  const start = digits.slice(0, 2);
  const end = digits.slice(-4);
  return `${countryCode ?? ''} ${start} \u2022\u2022\u2022 ${end}`.trim();
}

interface ChecklistItemData {
  label: string;
  sublabel?: string;
  done: boolean;
}

function ChecklistItem({ item }: { item: ChecklistItemData }) {
  return (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center' }}>
      <Box
        sx={{
          width: 22,
          height: 22,
          borderRadius: '50%',
          flexShrink: 0,
          display: 'grid',
          placeItems: 'center',
          bgcolor: item.done ? 'success.main' : 'transparent',
          border: item.done ? 'none' : '2px solid',
          borderColor: (t) => t.palette.surfaces.cardBorderStrong,
        }}
      >
        {item.done && <CheckIcon sx={{ fontSize: 14, color: '#fff' }} />}
      </Box>
      <Box>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {item.label}
        </Typography>
        {item.sublabel && (
          <Typography variant="caption" color="text.secondary">
            {item.sublabel}
          </Typography>
        )}
      </Box>
    </Box>
  );
}

function BulletLine({ children }: { children: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
      <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: 'success.main', mt: 0.8, flexShrink: 0 }} />
      <Typography variant="body2" sx={{ lineHeight: 1.6 }}>
        {children}
      </Typography>
    </Box>
  );
}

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
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

  // Use the custom KYC status hook
  const { kycStatusData, kycStatusLoading, isVerified } = useKycStatus();

  // Fetch KYC profile details when user is logged in
  const { data: kycProfileData } = useQuery<CompleteProfileResponse>({
    queryKey: ['kycProfile', user?.id],
    queryFn: async () => {
      logger.debug('DASHBOARD', 'Fetching KYC profile', { userId: user?.id, isVerified });
      try {
        const { data } = await ProfileApi.getComplete();
        return data as CompleteProfileResponse;
      } catch (normalizedErr: any) {
        logger.warn('DASHBOARD', 'Normalized API failed, using legacy', { error: normalizedErr?.message });

        const { data: legacyProfile } = await ProfileApi.get();

        let parsedKycData: Record<string, string | undefined> = {};
        if (legacyProfile.profile?.kyc_data && typeof legacyProfile.profile.kyc_data === 'string') {
          try {
            parsedKycData = JSON.parse(legacyProfile.profile.kyc_data) as Record<string, string | undefined>;
          } catch (parseError) {
            logger.error('DASHBOARD', 'Failed to parse kyc_data JSON', { error: parseError });
          }
        }

        const mockCompleteProfile: CompleteProfileResponse = {
          user: {
            id: String(legacyProfile.id),
            email: legacyProfile.email,
            cellPhone: legacyProfile.cellPhone || null,
            roles: ['user'],
            kycStatus: 'NONE',
            kycPassedAt: null,
            kycValidUntil: null,
            emailVerifiedAt: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
          identity: (parsedKycData && Object.keys(parsedKycData).length > 0) ? {
            id: '0',
            title: parsedKycData.title || undefined,
            first_name: parsedKycData.first_name || parsedKycData.firstName || '',
            middle_name: parsedKycData.middle_name || parsedKycData.middleName || parsedKycData.middle_names || undefined,
            last_name: parsedKycData.last_name || parsedKycData.lastName || parsedKycData.surname || '',
            date_of_birth: parsedKycData.date_of_birth || parsedKycData.dateOfBirth || '',
            sex: (parsedKycData.sex || parsedKycData.gender || 'Other') as 'M' | 'F' | 'Other',
            nationality: parsedKycData.nationality || 'ZA',
            id_type: parsedKycData.id_type || parsedKycData.idType || 'ID_CARD',
            id_number: parsedKycData.id_number || parsedKycData.idNumber || '',
            verification_source: 'AGENT',
            verified_at: new Date().toISOString(),
            confidence_score: undefined,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          } : null,
          contact: null,
          addresses: [],
          employment: null,
        };

        return mockCompleteProfile;
      }
    },
    enabled: !!user?.id,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
    refetchOnReconnect: true,
    staleTime: 0,
    gcTime: 1 * 60 * 1000,
  });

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

  // Fetch submitted applications summary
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
    staleTime: 1 * 60 * 1000,
  });
  const offeredItems = offeredApps?.items || [];

  // Product teaser row - same live product list used on /products
  const { data: productsData } = useQuery({
    queryKey: ['productsTeaser'],
    queryFn: () => ProductsApi.list(),
    staleTime: 5 * 60 * 1000,
  });
  const teaserProducts: ProductSummary[] = (productsData?.products || []).slice(0, 3);

  // --- §4: derive three verification states instead of the old binary isVerified/hasFailed ---
  const status = kycStatusData?.kycStatus ?? 'NONE';
  const isPending = status === 'PENDING';
  // FAILED folds into the "unverified" bucket per PRD §4's default recommendation (flagged assumption).
  const isUnverified = !isVerified && !isPending;

  // Lightweight, single-row session lookup -- only fetched while unverified, never a full session fetch.
  // Liveness completion isn't exposed by this endpoint, so it always reports "not done" here; once liveness
  // finishes the KYC status moves off NONE/FAILED and this checklist disappears anyway (see PRD 02 §8).
  const { data: currentSession } = useQuery({
    queryKey: ['kycCurrentSessionSummary', user?.id],
    queryFn: async () => {
      try {
        const { data } = await KycApi.getCurrentSession();
        return data;
      } catch (err: any) {
        if (err?.response?.status === 404) return null;
        throw err;
      }
    },
    enabled: !!user?.id && isUnverified,
    staleTime: 30 * 1000,
    retry: false,
  });

  const hasActiveSession = !!currentSession;
  const docsCaptured = !!(currentSession?.documents?.idFront && currentSession?.documents?.idBack);
  const selfieCaptured = !!(currentSession?.documents?.selfie && currentSession?.documents?.idHold);
  const livenessDone = false;

  const checklistItems: ChecklistItemData[] = [
    { label: 'Agree to the checks', done: hasActiveSession },
    { label: 'Photograph your ID', sublabel: 'Front and back', done: docsCaptured },
    { label: 'Take a selfie', sublabel: 'Plus one holding your ID', done: selfieCaptured },
    { label: 'Quick liveness check', sublabel: 'Around 10 seconds', done: livenessDone },
  ];
  const doneCount = checklistItems.filter((i) => i.done).length;

  const totalApplicationCount = (draftsData?.items?.length || 0) + (submittedData?.items?.length || 0) + (offeredApps?.items?.length || 0);
  const isNewUser = totalApplicationCount === 0;

  const { firstName, fullName, initials, idType, idNumber } = resolveIdentity(kycProfileData, user);
  const identity = kycProfileData?.identity;
  const contact = kycProfileData?.contact;

  const dob = identity?.date_of_birth ? formatDateLong(identity.date_of_birth) : '-';
  const country = identity?.nationality || '-';
  const maskedMobile = maskMobile(contact?.mobile_country_code, contact?.mobile_number) || (user?.cellPhone ? maskMobile('', user.cellPhone) : null) || '-';
  const memberSince = kycProfileData?.user?.createdAt ? formatMonthYear(kycProfileData.user.createdAt) : '-';
  const verifiedAt = kycStatusData?.passedAt || identity?.verified_at;
  const verifiedAtLabel = verifiedAt ? formatDateLong(verifiedAt) : null;

  // --- §5.1/§5.2: hero + status card copy, state-driven ---
  const heroTitle = isVerified
    ? `Hi ${firstName} \u2014 you are verified`
    : isPending
      ? `Hi ${firstName} \u2014 your verification is in review`
      : `Hi ${firstName} \u2014 let's get you verified`;
  const heroSub = isVerified
    ? 'You are verified. Every product below is open to you \u2014 most applications take under five minutes.'
    : isPending
      ? 'Your documents are in review. We will text you as soon as it is approved \u2014 usually within one business day.'
      : 'One short check unlocks accounts, loans and cover. Four photos, a ten-second face scan, about three minutes.';

  const statusLabel = isVerified ? 'Verified' : isPending ? 'In review' : 'Verification needed';
  const ctaTitle = isVerified ? 'You are ready to bank' : isPending ? 'We are reviewing your documents' : 'Finish verifying your identity';
  const ctaBody = isVerified
    ? 'Your identity is confirmed. Pick a product and apply \u2014 we already have your documents on file.'
    : isPending
      ? 'Nothing more is needed from you. You can browse products in the meantime and apply the moment you are approved.'
      : 'Have your Namibian ID card with you. You can pause at any point and pick up where you left off.';
  const ctaButtonLabel = isVerified ? 'Browse products' : isPending ? 'View what you submitted' : (hasActiveSession ? 'Continue verification' : 'Start verification \u00b7 3 min');
  const ctaAction = () => navigate(isVerified ? '/products' : isPending ? '/vault' : '/kyc-verify');

  const unlockHeading = isVerified ? 'Open to you now' : 'Unlocks after verification';

  return (
    <Box sx={{ width: '100%' }}>
      {/* Hero banner (§5.1) - bleeds past the ProtectedLayout Container's horizontal padding for a full-width look */}
      <Box
        sx={{
          background: (t) => t.palette.gradients.hero,
          color: '#fff',
          mx: { xs: -1.5, sm: -2 },
          mt: -3,
          px: { xs: 2, sm: 3, md: 4 },
          pt: { xs: 4, sm: 4.5 },
          pb: { xs: 9, sm: 10 },
        }}
      >
        <Box sx={{ maxWidth: 1180, mx: 'auto' }}>
          <Typography sx={{ fontSize: 12, letterSpacing: '0.14em', textTransform: 'uppercase', color: (t) => t.palette.surfaces.heroEyebrow, fontWeight: 700 }}>
            Your account
          </Typography>
          {kycStatusLoading ? (
            <Skeleton variant="text" width="60%" height={48} sx={{ bgcolor: 'rgba(255,255,255,0.15)', mt: 1 }} />
          ) : (
            <Typography sx={{ fontSize: { xs: 26, sm: 32, md: 38 }, lineHeight: 1.1, mt: 1.25, mb: 0.75, fontWeight: 800, letterSpacing: '-0.02em' }}>
              {heroTitle}
            </Typography>
          )}
          <Typography sx={{ color: (t) => t.palette.surfaces.heroSubtext, fontSize: 15.5, maxWidth: '52ch' }}>{heroSub}</Typography>
        </Box>
      </Box>

      <Box sx={{ maxWidth: 1180, mx: 'auto', mt: { xs: -6, sm: -7 } }}>
        {/* Status / CTA card (§5.2) */}
        <Paper
          elevation={0}
          sx={{
            borderRadius: '20px',
            p: { xs: 2.5, sm: 3.5 },
            boxShadow: (t) => t.palette.surfaces.cardShadowMedium,
            display: 'grid',
            gridTemplateColumns: isUnverified || isPending ? { xs: '1fr', md: '1.4fr 1fr' } : '1fr',
            gap: 3.5,
          }}
        >
          <Box>
            <Box
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.875,
                borderRadius: 999,
                px: 1.375,
                py: 0.625,
                fontSize: 12,
                fontWeight: 700,
                bgcolor: (t) => (isVerified ? t.palette.surfaces.successPillBg : t.palette.surfaces.warningPillBg),
                color: (t) => (isVerified ? t.palette.surfaces.successPillText : t.palette.surfaces.warningPillText),
              }}
            >
              <Box sx={{ width: 6, height: 6, borderRadius: '50%', bgcolor: isVerified ? 'success.main' : 'warning.main' }} />
              {statusLabel}
            </Box>
            <Typography sx={{ fontSize: 22, mt: 1.75, mb: 1, fontWeight: 800, letterSpacing: '-0.01em' }}>{ctaTitle}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2.25, maxWidth: '44ch', lineHeight: 1.55 }}>
              {ctaBody}
            </Typography>
            <Button variant="contained" color="primary" onClick={ctaAction} sx={{ minHeight: 48, px: 2.75 }}>
              {ctaButtonLabel}
            </Button>
          </Box>

          {(isUnverified || isPending) && (
            <Box
              sx={{
                bgcolor: (t) => t.palette.surfaces.checklistBoxBg,
                border: '1px solid',
                borderColor: (t) => t.palette.surfaces.cardBorder,
                borderRadius: '16px',
                p: 2.25,
              }}
            >
              {isUnverified && (
                <>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: 1.75 }}>
                    <Typography sx={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}>
                      Verification
                    </Typography>
                    <Typography sx={{ fontSize: 12.5, fontWeight: 700, color: 'primary.main' }}>{doneCount} of 4 done</Typography>
                  </Box>
                  <Box sx={{ height: 6, borderRadius: 999, bgcolor: (t) => t.palette.surfaces.cardBorderStrong, overflow: 'hidden', mb: 2.25 }}>
                    <Box sx={{ height: '100%', borderRadius: 999, bgcolor: 'success.main', width: `${(doneCount / 4) * 100}%`, transition: 'width 0.3s ease' }} />
                  </Box>
                  <Stack spacing={1.5}>
                    {checklistItems.map((item) => (
                      <ChecklistItem key={item.label} item={item} />
                    ))}
                  </Stack>
                </>
              )}
              {isPending && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                  <CircularProgress size={20} color="warning" />
                  <Typography variant="body2" color="text.secondary">
                    A reviewer is checking your documents against your selfie.
                  </Typography>
                </Box>
              )}
            </Box>
          )}
        </Paper>

        {/* Profile summary card (§5.3) + contextual "what's next" card (§5.4) */}
        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' }, gap: 2.25, mt: 2.25 }}>
          <Paper elevation={0} sx={{ borderRadius: '18px', p: 2.75, boxShadow: (t) => t.palette.surfaces.cardShadowSoft }}>
            <Box sx={{ display: 'flex', gap: 1.625, alignItems: 'center', mb: 2.25 }}>
              <Avatar sx={{ width: 44, height: 44, borderRadius: '12px', bgcolor: (t) => t.palette.header.bg, color: '#fff', fontWeight: 800, fontSize: 15 }}>
                {initials}
              </Avatar>
              <Box>
                <Typography sx={{ fontWeight: 800, fontSize: 16 }}>{fullName}</Typography>
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>
                  {idNumber ? `${idType || 'National ID'} \u00b7 ${idNumber}` : 'National ID \u00b7 -'}
                </Typography>
              </Box>
            </Box>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: 1.75,
                borderTop: '1px solid',
                borderColor: (t) => t.palette.surfaces.cardBorder,
                pt: 2,
              }}
            >
              {[
                { label: 'Date of birth', value: dob },
                { label: 'Country', value: country },
                { label: 'Mobile', value: maskedMobile },
                { label: 'Member since', value: memberSince },
              ].map((field) => (
                <Box key={field.label}>
                  <Typography sx={{ fontSize: 11.5, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary', fontWeight: 700 }}>
                    {field.label}
                  </Typography>
                  <Typography sx={{ fontSize: 14, fontWeight: 600, mt: 0.375 }}>{field.value}</Typography>
                </Box>
              ))}
            </Box>
            <Button
              fullWidth
              onClick={() => navigate('/profile')}
              sx={{
                mt: 2.25,
                bgcolor: (t) => t.palette.surfaces.ghostButtonBg,
                border: '1px solid',
                borderColor: (t) => t.palette.surfaces.cardBorder,
                color: (t) => t.palette.surfaces.successPillText,
                '&:hover': { bgcolor: (t) => t.palette.surfaces.ghostButtonHoverBg },
              }}
            >
              Edit my details
            </Button>
          </Paper>

          <Paper elevation={0} sx={{ borderRadius: '18px', p: 2.75, boxShadow: (t) => t.palette.surfaces.cardShadowSoft }}>
            {isUnverified && (
              <>
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}>
                  Ready to have nearby
                </Typography>
                <Stack spacing={1.5} sx={{ mt: 1.75 }}>
                  <BulletLine>
                    Your <strong>Namibian ID card</strong> — physical, not a copy
                  </BulletLine>
                  <BulletLine>Good light, and no hat or sunglasses</BulletLine>
                  <BulletLine>About three minutes, uninterrupted</BulletLine>
                </Stack>
                <Box sx={{ mt: 2.25, bgcolor: (t) => t.palette.surfaces.tintBg, borderRadius: '12px', p: 1.625 }}>
                  <Typography variant="body2" color="text.secondary">
                    Reviews are done by our team, usually within one business day.
                  </Typography>
                </Box>
              </>
            )}
            {isPending && (
              <>
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}>
                  What happens next
                </Typography>
                <Stack spacing={1.5} sx={{ mt: 1.75 }}>
                  <BulletLine>A reviewer checks your ID against your selfie</BulletLine>
                  <BulletLine>
                    We SMS you the outcome on <strong>{maskedMobile}</strong>
                  </BulletLine>
                  <BulletLine>Applications open the moment you're approved</BulletLine>
                </Stack>
                <Box sx={{ mt: 2.25, bgcolor: (t) => t.palette.surfaces.tintBg, borderRadius: '12px', p: 1.625 }}>
                  <Typography variant="body2" color="text.secondary">
                    Nothing is needed from you right now — usually done within one business day.
                  </Typography>
                </Box>
              </>
            )}
            {isVerified && (
              <>
                <Typography sx={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}>
                  {verifiedAtLabel ? `Verified on ${verifiedAtLabel}` : 'Verified'}
                </Typography>
                <Stack spacing={1.5} sx={{ mt: 1.75 }}>
                  <BulletLine>Identity confirmed against your Namibian ID</BulletLine>
                  <BulletLine>Every product below is open to you</BulletLine>
                  <BulletLine>No need to re-upload — your documents are on file</BulletLine>
                </Stack>
                <Button
                  fullWidth
                  onClick={() => navigate('/vault')}
                  sx={{
                    mt: 2.25,
                    bgcolor: (t) => t.palette.surfaces.ghostButtonBg,
                    border: '1px solid',
                    borderColor: (t) => t.palette.surfaces.cardBorder,
                    color: (t) => t.palette.surfaces.successPillText,
                    '&:hover': { bgcolor: (t) => t.palette.surfaces.ghostButtonHoverBg },
                  }}
                >
                  View my documents
                </Button>
              </>
            )}
          </Paper>
        </Box>

        {/* Offer notification banner (§5.6) - unchanged behavior, restyled automatically via theme tokens */}
        {offeredItems.length > 0 && (
          <Paper sx={{ p: 3, mt: 2.25, background: (t) => t.palette.gradients.success, color: 'white', border: '2px solid', borderColor: 'success.dark' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <LocalOfferIcon sx={{ color: 'white', fontSize: 32 }} />
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                    You have {offeredItems.length} {offeredItems.length === 1 ? 'offer' : 'offers'} waiting!
                  </Typography>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>
                    {offeredItems.length === 1
                      ? `Your ${offeredItems[0].product_name} application has been approved with an offer.`
                      : 'Multiple applications have been approved. Review and respond to your offers.'}
                  </Typography>
                </Box>
              </Box>
              <Button
                variant="contained"
                onClick={() => navigate(`/applications/${offeredItems[0].id}/${offeredItems[0].status.toLowerCase()}`)}
                sx={{ bgcolor: 'rgba(255,255,255,0.15)', color: 'white', '&:hover': { bgcolor: 'rgba(255,255,255,0.25)' } }}
              >
                View Offer
              </Button>
            </Box>
          </Paper>
        )}

        {isVerified && isNewUser && (
          <Paper sx={{ p: 3, mt: 2.25, background: (t) => t.palette.gradients.success, color: 'white' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <AccountBalanceIcon sx={{ color: 'white' }} />
                <Box>
                  <Typography variant="h6" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                    You're verified! You can now apply for Nedbank Namibia banking products.
                  </Typography>
                  <Typography variant="body2" sx={{ opacity: 0.9 }}>
                    Browse our loans, credit facilities, and other financial products.
                  </Typography>
                </Box>
              </Box>
              <Button
                variant="contained"
                onClick={() => navigate('/products')}
                sx={{ bgcolor: 'rgba(255,255,255,0.15)', color: 'white', '&:hover': { bgcolor: 'rgba(255,255,255,0.25)' } }}
              >
                Browse Products
              </Button>
            </Box>
          </Paper>
        )}

        {/* Product teaser row (§5.5) - real ProductsApi.list() data, capped to first 3 */}
        <Box sx={{ mt: 3.5 }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 1.5, flexWrap: 'wrap', mb: 1.75 }}>
            <Typography sx={{ fontSize: 19, fontWeight: 800, letterSpacing: '-0.01em' }}>{unlockHeading}</Typography>
            <Button onClick={() => navigate('/products')} sx={{ color: 'primary.main', fontWeight: 700, fontSize: 13.5, p: 0.75, minHeight: 'auto' }}>
              See all products →
            </Button>
          </Box>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(auto-fit, minmax(220px, 1fr))' }, gap: 1.75 }}>
            {teaserProducts.map((product) => (
              <Paper
                key={product.key}
                elevation={0}
                sx={{
                  borderRadius: '16px',
                  p: 2.5,
                  boxShadow: (t) => t.palette.surfaces.cardShadowSoft,
                  opacity: isVerified ? 1 : 0.62,
                }}
              >
                {product.category && (
                  <Typography sx={{ fontSize: 11.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', color: 'text.secondary' }}>
                    {product.category}
                  </Typography>
                )}
                <Typography sx={{ fontWeight: 800, fontSize: 16.5, mt: 1, mb: 0.75 }}>{product.name}</Typography>
                <Typography sx={{ fontSize: 13.5, color: 'text.secondary', lineHeight: 1.5 }}>{product.description}</Typography>
              </Paper>
            ))}
          </Box>
        </Box>

        {/* Draft applications section (§7 - kept below the fold, not in the mockup, to avoid regressing functionality) */}
        {draftApplications.length > 0 && (
          <Box sx={{ mt: 4 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
              <Typography variant="h6" sx={{ fontWeight: 700 }}>
                Draft Applications
              </Typography>
              <Button variant="outlined" size="small" onClick={() => navigate('/products')} startIcon={<AddIcon />}>
                New Application
              </Button>
            </Box>

            <Paper sx={{ overflow: 'hidden' }}>
              {draftApplications.map((draft, index) => (
                <Box
                  key={draft.id}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 2,
                    p: 2,
                    borderBottom: index < draftApplications.length - 1 ? '1px solid' : 'none',
                    borderColor: (t) => t.palette.surfaces.cardBorder,
                  }}
                >
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5, flexWrap: 'wrap' }}>
                      <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                        {draft.product_name}
                      </Typography>
                      <Chip label={draft.status} size="small" color="warning" variant="outlined" />
                    </Box>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                      {draft.product_short_description}
                    </Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                      <AccessTimeIcon sx={{ fontSize: 14, color: 'text.secondary' }} />
                      <Typography variant="caption" color="text.secondary">
                        Last updated: {formatDateDMY(draft.updated_at)}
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
                    <Button variant="contained" size="small" startIcon={<EditIcon />} onClick={() => navigate(`/applications/${draft.id}/form`)}>
                      Continue
                    </Button>
                  </Stack>
                </Box>
              ))}
            </Paper>
          </Box>
        )}

        {draftsLoading && (
          <Box sx={{ mt: 4 }}>
            <Typography variant="h6" sx={{ mb: 2, fontWeight: 700 }}>
              Draft Applications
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

        {draftsError && (
          <Box sx={{ mt: 4 }}>
            <Typography variant="h6" sx={{ mb: 2, fontWeight: 700 }}>
              Draft Applications
            </Typography>
            <Paper sx={{ p: 3, bgcolor: 'error.light', color: 'error.contrastText' }}>
              <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <WarningIcon sx={{ mr: 1 }} />
                <Typography variant="body2">Failed to load draft applications. Please try again later.</Typography>
              </Box>
            </Paper>
          </Box>
        )}

        {/* Submitted applications summary (kept - existing behavior, not in mockup) */}
        {submittedItems.length > 0 && (
          <Box sx={{ mt: 4 }}>
            <Typography variant="h6" sx={{ mb: 2, fontWeight: 700 }}>
              Submitted Applications
            </Typography>
            <Paper sx={{ p: 2.5 }}>
              <Stack spacing={1.5}>
                {submittedItems.slice(0, 3).map((app) => (
                  <Box key={app.id} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2 }}>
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
              </Stack>
              <Button variant="contained" fullWidth sx={{ mt: 2 }} onClick={() => navigate('/applications/submitted')}>
                View All
              </Button>
            </Paper>
          </Box>
        )}
      </Box>

      {/* Cancel Confirmation Dialog */}
      <Dialog open={cancelDialog.open} onClose={handleCancelDialogClose} maxWidth="xs" fullWidth>
        <DialogTitle>Cancel Application?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">Are you sure you want to cancel this draft application? This action cannot be undone.</Typography>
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
        <Alert onClose={() => setSnackbar((prev) => ({ ...prev, open: false }))} severity={snackbar.severity} sx={{ width: '100%' }}>
          {snackbar.message}
        </Alert>
      </Snackbar>
    </Box>
  );
}

export default DashboardPage;
