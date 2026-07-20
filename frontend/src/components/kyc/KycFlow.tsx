import { useEffect, useRef, useState, useCallback, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  Box, 
  Button, 
  Stack, 
  Typography, 
  CircularProgress, 
  Card,
  CardContent,
  Alert,
  AlertTitle,
  Chip,
  Divider,
  LinearProgress,
  Fade,
  Backdrop,
  CircularProgress as MuiCircularProgress
} from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { useIsMobile } from '../../hooks/useResponsive';
import { useKycSession } from '../../hooks/useKycSession';
import { useKycPolling } from '../../hooks/useKycPolling';
import { useKycStatus } from '../../hooks/useKycStatus';
import { useFeatureFlag } from '../../hooks/useFeatureFlags';
import { CameraCapture } from '../CameraCapture';
import type { KycStatusResponse } from '../../lib/api';
import { ProfileApi, LookupsApi, KycApi } from '../../lib/api';
import { mapKycResultToProfile } from '../../lib/kycResultToProfile';
import IdentityEntryStep from './IdentityEntryStep';
import AddressEntryStep from './AddressEntryStep';
import PostalAddressEntryStep from './PostalAddressEntryStep';
import ContactEntryStep from './ContactEntryStep';
import EmploymentEntryStep from './EmploymentEntryStep';
import { 
  Security, 
  CheckCircle, 
  Error, 
  CameraAlt, 
  Description,
  Person,
  CreditCard,
  Delete,
  HourglassEmpty,
  PhoneAndroid,
} from '@mui/icons-material';
import { FormControlLabel, Checkbox, Link } from '@mui/material';
import { DataSubjectRightsApi } from '../../lib/api';
import { useNotificationHelpers } from '../../contexts/NotificationContext';
import { useAuthStore } from '../../app/auth';
import logger from '../../lib/logger';
import { AmplifyLivenessCheck } from './AmplifyLivenessCheck';
import { MobileHandoffQR } from './MobileHandoffQR';
import type { LivenessResultResponse } from '../../lib/livenessApi';

type FlowState = 'consent' | 'id_front' | 'id_back' | 'biometric_consent' | 'liveness' | 'selfie' | 'selfie_with_id' 
  | 'identity_entry' | 'address_entry' | 'postal_address_entry' | 'contact_entry' | 'employment_entry'
  | 'review' | 'submitting' | 'processing' | 'result_success' | 'result_error' | 'result_pending_review' | 'exit';
// Only National ID cards are supported
type DocType = 'id';

// Data interfaces matching agent KYC flow
interface IdentityData {
  title?: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  dateOfBirth: string;
  sex: 'M' | 'F' | 'Other';
  nationality: string;
  idNumber: string;
  maritalStatus?: string;
  qualificationLevel?: string;
  // Spouse details (for married in community of property)
  marriedInCommunityOfProperty?: boolean;
  spouseFirstName?: string;
  spouseLastName?: string;
  spouseIdNumber?: string;
  spouseDateOfBirth?: string;
  placeOfBirth?: string;
  countryOfBirth?: string;
  residenceStatus?: string;
  passportIssueDate?: string;
  passportExpiryDate?: string;
  passportIssuePlace?: string;
  passportIssueCountry?: string;
  // Compliance fields
  hasMultipleCitizenships?: boolean;
  isUsCitizen?: boolean;
  hasForeignTaxObligations?: boolean;
  complianceDetails?: string;
}

interface AddressData {
  unitNumber?: string;
  buildingName?: string;
  streetNumber?: string;
  streetName?: string;
  addressLine1: string;
  addressLine2?: string;
  suburb?: string;
  city: string;
  region: string;
  country: string;
  postalCode?: string;
}

interface PostalAddressData {
  postalType?: 'PO_BOX' | 'PRIVATE_BAG';
  postalIdentifier?: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  region: string;
  country: string;
  postalCode?: string;
}

interface ContactData {
  mobileCountryCode: string;
  mobileNumber: string;
  email: string;
  allowEmail?: boolean;
  allowSms?: boolean;
  allowPhone?: boolean;
  allowDirectMail?: boolean;
}

interface EmploymentData {
  incomeSources?: string[];
  employmentStatus?: string;
  occupation?: string;
  designation?: string;
  employerName?: string;
  incomeFrequency?: string;
  totalMonthlyIncome?: number;
  marriedInCommunityOfProperty?: boolean;
  srcfundsSalary?: boolean;
  srcfundsBusiness?: boolean;
  srcfundsInvestment?: boolean;
  srcfundsPension?: boolean;
  srcfundsOther?: boolean;
  srcfundsOtherDescription?: string;
}

const KYC_STEPS = [
  { key: 'consent', label: 'Consent', icon: <Security /> },
  { key: 'doc_type', label: 'Document Type', icon: <Description /> },
  { key: 'biometric_consent', label: 'Biometric Consent', icon: <Security /> },
  { key: 'id_front', label: 'Front Photo', icon: <CameraAlt /> },
  { key: 'id_back', label: 'Back Photo', icon: <CameraAlt /> },
  { key: 'selfie', label: 'Selfie', icon: <Person /> },
  { key: 'selfie_with_id', label: 'Hold ID', icon: <CreditCard /> },
  { key: 'liveness', label: 'Face Verification', icon: <Person /> },
  { key: 'identity_entry', label: 'Identity Details', icon: <Person /> },
  { key: 'address_entry', label: 'Address', icon: <Person /> },
  { key: 'contact_entry', label: 'Contact Info', icon: <Person /> },
  { key: 'employment_entry', label: 'Employment', icon: <Person /> },
  { key: 'review', label: 'Review', icon: <CheckCircle /> },
  { key: 'submitting', label: 'Verifying', icon: <CircularProgress size={16} /> },
  { key: 'result_success', label: 'Complete', icon: <CheckCircle /> },
  { key: 'result_error', label: 'Error', icon: <Error /> }
];

// Shell component for KYC flow steps - defined outside to prevent re-mounting
function Shell({ 
  title, 
  children, 
  primary, 
  onPrimary, 
  primaryDisabled, 
  secondary,
  onSecondary,
  showProgress = true,
  description,
  showBack = true,
  back,
  getCurrentStep,
  getProgressPercentage
}: { 
  title: string; 
  children: ReactNode; 
  primary?: string; 
  onPrimary?: () => void; 
  primaryDisabled?: boolean;
  secondary?: string;
  onSecondary?: () => void;
  showProgress?: boolean;
  description?: string;
  showBack?: boolean;
  back?: () => void;
  getCurrentStep?: () => number;
  getProgressPercentage?: () => number;
}) {
  return (
    <Box sx={{ width: '100%' }}>
      <Card elevation={0} sx={{ 
        width: '100%',
        borderRadius: 2,
        border: 'none'
      }}>
        {/* Progress Bar */}
        {showProgress && getCurrentStep && getProgressPercentage && (
          <Box sx={{ px: 3, pt: 3 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
              <Typography variant="body2" color="text.secondary" sx={{ mr: 2 }}>
                Step {getCurrentStep() + 1} of {KYC_STEPS.length - 3}
              </Typography>
              <Box sx={{ flexGrow: 1, height: 4, bgcolor: 'divider', borderRadius: 2, overflow: 'hidden' }}>
                <Fade in={true}>
                  <LinearProgress 
                    variant="determinate" 
                    value={getProgressPercentage()} 
                    sx={{ 
                      height: '100%',
                      '& .MuiLinearProgress-bar': {
                        background: (t: Theme) => t.palette.gradients.primary
                      }
                    }} 
                  />
                </Fade>
              </Box>
            </Box>
          </Box>
        )}

        <CardContent sx={{ p: { xs: 3, sm: 4 } }}>
          {/* Header */}
          <Box sx={{ mb: 3 }}>
            {showBack && back && (
              <Button 
                onClick={back} 
                variant="text" 
                color="inherit" 
                size="small" 
                sx={{ 
                  minWidth: 'auto', 
                  px: 0, 
                  textTransform: 'none',
                  mb: 2,
                  color: 'text.secondary',
                  '&:hover': {
                    color: 'primary.main',
                    backgroundColor: 'transparent'
                  }
                }}
              >
                ← Back
              </Button>
            )}
            <Typography variant="h4" component="h1" sx={{ 
              fontWeight: 700, 
              mb: description ? 1 : 0,
              background: (t: Theme) => t.palette.gradients.primary,
              backgroundClip: 'text',
              WebkitBackgroundClip: 'text',
              WebkitTextFillColor: 'transparent'
            }}>
              {title}
            </Typography>
            {description && (
              <Typography variant="body1" color="text.secondary">
                {description}
              </Typography>
            )}
          </Box>

          {/* Content */}
          <Box sx={{ mb: 3 }}>
            {children}
          </Box>

          {/* Actions */}
          <Stack direction="row" spacing={2}>
            {secondary && onSecondary && (
              <Button 
                fullWidth 
                variant="outlined" 
                onClick={onSecondary}
                sx={{ 
                  borderRadius: 2,
                  textTransform: 'none',
                  fontWeight: 600
                }}
              >
                {secondary}
              </Button>
            )}
            {primary && (
              <Button 
                fullWidth 
                variant="contained" 
                onClick={onPrimary} 
                disabled={primaryDisabled}
                sx={{ 
                  background: (t: Theme) => t.palette.gradients.primary, 
                  '&:hover': { 
                    background: (t: Theme) => t.palette.gradients.primary,
                    transform: 'translateY(-1px)',
                    boxShadow: 4
                  },
                  '&:disabled': {
                    background: 'action.disabledBackground',
                    color: 'action.disabled'
                  },
                  borderRadius: 2,
                  textTransform: 'none',
                  fontWeight: 600,
                  py: 1.5
                }}
              >
                {primary}
              </Button>
            )}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}

// ─── KYC failure note renderer ───────────────────────────────────────────────

interface KycDocumentResult {
  confidence: number;
  errors: string[];
  warnings: string[];
  hints: string[];
  documentType?: string;
}
interface ParsedKycFailure {
  type: 'document_validation_failed';
  documents: Record<string, KycDocumentResult>;
}

function parseKycFailureNotes(notes: string): ParsedKycFailure | null {
  try {
    const parsed = JSON.parse(notes);
    if (parsed?.type === 'document_validation_failed' && parsed.documents) {
      return parsed as ParsedKycFailure;
    }
  } catch { /* not JSON — fall through */ }
  return null;
}

const DOC_ROLE_LABELS: Record<string, string> = {
  selfie: 'Selfie Photo',
  front_id: 'ID Document — Front',
  back_id: 'ID Document — Back',
  hold: 'Selfie Holding ID',
};

function friendlyDocRole(role: string): string {
  return DOC_ROLE_LABELS[role] ?? role.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function friendlyError(msg: string): string {
  if (msg.includes('Document type mismatch')) {
    const detected = msg.match(/detected\s+(\S+)/i)?.[1]?.replace(/_/g, ' ').toLowerCase() ?? '';
    const expected = msg.match(/expected\s+(\S+)/i)?.[1]?.replace(/_/g, ' ').toLowerCase() ?? '';
    if (expected && detected) return `Wrong photo: a ${detected} was detected but a ${expected} is required.`;
    return 'Wrong document type uploaded.';
  }
  if (msg.includes('Found forbidden pattern')) {
    return 'This photo appears to contain an ID card — please upload a clear selfie of your face only.';
  }
  if (msg.includes('No face detected')) return 'No face was detected in this photo. Ensure your face is clearly visible.';
  if (msg.includes('Multiple faces')) return 'Multiple faces detected. Please ensure only you are in the photo.';
  if (msg.includes('Face too small')) return 'Your face is too small in the photo. Move closer to the camera.';
  if (msg.includes('Low quality') || msg.includes('blurry')) return 'Photo quality is too low. Ensure good lighting and hold the camera steady.';
  return msg;
}

function KycDocumentFailureCard({ role, result }: { role: string; result: KycDocumentResult }) {
  const hasFailed = result.errors.length > 0;
  // De-duplicate errors that all map to the same friendly message
  const uniqueErrors = [...new Set(result.errors.map(friendlyError))];

  return (
    <Box sx={{ border: '1px solid', borderColor: hasFailed ? 'error.light' : 'divider', borderRadius: 2, p: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
          {friendlyDocRole(role)}
        </Typography>
        <Chip
          label={`${result.confidence}% match`}
          size="small"
          color={result.confidence >= 70 ? 'success' : result.confidence >= 40 ? 'warning' : 'error'}
          variant="outlined"
        />
      </Stack>

      {uniqueErrors.length > 0 && (
        <Stack spacing={0.5} sx={{ mb: result.hints.length > 0 ? 1 : 0 }}>
          {uniqueErrors.map((err, i) => (
            <Stack key={i} direction="row" spacing={1} alignItems="flex-start">
              <Typography variant="body2" color="error.main" sx={{ mt: '2px', flexShrink: 0 }}>✗</Typography>
              <Typography variant="body2">{err}</Typography>
            </Stack>
          ))}
        </Stack>
      )}

      {result.hints.length > 0 && (
        <>
          {uniqueErrors.length > 0 && <Divider sx={{ my: 1 }} />}
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Detection info
          </Typography>
          <Stack spacing={0.5} sx={{ mt: 0.5 }}>
            {result.hints.map((hint, i) => (
              <Stack key={i} direction="row" spacing={1} alignItems="flex-start">
                <Typography variant="body2" color="info.main" sx={{ mt: '2px', flexShrink: 0 }}>ℹ</Typography>
                <Typography variant="body2" color="text.secondary">{hint}</Typography>
              </Stack>
            ))}
          </Stack>
        </>
      )}
    </Box>
  );
}

export default function KycFlow({ onComplete, onCancel }: { onComplete?: () => void; onCancel?: () => void }) {
  const kycAutomatedEnabled = useFeatureFlag('kyc_automated_enabled', true);
  const livenessEnabled = useFeatureFlag('enable_liveness_verification', true);
  const navigate = useNavigate();
  const [state, setState] = useState<FlowState>('consent');
  const [docType, setDocType] = useState<DocType | null>(null);
  const [kycResult, setKycResult] = useState<KycStatusResponse['result'] | null>(null);
  const [extractedData, setExtractedData] = useState<any>(null); // Store extracted identity data from KYC
  const { showSuccess, showError, showInfo } = useNotificationHelpers();
  const { isKycValid, daysUntilExpiry } = useKycStatus();
  const { startPolling } = useKycPolling();
  const refreshProfile = useAuthStore(s => s.refreshProfile);
  const user = useAuthStore(s => s.user);
  const setKycPassed = () => {};
  const session = useKycSession(setKycPassed);

  const isMobile = useIsMobile();

  // Camera availability check — null while checking, true/false once known
  const [cameraAvailable, setCameraAvailable] = useState<boolean | null>(null);
  const [showMobileHandoff, setShowMobileHandoff] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    navigator.mediaDevices?.getUserMedia({ video: true })
      .then((s) => {
        stream = s;
        s.getTracks().forEach(t => t.stop());
        setCameraAvailable(true);
      })
      .catch(() => setCameraAvailable(false));
    return () => { stream?.getTracks().forEach(t => t.stop()); };
  }, []);

  // Camera capture state
  const [cameraOpen, setCameraOpen] = useState(false);
  const [currentCaptureType, setCurrentCaptureType] = useState<'front' | 'back' | 'selfie' | 'hold' | null>(null);
  const [capturedPhotos, setCapturedPhotos] = useState<{
    front?: { file: File; preview: string };
    back?: { file: File; preview: string };
    selfie?: { file: File; preview: string };
    hold?: { file: File; preview: string };
  }>({});
  // Ref to always hold the latest capturedPhotos for unmount cleanup
  const capturedPhotosRef = useRef(capturedPhotos);

  // Manual data entry state
  const [identityData, setIdentityData] = useState<IdentityData>({
    title: '',
    firstName: '',
    lastName: '',
    middleName: '',
    dateOfBirth: '',
    sex: 'M',
    nationality: '',
    idNumber: '',
    maritalStatus: '',
    marriedInCommunityOfProperty: false,
    spouseFirstName: '',
    spouseLastName: '',
    spouseIdNumber: '',
    spouseDateOfBirth: '',
    placeOfBirth: '',
    countryOfBirth: '',
    residenceStatus: '',
    passportIssueDate: '',
    passportExpiryDate: '',
    passportIssuePlace: '',
    passportIssueCountry: ''
  });

  const [addressData, setAddressData] = useState<AddressData>({
    unitNumber: '',
    buildingName: '',
    streetNumber: '',
    streetName: '',
    addressLine1: '',
    addressLine2: '',
    suburb: '',
    city: '',
    region: '',
    country: '',
    postalCode: ''
  });

  const [postalAddressData, setPostalAddressData] = useState<PostalAddressData>({
    postalType: undefined,
    postalIdentifier: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    region: '',
    country: '',
    postalCode: ''
  });


  const [contactData, setContactData] = useState<ContactData>({
    mobileCountryCode: '+264',
    mobileNumber: '',
    email: user?.email || '',
    allowEmail: true,
    allowSms: true,
    allowPhone: false,
    allowDirectMail: false
  });

  const [biometricConsentAccepted, setBiometricConsentAccepted] = useState(false);

  const [employmentData, setEmploymentData] = useState<EmploymentData>({
    employmentStatus: '',
    occupation: '',
    designation: '',
    employerName: '',
    incomeFrequency: '',
    totalMonthlyIncome: undefined,
    marriedInCommunityOfProperty: false,
    srcfundsSalary: false,
    srcfundsBusiness: false,
    srcfundsInvestment: false,
    srcfundsPension: false,
    srcfundsOther: false,
    srcfundsOtherDescription: ''
  });

  const [residenceOptions, setResidenceOptions] = useState<Array<{ value: string; label: string }>>([]);

  useEffect(() => {
    LookupsApi.list('residence_status').then(res => {
      setResidenceOptions(res.data || []);
    }).catch(() => {
      setResidenceOptions([]);
    });
  }, []);

  const resolveResidenceLabel = (code: string) =>
    residenceOptions.find(o => o.value === code)?.label ?? code;

  const getCameraFacing = (): 'user' | 'environment' => {
    return currentCaptureType === 'selfie' || currentCaptureType === 'hold' ? 'user' : 'environment';
  };

  // Helper function to wrap any component with camera modal
  const withCameraModal = (component: ReactNode) => (
    <>
      {component}
      <Backdrop open={session.isBusy} sx={{ color: '#fff', zIndex: (t: Theme) => t.zIndex.modal + 1 }}>
        <Stack spacing={2} alignItems="center">
          <MuiCircularProgress color="inherit" />
          <Typography variant="body2" sx={{ fontWeight: 600 }}>{session.busyMessage || 'Please wait...'}</Typography>
        </Stack>
      </Backdrop>
      <CameraCapture
        open={cameraOpen}
        onClose={() => {
          setCameraOpen(false);
          setCurrentCaptureType(null);
        }}
        onCapture={handlePhotoCapture}
        title={getCameraTitle()}
        facingMode={getCameraFacing()}
        disableFileUpload
      />
    </>
  );

  const createdUrlsRef = useRef<string[]>([]);
  const [tick, setTick] = useState(0);

  // Get current step for progress tracking
  const getCurrentStep = () => {
    const stepIndex = KYC_STEPS.findIndex(step => step.key === state);
    return Math.max(0, stepIndex);
  };

  const getProgressPercentage = () => {
    const currentStep = getCurrentStep();
    return (currentStep / (KYC_STEPS.length - 3)) * 100; // Exclude submitting, success, error from progress
  };

  // Cleanup any object URLs created for review thumbnails when leaving review state
  useEffect(() => {
    if (state !== 'review' && createdUrlsRef.current.length) {
      createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      createdUrlsRef.current = [];
    }
  }, [state]);

  // Transition from submitting to success/error based on session results
  useEffect(() => {
    if (state === 'submitting') {
      // Check for validation errors first
      if (session.error || session.lastErrorCode === 'document_validation_failed') {
        setState('result_error');
        return;
      }
      
      if (session.kycPassed) {
        // Fetch extracted identity data when KYC passes
        const fetchExtractedData = async () => {
          try {
            if (session.sessionId) {
              const { KycApi } = await import('../../lib/api');
              const resultRes = await KycApi.result(session.sessionId);
              const resultData = resultRes.data;
              
              if (resultData.identity) {
                setExtractedData(resultData.identity);
                
                // Auto-prefill identity form with extracted data
                setIdentityData(prev => ({
                  ...prev,
                  firstName: resultData.identity.first_names?.split(' ')[0] || prev.firstName || '',
                  lastName: resultData.identity.surname || prev.lastName || '',
                  middleName: resultData.identity.first_names?.split(' ').slice(1).join(' ') || prev.middleName || '',
                  dateOfBirth: resultData.identity.dob || prev.dateOfBirth || '',
                  sex: resultData.identity.gender === 'MALE' ? 'M' : resultData.identity.gender === 'FEMALE' ? 'F' : prev.sex || 'M',
                  nationality: resultData.identity.country || prev.nationality || 'NA',
                  idNumber: resultData.identity.id_number || prev.idNumber || '',
                  // Keep other fields that user may have already filled
                }));
                
                showSuccess('Identity Extracted', 'We automatically extracted your details from your ID. Please review and correct if needed.');
              }
            }
          } catch (error) {
            console.error('Failed to fetch KYC result:', error);
            // Non-critical error - continue anyway
          }
        };
        
        fetchExtractedData();
        setState('result_success');
      } else if (session.kycFailed) {
        setState('result_error');
      }
    }
  }, [state, session.kycPassed, session.kycFailed, session.error, session.lastErrorCode, session.sessionId, showSuccess]);

  // Handle exit state
  useEffect(() => {
    if (state === 'exit') {
      onCancel?.();
    }
  }, [state, onCancel]);

  // Ticker for animated messages during submitting
  useEffect(() => {
    if (state !== 'submitting') return;
    const id = setInterval(() => setTick((t) => t + 1), 1200);
    return () => clearInterval(id);
  }, [state]);

  // Liveliness bypassed

  // Purge any stale draft left by the old localStorage persistence mechanism
  useEffect(() => {
    try { localStorage.removeItem('kyc_draft'); } catch {}
  }, []);

  // Auto-scroll to top on state changes (mobile UX)
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [state]);

  const back = () => {
    if (state === 'consent') return;
    if (state === 'biometric_consent') { setState('consent'); return; }
    if (state === 'id_front') { setState('biometric_consent'); session.resetUploads(); return; }
    if (state === 'id_back') { setState('id_front'); return; }
    if (state === 'selfie') {
      setState('id_back');
      return;
    }
    if (state === 'selfie_with_id') { setState('selfie'); return; }
    if (state === 'liveness') {
      setState('selfie_with_id');
      return;
    }
    // NEW: Data entry steps
    if (state === 'identity_entry') {
      setState(livenessEnabled ? 'liveness' : 'selfie_with_id');
      return;
    }
    if (state === 'address_entry') { setState('identity_entry'); return; }
    if (state === 'postal_address_entry') { setState('address_entry'); return; }
    if (state === 'contact_entry') { setState('postal_address_entry'); return; }
    if (state === 'employment_entry') { setState('contact_entry'); return; }
    if (state === 'review') { setState('employment_entry'); return; }
    if (state === 'submitting' || state === 'result_error') { setState('review'); return; }
    if (state === 'result_success') { 
      // Save address data to profile before completing
      logger.info('KYC_FLOW', 'KYC completed successfully, saving address and refreshing auth profile');
      
      // Save contact details
      ProfileApi.updateContact({
        mobileCountryCode: contactData.mobileCountryCode,
        mobileNumber: contactData.mobileNumber,
        email: contactData.email,
        allowEmail: contactData.allowEmail,
        allowSms: contactData.allowSms,
        allowPhone: contactData.allowPhone,
        allowDirectMail: contactData.allowDirectMail
      }).then(() => {
        logger.info('KYC_FLOW', 'Contact details saved successfully');
        // Save residential address
        return ProfileApi.updateAddress({
          addressType: 'RESIDENTIAL',
          ...(addressData.unitNumber && { unitNumber: addressData.unitNumber }),
          ...(addressData.buildingName && { buildingName: addressData.buildingName }),
          ...(addressData.streetNumber && { streetNumber: addressData.streetNumber }),
          ...(addressData.streetName && { streetName: addressData.streetName }),
          addressLine1: addressData.addressLine1,
          ...(addressData.addressLine2 && { addressLine2: addressData.addressLine2 }),
          ...(addressData.suburb && { suburb: addressData.suburb }),
          city: addressData.city,
          region: addressData.region,
          ...(addressData.postalCode && { postalCode: addressData.postalCode }),
          country: addressData.country
        });
      }).then(() => {
        logger.info('KYC_FLOW', 'Residential address saved successfully');
        // Save postal address (construct addressLine1 from postal type + identifier)
        const postalAddressLine1 = postalAddressData.postalType && postalAddressData.postalIdentifier
          ? `${postalAddressData.postalType === 'PO_BOX' ? 'PO Box' : 'Private Bag'} ${postalAddressData.postalIdentifier}`
          : postalAddressData.addressLine1;
        
        return ProfileApi.updateAddress({
          addressType: 'POSTAL',
          addressLine1: postalAddressLine1,
          ...(postalAddressData.addressLine2 && { addressLine2: postalAddressData.addressLine2 }),
          city: postalAddressData.city,
          region: postalAddressData.region,
          ...(postalAddressData.postalCode && { postalCode: postalAddressData.postalCode }),
          country: postalAddressData.country
        });
      }).then(async () => {
        logger.info('KYC_FLOW', 'Postal address saved successfully');
        // Save employment details (if provided)
        if (employmentData.incomeSources && employmentData.incomeSources.length > 0) {
          await ProfileApi.updateEmployment({
            incomeSources: employmentData.incomeSources,
            ...(employmentData.occupation      && { occupation: employmentData.occupation }),
            ...(employmentData.designation     && { designation: employmentData.designation }),
            ...(employmentData.employerName    && { employerName: employmentData.employerName }),
            ...(employmentData.incomeFrequency && { incomeFrequency: employmentData.incomeFrequency }),
            ...(employmentData.totalMonthlyIncome && { totalMonthlyIncome: employmentData.totalMonthlyIncome }),
            ...(employmentData.srcfundsOtherDescription && { srcfundsOtherDescription: employmentData.srcfundsOtherDescription }),
          });
          logger.info('KYC_FLOW', 'Employment details saved successfully');
        }
      }).then(() => {
        return refreshProfile();
      }).then(() => {
        logger.info('KYC_FLOW', 'Auth profile refreshed after KYC success');
        onComplete?.();
      }).catch((err) => {
        logger.error('KYC_FLOW', 'Failed to save profile data after KYC', { error: err });
        
        // Show error to user instead of silently failing
        showError('Profile Data Not Saved', 'Your KYC verification passed, but we couldn\'t save your contact information. Please update your profile in the Profile Settings page.');
        
        // Store failed data in localStorage for potential recovery
        try {
          localStorage.setItem('kyc_pending_profile_data', JSON.stringify({
            address: addressData,
            postalAddress: postalAddressData,
            contact: contactData,
            employment: employmentData,
            timestamp: new Date().toISOString()
          }));
          logger.info('KYC_FLOW', 'Saved pending profile data to localStorage for recovery');
        } catch (storageErr) {
          logger.error('KYC_FLOW', 'Failed to save pending data to localStorage', { error: storageErr });
        }
        
        // Still call onComplete (KYC itself succeeded)
        onComplete?.();
      });
      return; 
    }
  };

  const MAX_PHOTO_AGE_MS = 10 * 60 * 1000; // 10 minutes

  const handlePhotoCapture = (file: File) => {
    if (!currentCaptureType) return;

    // Freshness check: camera captures have lastModified set to capture time.
    // Reject photos that are older than 10 minutes to prevent reuse of old images.
    if (file.lastModified && Date.now() - file.lastModified > MAX_PHOTO_AGE_MS) {
      showError('Photo Too Old', 'This photo appears to be old. Please take a new photo.');
      return;
    }

    const preview = URL.createObjectURL(file);
    setCapturedPhotos(prev => ({
      ...prev,
      [currentCaptureType]: { file, preview }
    }));

    // Queue the file with the session
    const capture = { live: true, cameraFacing: currentCaptureType === 'selfie' || currentCaptureType === 'hold' ? 'user' : 'environment' as 'user' | 'environment', device: 'mobile' as 'mobile' };
    
    switch (currentCaptureType) {
      case 'front':
        session.queueFront(file, capture);
        break;
      case 'back':
        session.queueBack(file, capture);
        break;
      case 'selfie':
        session.queueSelfie(file, capture);
        break;
      case 'hold':
        session.queueHold(file, capture);
        break;
    }
  };

  const handlePhotoRemove = (type: 'front' | 'back' | 'selfie' | 'hold') => {
    if (capturedPhotos[type]?.preview) {
      URL.revokeObjectURL(capturedPhotos[type]!.preview);
    }
    setCapturedPhotos(prev => {
      const updated = { ...prev };
      delete updated[type];
      return updated;
    });
  };

  // Keep ref in sync with latest capturedPhotos so unmount cleanup can revoke correctly
  useEffect(() => {
    capturedPhotosRef.current = capturedPhotos;
  }, [capturedPhotos]);

  // Revoke all blob URLs only when the KYC flow component unmounts entirely
  useEffect(() => {
    return () => {
      Object.values(capturedPhotosRef.current).forEach(photo => {
        if (photo?.preview) URL.revokeObjectURL(photo.preview);
      });
    };
  }, []);

  // Expiry gate: Block KYC flow if already verified and not expired
  if (isKycValid && state === 'consent') {
    return (
      <Shell 
        title="KYC Already Verified" 
        showProgress={false} 
        showBack={false}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Alert severity="success" sx={{ mb: 3 }}>
          <Typography variant="body1" sx={{ mb: 2 }}>
            Your identity verification is still active and valid.
          </Typography>
          <Typography variant="body2">
            {daysUntilExpiry !== null && daysUntilExpiry > 0 
              ? `Expires in ${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'}. You don't need to verify again.`
              : 'Your verification is still valid.'}
          </Typography>
        </Alert>
        <Button 
          variant="contained" 
          onClick={onComplete} 
          sx={{ mt: 2, width: '100%' }}
        >
          Continue to Dashboard
        </Button>
      </Shell>
    );
  }

  // Render per state
  if (state === 'consent') {
    return withCameraModal(
      <Shell 
        title="Identity Verification Consent" 
        description="We need to verify your identity to comply with regulatory requirements and ensure secure banking services. You will need your National ID card."
        primary="I Agree to Verification"
        onPrimary={async () => { 
          await session.commitAllStaged?.(); 
          // Auto-set document type to National ID (only supported type)
          session.selectType('id');
          setDocType('id');
          setState('biometric_consent'); 
        }}
        secondary="Cancel"
        onSecondary={() => { 
          setState('exit'); 
          onCancel?.(); 
        }}
        showProgress={false}
        showBack={false}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 3, mb: 3, bgcolor: 'background.paper' }}>
          <Stack spacing={2}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Security color="primary" sx={{ fontSize: 32 }} />
              <Typography variant="h6" sx={{ fontWeight: 600 }}>
                Secure Identity Verification
              </Typography>
            </Box>
            <Typography variant="body2" color="text.secondary">
              By proceeding, you agree to our identity verification process which includes:
            </Typography>
            <Stack spacing={1}>
              {[
                'Taking photos of your government-issued ID',
                'Capturing a selfie for facial recognition',
                'Processing your documents securely',
                'Storing verification data according to our privacy policy'
              ].map((item, index) => (
                <Box key={index} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <CheckCircle color="success" sx={{ fontSize: 16 }} />
                  <Typography variant="body2">{item}</Typography>
                </Box>
              ))}
            </Stack>
          </Stack>
        </Card>
        {cameraAvailable === true && !isMobile && (
          <Alert severity="warning" icon={<PhoneAndroid />} sx={{ borderRadius: 2, mb: 2 }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 0.5 }}>
              For best results, use your phone camera
            </Typography>
            <Typography variant="body2">
              Phone cameras produce higher quality images that are more likely to pass verification on the first attempt. You will be given the option to switch to your phone in the next steps.
            </Typography>
          </Alert>
        )}
        {!kycAutomatedEnabled && (
          <Alert severity="info" sx={{ borderRadius: 2, mb: 2 }}>
            <Typography variant="body2">
              Automated KYC verification is currently unavailable. Your submission will be reviewed manually by our team.
            </Typography>
          </Alert>
        )}
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          <Typography variant="body2">
            Your data is encrypted and processed securely. We never share your personal information with third parties without your consent.
          </Typography>
        </Alert>
      </Shell>
    );
  }

  // Document type selection removed - only National ID cards are supported
  // Auto-proceed directly to biometric consent

  // Show mobile handoff when camera is unavailable or user explicitly requested it
  const isCameraStep = ['id_front', 'id_back', 'selfie', 'selfie_with_id', 'liveness'].includes(state);
  if (isCameraStep && (showMobileHandoff || cameraAvailable === false)) {
    const kycSessionId = session.sessionId;
    return (
      <Shell
        title="Use Your Phone"
        description="Complete the photo and face verification steps on your mobile device."
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
        back={() => { setShowMobileHandoff(false); setState('biometric_consent'); }}
        showBack
      >
        {cameraAvailable === false && (
          <Alert severity="info" sx={{ mb: 2 }}>
            No camera was detected on this device. Scan the QR code below on your phone to continue.
          </Alert>
        )}
        {kycSessionId ? (
          <MobileHandoffQR
            kycSessionId={kycSessionId}
            onComplete={async () => {
              try {
                const { data } = await KycApi.getCurrentSession();
                if (data?.documents) {
                  const docIds = {
                    id_front: data.documents.idFront,
                    id_back:  data.documents.idBack,
                    selfie:   data.documents.selfie,
                    id_hold:  data.documents.idHold,
                  };
                  session.hydrateUploadedDocs(docIds);

                  const images: Record<string, string> = {};
                  for (const [key, docId] of Object.entries(docIds)) {
                    if (docId) {
                      try {
                        const { data: blob } = await KycApi.viewDocument(docId);
                        images[key] = URL.createObjectURL(blob);
                      } catch { /* non-fatal */ }
                    }
                  }
                  if (Object.keys(images).length > 0) {
                    session.hydrateUploadedImages(images);
                  }
                }
              } catch {
                // Non-fatal — backend guard will provide a clear error at submit time
              }
              setShowMobileHandoff(false);
              setState('identity_entry');
            }}
          />
        ) : (
          <Stack alignItems="center" spacing={2} sx={{ py: 3 }}>
            <CircularProgress />
            <Typography variant="body2" color="text.secondary">Setting up session...</Typography>
          </Stack>
        )}
      </Shell>
    );
  }

  if (state === 'id_front') {
    const getDocumentName = () => 'National ID Card';

    return withCameraModal(
      <Shell 
        title={`Capture ${getDocumentName()} Front`}
        description="Position your document within the frame and ensure all text is clearly visible."
        primary="Continue"
        onPrimary={async () => { 
          await session.commitFront(); 
          // After front: National ID always goes to back
          setState('id_back');
        }}
        primaryDisabled={!session.staged.frontReady}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 2, mb: 3, bgcolor: 'info.main' + '08' }}>
          <Stack direction="row" spacing={2} alignItems="center">
            <CameraAlt color="info" />
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
                Photo Tips
              </Typography>
              <Typography variant="caption" color="text.secondary">
                • Ensure good lighting • Keep document flat • Avoid glare and shadows • All text should be readable
              </Typography>
            </Box>
          </Stack>
        </Card>

        {/* Photo Preview or Capture Button */}
        {capturedPhotos.front ? (
          <Card variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Box sx={{ position: 'relative' }}>
              <img 
                src={capturedPhotos.front.preview} 
                alt="ID Front" 
                style={{ width: '100%', borderRadius: 8 }} 
              />
              <Button
                variant="contained"
                color="error"
                startIcon={<Delete />}
                onClick={() => handlePhotoRemove('front')}
                sx={{ mt: 2, width: '100%' }}
              >
                Remove Photo
              </Button>
            </Box>
          </Card>
        ) : (
          <Button
            variant="contained"
            size="large"
            fullWidth
            startIcon={<CameraAlt />}
            onClick={() => {
              setCurrentCaptureType('front');
              setCameraOpen(true);
            }}
            sx={{
              py: 3,
              background: (t) => t.palette.gradients.primary,
              '&:hover': {
                background: (t) => t.palette.gradients.primary,
                transform: 'translateY(-2px)',
                boxShadow: 4
              }
            }}
          >
            Capture Document Front
          </Button>
        )}

        {/* Use phone instead — hidden when already on a phone */}
        {cameraAvailable !== null && !isMobile && (
          <Box sx={{ mt: 2 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
              <Box sx={{ flex: 1, height: '1px', bgcolor: 'divider' }} />
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                Recommended: use your phone camera
              </Typography>
              <Box sx={{ flex: 1, height: '1px', bgcolor: 'divider' }} />
            </Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'center', mb: 1.5 }}>
              Phone cameras capture sharper images, improving verification accuracy.
            </Typography>
            <Button
              variant="contained"
              fullWidth
              size="large"
              startIcon={<PhoneAndroid />}
              onClick={() => setShowMobileHandoff(true)}
              sx={{
                py: 1.5,
                fontWeight: 600,
              }}
            >
              Use my phone instead
            </Button>
          </Box>
        )}
      </Shell>
    );
  }

  if (state === 'id_back' && docType === 'id') {
    return withCameraModal(
      <Shell 
        title="Capture ID Card Back"
        description="Now capture the back side of your National ID card with the same care."
        primary="Continue"
        onPrimary={async () => { 
          await session.commitBack(); 
          setState('selfie'); 
        }}
        primaryDisabled={!session.staged.backReady}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 2, mb: 3, bgcolor: 'info.main' + '08' }}>
          <Stack direction="row" spacing={2} alignItems="center">
            <CameraAlt color="info" />
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
                Back Side Tips
              </Typography>
              <Typography variant="caption" color="text.secondary">
                • Flip the document over • Ensure all details are visible • Check for any additional security features
              </Typography>
            </Box>
          </Stack>
        </Card>

        {capturedPhotos.back ? (
          <Card variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Box sx={{ position: 'relative' }}>
              <img 
                src={capturedPhotos.back.preview} 
                alt="ID Back" 
                style={{ width: '100%', borderRadius: 8 }} 
              />
              <Button
                variant="contained"
                color="error"
                startIcon={<Delete />}
                onClick={() => handlePhotoRemove('back')}
                sx={{ mt: 2, width: '100%' }}
              >
                Remove Photo
              </Button>
            </Box>
          </Card>
        ) : (
          <Button
            variant="contained"
            size="large"
            fullWidth
            startIcon={<CameraAlt />}
            onClick={() => {
              setCurrentCaptureType('back');
              setCameraOpen(true);
            }}
            sx={{
              py: 3,
              background: (t) => t.palette.gradients.primary,
              '&:hover': {
                background: (t) => t.palette.gradients.primary,
                transform: 'translateY(-2px)',
                boxShadow: 4
              }
            }}
          >
            Capture Document Back
          </Button>
        )}
      </Shell>
    );
  }

  // Biometric consent step
  if (state === 'biometric_consent') {
    return (
      <Shell
        title="Biometric Processing Consent"
        description="We need your consent to process your biometric data for identity verification."
        primary="I Consent - Continue"
        onPrimary={async () => {
          if (!biometricConsentAccepted) {
            showError('Consent Required', 'You must accept biometric processing to continue.');
            return;
          }

          // Store consent
          try {
            await DataSubjectRightsApi.createConsent({
              consentType: 'biometric',
            consentVersion: '2025-01-29',
          });
          
          // After biometric consent, proceed to document capture
          setState('id_front');
        } catch (error: any) {
          showError('Consent Error', 'Failed to record consent. Please try again.');
            console.error('Failed to store biometric consent:', error);
          }
        }}
        primaryDisabled={!biometricConsentAccepted}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Alert severity="info" sx={{ mb: 3 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1 }}>
            How We Use Your Biometric Data
          </Typography>
          <Typography variant="body2" component="div">
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>We use AWS Rekognition for facial recognition and liveness detection</li>
              <li>Your selfie photo is compared with your ID document photo</li>
              <li>Data is processed securely in AWS cloud infrastructure</li>
              <li>Biometric templates are stored securely and used only for verification</li>
              <li>Data is retained according to our privacy policy and legal requirements</li>
            </ul>
          </Typography>
        </Alert>

        <Box sx={{ mb: 3 }}>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            <strong>Data Processing:</strong> Your biometric data will be processed by Amazon Web Services (AWS) 
            Rekognition service. This includes facial recognition analysis and liveness detection to verify your identity.
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            <strong>Data Location:</strong> Processing may occur in AWS data centers located in the United States or European Union, 
            depending on your location and our configuration.
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            <strong>Purpose:</strong> Biometric processing is required to verify your identity and prevent fraud. 
            This is a legal requirement for financial services.
          </Typography>
          <Link
            href="https://aws.amazon.com/privacy/"
            target="_blank"
            rel="noopener noreferrer"
            sx={{ fontSize: '0.875rem' }}
          >
            Learn more about AWS Privacy Policy
          </Link>
        </Box>

        {cameraAvailable === true && !isMobile && (
          <Alert severity="info" icon={<PhoneAndroid />} sx={{ mb: 2, borderRadius: 2 }}>
            <Typography variant="body2">
              <strong>Tip:</strong> For the best chance of passing verification, use your phone camera to capture your documents and selfie. You'll see the option on the next step.
            </Typography>
          </Alert>
        )}

        <FormControlLabel
          control={
            <Checkbox
              checked={biometricConsentAccepted}
              onChange={(e) => setBiometricConsentAccepted(e.target.checked)}
              required
            />
          }
          label={
            <Typography variant="body2">
              I consent to the processing of my biometric data (facial recognition and liveness detection) 
              by AWS Rekognition for identity verification purposes. I understand this is required to 
              complete the KYC process.
            </Typography>
          }
          sx={{ alignItems: 'flex-start', mt: 2 }}
        />
      </Shell>
    );
  }

  // Step: AWS Face Liveness Check
  if (state === 'liveness') {
    return (
      <Shell
        title="Face Verification"
        description="We need to confirm you are physically present. This takes about 10 seconds."
        showProgress
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
        back={back}
        showBack
      >
        <AmplifyLivenessCheck
          onComplete={(result: LivenessResultResponse) => {
            logger.kyc('Liveness verification passed', { confidence: result.confidence });
            // Fire-and-forget: pre-compute face comparisons while user fills in details.
            // processIdentity will reuse these cached results at submit time.
            if (session.sessionId) {
              KycApi.precomputeFaceMatch(session.sessionId).catch(() => {
                // Silent fail — processIdentity re-runs comparisons at submit time
              });
            }
            setState('identity_entry');
          }}
          onError={(error: Error) => {
            logger.error('Liveness', 'Verification failed', { error: error.message });
            showError(
              'Face Verification Failed',
              'Face liveness check failed. Please try again with better lighting and follow the on-screen instructions.'
            );
          }}
          onCancel={() => {
            setState('selfie_with_id');
          }}
        />
      </Shell>
    );
  }

  // Step: Selfie capture (kept for backward compatibility, but may not be used with liveness)
  if (state === 'selfie') {
    return withCameraModal(
      <Shell 
        title="Capture Your Selfie"
        description="Take a clear photo of your face for identity verification."
        primary="Continue"
        onPrimary={async () => { 
          await session.commitSelfie(); 
          // Proceed to selfie_with_id step (National ID flow)
          setState('selfie_with_id');
        }}
        primaryDisabled={!session.staged.selfieReady}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 2, mb: 3, bgcolor: 'primary.main' + '08' }}>
          <Stack direction="row" spacing={2} alignItems="center">
            <Person color="primary" />
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
                Selfie Guidelines
              </Typography>
              <Typography variant="caption" color="text.secondary">
                • Face the camera directly • Remove glasses or hats • Ensure good lighting • Keep a neutral expression
              </Typography>
            </Box>
          </Stack>
        </Card>

        {capturedPhotos.selfie ? (
          <Card variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Box sx={{ position: 'relative' }}>
              <img 
                src={capturedPhotos.selfie.preview} 
                alt="Selfie" 
                style={{ width: '100%', borderRadius: 8 }} 
              />
              <Button
                variant="contained"
                color="error"
                startIcon={<Delete />}
                onClick={() => handlePhotoRemove('selfie')}
                sx={{ mt: 2, width: '100%' }}
              >
                Remove Photo
              </Button>
            </Box>
          </Card>
        ) : (
          <Button
            variant="contained"
            size="large"
            fullWidth
            startIcon={<CameraAlt />}
            onClick={() => {
              setCurrentCaptureType('selfie');
              setCameraOpen(true);
            }}
            sx={{
              py: 3,
              background: (t) => t.palette.gradients.primary,
              '&:hover': {
                background: (t) => t.palette.gradients.primary,
                transform: 'translateY(-2px)',
                boxShadow: 4
              }
            }}
          >
            Capture Selfie
          </Button>
        )}
      </Shell>
    );
  }

  // Selfie with ID step (National ID only)
  if (state === 'selfie_with_id') {
    return withCameraModal(
      <Shell 
        title="Hold Your ID Next to Your Face"
        description="Position your document next to your face so both are clearly visible in the frame."
        primary="Continue"
        onPrimary={async () => { 
          await session.commitHold(); 
          setState(livenessEnabled ? 'liveness' : 'identity_entry'); 
        }}
        primaryDisabled={!session.staged.holdReady}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 2, mb: 3, bgcolor: 'warning.main' + '08' }}>
          <Stack direction="row" spacing={2} alignItems="center">
            <CreditCard color="warning" />
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
                Final Verification
              </Typography>
              <Typography variant="caption" color="text.secondary">
                • Hold document at arm's length • Both your face and document should be visible • Ensure good lighting
              </Typography>
            </Box>
          </Stack>
        </Card>

        {capturedPhotos.hold ? (
          <Card variant="outlined" sx={{ p: 2, mb: 2 }}>
            <Box sx={{ position: 'relative' }}>
              <img 
                src={capturedPhotos.hold.preview} 
                alt="Selfie with ID" 
                style={{ width: '100%', borderRadius: 8 }} 
              />
              <Button
                variant="contained"
                color="error"
                startIcon={<Delete />}
                onClick={() => handlePhotoRemove('hold')}
                sx={{ mt: 2, width: '100%' }}
              >
                Remove Photo
              </Button>
            </Box>
          </Card>
        ) : (
          <Button
            variant="contained"
            size="large"
            fullWidth
            startIcon={<CreditCard />}
            onClick={() => {
              setCurrentCaptureType('hold');
              setCameraOpen(true);
            }}
            sx={{
              py: 3,
              background: (t) => t.palette.gradients.warning,
              '&:hover': {
                background: (t) => t.palette.gradients.warning,
                transform: 'translateY(-2px)',
                boxShadow: 4
              }
            }}
          >
            Capture Photo with ID
          </Button>
        )}
      </Shell>
    );
  }

  // Liveliness step removed (temporarily bypassed)

  // NEW: Identity Entry Step
  if (state === 'identity_entry') {
    const isValid = 
      identityData.title &&
      identityData.firstName && 
      identityData.lastName && 
      identityData.dateOfBirth && 
      identityData.nationality && 
      identityData.idNumber &&
      // NEW: Add compliance validations
      identityData.maritalStatus &&
      identityData.residenceStatus &&
      identityData.qualificationLevel &&
      identityData.hasMultipleCitizenships !== undefined &&
      identityData.isUsCitizen !== undefined &&
      identityData.hasForeignTaxObligations !== undefined &&
      // complianceDetails required if any compliance flag is true
      (!(identityData.hasMultipleCitizenships || identityData.isUsCitizen || identityData.hasForeignTaxObligations) ||
       (identityData.complianceDetails && identityData.complianceDetails.trim().length > 0));
    
    // Passport validation removed - only National ID supported
    const isPassportValid = true;

    return (
      <Shell
        title="Identity Information"
        description="Step 7 of 10"
        primary="Continue"
        onPrimary={() => setState('address_entry')}
        primaryDisabled={!isValid || !isPassportValid}
        secondary="Back"
        onSecondary={back}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        {extractedData && (
          <Alert severity="success" sx={{ mb: 3 }}>
            <Typography variant="body2" fontWeight="bold">
              ✓ Identity details extracted from your ID
            </Typography>
            <Typography variant="caption">
              Please review the information below and make any corrections if needed.
            </Typography>
          </Alert>
        )}
        
        <IdentityEntryStep 
          data={identityData} 
          onChange={setIdentityData}
          docType={docType || 'id'}
        />
      </Shell>
    );
  }

  // NEW: Residential Address Entry Step
  if (state === 'address_entry') {
    const isValid = addressData.addressLine1 && addressData.city && 
      addressData.region && addressData.country;

    return (
      <Shell
        title="Residential Address"
        description="Step 8 of 11"
        primary="Continue"
        onPrimary={() => setState('postal_address_entry')}
        primaryDisabled={!isValid}
        secondary="Back"
        onSecondary={back}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <AddressEntryStep 
          data={addressData} 
          onChange={setAddressData}
        />
      </Shell>
    );
  }

  // NEW: Postal Address Entry Step
  if (state === 'postal_address_entry') {
    const isValid = postalAddressData.postalType && postalAddressData.postalIdentifier && 
      postalAddressData.addressLine1 && postalAddressData.city && 
      postalAddressData.region && postalAddressData.country;

    return (
      <Shell
        title="Postal Address"
        description="Where should we send your correspondence?"
        primary="Continue"
        onPrimary={() => setState('contact_entry')}
        primaryDisabled={!isValid}
        secondary="Back"
        onSecondary={back}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <PostalAddressEntryStep 
          data={postalAddressData} 
          onChange={setPostalAddressData}
        />
      </Shell>
    );
  }

  // NEW: Contact Entry Step
  if (state === 'contact_entry') {
    const isValid = contactData.mobileNumber && contactData.email;

    return (
      <Shell
        title="Contact Information"
        description="Step 10 of 11"
        primary="Continue"
        onPrimary={() => setState('employment_entry')}
        primaryDisabled={!isValid}
        secondary="Back"
        onSecondary={back}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <ContactEntryStep 
          data={contactData} 
          onChange={setContactData}
        />
      </Shell>
    );
  }

  // Employment Entry Step
  if (state === 'employment_entry') {
    const EMPLOYER_REQUIRED_KEYS = ['PERMANENT_EMPLOYEE', 'COMMISSION_EARNER', 'DIRECTOR_LISTED'];
    const incomeSources = employmentData.incomeSources || [];
    const needsEmployerFields = incomeSources.some(s => EMPLOYER_REQUIRED_KEYS.includes(s));
    const isValid =
      incomeSources.length > 0 &&
      !!employmentData.totalMonthlyIncome &&
      (!incomeSources.includes('OTHER') || !!employmentData.srcfundsOtherDescription?.trim()) &&
      (!needsEmployerFields || (
        !!employmentData.occupation &&
        !!employmentData.designation &&
        !!employmentData.employerName &&
        !!employmentData.incomeFrequency
      ));

    return (
      <Shell
        title="Employment Information"
        description="Your employment details are required for compliance purposes."
        primary="Continue to Review"
        onPrimary={() => setState('review')}
        primaryDisabled={!isValid}
        secondary="Back"
        onSecondary={back}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <EmploymentEntryStep 
          data={employmentData} 
          onChange={setEmploymentData}
        />
      </Shell>
    );
  }

  if (state === 'review') {
    const getUrl = (committed?: string, file?: File | null) => {
      if (committed) return committed;
      if (file) {
        const url = URL.createObjectURL(file);
        createdUrlsRef.current.push(url);
        return url;
      }
      return undefined;
    };
    const frontUrl = getUrl(session.uploadedImages?.id_front, session.stagedFiles?.front);
    const backUrl = getUrl(session.uploadedImages?.id_back, session.stagedFiles?.back);
    const selfieUrl = getUrl(session.uploadedImages?.selfie, session.stagedFiles?.selfie);
    const holdUrl = getUrl(session.uploadedImages?.id_hold, session.stagedFiles?.hold);

    const photos = [
      { url: frontUrl, label: 'Document Front', icon: <CreditCard />, color: 'primary' },
      ...(docType === 'id' && backUrl ? [{ url: backUrl, label: 'Document Back', icon: <CreditCard />, color: 'secondary' }] : []),
      { url: selfieUrl, label: 'Selfie', icon: <Person />, color: 'success' },
      { url: holdUrl, label: 'With Document', icon: <Security />, color: 'warning' }
    ].filter(photo => photo.url);

    return (
      <Shell 
        title="Review Your Photos"
        description="Please review all captured photos before submitting for verification."
        primary="Submit for Verification"
        primaryDisabled={false}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
        onPrimary={async () => {
          setState('submitting');
          try {
            await session.commitAllStaged?.();
            
            // Start async verification with manual identity data and profile data
            // This allows comparison between manual entry and Textract extraction
            // Profile data is saved before verification to prevent data loss if KYC fails
            const response = await session.startVerification(
              identityData,
              { ...addressData, addressType: 'RESIDENTIAL' as const },
              { ...postalAddressData, addressType: 'POSTAL' as const },
              contactData,
              employmentData
            );
            logger.kyc('Verification submitted', { 
              sessionId: session.sessionId, 
              hasManualData: !!identityData,
              hasAddress: !!addressData,
              hasPostalAddress: !!postalAddressData,
              hasContact: !!contactData,
              hasEmployment: !!employmentData
            });
            
            // Check if response indicates async processing (202)
            if (response && typeof response === 'object' && 'status' in response && response.status === 'PROCESSING') {
              // Start polling in background
              logger.kyc('Starting async polling', { sessionId: response.kycSessionId || session.sessionId });
              
              await startPolling(response.kycSessionId || session.sessionId!, (result) => {
                logger.kyc('Polling completed', { status: result.status });
                setKycResult(result.result);
                
                if (result.status === 'PASSED') {
                  setState('result_success');
                } else if (result.status === 'PENDING_REVIEW') {
                  setState('result_pending_review');
                } else {
                  setState('result_error');
                }
              });
              
              // Show info and transition to processing state
              showInfo(
                'Verification Started',
                'Processing in background. You can continue using the app or wait here.'
              );
              setState('processing');
            } else if (response && typeof response === 'object' && 'status' in response) {
              // Synchronous response - check actual status
              logger.kyc('Synchronous verification completed', { status: response.status });
              if (response.status === 'PASSED') {
                setState('result_success');
              } else if (response.status === 'PENDING_REVIEW') {
                setState('result_pending_review');
              } else {
                setState('result_error');
              }
            } else {
              // Unexpected response format - assume error
              logger.error('KYC_SUBMIT', 'Unexpected response format', { response });
              setState('result_error');
            }
          } catch (error: any) {
            logger.error('KYC_SUBMIT', 'Verification failed', { error });
            
            // Check for validation errors (data mismatch)
            if (error?.response?.status === 422 && error?.response?.data?.details?.mismatches) {
              const mismatches = error.response.data.details.mismatches;
              const mismatchText = mismatches
                .map((m: any) => `${m.field}: declared "${m.declared}" but document shows "${m.extracted}"`)
                .join('\n');
              
              showError(
                'Data Mismatch Detected',
                `The information you entered doesn't match your document:\n\n${mismatchText}\n\nPlease check your entries and try again. You will receive an email with details.`
              );
              setState('result_error');
            } else {
              // Other errors
              const errorMessage = error?.response?.data?.message || error?.message || 'Verification failed';
              showError('Verification Failed', errorMessage);
              setState('result_error');
            }
          }
        }}
        secondary="Retake Photos"
        onSecondary={() => setState('consent')}
      >
        {/* Liveliness bypassed */}
        <Card variant="outlined" sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 2, display: 'flex', alignItems: 'center', gap: 1 }}>
            <CheckCircle color="primary" />
            Captured Photos
          </Typography>
          <Stack direction="row" spacing={2} useFlexGap flexWrap="wrap">
            {photos.map((photo, index) => (
              <Card key={index} variant="outlined" sx={{ p: 2, minWidth: 120, textAlign: 'center' }}>
                <Box sx={{ 
                  width: 100, 
                  height: 75, 
                  borderRadius: 2, 
                  overflow: 'hidden', 
                  border: '2px solid',
                  borderColor: `${photo.color}.main`,
                  mb: 1,
                  position: 'relative'
                }}>
                  <img 
                    src={photo.url} 
                    alt={photo.label} 
                    style={{ 
                      width: '100%', 
                      height: '100%', 
                      objectFit: 'cover' 
                    }} 
                  />
                  <Box sx={{
                    position: 'absolute',
                    top: 4,
                    right: 4,
                    bgcolor: `${photo.color}.main`,
                    color: 'white',
                    borderRadius: '50%',
                    width: 20,
                    height: 20,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center'
                  }}>
                    <CheckCircle sx={{ fontSize: 12 }} />
                  </Box>
                </Box>
                <Typography variant="caption" sx={{ fontWeight: 600, color: `${photo.color}.main` }}>
                  {photo.label}
                </Typography>
              </Card>
            ))}
          </Stack>
        </Card>

        {/* Identity Information */}
        <Card variant="outlined" sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Identity Information</Typography>
          <Stack spacing={1}>
            <Typography variant="body2"><strong>Name:</strong> {identityData.title || ''} {identityData.firstName} {identityData.middleName || ''} {identityData.lastName}</Typography>
            <Typography variant="body2"><strong>Date of Birth:</strong> {identityData.dateOfBirth}</Typography>
            <Typography variant="body2"><strong>Sex:</strong> {identityData.sex}</Typography>
            <Typography variant="body2"><strong>Nationality:</strong> {identityData.nationality}</Typography>
            <Typography variant="body2"><strong>ID Number:</strong> {identityData.idNumber}</Typography>
            {identityData.maritalStatus && <Typography variant="body2"><strong>Marital Status:</strong> {identityData.maritalStatus}</Typography>}
            {identityData.maritalStatus === 'MARRIED' && (
              <Typography variant="body2">
                <strong>Married in Community of Property:</strong> {identityData.marriedInCommunityOfProperty ? 'Yes' : 'No'}
              </Typography>
            )}
            {identityData.placeOfBirth && <Typography variant="body2"><strong>Place of Birth:</strong> {identityData.placeOfBirth}</Typography>}
            {identityData.countryOfBirth && <Typography variant="body2"><strong>Country of Birth:</strong> {identityData.countryOfBirth}</Typography>}
            {identityData.residenceStatus && <Typography variant="body2"><strong>Residence Status:</strong> {resolveResidenceLabel(identityData.residenceStatus)}</Typography>}
          </Stack>
        </Card>

        {/* Spouse Information (if married in community of property) */}
        {identityData.marriedInCommunityOfProperty && identityData.spouseFirstName && (
          <Card variant="outlined" sx={{ p: 3, mb: 3 }}>
            <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Spouse Details</Typography>
            <Stack spacing={1}>
              <Typography variant="body2"><strong>Name:</strong> {identityData.spouseFirstName} {identityData.spouseLastName}</Typography>
              <Typography variant="body2"><strong>ID Number:</strong> {identityData.spouseIdNumber}</Typography>
              <Typography variant="body2"><strong>Date of Birth:</strong> {identityData.spouseDateOfBirth}</Typography>
            </Stack>
          </Card>
        )}

        {/* Residential Address */}
        <Card variant="outlined" sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Residential Address</Typography>
          <Stack spacing={1}>
            {addressData.unitNumber && <Typography variant="body2">Unit {addressData.unitNumber}</Typography>}
            {addressData.buildingName && <Typography variant="body2">{addressData.buildingName}</Typography>}
            {(addressData.streetNumber || addressData.streetName) && (
              <Typography variant="body2">
                {addressData.streetNumber} {addressData.streetName}
              </Typography>
            )}
            <Typography variant="body2">{addressData.addressLine1}</Typography>
            {addressData.addressLine2 && <Typography variant="body2">{addressData.addressLine2}</Typography>}
            {addressData.suburb && <Typography variant="body2">{addressData.suburb}</Typography>}
            <Typography variant="body2">{addressData.city}, {addressData.region}</Typography>
            <Typography variant="body2">{addressData.country} {addressData.postalCode || ''}</Typography>
          </Stack>
        </Card>

        {/* Postal Address */}
        <Card variant="outlined" sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Postal Address</Typography>
          <Stack spacing={1}>
            {postalAddressData.postalType && postalAddressData.postalIdentifier && (
              <Typography variant="body2">
                {postalAddressData.postalType === 'PO_BOX' ? 'PO Box' : 'Private Bag'} {postalAddressData.postalIdentifier}
              </Typography>
            )}
            <Typography variant="body2">{postalAddressData.addressLine1}</Typography>
            {postalAddressData.addressLine2 && <Typography variant="body2">{postalAddressData.addressLine2}</Typography>}
            <Typography variant="body2">{postalAddressData.city}, {postalAddressData.region}</Typography>
            <Typography variant="body2">{postalAddressData.country} {postalAddressData.postalCode || ''}</Typography>
          </Stack>
        </Card>

        {/* Contact Information */}
        <Card variant="outlined" sx={{ p: 3, mb: 3 }}>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Contact Information</Typography>
          <Stack spacing={1}>
            <Typography variant="body2"><strong>Email:</strong> {contactData.email}</Typography>
            <Typography variant="body2"><strong>Mobile:</strong> {contactData.mobileCountryCode} {contactData.mobileNumber}</Typography>
          </Stack>
        </Card>

        {/* Employment Information (if provided) */}
        {employmentData.employmentStatus && (
          <Card variant="outlined" sx={{ p: 3, mb: 3 }}>
            <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Employment Information</Typography>
            <Stack spacing={1}>
              <Typography variant="body2"><strong>Employment Status:</strong> {employmentData.employmentStatus}</Typography>
              {employmentData.occupation && <Typography variant="body2"><strong>Occupation:</strong> {employmentData.occupation}</Typography>}
              {employmentData.designation && <Typography variant="body2"><strong>Designation:</strong> {employmentData.designation}</Typography>}
              {employmentData.employerName && <Typography variant="body2"><strong>Employer:</strong> {employmentData.employerName}</Typography>}
              {employmentData.incomeFrequency && <Typography variant="body2"><strong>Income Frequency:</strong> {employmentData.incomeFrequency}</Typography>}
              {employmentData.totalMonthlyIncome && <Typography variant="body2"><strong>Monthly Income:</strong> N$ {employmentData.totalMonthlyIncome}</Typography>}
            </Stack>
          </Card>
        )}

        <Alert severity="info" sx={{ borderRadius: 2 }}>
          <Typography variant="body2">
            By submitting, you confirm that all photos and information are clear, accurate, and belong to you. 
            Verification typically takes 1-2 minutes.
          </Typography>
        </Alert>

        <Button 
          variant="outlined" 
          color="inherit" 
          onClick={() => setState('identity_entry')}
          fullWidth
          sx={{ mt: 2 }}
        >
          Edit Information
        </Button>
      </Shell>
    );
  }

  // New processing state for async verification
  if (state === 'processing') {
    return (
      <Shell title="Verification in Progress" showProgress={false} back={back} getCurrentStep={getCurrentStep} getProgressPercentage={getProgressPercentage}>
        <Stack spacing={3} alignItems="center">
          <MuiCircularProgress size={60} />
          
          <Typography variant="h6" fontWeight="bold">
            Analyzing Your Documents
          </Typography>
          
          <Stack spacing={1} sx={{ width: '100%', maxWidth: 400 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <MuiCircularProgress size={20} />
              <Typography variant="body2">
                Extracting identity information...
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <MuiCircularProgress size={20} />
              <Typography variant="body2">
                Verifying document authenticity...
              </Typography>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <MuiCircularProgress size={20} />
              <Typography variant="body2">
                Comparing selfie with ID photo...
              </Typography>
            </Box>
          </Stack>
          
          <Alert severity="info" sx={{ width: '100%' }}>
            This usually takes 30-60 seconds. Please wait...
          </Alert>
          
          <Button 
            variant="outlined" 
            onClick={() => navigate('/dashboard')}
            sx={{ mt: 2, width: '100%' }}
          >
            Continue in Background
          </Button>
          
          <Button 
            variant="text" 
            onClick={() => setState('consent')}
            sx={{ width: '100%' }}
          >
            Start New Verification
          </Button>
        </Stack>
      </Shell>
    );
  }

  if (state === 'submitting') {
    const messages = [
      'Preparing documents for verification...',
      'Analyzing document authenticity...',
      'Checking security features and holograms...',
      'Reading and extracting text data...',
      'Performing facial recognition analysis...',
      'Cross-referencing identity information...',
      'Finalizing verification results...'
    ];
    const idx = Math.abs(tick) % messages.length;
    return (
      <Shell 
        title="Verifying Your Identity"
        description="Please wait while we process your documents securely."
        showProgress={false}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 4, textAlign: 'center', mb: 3 }}>
          <Stack alignItems="center" spacing={3}>
            <Box sx={{ position: 'relative' }}>
              <CircularProgress 
                size={80} 
                thickness={3}
                sx={{ 
                  color: 'primary.main',
                  '& .MuiCircularProgress-circle': {
                    strokeLinecap: 'round'
                  }
                }} 
              />
              <Box sx={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                bgcolor: 'primary.main',
                color: 'white',
                borderRadius: '50%',
                width: 32,
                height: 32,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}>
                <Security sx={{ fontSize: 16 }} />
              </Box>
            </Box>
            
            <Box>
              <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
                {messages[idx]}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                This usually takes 1-2 minutes
              </Typography>
            </Box>

            {session.cooldownUntil && (
              <Chip 
                label={`Please wait ${Math.max(0, Math.ceil((session.cooldownUntil - Date.now()) / 1000))}s`}
                color="warning"
                variant="outlined"
              />
            )}
          </Stack>
        </Card>

        <Button 
          variant="text" 
          color="inherit" 
          onClick={() => setState('review')} 
          sx={{ 
            textTransform: 'none',
            alignSelf: 'center'
          }}
        >
          Cancel Verification
        </Button>
      </Shell>
    );
  }

  if (state === 'result_success') {
    return (
      <Shell 
        title="Verification Successful!"
        description="Your identity has been successfully verified. You can now access all banking services."
        showProgress={false}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 4, textAlign: 'center', mb: 3, bgcolor: 'success.main' + '08' }}>
          <Stack alignItems="center" spacing={3}>
            <Box sx={{
              width: 80,
              height: 80,
              borderRadius: '50%',
              bgcolor: 'success.main',
              color: 'white',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              mb: 2
            }}>
              <CheckCircle sx={{ fontSize: 40 }} />
            </Box>
            
            <Box>
              <Typography variant="h5" sx={{ fontWeight: 700, mb: 1, color: 'success.main' }}>
                Identity Verified
              </Typography>
              <Typography variant="body1" color="text.secondary">
                Your documents have been successfully processed and verified. 
                You now have full access to all banking services.
              </Typography>
            </Box>
          </Stack>
        </Card>

        <Stack spacing={2}>
          <Button
            variant="contained"
            fullWidth
            onClick={() => {
              // KYC complete - call onComplete callback
              onComplete?.();
            }}
            sx={{ 
              borderRadius: 2,
              textTransform: 'none',
              fontWeight: 600
            }}
          >
            Done
          </Button>
          
          <Button
            variant="outlined"
            fullWidth
            onClick={async () => {
              try {
                const sid = (session as any).sessionId;
                if (!sid || !user?.id) return;
                const { KycApi } = await import('../../lib/api');
                await KycApi.certificate(sid);
                const { data: blob } = await KycApi.downloadCertificate(user.id);
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `kyc_certificate_${user.id}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              } catch {}
            }}
            sx={{ 
              borderRadius: 2,
              textTransform: 'none',
              fontWeight: 600
            }}
          >
            Download Certificate
          </Button>
          
          <Button
            variant="text"
            fullWidth
            onClick={onComplete}
            sx={{ 
              borderRadius: 2,
              textTransform: 'none',
              fontWeight: 600
            }}
          >
            Do Later
          </Button>
        </Stack>
      </Shell>
    );
  }

  if (state === 'result_pending_review') {
    return (
      <Shell 
        title="Manual Review Required"
        description="Your verification has been submitted and requires manual review by our team."
        showProgress={false}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
      >
        <Card variant="outlined" sx={{ p: 4, textAlign: 'center', mb: 3, bgcolor: 'warning.main' + '08' }}>
          <Stack alignItems="center" spacing={3}>
            <Box sx={{
              width: 80,
              height: 80,
              borderRadius: '50%',
              bgcolor: 'warning.main',
              color: 'white',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              mb: 2
            }}>
              <HourglassEmpty sx={{ fontSize: 40 }} />
            </Box>
            
            <Box>
              <Typography variant="h5" sx={{ fontWeight: 700, mb: 1, color: 'warning.dark' }}>
                Pending Review
              </Typography>
              <Typography variant="body1" color="text.secondary">
                Your documents have been submitted successfully. Our team will review your verification
                and you'll receive an email notification once the review is complete.
              </Typography>
            </Box>
          </Stack>
        </Card>

        <Alert severity="info" sx={{ mb: 3, borderRadius: 2 }}>
          <Typography variant="body2">
            <strong>What happens next?</strong>
          </Typography>
          <Typography variant="body2" sx={{ mt: 1 }}>
            • Our team will review your submitted documents within 1-2 business days
          </Typography>
          <Typography variant="body2">
            • You'll receive an email notification with the outcome
          </Typography>
          <Typography variant="body2">
            • You can continue using the app while waiting for review
          </Typography>
        </Alert>

        <Stack spacing={2}>
          <Button
            variant="contained"
            fullWidth
            onClick={onComplete}
            sx={{ 
              borderRadius: 2,
              py: 1.5,
              textTransform: 'none',
              fontWeight: 600
            }}
          >
            Continue to Dashboard
          </Button>
        </Stack>
      </Shell>
    );
  }

  if (state === 'result_error') {
    const rawNotes = kycResult?.notes || session.error;
    const parsedFailure = rawNotes ? parseKycFailureNotes(rawNotes) : null;

    // Structured document details — prefer parsed JSON from async worker,
    // fall back to real-time errorDetails from the sync validation path
    const liveDetails: Record<string, KycDocumentResult> | null =
      session.errorDetails
        ? (session.errorDetails.details ?? session.errorDetails)
        : null;

    const documentResults: Record<string, KycDocumentResult> | null =
      parsedFailure?.documents ?? liveDetails ?? null;

    return (
      <Shell
        title="Verification Failed"
        description="We couldn't verify your identity with the provided documents. Please review the issues below and try again."
        primary="Retry Verification"
        onPrimary={() => { setState('review'); }}
        secondary="Start Fresh Session"
        showProgress={false}
        back={back}
        getCurrentStep={getCurrentStep}
        getProgressPercentage={getProgressPercentage}
        onSecondary={async () => {
          try {
            await session.resetSession();
            setCapturedPhotos({});
            setDocType(null);
            setState('consent');
            showSuccess('New Session Created', 'Starting fresh with a new verification session');
          } catch (error: any) {
            if (error?.response?.status === 429 && error?.response?.data?.error === 'kyc_daily_limit_exceeded') {
              showError(
                'Daily Limit Reached',
                'You have used all 4 verification attempts for today. Please try again in 24 hours.'
              );
            } else {
              showError('Session Error', 'Failed to create new session. Please try again.');
            }
          }
        }}
      >
        {/* Document-by-document breakdown */}
        {documentResults && Object.keys(documentResults).length > 0 ? (
          <Alert severity="error" sx={{ borderRadius: 2, mb: 2, '& .MuiAlert-message': { width: '100%' } }}>
            <AlertTitle sx={{ fontWeight: 700 }}>What went wrong</AlertTitle>
            <Stack spacing={1.5} sx={{ mt: 1 }}>
              {Object.entries(documentResults).map(([role, result]) => (
                <KycDocumentFailureCard key={role} role={role} result={result} />
              ))}
            </Stack>
          </Alert>
        ) : rawNotes ? (
          /* Fallback: plain-text notes for old sessions stored before JSON format */
          <Alert severity="error" sx={{ borderRadius: 2, mb: 2 }}>
            <AlertTitle sx={{ fontWeight: 700 }}>Failure Details</AlertTitle>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', mt: 0.5 }}>
              {rawNotes}
            </Typography>
          </Alert>
        ) : null}

        {/* Action guide */}
        <Alert severity="info" sx={{ borderRadius: 2, mb: 2 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>What to do next</AlertTitle>
          <Stack spacing={0.5} sx={{ mt: 0.5 }}>
            <Typography variant="body2">
              <strong>Retry Verification</strong> — re-upload your photos using the same session.
            </Typography>
            <Typography variant="body2">
              <strong>Start Fresh Session</strong> — clear everything and start over with a new 30-minute timer.
            </Typography>
          </Stack>
        </Alert>

        {/* Tips */}
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          <AlertTitle sx={{ fontWeight: 700 }}>Tips for better photos</AlertTitle>
          <Stack component="ul" spacing={0.25} sx={{ m: 0, pl: 2 }}>
            {[
              'Use good, even lighting — avoid shadows and glare',
              'Hold documents flat and ensure all corners are visible',
              'For selfies: look straight at the camera with a neutral expression',
              'Do not upload photos of your ID card for the selfie step',
              'Make sure all text on the document is sharp and readable',
            ].map((tip, i) => (
              <Typography key={i} component="li" variant="body2">{tip}</Typography>
            ))}
          </Stack>
        </Alert>
      </Shell>
    );
  }

  // Camera Capture Modal
  function getCameraTitle() {
    switch (currentCaptureType) {
      case 'front':
        return 'Capture Document Front';
      case 'back':
        return 'Capture Document Back';
      case 'selfie':
        return 'Take Selfie';
      case 'hold':
        return 'Selfie with ID';
      default:
        return 'Capture Photo';
    }
  }

  // Handle exit state render (should be caught by useEffect, but just in case)
  if (state === 'exit') {
    return (
      <Box sx={{ p: 3, textAlign: 'center' }}>
        <CircularProgress />
        <Typography variant="body2" sx={{ mt: 2 }}>Closing...</Typography>
      </Box>
    );
  }

  // This return should never be reached due to state-specific returns above
  console.error('KycFlow: Unhandled state:', state, 'docType:', docType);
  return (
    <Box sx={{ p: 3, textAlign: 'center' }}>
      <Alert severity="error">
        <Typography variant="h6" sx={{ mb: 1 }}>
          Navigation Error
        </Typography>
        <Typography variant="body2" sx={{ mb: 2 }}>
          The KYC flow reached an unexpected state: <strong>{state}</strong> with document type: <strong>{docType || 'none'}</strong>.
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          This usually happens when document type selection doesn't match the flow step.
        </Typography>
        <Stack direction="row" spacing={2} justifyContent="center">
          <Button variant="outlined" onClick={() => setState('consent')}>
            Start Over
          </Button>
          <Button variant="contained" onClick={() => setState('biometric_consent')}>
            Restart Verification
          </Button>
        </Stack>
      </Alert>
    </Box>
  );
}


