import { useState, useEffect, type ChangeEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Box,
  Typography,
  Button,
  Stack,
  Card,
  CardContent,
  Alert,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Radio,
  RadioGroup,
  FormControlLabel,
  FormLabel,
  Switch,
  Chip,
  CircularProgress,
  Paper,
  Divider,
  Container,
  LinearProgress,
  Checkbox,
  Autocomplete
} from '@mui/material';
import {
  ArrowBack,
  ArrowForward,
  PersonAdd,
  CameraAlt,
  CheckCircle,
  Search as SearchIcon,
  Upload as UploadIcon,
  Info as InfoIcon
} from '@mui/icons-material';
import { AgentApi, api, LookupsApi, FuneralApi } from '../lib/api';
import type { ClientLookupResult } from '../lib/api';
import logger from '../lib/logger';
import { formatDateDMY } from '../lib/date';
import { CameraCapture } from '../components/CameraCapture';
import { DocumentPreview } from '../components/DocumentPreview';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import StepperHeader from '../components/kyc/StepperHeader';
import AddressEntryStep from '../components/kyc/AddressEntryStep';
import PostalAddressEntryStep from '../components/kyc/PostalAddressEntryStep';
import EmploymentEntryStep, { INCOME_SOURCE_OPTIONS } from '../components/kyc/EmploymentEntryStep';
import type { ContactData } from '../components/kyc/ContactEntryStep';
import { PhoneInput } from '../components/form/PhoneInput';
import { FormErrorSummary } from '../components/form/FormErrorSummary';
import { useFormErrors } from '../hooks/useFormErrors';
import { validateEmail, validatePhone, validateName } from '../lib/validators';
import { LinkExistingUserDialog } from '../components/agent/LinkExistingUserDialog';
import { VerifyExistingClientStep } from '../components/agent/VerifyExistingClientStep';

/** Map ICON single-letter marital codes to the full uppercased values used by the dropdown. */
const ICON_MARITAL_MAP: Record<string, string> = {
  M: 'MARRIED', S: 'SINGLE', D: 'DIVORCED', W: 'WIDOWED', SE: 'SEPARATED',
};
function normalizeIconMaritalStatus(raw: string): string {
  const upper = raw.trim().toUpperCase();
  return ICON_MARITAL_MAP[upper] ?? upper;
}

const steps = [
  'Search or Create Client',
  'Upload ID Documents',
  'Enter Identity Details',
  'Residential Address',
  'Postal Address',
  'Employment Details',
  'Health & Waiting Period',
  'Review & Submit'
];

type YesNoAnswer = 'yes' | 'no';

interface LifeHealthScreeningData {
  cancelledPreviousFuneralPolicy?: YesNoAnswer;
  bpCholesterolDiabetes?: YesNoAnswer;
  tbOrHiv?: YesNoAnswer;
  declinedLifeMedical?: YesNoAnswer;
  lungsLiverKidneysEpilepsy?: YesNoAnswer;
  heartStrokeCancerParalysis?: YesNoAnswer;
}

const LIFE_HEALTH_QUESTIONS: Array<{ key: keyof LifeHealthScreeningData; label: string; helper?: string }> = [
  {
    key: 'cancelledPreviousFuneralPolicy',
    label: 'Waiting Period Question for Policy Owner',
    helper:
      'To benefit from a reduced waiting period on your new funeral policy, please confirm if you or any member has cancelled a previous funeral policy in the last 31 days, and that you can provide us with proof of cancellation.',
  },
  {
    key: 'bpCholesterolDiabetes',
    label: 'Have you ever been advised by your doctor or nurse to take medicine for high blood pressure, high cholesterol, high sugar levels, or diabetes?',
  },
  {
    key: 'tbOrHiv',
    label: 'Have you ever had Tuberculosis (TB) or HIV/AIDS?',
  },
  {
    key: 'declinedLifeMedical',
    label: 'Has any other insurance company declined your application for life insurance due to medical reasons?',
  },
  {
    key: 'lungsLiverKidneysEpilepsy',
    label: 'Have you been advised by a doctor or nurse to take medicine for your lungs, liver, kidneys, or ongoing epileptic attacks?',
  },
  {
    key: 'heartStrokeCancerParalysis',
    label: 'Have you ever had heart problems, a stroke, cancer or paralysis?',
  },
];

interface Client {
  id: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  cellPhone: string;
  kycStatus?: string;
}

interface CapturedPhoto {
  role: 'ID_FRONT' | 'ID_BACK';
  file: File | null;
  preview: string;
  tempId: number | null;
  mimeType: string;
  sizeBytes: number;
  uploading: boolean;
  uploadProgress: number;
  uploadFailed: boolean;
}

interface IdentityData {
  // Core identity
  title?: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  dateOfBirth: string;
  sex: 'M' | 'F' | '';
  nationality: string;
  idType?: string;
  idNumber: string;
  // Extended identity fields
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
  // Passport fields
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

interface LookupOption {
  value: string;
  label: string;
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

/**
 * Normalize an ICON title (e.g. "MRS", "Mr.", "miss") to one of the option `value`
 * strings returned by `/lookups/title`. Compares case-insensitively against both the
 * stored `value` (e.g. "mrs") and `label` (e.g. "Mrs"). Returns `null` if no match.
 */
function normalizeIconTitleToLookupValue(
  iconTitle: string | undefined | null,
  options: Array<{ value: string; label: string }>
): string | null {
  if (!iconTitle) return null;
  const cleaned = iconTitle.replace(/\./g, '').trim().toLowerCase();
  if (!cleaned) return null;
  const direct = options.find(
    (o) => o.value.toLowerCase() === cleaned || o.label.toLowerCase() === cleaned
  );
  return direct ? direct.value : null;
}

export default function AgentKycWizardPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { showSuccess, showError, showInfo } = useNotificationHelpers();
  
  // State
  const [activeStep, setActiveStep] = useState(0);
  const [loading, setLoading] = useState(false);
  // Scoped to AgentApi.createClient + post-create flow only — does NOT disable Next.
  const [creatingClient, setCreatingClient] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Verification mode for existing clients
  const [isVerificationMode, setIsVerificationMode] = useState(false);
  const [showVerificationStep, setShowVerificationStep] = useState(false);
  
  // Conflict handling for duplicate ID numbers
  const [conflictUser, setConflictUser] = useState<{
    userId: string;
    email: string;
    firstName?: string;
    lastName?: string;
    kycStatus: string;
  } | null>(null);
  const [showLinkDialog, setShowLinkDialog] = useState(false);
  
  // Step 0: Search or Create Client
  const [searchMode, setSearchMode] = useState<'search' | 'create'>('search');
  const [searchBy, setSearchBy] = useState<'email' | 'id_number'>('email');
  const [searchValue, setSearchValue] = useState('');
  const [searchResult, setSearchResult] = useState<any>(null);
  // Track if identity fields came from existing verified record (makes some fields read-only)
  const [hasExistingIdentity, setHasExistingIdentity] = useState(false);
  const [clientData, setClientData] = useState({
    email: '',
    firstName: '',
    lastName: '',
    mobile: '+264', // Pre-fill with default country code
    idNumber: '' // Optional ID number for early conflict detection
  });
  const [selectedClient, setSelectedClient] = useState<Client | null>(null);
  const [useAliasEmail, setUseAliasEmail] = useState(false);
  const [aliasEmailLoading, setAliasEmailLoading] = useState(false);
  const [iconLookupStatus, setIconLookupStatus] = useState<'idle' | 'loading' | 'found' | 'new' | 'error'>('idle');
  
  // Form error handling
  const formErrors = useFormErrors();
  
  // Country options for dropdowns
  const [countryOptions, setCountryOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [titleOptions, setTitleOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [residenceOptions, setResidenceOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [maritalStatusOptions, setMaritalStatusOptions] = useState<Array<{ value: string; label: string }>>([]);
  const [qualificationOptions, setQualificationOptions] = useState<Array<{ value: string; label: string }>>([]);
  
  // Step 1: Document Upload
  const [documentType, setDocumentType] = useState<'ID_CARD' | 'DRIVER_LICENCE' | 'PASSPORT'>('ID_CARD');
  const [photos, setPhotos] = useState<Record<'ID_FRONT' | 'ID_BACK', CapturedPhoto | null>>({
    ID_FRONT: null,
    ID_BACK: null
  });
  const [cameraOpen, setCameraOpen] = useState(false);
  const [currentCaptureRole, setCurrentCaptureRole] = useState<'ID_FRONT' | 'ID_BACK' | null>(null);
  
  // Step 2: Identity Details
  const [residentialAddress, setResidentialAddress] = useState<AddressData>({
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

  const [postalAddress, setPostalAddress] = useState<PostalAddressData>({
    postalType: undefined,
    postalIdentifier: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    region: '',
    country: '',
    postalCode: ''
  });

  const [identityData, setIdentityData] = useState<IdentityData>({
    title: '',
    firstName: '',
    lastName: '',
    middleName: '',
    dateOfBirth: '',
    sex: '',
    nationality: 'NA',
    idType: '',
    idNumber: '',
    maritalStatus: '',
    qualificationLevel: '',
    marriedInCommunityOfProperty: false,
    spouseFirstName: '',
    spouseLastName: '',
    spouseIdNumber: '',
    spouseDateOfBirth: '',
    placeOfBirth: '',
    countryOfBirth: 'NA',
    residenceStatus: '',
    passportIssueDate: '',
    passportExpiryDate: '',
    passportIssuePlace: '',
    passportIssueCountry: ''
  });
  
  // Step 3: Employment Details
  const [employmentData, setEmploymentData] = useState<EmploymentData>({
    employmentStatus: '',
    occupation: '',
    designation: '',
    employerName: '',
    incomeFrequency: 'MONTHLY',
    totalMonthlyIncome: undefined,
    marriedInCommunityOfProperty: false,
    srcfundsSalary: false,
    srcfundsBusiness: false,
    srcfundsInvestment: false,
    srcfundsPension: false,
    srcfundsOther: false,
    srcfundsOtherDescription: ''
  });

  // Step 7: MyCover Life health / waiting-period screening
  const [lifeHealthScreening, setLifeHealthScreening] = useState<LifeHealthScreeningData>({});

  // Step 6: Contact Details
  const [contactData, setContactData] = useState<ContactData>({
    mobileCountryCode: '+264',
    mobileNumber: '',
    email: '',
    allowEmail: true,
    allowSms: true,
    allowPhone: true,
    allowDirectMail: false
  });

  // Result
  const [kycResult, setKycResult] = useState<any>(null);

  // Fetch dropdown options on mount
  useEffect(() => {
    const fetchDropdownOptions = async () => {
      try {
        const countryResponse = await api.get('/lookups/country');
        if (Array.isArray(countryResponse.data)) {
          setCountryOptions(countryResponse.data);
        }
        
        const titleResponse = await api.get('/lookups/title');
        if (Array.isArray(titleResponse.data)) {
          setTitleOptions(titleResponse.data);
        }

        const residenceResponse = await api.get('/lookups/residence_status');
        if (Array.isArray(residenceResponse.data)) {
          setResidenceOptions(residenceResponse.data);
        }

        const maritalResponse = await LookupsApi.list('marital_status');
        if (Array.isArray(maritalResponse.data)) setMaritalStatusOptions(maritalResponse.data);

        const qualificationResponse = await LookupsApi.list('qualification_level');
        if (Array.isArray(qualificationResponse.data)) setQualificationOptions(qualificationResponse.data);

      } catch (error) {
        setCountryOptions([]);
        setTitleOptions([]);
      }
    };
    fetchDropdownOptions();
  }, []);

  // Load existing KYC documents when client is selected
  useEffect(() => {
    const loadExistingDocuments = async () => {
      if (!selectedClient) return;
      
      // Get KYC status from multiple possible sources
      const kycStatus = selectedClient.kycStatus || (selectedClient as any).kyc_status;
      
      // Log the actual status for debugging
      logger.info('AGENT_KYC_WIZARD', 'Document load check', { 
        clientId: selectedClient.userId,
        kycStatus: kycStatus,
        kycStatusType: typeof kycStatus,
        isVerificationMode,
        showVerificationStep
      });
      
      // Skip loading documents if client is already KYC verified (case-insensitive)
      if (kycStatus && String(kycStatus).toUpperCase() === 'PASSED') {
        logger.info('AGENT_KYC_WIZARD', 'Skipping document load - client already verified', { 
          clientId: selectedClient.userId,
          kycStatus: kycStatus
        });
        return;
      }
      
      // Skip loading documents if already in verification mode
      // (VerifyExistingClientStep will fetch its own documents)
      if (isVerificationMode || showVerificationStep) {
        logger.info('AGENT_KYC_WIZARD', 'Skipping document load - in verification mode', { 
          clientId: selectedClient.userId 
        });
        return;
      }
      
      try {
        const response = await AgentApi.getKycDocuments(selectedClient.userId);
        const docs = response.data.documents || [];
        
        // Map documents to photos state
        const photoState: Record<'ID_FRONT' | 'ID_BACK', CapturedPhoto | null> = {
          ID_FRONT: null,
          ID_BACK: null
        };
        
        // Results are ordered newest-first; only take the first match per role
        for (const doc of docs) {
          const role = doc.role as 'ID_FRONT' | 'ID_BACK';
          if ((role === 'ID_FRONT' || role === 'ID_BACK') && !photoState[role]) {
            const previewUrl = `/api/agents/kyc/temp-uploads/${doc.tempId}/view`;
            photoState[role] = {
              role: role,
              file: null,
              preview: previewUrl,
              tempId: doc.tempId,
              mimeType: doc.mimeType,
              sizeBytes: doc.sizeBytes,
              uploading: false,
              uploadProgress: 0,
              uploadFailed: false,
            };
          }
        }
        
        setPhotos(photoState);
        
        if (docs.length > 0) {
          logger.info('AGENT_KYC_WIZARD', 'Loaded existing documents', { 
            clientId: selectedClient.userId, 
            count: docs.length 
          });
        }
      } catch (error) {
        logger.error('AGENT_KYC_WIZARD', 'Failed to load existing documents', { error });
        // Don't show error to user - just start fresh
      }
    };
    
    loadExistingDocuments();
  }, [selectedClient, isVerificationMode, showVerificationStep]);

  // Pre-populate contactData when a client is selected
  useEffect(() => {
    if (!selectedClient) return;
    const cellPhone = selectedClient.cellPhone || '';
    let countryCode = '+264';
    let mobileNum = '';
    if (cellPhone) {
      if (cellPhone.startsWith('+')) {
        const match = cellPhone.match(/^(\+\d{1,3})(.+)$/);
        if (match) {
          countryCode = match[1]!;
          mobileNum = match[2]!.replace(/\s+/g, '');
        } else {
          mobileNum = cellPhone.replace(/\s+/g, '');
        }
      } else {
        mobileNum = cellPhone.replace(/\s+/g, '');
      }
    }
    setContactData(prev => ({
      ...prev,
      mobileCountryCode: countryCode,
      mobileNumber: mobileNum,
      email: selectedClient.email || ''
    }));
  }, [selectedClient]);

  // Handle clientId URL parameter
  useEffect(() => {
    const clientIdParam = searchParams.get('clientId');
    if (clientIdParam) {
      logger.info('AGENT_KYC_WIZARD', 'Client ID provided via URL', { clientId: clientIdParam });
      loadClientById(clientIdParam);
    }
  }, [searchParams]);

  // Load client directly by ID, hydrating identity/contact/address/employment from
  // the enriched /agents/clients/:userId payload so a partially-completed KYC can
  // be resumed without losing data.
  const loadClientById = async (clientId: string) => {
    setLoading(true);
    setError(null);

    try {
      const response = await AgentApi.getClient(clientId);
      const clientRow = (response.data as any).client || response.data;
      const identity = (response.data as any).identity || null;
      const contact = (response.data as any).contact || null;
      const address = (response.data as any).address || null;
      const employment = (response.data as any).employment || null;

      if (!clientRow) {
        setError('Client not found');
        return;
      }

      const firstName = identity?.firstName || clientRow.firstName || clientRow.first_name || '';
      const lastName = identity?.lastName || clientRow.lastName || clientRow.last_name || '';

      const client: Client = {
        userId: String(clientRow.id),
        id: String(clientRow.id),
        email: clientRow.email,
        firstName,
        lastName,
        cellPhone: clientRow.cellPhone || clientRow.cell_phone || contact?.mobileNumber || '',
        kycStatus: clientRow.kyc_status || clientRow.kycStatus
      };

      setSelectedClient(client);

      // Hydrate identity from DB (handles partially-complete KYC).
      if (identity) {
        setHasExistingIdentity(true);
        const formattedDob = identity.dateOfBirth?.includes?.('T')
          ? identity.dateOfBirth.split('T')[0]
          : identity.dateOfBirth || '';
        const formattedSpouseDob = identity.spouseDateOfBirth?.includes?.('T')
          ? identity.spouseDateOfBirth.split('T')[0]
          : identity.spouseDateOfBirth || '';

        setIdentityData(prev => ({
          ...prev,
          title: normalizeIconTitleToLookupValue(identity.title, titleOptions) || identity.title || prev.title,
          firstName: identity.firstName || prev.firstName,
          middleName: identity.middleName || prev.middleName,
          lastName: identity.lastName || prev.lastName,
          dateOfBirth: formattedDob || prev.dateOfBirth,
          sex: identity.sex || prev.sex,
          nationality: identity.nationality || prev.nationality,
          placeOfBirth: identity.placeOfBirth || prev.placeOfBirth,
          countryOfBirth: identity.countryOfBirth || prev.countryOfBirth,
          residenceStatus: identity.residenceStatus || prev.residenceStatus,
          idType: identity.idType || prev.idType,
          idNumber: identity.idNumber || prev.idNumber,
          maritalStatus: identity.maritalStatus || prev.maritalStatus,
          marriedInCommunityOfProperty:
            identity.marriedInCommunityOfProperty ?? prev.marriedInCommunityOfProperty,
          spouseFirstName: identity.spouseFirstName || prev.spouseFirstName,
          spouseLastName: identity.spouseLastName || prev.spouseLastName,
          spouseIdNumber: identity.spouseIdNumber || prev.spouseIdNumber,
          spouseDateOfBirth: formattedSpouseDob || prev.spouseDateOfBirth,
        }));
      } else {
        const prefillIdNumber = clientRow.id_number || clientRow.idNumber || '';
        const prefillDob = prefillIdNumber ? dobFromNamibianId(prefillIdNumber) : null;
        setIdentityData(prev => ({
          ...prev,
          firstName,
          lastName,
          idNumber: prefillIdNumber || prev.idNumber,
          ...(prefillDob && { dateOfBirth: prefillDob }),
        }));
      }

      if (contact) {
        setContactData(prev => ({
          ...prev,
          mobileCountryCode: contact.mobileCountryCode || prev.mobileCountryCode,
          mobileNumber: contact.mobileNumber || prev.mobileNumber,
          email: contact.email || prev.email,
          allowEmail: contact.allowEmail ?? prev.allowEmail,
          allowSms: contact.allowSms ?? prev.allowSms,
          allowPhone: contact.allowPhone ?? prev.allowPhone,
          allowDirectMail: contact.allowDirectMail ?? prev.allowDirectMail,
        }));
      }

      if (address) {
        setResidentialAddress(prev => ({
          ...prev,
          unitNumber: address.unitNumber || prev.unitNumber,
          buildingName: address.buildingName || prev.buildingName,
          streetNumber: address.streetNumber || prev.streetNumber,
          streetName: address.streetName || prev.streetName,
          addressLine1: address.addressLine1 || prev.addressLine1,
          addressLine2: address.addressLine2 || prev.addressLine2,
          suburb: address.suburb || prev.suburb,
          city: address.city || prev.city,
          region: address.region || prev.region,
          country: address.country || prev.country,
          postalCode: address.postalCode || prev.postalCode,
        }));
      }

      if (employment) {
        setEmploymentData(prev => ({
          ...prev,
          employmentStatus: employment.employmentStatus || prev.employmentStatus,
          occupation: employment.occupation || prev.occupation,
          employerName: employment.employerName || prev.employerName,
          incomeFrequency: employment.incomeFrequency || prev.incomeFrequency,
          totalMonthlyIncome: employment.totalMonthlyIncome ?? prev.totalMonthlyIncome,
          marriedInCommunityOfProperty:
            employment.marriedInCommunityOfProperty ?? prev.marriedInCommunityOfProperty,
          srcfundsSalary: employment.srcfundsSalary ?? prev.srcfundsSalary,
          srcfundsBusiness: employment.srcfundsBusiness ?? prev.srcfundsBusiness,
          srcfundsInvestment: employment.srcfundsInvestment ?? prev.srcfundsInvestment,
          srcfundsPension: employment.srcfundsPension ?? prev.srcfundsPension,
          srcfundsOther: employment.srcfundsOther ?? prev.srcfundsOther,
          srcfundsOtherDescription:
            employment.srcfundsOtherDescription || prev.srcfundsOtherDescription,
        }));
      }

      // Background ICON enrichment for cisNumber backfill (non-blocking).
      const idForLookup = identity?.idNumber;
      if (idForLookup && String(idForLookup).replace(/\D/g, '').length >= 11) {
        void performIconLookupForAgent(String(idForLookup), {
          mode: 'cis-only',
          userId: clientRow.id,
        });
      }

      setActiveStep(1);
      logger.info('AGENT_KYC_WIZARD', 'Client loaded and hydrated for KYC resume', {
        clientId,
        hadIdentity: !!identity,
        hadContact: !!contact,
        hadAddress: !!address,
        hadEmployment: !!employment,
      });
    } catch (err: any) {
      logger.error('AGENT_KYC_WIZARD', 'Failed to load client', { error: err });
      setError(err?.response?.data?.message || 'Failed to load client');
    } finally {
      setLoading(false);
    }
  };

  // Step 0: Search for existing client
  const handleSearch = async () => {
    if (!searchValue.trim()) {
      setError('Please enter a search value');
      return;
    }

    setLoading(true);
    setError(null);
    
    try {
      const params = searchBy === 'email'
        ? { email: searchValue }
        : { id_number: searchValue, id_type: 'NATIONAL_ID' as const };
      
      const response = await AgentApi.searchClient(params);

      setSearchResult(response.data);

      // ALWAYS call ICON for 11+ digit ID searches, regardless of whether the client
      // exists in our DB. For existing clients we use the result only to capture the
      // missing `cis_number` (DB stays authoritative for everything else).
      const isIdSearch =
        searchBy === 'id_number' && searchValue.replace(/\D/g, '').length >= 11;

      if (response.data.exists) {
        if (isIdSearch && response.data.user?.id) {
          // Fire-and-forget so the agent can click "Select This Client" immediately.
          void performIconLookupForAgent(searchValue, {
            mode: 'cis-only',
            userId: response.data.user.id,
          });
        }
        showInfo('Client Found', 'This client already exists. Click to select them.');
      } else if (isIdSearch) {
        // Client not in NedAccess — try ICON lookup to prefill the create form.
        const iconResult = await performIconLookupForAgent(searchValue);
        if (iconResult?.isExistingClient && iconResult.identity) {
          setSearchMode('create');
          setClientData(prev => ({
            ...prev,
            firstName: iconResult.identity?.firstName || prev.firstName,
            lastName: iconResult.identity?.lastName || prev.lastName,
            email: iconResult.contact?.email || prev.email,
            idNumber: searchValue,
          }));
          showInfo(
            'Client Found in Nedbank',
            'Client not in NedAccess but found in Nedbank. Details prefilled — create the client to proceed.'
          );
        } else {
          showInfo('No Client Found', 'No client found. You can create a new one.');
        }
      } else {
        showInfo('No Client Found', 'No client found with this information. You can create a new one.');
      }

      logger.info('AGENT_KYC_WIZARD', 'Client search completed', { 
        searchBy, 
        exists: response.data.exists 
      });
    } catch (err: any) {
      logger.error('AGENT_KYC_WIZARD', 'Client search failed', { error: err });
      setError(err?.response?.data?.message || 'Search failed');
    } finally {
      setLoading(false);
    }
  };

  // Step 0: Select existing client from search
  const handleSelectExistingClient = async () => {
    if (!searchResult?.user) return;
    
    const user = searchResult.user;
    const identity = searchResult.identity;
    const employment = searchResult.employment;
    const address = searchResult.address;
    // extractedData contains all original fields including marital status, address, etc.
    const extractedData = identity?.extractedData;
    
    const client: Client = {
      userId: user.id,
      id: user.id,
      email: user.email,
      firstName: identity?.firstName || user.firstName || user.first_name || '',
      lastName: identity?.lastName || user.lastName || user.last_name || '',
      cellPhone: user.cellPhone || user.cell_phone || user.mobile || '',
      kycStatus: user.kycStatus || user.kyc_status
    };
    
    setSelectedClient(client);
    
    // Check if client is already verified before proceeding
    if (client.kycStatus === 'PASSED') {
      try {
        setLoading(true);
        const verifyResponse = await AgentApi.getClientVerificationStatus(Number(client.userId));
        const verifyData = verifyResponse.data;
        
        if (verifyData.canVerify && !verifyData.isExpired) {
          // Client is verified and not expired - show verification option
          setIsVerificationMode(true);
          setShowVerificationStep(true);
          setActiveStep(1); // Step 1 will now be verification step
          setLoading(false);
          showSuccess('Client Already Verified', `${client.firstName} ${client.lastName} - Review and confirm details`);
          return;
        }
      } catch (err) {
        logger.error('AGENT_KYC_WIZARD', 'Failed to check verification status', { error: err });
        // Continue to normal KYC flow if verification check fails
      } finally {
        setLoading(false);
      }
    }
    
    // Client needs full KYC or verification check failed
    setIsVerificationMode(false);
    setShowVerificationStep(false);
    
    // Pre-fill identity data from existing identity record if available
    if (identity) {
      setHasExistingIdentity(true);
      
      // Format date of birth if present (handle ISO date string)
      let formattedDob = identity.dateOfBirth || '';
      if (formattedDob && formattedDob.includes('T')) {
        formattedDob = formattedDob.split('T')[0] || formattedDob;
      }
      
      // Get address data from address table or extractedData
      const addressData = address || extractedData;
      
      // Format spouse date of birth if present
      let formattedSpouseDob = identity.spouseDateOfBirth || '';
      if (formattedSpouseDob && formattedSpouseDob.includes('T')) {
        formattedSpouseDob = formattedSpouseDob.split('T')[0] || formattedSpouseDob;
      }
      
      setIdentityData(prev => ({
        ...prev,
        title: normalizeIconTitleToLookupValue(identity.title, titleOptions) || identity.title || prev.title,
        firstName: identity.firstName || prev.firstName,
        middleName: identity.middleName || prev.middleName,
        lastName: identity.lastName || prev.lastName,
        dateOfBirth: formattedDob,
        sex: identity.sex || prev.sex,
        nationality: identity.nationality || prev.nationality,
        placeOfBirth: identity.placeOfBirth || prev.placeOfBirth,
        countryOfBirth: identity.countryOfBirth || prev.countryOfBirth,
        residenceStatus: identity.residenceStatus || prev.residenceStatus,
        idType: identity.idType || prev.idType,
        idNumber: identity.idNumber || prev.idNumber,
        // Marital status from identity.maritalStatus or extractedData
        maritalStatus: identity.maritalStatus || extractedData?.maritalStatus || prev.maritalStatus,
        // Spouse details
        marriedInCommunityOfProperty: identity.marriedInCommunityOfProperty ?? prev.marriedInCommunityOfProperty,
        spouseFirstName: identity.spouseFirstName || prev.spouseFirstName,
        spouseLastName: identity.spouseLastName || prev.spouseLastName,
        spouseIdNumber: identity.spouseIdNumber || prev.spouseIdNumber,
        spouseDateOfBirth: formattedSpouseDob || prev.spouseDateOfBirth
      }));

      // Backfill cisNumber from ICON in the background — DB stays authoritative.
      if (identity.idNumber && String(identity.idNumber).replace(/\D/g, '').length >= 11) {
        void performIconLookupForAgent(String(identity.idNumber), {
          mode: 'cis-only',
          userId: client.userId,
        });
      }
      
      // Pre-fill address data if available
      if (addressData) {
        setResidentialAddress(prev => ({
          ...prev,
          unitNumber: addressData.unitNumber || prev.unitNumber,
          buildingName: addressData.buildingName || prev.buildingName,
          streetNumber: addressData.streetNumber || prev.streetNumber,
          streetName: addressData.streetName || prev.streetName,
          addressLine1: addressData.addressLine1 || prev.addressLine1,
          addressLine2: addressData.addressLine2 || prev.addressLine2,
          suburb: addressData.suburb || prev.suburb,
          city: addressData.city || prev.city,
          region: addressData.region || prev.region,
          country: addressData.country || prev.country,
          postalCode: addressData.postalCode || prev.postalCode
        }));
      }
      
      // Pre-fill employment data if available
      if (employment) {
        setEmploymentData(prev => ({
          ...prev,
          employmentStatus: employment.employmentStatus || prev.employmentStatus,
          occupation: employment.occupation || prev.occupation,
          employerName: employment.employerName || prev.employerName,
          incomeFrequency: employment.incomeFrequency || prev.incomeFrequency,
          totalMonthlyIncome: employment.totalMonthlyIncome ?? prev.totalMonthlyIncome,
          marriedInCommunityOfProperty: employment.marriedInCommunityOfProperty ?? prev.marriedInCommunityOfProperty,
          srcfundsSalary: employment.srcfundsSalary ?? prev.srcfundsSalary,
          srcfundsBusiness: employment.srcfundsBusiness ?? prev.srcfundsBusiness,
          srcfundsInvestment: employment.srcfundsInvestment ?? prev.srcfundsInvestment,
          srcfundsPension: employment.srcfundsPension ?? prev.srcfundsPension,
          srcfundsOther: employment.srcfundsOther ?? prev.srcfundsOther,
          srcfundsOtherDescription: employment.srcfundsOtherDescription || prev.srcfundsOtherDescription,
        }));
      }
      
      showSuccess('Client Selected', `${client.firstName} ${client.lastName} - All data pre-filled from previous verification`);
    } else {
      setHasExistingIdentity(false);
      // Pre-fill only basic identity data from user record
      setIdentityData(prev => ({
        ...prev,
        firstName: client.firstName,
        lastName: client.lastName
      }));
      showSuccess('Client Selected', `Proceeding with ${client.firstName} ${client.lastName}`);
    }
    
    setActiveStep(1);
  };

  /**
   * Fire ICON GetClientDetails lookup and (optionally) prefill identity/contact/address/employment
   * from the Nedbank response. Non-blocking: errors are swallowed.
   *
   * `mode = 'fill'` overwrites empty fields only (default).
   * `mode = 'cis-only'` returns the result and does NOT prefill state — used when the client
   * already exists in our DB and we want to keep our DB values authoritative while still
   * capturing the Nedbank `cisNumber`.
   */
  const performIconLookupForAgent = async (
    idNumber: string,
    options: { mode?: 'fill' | 'cis-only'; userId?: string | number } = {}
  ): Promise<ClientLookupResult | null> => {
    const { mode = 'fill', userId } = options;
    if (!idNumber || idNumber.replace(/\D/g, '').length < 11) return null;
    setIconLookupStatus('loading');
    try {
      const { data: result } = await FuneralApi.clientLookup(idNumber);
      if (result.isExistingClient && result.identity) {
        const id = result.identity;

        if (mode === 'fill') {
          setIdentityData(prev => ({
            ...prev,
            ...(id.firstName && !prev.firstName ? { firstName: id.firstName } : {}),
            ...(id.middleName && !prev.middleName ? { middleName: id.middleName } : {}),
            ...(id.lastName && !prev.lastName ? { lastName: id.lastName } : {}),
            ...(id.dateOfBirth && !prev.dateOfBirth ? { dateOfBirth: id.dateOfBirth } : {}),
            ...(id.gender && !prev.sex ? { sex: id.gender as 'M' | 'F' } : {}),
            ...((() => {
              const iconNationality = id.nationality || id.countryOfCitizenship;
              return iconNationality && (!prev.nationality || prev.nationality === 'NA')
                ? { nationality: iconNationality }
                : {};
            })()),
            // Normalize ICON title (e.g. "MRS") to lookup `value` (e.g. "mrs") so the Select
            // shows a label instead of going blank.
            ...(id.title && !prev.title
              ? { title: normalizeIconTitleToLookupValue(id.title, titleOptions) ?? id.title }
              : {}),
            ...(id.maritalStatus && !prev.maritalStatus
              ? { maritalStatus: normalizeIconMaritalStatus(id.maritalStatus) }
              : {}),
            ...(id.countryOfBirth && !prev.countryOfBirth ? { countryOfBirth: id.countryOfBirth } : {}),
            ...(id.multipleNationality !== undefined && prev.hasMultipleCitizenships === undefined
              ? { hasMultipleCitizenships: id.multipleNationality }
              : {}),
          }));

          if (result.contact?.email) {
            // Mirror email into the create-client field too (it never picked up ICON before).
            setClientData(prev => (prev.email ? prev : { ...prev, email: result.contact!.email! }));
          }

          if (result.contact) {
            setContactData(prev => ({
              ...prev,
              ...(result.contact?.mobileNumber && !prev.mobileNumber
                ? { mobileNumber: result.contact.mobileNumber }
                : {}),
              ...(result.contact?.mobileCountryCode && !prev.mobileCountryCode
                ? { mobileCountryCode: result.contact.mobileCountryCode }
                : {}),
              ...(result.contact?.email && !prev.email ? { email: result.contact.email } : {}),
            }));
          }

          if (result.addresses?.residential) {
            const r = result.addresses.residential;
            setResidentialAddress(prev => ({
              ...prev,
              ...(r.addressLine1 && !prev.addressLine1 ? { addressLine1: r.addressLine1 } : {}),
              ...(r.addressLine2 && !prev.addressLine2 ? { addressLine2: r.addressLine2 } : {}),
              ...(r.city && !prev.city ? { city: r.city } : {}),
              ...(r.region && !prev.region ? { region: r.region } : {}),
              ...(r.postalCode && !prev.postalCode ? { postalCode: r.postalCode } : {}),
              ...(r.country && !prev.country ? { country: r.country } : {}),
            }));
          }

          if (result.addresses?.postal) {
            const p = result.addresses.postal;
            setPostalAddress(prev => ({
              ...prev,
              ...(p.addressLine1 && !prev.addressLine1 ? { addressLine1: p.addressLine1 } : {}),
              ...(p.addressLine2 && !prev.addressLine2 ? { addressLine2: p.addressLine2 } : {}),
              ...(p.city && !prev.city ? { city: p.city } : {}),
              ...(p.region && !prev.region ? { region: p.region } : {}),
              ...(p.postalCode && !prev.postalCode ? { postalCode: p.postalCode } : {}),
              ...(p.country && !prev.country ? { country: p.country } : {}),
            }));
          }

          if (result.employment) {
            const isSalaryEarner = result.employment.sourceOfFunds?.toLowerCase().includes('salary') ?? false;
            setEmploymentData(prev => ({
              ...prev,
              ...(result.employment?.occupation && !prev.occupation
                ? { occupation: result.employment.occupation }
                : {}),
              ...(result.employment?.employerName && isSalaryEarner && !prev.employerName
                ? { employerName: result.employment.employerName }
                : {}),
              ...(result.employment?.sourceOfFunds && prev.srcfundsSalary === undefined
                ? {
                    srcfundsSalary: isSalaryEarner,
                    ...(isSalaryEarner && !prev.incomeSources?.length
                      ? { incomeSources: ['PERMANENT_EMPLOYEE'] }
                      : {}),
                  }
                : {}),
            }));
          }
        }

        // Backfill identities.cis_number whenever we have a userId; the backend skips
        // if we already have one stored.
        if (id.cisNumber && userId) {
          try {
            await AgentApi.setClientCisNumberIfMissing(String(userId), id.cisNumber);
          } catch (cisErr) {
            logger.warn('AGENT_KYC_WIZARD', 'cis_number backfill failed (non-blocking)', {
              error: (cisErr as Error).message,
            });
          }
        }

        setIconLookupStatus('found');
        logger.info('AGENT_KYC_WIZARD', 'ICON client found', {
          idNumber: idNumber.slice(0, 6) + '***',
          mode,
          cisCaptured: !!id.cisNumber,
        });
        return result;
      } else {
        setIconLookupStatus('new');
        return result;
      }
    } catch (err) {
      logger.warn('AGENT_KYC_WIZARD', 'ICON lookup failed (non-blocking)', { error: (err as Error).message });
      setIconLookupStatus('error');
      return null;
    }
  };

  // Step 0: Create new client
  const handleCreateClient = async () => {
    // Clear previous errors
    formErrors.clearAllErrors();
    setError(null);
    
    // Validate client data before submission
    const validationErrors: Record<string, string> = {};
    
    // Validate names
    const firstNameValidation = validateName(clientData.firstName, 'First name');
    if (!firstNameValidation.valid) {
      validationErrors.firstName = firstNameValidation.error || 'Invalid first name';
    }
    
    const lastNameValidation = validateName(clientData.lastName, 'Last name');
    if (!lastNameValidation.valid) {
      validationErrors.lastName = lastNameValidation.error || 'Invalid last name';
    }
    
    // Email is required unless using alias email
    if (!useAliasEmail) {
      if (!clientData.email.trim()) {
        validationErrors.email = 'Email address is required';
      } else {
        const emailValidation = validateEmail(clientData.email);
        if (!emailValidation.valid) {
          validationErrors.email = emailValidation.error || 'Invalid email';
        }
      }
    }

    // ID number is required
    if (!clientData.idNumber.trim()) {
      validationErrors.idNumber = 'ID number is required';
    }
    
    // If there are validation errors, show them and return
    if (Object.keys(validationErrors).length > 0) {
      formErrors.setFieldErrors(validationErrors);
      setError('Please fix the validation errors below');
      showError('Validation Failed', 'Please check your input and try again');
      return;
    }

    setCreatingClient(true);

    try {
      const response = await AgentApi.createClient({
        ...(useAliasEmail ? { useAliasEmail: true } : { email: clientData.email }),
        firstName: clientData.firstName,
        lastName: clientData.lastName,
        idNumber: clientData.idNumber
      });

      const data = response.data;
      const client: Client = {
        userId: data.userId,
        id: data.userId,
        email: data.email || clientData.email,
        firstName: data.firstName || clientData.firstName,
        lastName: data.lastName || clientData.lastName,
        cellPhone: ''
      };

      setSelectedClient(client);

      // Pre-fill identity data (including DOB derived from the ID number)
      const prefillIdNumber = clientData.idNumber || '';
      const prefillDob = prefillIdNumber ? dobFromNamibianId(prefillIdNumber) : null;
      setIdentityData(prev => ({
        ...prev,
        firstName: client.firstName,
        lastName: client.lastName,
        idNumber: prefillIdNumber,
        ...(prefillDob && { dateOfBirth: prefillDob }),
      }));

      // Check if client is already verified — must complete BEFORE we leave step 0
      // (the verification UI uses step 1).
      if (data.kycStatus === 'PASSED') {
        try {
          const verifyResponse = await AgentApi.getClientVerificationStatus(Number(data.userId));
          const verifyData = verifyResponse.data;

          if (verifyData.canVerify && !verifyData.isExpired) {
            setIsVerificationMode(true);
            setShowVerificationStep(true);
            setActiveStep(1);
            showSuccess('Client Created', `${client.firstName} ${client.lastName} has been ${data.created ? 'created' : 'linked'} successfully`);
            return;
          }
        } catch (err) {
          logger.error('AGENT_KYC_WIZARD', 'Failed to check verification status', { error: err });
        }
      }

      setIsVerificationMode(false);
      setShowVerificationStep(false);
      setActiveStep(1);
      showSuccess(
        'Client Created',
        `${client.firstName} ${client.lastName} has been ${data.created ? 'created' : 'linked'} successfully`
      );

      // Fire ICON enrichment in the background AFTER advancing the step so the footer
      // Next button is not blocked by a slow Nedbank call.
      if (prefillIdNumber) {
        void performIconLookupForAgent(prefillIdNumber, { userId: data.userId }).then((iconResult) => {
          if (iconResult?.isExistingClient) {
            showInfo('Identity Enriched', 'Nedbank details have been merged into the form.');
          }
        });
      }

      logger.info('AGENT_KYC_WIZARD', 'Client created/linked successfully', { 
        userId: data.userId,
        created: data.created
      });
    } catch (err: any) {
      logger.error('AGENT_KYC_WIZARD', 'Failed to create client', { error: err });
      
      const isCsrfError = err?.response?.status === 403 && 
                         (err?.response?.data?.error === 'csrf_token_invalid' || 
                          err?.response?.data?.error === 'csrf_invalid');
      const isEmailIdMismatch = err?.response?.status === 409 &&
                                err?.response?.data?.error === 'email_id_mismatch';
      
      if (isCsrfError) {
        setError('Security token error. Please reload the page and try again.');
        showError('Security Error', 'Please reload the page to continue.');
      } else if (isEmailIdMismatch) {
        const mismatchMsg = 'This email is already registered to a different client. Please correct the email or use the "Client has no email address" toggle.';
        formErrors.setFieldError('email', mismatchMsg);
        setError(mismatchMsg);
        showError('Email Conflict', 'This email belongs to a different client.');
      } else {
        formErrors.handleApiError(err);
        const errorMsg = formErrors.generalError || 'Failed to create client';
        setError(errorMsg);
        showError('Creation Failed', errorMsg);
      }
    } finally {
      setCreatingClient(false);
    }
  };

  // Step 1: Convert File to base64
  const fileToBase64 = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = (reader.result as string).split(',')[1];
        resolve(base64);
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  // Step 1: Handle photo capture
  const handlePhotoCapture = (file: File) => {
    if (!currentCaptureRole) return;
    
    handleFileSelect(file, currentCaptureRole);
    
    setCameraOpen(false);
    setCurrentCaptureRole(null);
  };

  // Step 1: Handle file upload or capture
  const handleFileSelect = async (file: File, role: 'ID_FRONT' | 'ID_BACK') => {
    if (!selectedClient) return;

    // Generate a data-URL preview (kept for display; not sent over the wire anymore)
    const base64 = await fileToBase64(file);
    const preview = `data:${file.type};base64,${base64}`;

    // Show preview immediately and mark as uploading
    setPhotos(prev => ({
      ...prev,
      [role]: {
        role,
        file,
        preview,
        tempId: null,
        mimeType: file.type,
        sizeBytes: file.size,
        uploading: true,
        uploadProgress: 0,
        uploadFailed: false,
      }
    }));

    try {
      const response = await AgentApi.uploadKycDocument(
        {
          clientUserId: selectedClient.userId,
          role,
          file,
          fileName: file.name,
        },
        (percent) => {
          setPhotos(prev => ({
            ...prev,
            [role]: prev[role] ? { ...prev[role]!, uploadProgress: percent } : prev[role],
          }));
        }
      );

      const data = response.data;

      setPhotos(prev => ({
        ...prev,
        [role]: {
          role,
          file,
          preview,
          tempId: data.tempId,
          mimeType: data.mimeType,
          sizeBytes: data.sizeBytes,
          uploading: false,
          uploadProgress: 100,
          uploadFailed: false,
        }
      }));

      showSuccess('Upload Complete', `${role === 'ID_FRONT' ? 'ID Front' : 'ID Back'} uploaded successfully`);
      logger.info('AGENT_KYC_WIZARD', 'Document uploaded successfully', { role, tempId: data.tempId });
    } catch (err: any) {
      logger.error('AGENT_KYC_WIZARD', 'Document upload failed', { error: err, role });
      // Keep the preview and file in state so the agent can retry without re-selecting
      setPhotos(prev => ({
        ...prev,
        [role]: prev[role]
          ? { ...prev[role]!, tempId: null, uploading: false, uploadProgress: 0, uploadFailed: true }
          : null,
      }));
      showError('Upload Failed', err?.response?.data?.message || 'Failed to upload document. Please retry.');
    }
  };

  // Step 1: Retry a failed upload using the file already in state
  const handleRetryUpload = (role: 'ID_FRONT' | 'ID_BACK') => {
    const photo = photos[role];
    if (!photo?.file) return;
    handleFileSelect(photo.file, role);
  };

  // Step 1: Open camera for capture
  const handleOpenCamera = (role: 'ID_FRONT' | 'ID_BACK') => {
    setCurrentCaptureRole(role);
    setCameraOpen(true);
  };

  // Step 1: Handle file input change
  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>, role: 'ID_FRONT' | 'ID_BACK') => {
    const file = event.target.files?.[0];
    if (file) {
      handleFileSelect(file, role);
    }
  };

  // Step 2: Validate age >= 18
  const validateAge = (dateOfBirth: string): boolean => {
    if (!dateOfBirth) return false;
    const dob = new Date(dateOfBirth);
    const age = Math.floor((Date.now() - dob.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
    return age >= 18;
  };

  // Derive YYYY-MM-DD date of birth from a Namibian ID (YYMMDD...) or return null
  const dobFromNamibianId = (id: string): string | null => {
    if (id.length < 6) return null;
    const yy = id.slice(0, 2);
    const mm = id.slice(2, 4);
    const dd = id.slice(4, 6);
    const currentYearLast2 = new Date().getFullYear() % 100;
    const fullYear = parseInt(yy, 10) > currentYearLast2 ? `19${yy}` : `20${yy}`;
    const month = parseInt(mm, 10);
    const day = parseInt(dd, 10);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${fullYear}-${mm}-${dd}`;
    }
    return null;
  };

  // Step 2: Handle identity form change
  const handleIdentityChange = (field: keyof IdentityData, value: any) => {
    // Trim whitespace for text fields to prevent validation issues
    const trimmedValue = typeof value === 'string' ? value.trim() : value;
    
    setIdentityData(prev => ({
      ...prev,
      [field]: trimmedValue
    }));
  };

  // Step 3: Submit KYC
  const handleSubmitKyc = async () => {
    if (!selectedClient || !photos.ID_FRONT?.tempId || !photos.ID_BACK?.tempId) {
      setError('Missing required documents');
      return;
    }

    setLoading(true);
    setError(null);
    
    try {
      const hasEmploymentData = employmentData.incomeSources && employmentData.incomeSources.length > 0;
      
      const response = await AgentApi.runKyc({
        clientUserId: selectedClient.userId,
        documentType,
        documents: [
          {
            role: 'ID_FRONT',
            tempId: photos.ID_FRONT.tempId,
            mimeType: photos.ID_FRONT.mimeType,
            sizeBytes: photos.ID_FRONT.sizeBytes
          },
          {
            role: 'ID_BACK',
            tempId: photos.ID_BACK.tempId,
            mimeType: photos.ID_BACK.mimeType,
            sizeBytes: photos.ID_BACK.sizeBytes
          }
        ],
          identity: {
          ...(identityData.title && { title: identityData.title }),
          firstName: identityData.firstName,
          lastName: identityData.lastName,
          ...(identityData.middleName && { middleName: identityData.middleName }),
          dateOfBirth: identityData.dateOfBirth,
            sex: identityData.sex,
            nationality: identityData.nationality,
          ...(identityData.idType && { idType: identityData.idType }),
          idNumber: identityData.idNumber,
          // Extended identity fields
          ...(identityData.maritalStatus && { maritalStatus: identityData.maritalStatus }),
          // Always include qualificationLevel (don't filter out empty strings)
          qualificationLevel: identityData.qualificationLevel || undefined,
          ...(identityData.placeOfBirth && { placeOfBirth: identityData.placeOfBirth }),
          ...(identityData.countryOfBirth && { countryOfBirth: identityData.countryOfBirth }),
          ...(identityData.residenceStatus && { residenceStatus: identityData.residenceStatus }),
          // Passport fields (conditional on documentType)
          ...(documentType === 'PASSPORT' && identityData.passportIssueDate && { passportIssueDate: identityData.passportIssueDate }),
          ...(documentType === 'PASSPORT' && identityData.passportExpiryDate && { passportExpiryDate: identityData.passportExpiryDate }),
          ...(documentType === 'PASSPORT' && identityData.passportIssuePlace && { passportIssuePlace: identityData.passportIssuePlace }),
          ...(documentType === 'PASSPORT' && identityData.passportIssueCountry && { passportIssueCountry: identityData.passportIssueCountry }),
          // Compliance fields
          ...(identityData.hasMultipleCitizenships !== undefined && { hasMultipleCitizenships: identityData.hasMultipleCitizenships }),
          ...(identityData.isUsCitizen !== undefined && { isUsCitizen: identityData.isUsCitizen }),
          ...(identityData.hasForeignTaxObligations !== undefined && { hasForeignTaxObligations: identityData.hasForeignTaxObligations }),
          ...(identityData.complianceDetails && { complianceDetails: identityData.complianceDetails })
        },
        // Send residential address as structured address object
        address: {
          addressType: 'RESIDENTIAL' as const,
          ...(residentialAddress.unitNumber && { unitNumber: residentialAddress.unitNumber }),
          ...(residentialAddress.buildingName && { buildingName: residentialAddress.buildingName }),
          ...(residentialAddress.streetNumber && { streetNumber: residentialAddress.streetNumber }),
          ...(residentialAddress.streetName && { streetName: residentialAddress.streetName }),
          addressLine1: residentialAddress.addressLine1,
          ...(residentialAddress.addressLine2 && { addressLine2: residentialAddress.addressLine2 }),
          ...(residentialAddress.suburb && { suburb: residentialAddress.suburb }),
          city: residentialAddress.city,
          region: residentialAddress.region,
          country: residentialAddress.country,
          ...(residentialAddress.postalCode && { postalCode: residentialAddress.postalCode }),
          isPrimary: true
        },
        // Include employment data if income sources selected
        ...(hasEmploymentData && {
          employment: {
            incomeSources: employmentData.incomeSources,
            ...(employmentData.occupation && { occupation: employmentData.occupation }),
            ...(employmentData.designation && { designation: employmentData.designation }),
            ...(employmentData.employerName && { employerName: employmentData.employerName }),
            ...(employmentData.incomeFrequency && { incomeFrequency: employmentData.incomeFrequency }),
            ...(employmentData.totalMonthlyIncome !== undefined && { totalMonthlyIncome: employmentData.totalMonthlyIncome }),
            marriedInCommunityOfProperty: identityData.marriedInCommunityOfProperty || false,
            ...(employmentData.srcfundsOtherDescription && { srcfundsOtherDescription: employmentData.srcfundsOtherDescription }),
          }
        }),
        lifeHealthScreening: {
          cancelledPreviousFuneralPolicy: lifeHealthScreening.cancelledPreviousFuneralPolicy!,
          bpCholesterolDiabetes: lifeHealthScreening.bpCholesterolDiabetes!,
          tbOrHiv: lifeHealthScreening.tbOrHiv!,
          declinedLifeMedical: lifeHealthScreening.declinedLifeMedical!,
          lungsLiverKidneysEpilepsy: lifeHealthScreening.lungsLiverKidneysEpilepsy!,
          heartStrokeCancerParalysis: lifeHealthScreening.heartStrokeCancerParalysis!,
        },
        // Contact details
        contact: {
          mobileCountryCode: contactData.mobileCountryCode,
          mobileNumber: contactData.mobileNumber,
          email: contactData.email || selectedClient.email,
          allowEmail: contactData.allowEmail,
          allowSms: contactData.allowSms,
          allowPhone: contactData.allowPhone,
          allowDirectMail: contactData.allowDirectMail
        }
      });
      
      const data = response.data;
      setKycResult(data);
      
      // Save postal address separately after KYC succeeds
      if (postalAddress.city && postalAddress.region && postalAddress.country) {
        try {
          // Build postal address line 1 with type and identifier if provided
          let postalAddressLine1 = postalAddress.addressLine1 || '';
          if (postalAddress.postalType && postalAddress.postalIdentifier) {
            const typeLabel = postalAddress.postalType === 'PO_BOX' ? 'PO Box' : 'Private Bag';
            postalAddressLine1 = `${typeLabel} ${postalAddress.postalIdentifier}`;
          }
          
          await api.post(`/agents/clients/${selectedClient.userId}/address`, {
            addressType: 'POSTAL',
            addressLine1: postalAddressLine1,
            ...(postalAddress.addressLine2 && { addressLine2: postalAddress.addressLine2 }),
            city: postalAddress.city,
            region: postalAddress.region,
            country: postalAddress.country,
            ...(postalAddress.postalCode && { postalCode: postalAddress.postalCode }),
            isPrimary: false
          });
          
          logger.info('AGENT_KYC_WIZARD', 'Postal address saved successfully', { 
            userId: selectedClient.userId
          });
        } catch (postalErr: any) {
          logger.warn('AGENT_KYC_WIZARD', 'Failed to save postal address', { 
            error: postalErr,
            userId: selectedClient.userId
          });
          // Don't fail KYC if postal address save fails
        }
      }
      
      showSuccess('KYC Verified', `${selectedClient.firstName} ${selectedClient.lastName}'s identity has been verified successfully!`);
      
      logger.info('AGENT_KYC_WIZARD', 'KYC submitted successfully', { 
        userId: selectedClient.userId,
        kycSessionId: data.kycSessionId,
        status: data.status,
        hasEmployment: hasEmploymentData
      });
      
      setActiveStep(7); // Stay on review step showing success result
    } catch (err: any) {
      logger.error('AGENT_KYC_WIZARD', 'KYC submission failed', { error: err });
      
      // Handle duplicate ID conflict (409)
      if (err?.response?.status === 409 && err?.response?.data?.existingUser) {
        setConflictUser(err.response.data.existingUser);
        setShowLinkDialog(true);
        setLoading(false);
        return;
      }
      
      const errorMsg = err?.response?.data?.errors?.message || err?.response?.data?.message || err?.response?.data?.error || 'KYC submission failed';
      setError(errorMsg);
      showError('Verification Failed', errorMsg);
    } finally {
      setLoading(false);
    }
  };

  // Navigation handlers
  const handleNext = async () => {
    setError(null);
    setLoading(false); // Clear any stuck loading state
    
    if (activeStep === 0) {
      if (!selectedClient) {
        setError('Please select or create a client first');
        return;
      }
      
      // Check if client is already verified before proceeding
      if (selectedClient.kycStatus === 'PASSED') {
        try {
          setLoading(true);
          const verifyResponse = await AgentApi.getClientVerificationStatus(Number(selectedClient.userId));
          const verifyData = verifyResponse.data;
          
          if (verifyData.canVerify && !verifyData.isExpired) {
            // Client is verified and not expired - show verification option
            setIsVerificationMode(true);
            setShowVerificationStep(true);
            setActiveStep(1); // Step 1 will now be verification step
            setLoading(false);
            return;
          }
        } catch (err) {
          logger.error('AGENT_KYC_WIZARD', 'Failed to check verification status', { error: err });
          // Continue to normal KYC flow if verification check fails
        } finally {
          setLoading(false);
        }
      }
      
      // Client needs full KYC or verification check failed
      setIsVerificationMode(false);
      setShowVerificationStep(false);
      setActiveStep(1);
    } else if (activeStep === 1) {
      if (!photos.ID_FRONT?.tempId || !photos.ID_BACK?.tempId) {
        setError('Please upload both ID front and back photos');
        return;
      }
      // Pre-flight: confirm both tempIds still exist on the server before advancing
      setLoading(true);
      try {
        const { data } = await AgentApi.verifyTempUploads([
          Number(photos.ID_FRONT.tempId),
          Number(photos.ID_BACK.tempId),
        ]);
        if (!data.valid) {
          const missingSet = new Set(data.missing.map(Number));
          setPhotos(prev => {
            const next = { ...prev };
            for (const role of ['ID_FRONT', 'ID_BACK'] as const) {
              if (prev[role]?.tempId && missingSet.has(Number(prev[role]!.tempId))) {
                next[role] = { ...prev[role]!, tempId: null, uploadFailed: true };
              }
            }
            return next;
          });
          setError('One or more uploads have expired. Please re-upload the highlighted documents.');
          setLoading(false);
          return;
        }
      } catch {
        setError('Could not verify uploads. Please check your connection and try again.');
        setLoading(false);
        return;
      }
      setLoading(false);
      setActiveStep(2);
    } else if (activeStep === 2) {
      // Validate identity form - check each required field and provide specific error
      const missingFields: string[] = [];
      
      if (!identityData.title) missingFields.push('Title');
      if (!identityData.firstName?.trim()) missingFields.push('First Name');
      if (!identityData.lastName?.trim()) missingFields.push('Last Name');
      if (!identityData.dateOfBirth?.trim()) missingFields.push('Date of Birth');
      if (!identityData.sex) missingFields.push('Sex');
      if (!identityData.nationality) missingFields.push('Nationality');
      if (!identityData.idNumber?.trim()) missingFields.push('ID Number');
      
      // NEW: Add compliance validations
      if (!identityData.maritalStatus) missingFields.push('Marital Status');
      if (!identityData.residenceStatus) missingFields.push('Residence Status');
      if (!identityData.qualificationLevel) missingFields.push('Qualification Level');
      if (identityData.hasMultipleCitizenships === undefined) missingFields.push('Multiple Citizenships Question');
      if (identityData.isUsCitizen === undefined) missingFields.push('US Citizen Question');
      if (identityData.hasForeignTaxObligations === undefined) missingFields.push('Foreign Tax Obligations Question');
      
      // Check if complianceDetails is required
      if ((identityData.hasMultipleCitizenships || identityData.isUsCitizen || identityData.hasForeignTaxObligations) && 
          !identityData.complianceDetails?.trim()) {
        missingFields.push('Compliance Details');
      }
      
      if (!contactData.mobileNumber?.trim()) missingFields.push('Mobile Number');

      if (missingFields.length > 0) {
        setError(`Please fill in the following required fields: ${missingFields.join(', ')}`);
        return;
      }
      
      if (!validateAge(identityData.dateOfBirth)) {
        setError('Client must be at least 18 years old');
        return;
      }
      setActiveStep(3); // Move to residential address step
    } else if (activeStep === 3) {
      // Validate residential address
      const missingAddressFields: string[] = [];
      if (!residentialAddress.addressLine1?.trim()) missingAddressFields.push('Address Line 1');
      if (!residentialAddress.city?.trim()) missingAddressFields.push('City');
      if (!residentialAddress.region?.trim()) missingAddressFields.push('Region');
      if (!residentialAddress.country?.trim()) missingAddressFields.push('Country');
      
      if (missingAddressFields.length > 0) {
        setError(`Please fill in the following required fields: ${missingAddressFields.join(', ')}`);
        return;
      }
      setActiveStep(4); // Move to postal address step
    } else if (activeStep === 4) {
      // Validate postal address
      const missingPostalFields: string[] = [];
      if (!postalAddress.postalType) missingPostalFields.push('Postal Type');
      if (!postalAddress.postalIdentifier?.trim()) missingPostalFields.push(postalAddress.postalType === 'PO_BOX' ? 'PO Box Number' : 'Private Bag Number');
      if (!postalAddress.addressLine1?.trim()) missingPostalFields.push('Address Line 1');
      if (!postalAddress.city?.trim()) missingPostalFields.push('City');
      if (!postalAddress.region?.trim()) missingPostalFields.push('Region');
      if (!postalAddress.country?.trim()) missingPostalFields.push('Country');
      
      if (missingPostalFields.length > 0) {
        setError(`Please fill in the following required fields: ${missingPostalFields.join(', ')}`);
        return;
      }
      setActiveStep(5); // Move to employment step
    } else if (activeStep === 5) {
      const hasSources = employmentData.incomeSources && employmentData.incomeSources.length > 0;
      if (!hasSources) {
        setError('Please select at least one source of income');
        return;
      }
      const EMPLOYER_REQUIRED_KEYS = ['PERMANENT_EMPLOYEE', 'COMMISSION_EARNER', 'DIRECTOR_LISTED'];
      const needsDesignation = employmentData.incomeSources!.some(s => EMPLOYER_REQUIRED_KEYS.includes(s));
      if (needsDesignation && !employmentData.designation) {
        setError('Please select a Designation that matches your occupation');
        return;
      }
      setActiveStep(6); // Move to health & waiting period
    } else if (activeStep === 6) {
      const missingHealth = LIFE_HEALTH_QUESTIONS.filter((q) => !lifeHealthScreening[q.key]);
      if (missingHealth.length > 0) {
        setError('Please answer all waiting-period and underwriting health questions');
        return;
      }
      setActiveStep(7); // Move to review
    }
    
    // Scroll to top when moving to next step
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleBack = () => {
    setError(null);
    setLoading(false); // Clear any stuck loading state
    if (activeStep > 0) {
      setActiveStep(activeStep - 1);
    }
  };

  const handleComplete = () => {
    navigate('/agent');
  };

  // Render step content
  const renderStepContent = () => {
    switch (activeStep) {
      case 0:
        return renderSearchOrCreateClient();
      case 1:
        // If in verification mode, show verification step instead of document upload
        if (showVerificationStep && selectedClient) {
          return (
            <VerifyExistingClientStep
              clientUserId={Number(selectedClient.userId)}
              onVerified={(clientId) => {
                showSuccess('Client Verified', 'Client successfully verified and linked to your account');
                navigate(`/agent/clients/${clientId}`);
              }}
              onStartNewKyc={() => {
                setIsVerificationMode(false);
                setShowVerificationStep(false);
                // Reset and start normal KYC flow
                setActiveStep(1);
              }}
              onCancel={() => {
                setActiveStep(0);
                setShowVerificationStep(false);
              }}
            />
          );
        }
        return renderDocumentUpload();
      case 2:
        return renderIdentityForm();
      case 3:
        return renderResidentialAddressForm();
      case 4:
        return renderPostalAddressForm();
      case 5:
        return (
          <EmploymentEntryStep
            data={employmentData}
            onChange={setEmploymentData}
          />
        );
      case 6:
        return renderHealthScreeningForm();
      case 7:
        return renderReviewAndSubmit();
      default:
        return null;
    }
  };

  // Step 0: Search or Create Client
  const renderSearchOrCreateClient = () => (
    <Card 
      variant="outlined"
      sx={{ 
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 3
      }}
    >
      <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
        <Stack spacing={3}>
          <Typography variant="h6">Find or Create Client</Typography>
          
          {selectedClient ? (
            <Alert severity="success">
              <Typography variant="body1" fontWeight={600}>
                Selected Client: {selectedClient.firstName} {selectedClient.lastName}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                Email: {selectedClient.email || 'N/A'} | Phone: {selectedClient.cellPhone || 'N/A'}
              </Typography>
              {selectedClient.kycStatus === 'PASSED' && (
                <Chip label="KYC Already Passed" color="success" size="small" sx={{ mt: 1 }} />
              )}
            </Alert>
          ) : (
            <>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <Button
                  variant={searchMode === 'search' ? 'contained' : 'outlined'}
                  onClick={() => setSearchMode('search')}
                  startIcon={<SearchIcon />}
                >
                  Search Existing
                </Button>
                <Button
                  variant={searchMode === 'create' ? 'contained' : 'outlined'}
                  onClick={() => setSearchMode('create')}
                  startIcon={<PersonAdd />}
                >
                  Create New
                </Button>
              </Stack>
              
              {searchMode === 'search' ? (
                <Stack spacing={2}>
                  <FormControl fullWidth>
                    <InputLabel>Search By</InputLabel>
                    <Select
                      value={searchBy}
                      onChange={(e) => setSearchBy(e.target.value as 'email' | 'id_number')}
                      label="Search By"
                    >
                      <MenuItem value="email">Email</MenuItem>
                      <MenuItem value="id_number">ID Number</MenuItem>
                    </Select>
                  </FormControl>

                  <TextField
                    fullWidth
                    label={searchBy === 'email' ? 'Email Address' : 'ID Number'}
                    value={searchValue}
                    onChange={(e) => setSearchValue(e.target.value)}
                    placeholder={searchBy === 'email' ? 'john@example.com' : '12345678'}
                  />
                  
                  <Button
                    variant="contained"
                    onClick={handleSearch}
                    disabled={loading || !searchValue.trim()}
                    startIcon={loading ? <CircularProgress size={20} /> : <SearchIcon />}
                    sx={{
                      background: (t) => t.palette.gradients.primary,
                      '&:hover': {
                        background: (t) => t.palette.gradients.primary,
                        transform: 'translateY(-1px)',
                        boxShadow: 4
                      },
                      borderRadius: 2,
                      textTransform: 'none',
                      fontWeight: 600,
                      px: 3,
                      py: 1.5
                    }}
                  >
                    Search
                  </Button>
                  
                  {searchResult && (
                    <Alert severity={searchResult.exists ? 'info' : 'warning'}>
                      {searchResult.exists ? (
                        <Stack spacing={1}>
                          <Typography variant="body2">
                            <strong>Client Found:</strong> {searchResult.user.email || searchResult.user.cellPhone}
                      </Typography>
                          <Button
                            size="small"
                            variant="contained"
                            onClick={handleSelectExistingClient}
                          >
                            Select This Client
                          </Button>
                        </Stack>
                      ) : (
                      <Typography variant="body2">
                          No client found. Switch to "Create New" to add this client.
                      </Typography>
                      )}
                    </Alert>
                  )}
                </Stack>
              ) : (
                <Stack spacing={2}>
                  {/* Display validation error summary */}
                  {formErrors.parsedError && (
                    <FormErrorSummary errors={formErrors.parsedError} />
                  )}
                  
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    fullWidth
                    required
                      label="First Name"
                    value={clientData.firstName}
                      onChange={(e) => {
                        setClientData({ ...clientData, firstName: e.target.value });
                        formErrors.clearFieldError('firstName');
                      }}
                      error={!!formErrors.getFieldError('firstName')}
                      helperText={formErrors.getFieldError('firstName')}
                      name="firstName"
                  />
                  <TextField
                    fullWidth
                    required
                      label="Last Name"
                    value={clientData.lastName}
                      onChange={(e) => {
                        setClientData({ ...clientData, lastName: e.target.value });
                        formErrors.clearFieldError('lastName');
                      }}
                      error={!!formErrors.getFieldError('lastName')}
                      helperText={formErrors.getFieldError('lastName')}
                      name="lastName"
                  />
                  </Stack>
                  <Stack direction="row" alignItems="center" justifyContent="space-between">
                    <Typography variant="body2" color="text.secondary">
                      Client has no email address
                    </Typography>
                    <FormControlLabel
                      control={
                        <Switch
                          checked={useAliasEmail}
                          disabled={aliasEmailLoading}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setUseAliasEmail(checked);
                            if (!checked) {
                              setClientData(prev => ({ ...prev, email: '' }));
                              formErrors.clearFieldError('email');
                            }
                          }}
                          size="small"
                        />
                      }
                      label="Use auto-generated email"
                      labelPlacement="start"
                      sx={{ ml: 0 }}
                    />
                  </Stack>
                  <TextField
                    fullWidth
                    required={!useAliasEmail}
                    label="Email"
                    type="email"
                    value={useAliasEmail ? '' : clientData.email}
                    onChange={(e) => {
                      if (!useAliasEmail) {
                        setClientData({ ...clientData, email: e.target.value });
                        formErrors.clearFieldError('email');
                      }
                    }}
                    placeholder={useAliasEmail ? 'Auto-assigned on save (e.g. info+123@nedbank.com.na)' : 'john@example.com'}
                    disabled={useAliasEmail}
                    error={!!formErrors.getFieldError('email')}
                    helperText={
                      useAliasEmail
                        ? 'An alias email will be automatically assigned when the client is created'
                        : formErrors.getFieldError('email')
                    }
                    name="email"
                  />

                  <TextField
                    fullWidth
                    required
                    label="ID Number"
                    value={clientData.idNumber}
                    onChange={(e) => {
                      setClientData({ ...clientData, idNumber: e.target.value });
                      formErrors.clearFieldError('idNumber');
                    }}
                    placeholder="e.g. 00010100123"
                    helperText={formErrors.getFieldError('idNumber')}
                    error={!!formErrors.getFieldError('idNumber')}
                    name="idNumber"
                    inputProps={{ maxLength: 50 }}
                  />
                  
                  {iconLookupStatus === 'found' && (
                    <Alert severity="success" sx={{ mt: 1 }}>
                      Existing Nedbank client found — identity details will be prefilled after creation.
                    </Alert>
                  )}
                  {iconLookupStatus === 'loading' && (
                    <Alert severity="info" icon={<CircularProgress size={18} />} sx={{ mt: 1 }}>
                      Looking up client in Nedbank...
                    </Alert>
                  )}

                  <Button
                    variant="contained"
                    onClick={handleCreateClient}
                    disabled={creatingClient}
                    startIcon={creatingClient ? <CircularProgress size={20} /> : <PersonAdd />}
                    sx={{
                      background: (t) => t.palette.gradients.primary,
                      '&:hover': {
                        background: (t) => t.palette.gradients.primary,
                        transform: 'translateY(-1px)',
                        boxShadow: 4
                      },
                      borderRadius: 2,
                      textTransform: 'none',
                      fontWeight: 600,
                      px: 3,
                      py: 1.5
                    }}
                  >
                    Create Client
                  </Button>
                </Stack>
              )}
            </>
          )}
        </Stack>
            </CardContent>
          </Card>
        );

  // Step 1: Document Upload
  const renderDocumentUpload = () => (
    <Card 
      variant="outlined"
      sx={{ 
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 3
      }}
    >
      <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
              <Stack spacing={3}>
          <Typography variant="h6">Upload ID Documents</Typography>
          
          <Typography variant="body2" color="text.secondary">
            Client: <strong>{selectedClient?.firstName} {selectedClient?.lastName}</strong>
          </Typography>
                
                <TextField
                  fullWidth
                  label="Document Type"
                  value="National ID Card"
                  disabled
                  helperText="Only National ID cards are accepted for verification"
                />

          <Divider />
          
          {/* ID Front */}
          <Box>
            <Typography variant="subtitle1" gutterBottom fontWeight={600}>
              ID Front Photo {photos.ID_FRONT?.tempId && <Chip label="Uploaded" color="success" size="small" />}
            </Typography>

            <Paper
              elevation={2}
              sx={{
                p: 2,
                borderRadius: 2,
                border: '2px dashed',
                borderColor: photos.ID_FRONT?.uploadFailed ? 'error.main' : photos.ID_FRONT?.tempId ? 'success.main' : 'divider',
                mb: 2
              }}
            >
              {photos.ID_FRONT?.preview && (
                <DocumentPreview
                  preview={photos.ID_FRONT.preview}
                  mimeType={photos.ID_FRONT.mimeType}
                  alt="ID Front"
                  maxHeight={300}
                />
              )}
              {photos.ID_FRONT?.uploading && (
                <Box sx={{ mt: 1 }}>
                  <LinearProgress variant="determinate" value={photos.ID_FRONT.uploadProgress} />
                  <Typography variant="caption" color="text.secondary">
                    Uploading… {photos.ID_FRONT.uploadProgress}%
                  </Typography>
                </Box>
              )}
              {photos.ID_FRONT?.uploadFailed && (
                <Alert severity="error" sx={{ mt: 1 }}
                  action={
                    photos.ID_FRONT.file
                      ? <Button color="inherit" size="small" onClick={() => handleRetryUpload('ID_FRONT')}>Retry</Button>
                      : undefined
                  }
                >
                  Upload failed — please retry or use a different photo.
                </Alert>
              )}
              {photos.ID_FRONT?.tempId && !photos.ID_FRONT.file && (
                <Alert severity="info" sx={{ mt: 1 }}>
                  Previously uploaded document found. You can continue with this or upload a new one.
                </Alert>
              )}
            </Paper>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <Button
                variant="outlined"
                startIcon={<CameraAlt />}
                onClick={() => handleOpenCamera('ID_FRONT')}
                disabled={photos.ID_FRONT?.uploading}
                sx={{ borderRadius: 2, textTransform: 'none', px: 3, py: 1.5 }}
              >
                Capture
              </Button>
              <Button
                variant="outlined"
                component="label"
                startIcon={<UploadIcon />}
                disabled={photos.ID_FRONT?.uploading}
                sx={{ borderRadius: 2, textTransform: 'none', px: 3, py: 1.5 }}
              >
                Upload
                <input
                  type="file"
                  hidden
                  accept="image/*,application/pdf"
                  onChange={(e) => handleFileInputChange(e, 'ID_FRONT')}
                />
              </Button>
            </Stack>
          </Box>
          
          <Divider />
          
          {/* ID Back */}
          <Box>
            <Typography variant="subtitle1" gutterBottom fontWeight={600}>
              ID Back Photo {photos.ID_BACK?.tempId && <Chip label="Uploaded" color="success" size="small" />}
            </Typography>

            <Paper
              elevation={2}
              sx={{
                p: 2,
                borderRadius: 2,
                border: '2px dashed',
                borderColor: photos.ID_BACK?.uploadFailed ? 'error.main' : photos.ID_BACK?.tempId ? 'success.main' : 'divider',
                mb: 2
              }}
            >
              {photos.ID_BACK?.preview && (
                <DocumentPreview
                  preview={photos.ID_BACK.preview}
                  mimeType={photos.ID_BACK.mimeType}
                  alt="ID Back"
                  maxHeight={300}
                />
              )}
              {photos.ID_BACK?.uploading && (
                <Box sx={{ mt: 1 }}>
                  <LinearProgress variant="determinate" value={photos.ID_BACK.uploadProgress} />
                  <Typography variant="caption" color="text.secondary">
                    Uploading… {photos.ID_BACK.uploadProgress}%
                  </Typography>
                </Box>
              )}
              {photos.ID_BACK?.uploadFailed && (
                <Alert severity="error" sx={{ mt: 1 }}
                  action={
                    photos.ID_BACK.file
                      ? <Button color="inherit" size="small" onClick={() => handleRetryUpload('ID_BACK')}>Retry</Button>
                      : undefined
                  }
                >
                  Upload failed — please retry or use a different photo.
                </Alert>
              )}
              {photos.ID_BACK?.tempId && !photos.ID_BACK.file && (
                <Alert severity="info" sx={{ mt: 1 }}>
                  Previously uploaded document found. You can continue with this or upload a new one.
                </Alert>
              )}
            </Paper>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <Button
                variant="outlined"
                startIcon={<CameraAlt />}
                onClick={() => handleOpenCamera('ID_BACK')}
                disabled={photos.ID_BACK?.uploading}
                sx={{ borderRadius: 2, textTransform: 'none', px: 3, py: 1.5 }}
              >
                Capture
              </Button>
              <Button
                variant="outlined"
                component="label"
                startIcon={<UploadIcon />}
                disabled={photos.ID_BACK?.uploading}
                sx={{ borderRadius: 2, textTransform: 'none', px: 3, py: 1.5 }}
              >
                Upload
                <input
                  type="file"
                  hidden
                  accept="image/*,application/pdf"
                  onChange={(e) => handleFileInputChange(e, 'ID_BACK')}
                />
              </Button>
            </Stack>
          </Box>
              </Stack>
            </CardContent>
          </Card>
        );

  // Step 2: Identity Form
  const renderIdentityForm = () => (
    <Card 
      variant="outlined"
      sx={{ 
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 3
      }}
    >
      <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
        <Stack spacing={3}>
          <Typography variant="h6">Enter Identity Details</Typography>
          
          <Typography variant="body2" color="text.secondary">
            Manually enter the client's identity information from their physical ID document.
              </Typography>
              
          <Alert severity="info">
            All fields marked with * are required
              </Alert>

          <Divider />
          
          <Typography variant="subtitle1" fontWeight={600}>Personal Information</Typography>
          
          <FormControl fullWidth required>
            <InputLabel required>Title *</InputLabel>
            <Select
              value={identityData.title || ''}
              onChange={(e) => handleIdentityChange('title', e.target.value)}
              label="Title *"
            >
              <MenuItem value=""><em>— Select title —</em></MenuItem>
              {titleOptions.map((title) => (
                <MenuItem key={title.value} value={title.value}>
                  {title.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              fullWidth
              required
              label="First Name"
              value={identityData.firstName}
              onChange={(e) => handleIdentityChange('firstName', e.target.value)}
            />
            <TextField
              fullWidth
              label="Middle Name"
              value={identityData.middleName}
              onChange={(e) => handleIdentityChange('middleName', e.target.value)}
            />
            <TextField
              fullWidth
              required
              label="Last Name"
              value={identityData.lastName}
              onChange={(e) => handleIdentityChange('lastName', e.target.value)}
            />
          </Stack>
          
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              fullWidth
              required
              label="Date of Birth"
              type="date"
              value={identityData.dateOfBirth}
              onChange={(e) => handleIdentityChange('dateOfBirth', e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              disabled={hasExistingIdentity && !!identityData.dateOfBirth}
              error={identityData.dateOfBirth !== '' && !validateAge(identityData.dateOfBirth)}
              helperText={
                hasExistingIdentity && identityData.dateOfBirth 
                  ? "Date of Birth cannot be changed after verification"
                  : identityData.dateOfBirth !== '' && !validateAge(identityData.dateOfBirth) 
                    ? 'Must be 18 or older' 
                    : ''
              }
            />
            
            <FormControl fullWidth required disabled={hasExistingIdentity && !!identityData.sex}>
              <FormLabel>Sex {hasExistingIdentity && identityData.sex ? "(cannot be changed)" : ""}</FormLabel>
              <RadioGroup
                row
                value={identityData.sex}
                onChange={(e) => handleIdentityChange('sex', e.target.value)}
              >
                <FormControlLabel value="M" control={<Radio disabled={hasExistingIdentity && !!identityData.sex} />} label="Male" />
                <FormControlLabel value="F" control={<Radio disabled={hasExistingIdentity && !!identityData.sex} />} label="Female" />
              </RadioGroup>
            </FormControl>
          </Stack>
          
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <FormControl fullWidth required>
              <InputLabel>Nationality</InputLabel>
              <Select
                value={identityData.nationality}
                onChange={(e) => {
                  handleIdentityChange('nationality', e.target.value);
                  formErrors.clearFieldError('nationality');
                }}
                label="Nationality"
              >
                {countryOptions && countryOptions.length > 0 ? (
                  countryOptions.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))
                ) : (
                  <MenuItem value="NA">Namibia</MenuItem>
                )}
              </Select>
            </FormControl>
            
            <TextField
              fullWidth
              required
              label="ID Number"
              value={identityData.idNumber}
              onChange={(e) => {
                // Only allow numeric input
                const numericValue = e.target.value.replace(/\D/g, '');
                // Limit to 11 digits (Namibian ID format)
                const limitedValue = numericValue.slice(0, 11);
                handleIdentityChange('idNumber', limitedValue);
                
                // Auto-extract DOB from ID number (YYMMDD format)
                // Only auto-fill if DOB field is empty or not locked
                if (!hasExistingIdentity) {
                  const extractedDob = dobFromNamibianId(limitedValue);
                  if (extractedDob) handleIdentityChange('dateOfBirth', extractedDob);
                }
              }}
              disabled={hasExistingIdentity && !!identityData.idNumber}
              placeholder="92051600163"
              helperText={
                hasExistingIdentity && identityData.idNumber 
                  ? "ID Number cannot be changed after verification" 
                  : identityData.idNumber && identityData.idNumber.length !== 11
                    ? `Enter 11 digits (currently ${identityData.idNumber.length})`
                    : "Namibian ID format: YYMMDD##### (11 digits)"
              }
              error={identityData.idNumber !== '' && identityData.idNumber.length !== 11}
              inputProps={{
                maxLength: 11,
                inputMode: 'numeric',
                pattern: '[0-9]*'
              }}
            />
                  </Stack>
          
          <Divider />
          
          <Typography variant="subtitle1" fontWeight={600}>Extended Information (Required)</Typography>
          
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <FormControl fullWidth required>
              <InputLabel>Marital Status</InputLabel>
              <Select
                value={identityData.maritalStatus || ''}
                onChange={(e) => {
                  const newStatus = e.target.value;
                  // Batch all updates into a single state update
                  setIdentityData(prev => ({
                    ...prev,
                    maritalStatus: newStatus,
                    // Clear spouse details if not married
                    ...(newStatus !== 'MARRIED' ? {
                      marriedInCommunityOfProperty: false,
                      spouseFirstName: '',
                      spouseLastName: '',
                      spouseIdNumber: '',
                      spouseDateOfBirth: ''
                    } : {})
                  }));
                }}
                label="Marital Status"
              >
                <MenuItem value="">Select status</MenuItem>
                {maritalStatusOptions.map((ms) => (
                  <MenuItem key={ms.value} value={ms.value.toUpperCase()}>{ms.label}</MenuItem>
                ))}
              </Select>
            </FormControl>
            
            <FormControl fullWidth required>
              <InputLabel>Residence Status</InputLabel>
              <Select
                value={identityData.residenceStatus || ''}
                onChange={(e) => handleIdentityChange('residenceStatus', e.target.value)}
                label="Residence Status"
              >
                <MenuItem value="">Select status</MenuItem>
                {residenceOptions.map(opt => (
                  <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>

          <FormControl fullWidth required>
            <InputLabel>Qualification Level</InputLabel>
            <Select
              value={identityData.qualificationLevel || ''}
              onChange={(e) => handleIdentityChange('qualificationLevel', e.target.value)}
              label="Qualification Level"
            >
              <MenuItem value="">Not specified</MenuItem>
              {qualificationOptions.map((q) => (
                <MenuItem key={q.value} value={q.value}>{q.label}</MenuItem>
              ))}
            </Select>
          </FormControl>

          {/* Compliance Information */}
          <Divider sx={{ my: 2 }} />
          <Typography variant="subtitle1" fontWeight={600} sx={{ mb: 2 }}>
            Compliance Information (Required)
          </Typography>

          <FormControl component="fieldset" required>
            <FormLabel component="legend">Do you hold multiple citizenships?</FormLabel>
            <RadioGroup
              row
              value={identityData.hasMultipleCitizenships === undefined ? '' : identityData.hasMultipleCitizenships ? 'yes' : 'no'}
              onChange={(e) => handleIdentityChange('hasMultipleCitizenships', e.target.value === 'yes')}
            >
              <FormControlLabel value="yes" control={<Radio />} label="Yes" />
              <FormControlLabel value="no" control={<Radio />} label="No" />
            </RadioGroup>
          </FormControl>

          <FormControl component="fieldset" required>
            <FormLabel component="legend">Are you a US Citizen?</FormLabel>
            <RadioGroup
              row
              value={identityData.isUsCitizen === undefined ? '' : identityData.isUsCitizen ? 'yes' : 'no'}
              onChange={(e) => handleIdentityChange('isUsCitizen', e.target.value === 'yes')}
            >
              <FormControlLabel value="yes" control={<Radio />} label="Yes" />
              <FormControlLabel value="no" control={<Radio />} label="No" />
            </RadioGroup>
          </FormControl>

          <FormControl component="fieldset" required>
            <FormLabel component="legend">Do you have any Tax obligations, Tax liabilities or Tax outside of Namibia?</FormLabel>
            <RadioGroup
              row
              value={identityData.hasForeignTaxObligations === undefined ? '' : identityData.hasForeignTaxObligations ? 'yes' : 'no'}
              onChange={(e) => handleIdentityChange('hasForeignTaxObligations', e.target.value === 'yes')}
            >
              <FormControlLabel value="yes" control={<Radio />} label="Yes" />
              <FormControlLabel value="no" control={<Radio />} label="No" />
            </RadioGroup>
          </FormControl>

          {/* Show details field if any compliance flag is true */}
          {(identityData.hasMultipleCitizenships || identityData.isUsCitizen || identityData.hasForeignTaxObligations) && (
            <TextField
              fullWidth
              required
              multiline
              rows={3}
              label="Compliance Details (Required)"
              value={identityData.complianceDetails || ''}
              onChange={(e) => handleIdentityChange('complianceDetails', e.target.value)}
              placeholder="Please provide details about your multiple citizenships, US citizenship, or foreign tax obligations"
              helperText={`${(identityData.complianceDetails || '').length} / 1000 characters`}
              inputProps={{ maxLength: 1000 }}
            />
          )}
          
          {/* Show married in community of property question when married */}
          {identityData.maritalStatus === 'MARRIED' && (
            <>
              <FormControl component="fieldset">
                <FormLabel component="legend">Married in Community of Property?</FormLabel>
                <RadioGroup
                  row
                  value={identityData.marriedInCommunityOfProperty ? 'yes' : 'no'}
                  onChange={(e) => {
                    const isYes = e.target.value === 'yes';
                    // Batch all updates into a single state update to avoid race conditions
                    setIdentityData(prev => ({
                      ...prev,
                      marriedInCommunityOfProperty: isYes,
                      // Clear spouse details if not married in community of property
                      ...(isYes ? {} : {
                        spouseFirstName: '',
                        spouseLastName: '',
                        spouseIdNumber: '',
                        spouseDateOfBirth: ''
                      })
                    }));
                  }}
                >
                  <FormControlLabel value="yes" control={<Radio />} label="Yes" />
                  <FormControlLabel value="no" control={<Radio />} label="No" />
                </RadioGroup>
              </FormControl>

              {/* Show spouse details when married in community of property */}
              {identityData.marriedInCommunityOfProperty && (
                <Box sx={{ pl: 2, borderLeft: 3, borderColor: 'primary.main', ml: 1 }}>
                  <Typography variant="subtitle2" color="primary" sx={{ mb: 2, fontWeight: 600 }}>
                    Spouse Details
                  </Typography>
                  
                  <Stack spacing={2}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                      <TextField
                        fullWidth
                        required
                        label="Spouse First Name"
                        value={identityData.spouseFirstName || ''}
                        onChange={(e) => handleIdentityChange('spouseFirstName', e.target.value)}
                        error={identityData.marriedInCommunityOfProperty && !identityData.spouseFirstName}
                        helperText={identityData.marriedInCommunityOfProperty && !identityData.spouseFirstName ? "Required" : ""}
                      />

                      <TextField
                        fullWidth
                        required
                        label="Spouse Last Name"
                        value={identityData.spouseLastName || ''}
                        onChange={(e) => handleIdentityChange('spouseLastName', e.target.value)}
                        error={identityData.marriedInCommunityOfProperty && !identityData.spouseLastName}
                        helperText={identityData.marriedInCommunityOfProperty && !identityData.spouseLastName ? "Required" : ""}
                      />
                    </Stack>

                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                      <TextField
                        fullWidth
                        required
                        label="Spouse ID Number"
                        value={identityData.spouseIdNumber || ''}
                        onChange={(e) => {
                          const numericValue = e.target.value.replace(/\D/g, '');
                          const limitedValue = numericValue.slice(0, 11);
                          handleIdentityChange('spouseIdNumber', limitedValue);
                          if (limitedValue.length >= 6) {
                            const yy = limitedValue.slice(0, 2);
                            const mm = limitedValue.slice(2, 4);
                            const dd = limitedValue.slice(4, 6);
                            const currentYearLast2 = new Date().getFullYear() % 100;
                            const fullYear = parseInt(yy, 10) > currentYearLast2 ? `19${yy}` : `20${yy}`;
                            const month = parseInt(mm, 10);
                            const day = parseInt(dd, 10);
                            if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
                              handleIdentityChange('spouseDateOfBirth', `${fullYear}-${mm}-${dd}`);
                            }
                          }
                        }}
                        error={identityData.marriedInCommunityOfProperty && !identityData.spouseIdNumber}
                        helperText="Auto-fills Date of Birth — Namibian ID format: YYMMDD##### (11 digits)"
                        inputProps={{ maxLength: 11, inputMode: 'numeric' }}
                      />

                      <TextField
                        fullWidth
                        required
                        label="Spouse Date of Birth"
                        type="date"
                        value={identityData.spouseDateOfBirth || ''}
                        onChange={(e) => handleIdentityChange('spouseDateOfBirth', e.target.value)}
                        slotProps={{ inputLabel: { shrink: true } }}
                        error={identityData.marriedInCommunityOfProperty && !identityData.spouseDateOfBirth}
                        helperText={identityData.marriedInCommunityOfProperty && !identityData.spouseDateOfBirth ? "Required" : ""}
                      />
                    </Stack>
                  </Stack>
                </Box>
              )}
            </>
          )}
          
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField
              fullWidth
              label="Place of Birth"
              value={identityData.placeOfBirth}
              onChange={(e) => handleIdentityChange('placeOfBirth', e.target.value)}
              disabled={hasExistingIdentity && !!identityData.placeOfBirth}
              helperText={hasExistingIdentity && identityData.placeOfBirth ? "Cannot be changed after verification" : ""}
            />
            <FormControl fullWidth>
              <InputLabel>Country of Birth</InputLabel>
              <Select
                value={identityData.countryOfBirth || ''}
                onChange={(e) => handleIdentityChange('countryOfBirth', e.target.value)}
                label="Country of Birth"
              >
                <MenuItem value=""><em>Not specified</em></MenuItem>
                {countryOptions && countryOptions.length > 0 ? (
                  countryOptions.map((option) => (
                    <MenuItem key={option.value} value={option.value}>
                      {option.label}
                    </MenuItem>
                  ))
                ) : (
                  <MenuItem value="NA">Namibia</MenuItem>
                )}
              </Select>
            </FormControl>
          </Stack>
          
          {documentType === 'PASSPORT' && (
            <>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
                Passport Information
              </Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  fullWidth
                  label="Passport Issue Date"
                  type="date"
                  value={identityData.passportIssueDate}
                  onChange={(e) => handleIdentityChange('passportIssueDate', e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                <TextField
                  fullWidth
                  label="Passport Expiry Date"
                  type="date"
                  value={identityData.passportExpiryDate}
                  onChange={(e) => handleIdentityChange('passportExpiryDate', e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  fullWidth
                  label="Passport Issue Place"
                  value={identityData.passportIssuePlace}
                  onChange={(e) => handleIdentityChange('passportIssuePlace', e.target.value)}
                />
                <FormControl fullWidth>
                  <InputLabel>Passport Issue Country</InputLabel>
                  <Select
                    value={identityData.passportIssueCountry || ''}
                    onChange={(e) => handleIdentityChange('passportIssueCountry', e.target.value)}
                    label="Passport Issue Country"
                  >
                    <MenuItem value=""><em>Not specified</em></MenuItem>
                    {countryOptions && countryOptions.length > 0 ? (
                      countryOptions.map((option) => (
                        <MenuItem key={option.value} value={option.value}>
                          {option.label}
                        </MenuItem>
                      ))
                    ) : (
                      <MenuItem value="NA">Namibia</MenuItem>
                    )}
                  </Select>
                </FormControl>
              </Stack>
            </>
          )}
          
          <Divider />

          <Typography variant="subtitle1" fontWeight={600}>Contact Details</Typography>
          <Typography variant="body2" color="text.secondary">
            Mobile number and communication preferences
          </Typography>

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <FormControl sx={{ minWidth: 160 }}>
              <InputLabel>Country Code</InputLabel>
              <Select
                value={contactData.mobileCountryCode}
                onChange={(e) => setContactData(prev => ({ ...prev, mobileCountryCode: e.target.value }))}
                label="Country Code"
              >
                <MenuItem value="+264">🇳🇦 +264 Namibia</MenuItem>
                <MenuItem value="+27">🇿🇦 +27 South Africa</MenuItem>
                <MenuItem value="+267">🇧🇼 +267 Botswana</MenuItem>
                <MenuItem value="+260">🇿🇲 +260 Zambia</MenuItem>
                <MenuItem value="+263">🇿🇼 +263 Zimbabwe</MenuItem>
                <MenuItem value="+1">🇺🇸 +1 USA</MenuItem>
                <MenuItem value="+44">🇬🇧 +44 UK</MenuItem>
              </Select>
            </FormControl>
            <TextField
              fullWidth
              required
              label="Mobile Number"
              value={contactData.mobileNumber}
              onChange={(e) => setContactData(prev => ({ ...prev, mobileNumber: e.target.value.replace(/[^\d]/g, '') }))}
              placeholder="812345678"
              inputProps={{ inputMode: 'numeric' as const, pattern: '[0-9]*' }}
            />
          </Stack>

          <Typography variant="subtitle2" sx={{ mt: 1 }}>Communication Preferences</Typography>
          <Stack direction="row" spacing={2} flexWrap="wrap">
            <FormControlLabel
              control={<Checkbox checked={contactData.allowEmail ?? true} onChange={(e) => setContactData(prev => ({ ...prev, allowEmail: e.target.checked }))} />}
              label="Email"
            />
            <FormControlLabel
              control={<Checkbox checked={contactData.allowSms ?? true} onChange={(e) => setContactData(prev => ({ ...prev, allowSms: e.target.checked }))} />}
              label="SMS"
            />
            <FormControlLabel
              control={<Checkbox checked={contactData.allowPhone ?? true} onChange={(e) => setContactData(prev => ({ ...prev, allowPhone: e.target.checked }))} />}
              label="Phone Call"
            />
            <FormControlLabel
              control={<Checkbox checked={contactData.allowDirectMail ?? false} onChange={(e) => setContactData(prev => ({ ...prev, allowDirectMail: e.target.checked }))} />}
              label="Direct Mail"
            />
          </Stack>

          <Divider />
        </Stack>
            </CardContent>
          </Card>
        );

  // Step 3: Residential Address Form
  const renderResidentialAddressForm = () => {
    const handleAddressChange = (field: keyof AddressData, value: any) => {
      setResidentialAddress(prev => ({ ...prev, [field]: value }));
    };

    return (
      <Card variant="outlined" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
        <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
          <Typography variant="h6" sx={{ mb: 3 }}>Residential Address</Typography>
          <AddressEntryStep 
            data={residentialAddress} 
            onChange={setResidentialAddress}
          />
        </CardContent>
      </Card>
    );
  };

  // Step 4: Postal Address Form
  const renderPostalAddressForm = () => {
    return (
      <Card variant="outlined" sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 3 }}>
        <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
          <Typography variant="h6" sx={{ mb: 3 }}>Postal Address</Typography>
          <PostalAddressEntryStep 
            data={postalAddress} 
            onChange={setPostalAddress}
          />
        </CardContent>
      </Card>
    );
  };

  // Step 7: Health & Waiting Period (MyCover Life gate)
  const renderHealthScreeningForm = () => {
    const anyYes = LIFE_HEALTH_QUESTIONS.some((q) => lifeHealthScreening[q.key] === 'yes');
    return (
      <Card
        variant="outlined"
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 3,
        }}
      >
        <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
          <Stack spacing={3}>
            <Box>
              <Typography variant="h6">MyCover Life — Waiting Period & Underwriting</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                Answer all questions. If any answer is Yes, this client can still be onboarded and use other products,
                but MyCover Life will be unavailable.
              </Typography>
            </Box>

            {anyYes && (
              <Alert severity="warning">
                One or more answers are Yes. MyCover Life will be restricted for this client after onboarding.
              </Alert>
            )}

            {LIFE_HEALTH_QUESTIONS.map((q, index) => (
              <FormControl key={q.key} component="fieldset" required fullWidth>
                <FormLabel component="legend" sx={{ mb: 1, fontWeight: 600, color: 'text.primary' }}>
                  {index === 0 ? q.label : `Underwriting — Insured Life 1`}
                </FormLabel>
                {index === 0 && q.helper && (
                  <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                    {q.helper}
                  </Typography>
                )}
                {index > 0 && (
                  <Typography variant="body2" sx={{ mb: 1.5 }}>
                    {q.label}
                  </Typography>
                )}
                <RadioGroup
                  row
                  value={lifeHealthScreening[q.key] ?? ''}
                  onChange={(e) =>
                    setLifeHealthScreening((prev) => ({
                      ...prev,
                      [q.key]: e.target.value as YesNoAnswer,
                    }))
                  }
                >
                  <FormControlLabel value="yes" control={<Radio />} label="Yes" />
                  <FormControlLabel value="no" control={<Radio />} label="No" />
                </RadioGroup>
                {index === 0 && <Divider sx={{ mt: 2 }} />}
              </FormControl>
            ))}
          </Stack>
        </CardContent>
      </Card>
    );
  };

  // Step 8: Review and Submit
  const renderReviewAndSubmit = () => {
    if (kycResult) {
      // Success screen
        return (
        <Card 
          elevation={0}
          sx={{ 
            border: '2px solid',
            borderColor: 'success.main',
            borderRadius: 4
          }}
        >
          <CardContent sx={{ p: { xs: 2, sm: 5 } }}>
            <Stack spacing={4} alignItems="center">
              <Box 
                sx={{ 
                  width: 120, 
                  height: 120, 
                  borderRadius: '50%',
                  background: (t) => t.palette.gradients.success || 'linear-gradient(135deg, #4caf50 0%, #81c784 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: 8
                }}
              >
                <CheckCircle sx={{ fontSize: 80, color: 'white' }} />
              </Box>
              
              <Typography variant="h4" fontWeight={700} textAlign="center">
                KYC Verification Complete!
              </Typography>
              
              <Typography variant="body1" color="text.secondary" textAlign="center">
                Identity verification for <strong>{selectedClient?.firstName} {selectedClient?.lastName}</strong> has been successfully completed.
              </Typography>
              
              <Paper sx={{ p: 3, width: '100%', bgcolor: 'background.default' }}>
                <Stack spacing={2}>
                  <Box display="flex" justifyContent="space-between">
                    <Typography variant="body2" color="text.secondary">Session ID:</Typography>
                    <Typography variant="body2" fontWeight={600}>#{kycResult.kycSessionId}</Typography>
                  </Box>
                  <Box display="flex" justifyContent="space-between">
                    <Typography variant="body2" color="text.secondary">Status:</Typography>
                    <Chip label={kycResult.status} color="success" size="small" />
                  </Box>
                  <Box display="flex" justifyContent="space-between">
                    <Typography variant="body2" color="text.secondary">Verification Method:</Typography>
                    <Typography variant="body2" fontWeight={600}>Agent Manual</Typography>
                </Box>
                  {kycResult.result?.validUntil && (
                    <Box display="flex" justifyContent="space-between">
                      <Typography variant="body2" color="text.secondary">Valid Until:</Typography>
                      <Typography variant="body2" fontWeight={600}>
                        {formatDateDMY(kycResult.result.validUntil)}
                      </Typography>
                    </Box>
                  )}
              </Stack>
              </Paper>
              
              <Alert severity="success" sx={{ width: '100%' }}>
                <Typography variant="body2">
                  ✓ Confirmation email sent to client
                </Typography>
                <Typography variant="body2">
                  📄 Certificate generated
                </Typography>
              </Alert>
              
              <Button
                variant="contained"
                size="large"
                onClick={handleComplete}
                fullWidth
                sx={{
                  background: (t) => t.palette.gradients.primary,
                  '&:hover': {
                    background: (t) => t.palette.gradients.primary,
                    transform: 'translateY(-1px)',
                    boxShadow: 4
                  },
                  borderRadius: 2,
                  textTransform: 'none',
                  fontWeight: 600,
                  py: 1.5
                }}
              >
                Done
              </Button>
            </Stack>
          </CardContent>
        </Card>
      );
    }
    
    // Review screen before submission
        return (
      <Card 
        variant="outlined"
        sx={{ 
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 3
        }}
      >
        <CardContent sx={{ p: { xs: 2, sm: 4 } }}>
          <Stack spacing={3}>
            <Typography variant="h6">Review & Submit</Typography>
            
            <Alert severity="warning">
              <Typography variant="body2" fontWeight={600}>
                 Agent Verification Confirmation
              </Typography>
              <Typography variant="body2">
                By clicking "Verify Client KYC", you confirm that you have physically verified the client's identity and documents in person.
              </Typography>
            </Alert>
            
            <Divider />
            
            <Typography variant="subtitle1" fontWeight={600}>Client Information</Typography>
            <Paper sx={{ p: 2, bgcolor: 'background.default' }}>
              <Stack spacing={1}>
                <Typography variant="body2">
                  <strong>Name:</strong> {identityData.firstName} {identityData.middleName} {identityData.lastName}
                </Typography>
                <Typography variant="body2">
                  <strong>Date of Birth:</strong> {identityData.dateOfBirth} ({Math.floor((Date.now() - new Date(identityData.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000))} years old)
                </Typography>
                <Typography variant="body2">
                  <strong>Sex:</strong> {identityData.sex === 'M' ? 'Male' : identityData.sex === 'F' ? 'Female' : ''}
                </Typography>
                <Typography variant="body2">
                  <strong>Nationality:</strong> {identityData.nationality}
                </Typography>
                <Typography variant="body2">
                  <strong>ID Number:</strong> {identityData.idNumber}
                </Typography>
                <Typography variant="body2" sx={{ mt: 2 }}>
                  <strong>Residential Address:</strong>
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ pl: 2 }}>
                  {residentialAddress.addressLine1}
                  {residentialAddress.addressLine2 && <>, {residentialAddress.addressLine2}</>}
                  <br />
                  {residentialAddress.suburb && <>{residentialAddress.suburb}, </>}
                  {residentialAddress.city}, {residentialAddress.region}
                  <br />
                  {residentialAddress.country} {residentialAddress.postalCode || ''}
                </Typography>
                
                <Typography variant="body2" sx={{ mt: 2 }}>
                  <strong>Postal Address:</strong>
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ pl: 2 }}>
                  {postalAddress.postalType && postalAddress.postalIdentifier && (
                    <>
                      {postalAddress.postalType === 'PO_BOX' ? 'PO Box' : 'Private Bag'} {postalAddress.postalIdentifier}
                      <br />
                    </>
                  )}
                  {postalAddress.addressLine1}
                  {postalAddress.addressLine2 && <>, {postalAddress.addressLine2}</>}
                  <br />
                  {postalAddress.city}, {postalAddress.region}
                  <br />
                  {postalAddress.country} {postalAddress.postalCode || ''}
                </Typography>
              </Stack>
            </Paper>
            
            <Divider />
            
            <Typography variant="subtitle1" fontWeight={600}>Documents</Typography>
          <Stack direction="row" spacing={2} flexWrap="wrap">
              {photos.ID_FRONT?.preview && (
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="caption" display="block" gutterBottom>ID Front</Typography>
                  <img
                    src={photos.ID_FRONT.preview}
                    alt="ID Front"
                    style={{ width: 150, height: 100, objectFit: 'cover', borderRadius: 8, border: '1px solid #ddd', maxWidth: '100%' }}
                  />
                </Box>
              )}
              {photos.ID_BACK?.preview && (
                <Box sx={{ minWidth: 0 }}>
                  <Typography variant="caption" display="block" gutterBottom>ID Back</Typography>
                  <img
                    src={photos.ID_BACK.preview}
                    alt="ID Back"
                    style={{ width: 150, height: 100, objectFit: 'cover', borderRadius: 8, border: '1px solid #ddd', maxWidth: '100%' }}
                  />
                </Box>
              )}
            </Stack>
            <Typography variant="body2" color="text.secondary">
              Document Type: <strong>{documentType.replace('_', ' ')}</strong>
            </Typography>

            {employmentData.incomeSources && employmentData.incomeSources.length > 0 && (
              <>
                <Divider />
                <Typography variant="subtitle1" fontWeight={600}>Employment</Typography>
                <Paper sx={{ p: 2, bgcolor: 'background.default' }}>
                  <Stack spacing={1}>
                    <Typography variant="body2">
                      <strong>Sources of Income:</strong>{' '}
                      {employmentData.incomeSources.map(key => {
                        const opt = INCOME_SOURCE_OPTIONS.find(o => o.value === key);
                        return opt ? opt.label : key;
                      }).join(', ')}
                    </Typography>
                    {employmentData.occupation && (
                      <Typography variant="body2"><strong>Occupation:</strong> {employmentData.occupation}</Typography>
                    )}
                    {employmentData.designation && (
                      <Typography variant="body2"><strong>Designation:</strong> {employmentData.designation}</Typography>
                    )}
                    {employmentData.employerName && (
                      <Typography variant="body2"><strong>Employer:</strong> {employmentData.employerName}</Typography>
                    )}
                    {employmentData.totalMonthlyIncome !== undefined && employmentData.totalMonthlyIncome > 0 && (
                      <Typography variant="body2"><strong>Monthly Income:</strong> N${employmentData.totalMonthlyIncome.toLocaleString()}</Typography>
                    )}
                  </Stack>
                </Paper>
              </>
            )}

            <Divider />
            <Typography variant="subtitle1" fontWeight={600}>Health & Waiting Period</Typography>
            <Paper sx={{ p: 2, bgcolor: 'background.default' }}>
              <Stack spacing={1}>
                {LIFE_HEALTH_QUESTIONS.map((q) => (
                  <Typography key={q.key} variant="body2">
                    <strong>
                      {q.key === 'cancelledPreviousFuneralPolicy'
                        ? 'Waiting period (previous funeral policy):'
                        : q.label}
                    </strong>{' '}
                    {lifeHealthScreening[q.key] === 'yes'
                      ? 'Yes'
                      : lifeHealthScreening[q.key] === 'no'
                        ? 'No'
                        : '—'}
                  </Typography>
                ))}
                {LIFE_HEALTH_QUESTIONS.some((q) => lifeHealthScreening[q.key] === 'yes') && (
                  <Alert severity="warning" sx={{ mt: 1 }}>
                    MyCover Life will be restricted for this client based on these answers.
                  </Alert>
                )}
              </Stack>
            </Paper>

            <Divider />
            <Typography variant="subtitle1" fontWeight={600}>Contact Details</Typography>
            <Paper sx={{ p: 2, bgcolor: 'background.default' }}>
              <Stack spacing={1}>
                <Typography variant="body2">
                  <strong>Mobile:</strong> {contactData.mobileCountryCode} {contactData.mobileNumber}
                </Typography>
                {contactData.email && (
                  <Typography variant="body2"><strong>Email:</strong> {contactData.email}</Typography>
                )}
                <Typography variant="body2">
                  <strong>Communication preferences:</strong>{' '}
                  {[
                    contactData.allowEmail && 'Email',
                    contactData.allowSms && 'SMS',
                    contactData.allowPhone && 'Phone',
                    contactData.allowDirectMail && 'Direct Mail'
                  ].filter(Boolean).join(', ') || 'None selected'}
                </Typography>
              </Stack>
            </Paper>
            
            <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={2}>
              <Button
                variant="outlined"
                size="large"
                onClick={() => setActiveStep(6)}
                disabled={loading}
                startIcon={<ArrowBack />}
                sx={{
                  borderRadius: 2,
                  textTransform: 'none',
                  fontWeight: 600,
                  py: 1.5,
                  minWidth: 140
                }}
              >
                Back to Edit
              </Button>
              <Button
                variant="contained"
                size="large"
                onClick={handleSubmitKyc}
                disabled={loading}
                startIcon={loading ? <CircularProgress size={20} /> : <CheckCircle />}
                fullWidth
                sx={{
                  background: (t) => t.palette.gradients.primary,
                  '&:hover': {
                    background: (t) => t.palette.gradients.primary,
                    transform: 'translateY(-1px)',
                    boxShadow: 4
                  },
                  borderRadius: 2,
                  textTransform: 'none',
                  fontWeight: 600,
                  py: 1.5
                }}
              >
                {loading ? 'Verifying...' : '✓ Verify Client KYC'}
              </Button>
            </Stack>
          </Stack>
        </CardContent>
      </Card>
    );
  };

  return (
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <Box sx={{ flexGrow: 1, py: 4 }}>
        <Container maxWidth="md">
          <Box sx={{ display: 'flex', justifyContent: 'center' }}>
            <Card 
              elevation={24} 
              sx={{ 
                width: '100%',
                maxWidth: 900,
                borderRadius: 4,
                overflow: 'hidden',
                background: (theme) => `linear-gradient(145deg, ${theme.palette.background.paper} 0%, ${theme.palette.grey[50]} 100%)`,
                border: (theme) => `1px solid ${theme.palette.divider}20`
              }}
            >
              {/* Gradient Header */}
              <Box 
                sx={{ 
                  background: (theme) => theme.palette.gradients.primary,
                  p: 4,
                  textAlign: 'center',
                  position: 'relative',
                  overflow: 'hidden'
                }}
              >
                <Typography variant="h4" sx={{ color: 'white', fontWeight: 700, mb: 1 }}>
                  Client Onboarding & Verification
                </Typography>
                <Typography variant="body1" sx={{ color: 'rgba(255,255,255,0.9)', mb: 2 }}>
                  Complete KYC verification for your client
                </Typography>
                
                {/* Progress Bar */}
                <Box sx={{ mt: 3 }}>
                  <Stack direction="row" spacing={1} alignItems="center" justifyContent="center" sx={{ mb: 1 }}>
                    <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.9)' }}>
                      Verification Progress
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'white', fontWeight: 600 }}>
                      {Math.round((activeStep / (steps.length - 1)) * 100)}%
          </Typography>
        </Stack>
                  <LinearProgress 
                    variant="determinate" 
                    value={(activeStep / (steps.length - 1)) * 100} 
                    sx={{ 
                      height: 8, 
                      borderRadius: 4,
                      bgcolor: 'rgba(255,255,255,0.2)',
                      '& .MuiLinearProgress-bar': {
                        bgcolor: 'white',
                      }
                    }}
                  />
                </Box>
              </Box>

              {/* Stepper */}
              <Box sx={{ p: 4 }}>
                <StepperHeader steps={steps} activeIndex={activeStep} />
      </Box>

      {/* Error Display */}
              <Box sx={{ px: 4 }}>
      {error && (
        <Alert 
          severity="error" 
                    sx={{ 
                      mb: 3,
                      borderLeft: 4,
                      borderColor: 'error.main',
                      borderRadius: 2
                    }} 
          onClose={() => setError(null)}
          action={
            error.includes('Security token') || error.includes('reload') ? (
              <Button color="inherit" size="small" onClick={() => window.location.reload()}>
                Reload
              </Button>
            ) : undefined
          }
        >
          {error}
        </Alert>
      )}
              </Box>

      {/* Step Content */}
              <Box sx={{ px: 4, pb: 4 }}>
      {renderStepContent()}
      </Box>

              {/* Navigation Footer — hidden when VerifyExistingClientStep is shown (it has its own actions) */}
      {activeStep < 7 && !(activeStep === 1 && showVerificationStep) && (
                <Box 
                  sx={{ 
                    p: { xs: 2, sm: 4 }, 
                    borderTop: '1px solid', 
                    borderColor: 'divider',
                    position: 'sticky',
                    bottom: 0,
                    bgcolor: 'background.paper',
                    zIndex: 10,
                    boxShadow: '0 -4px 12px rgba(0,0,0,0.1)'
                  }}
                >
        <Stack direction="row" spacing={2} justifyContent="space-between" alignItems="center">
        <Button
          onClick={handleBack}
            disabled={activeStep === 0 || loading}
          startIcon={<ArrowBack />}
                      sx={{ borderRadius: 2, textTransform: 'none', px: { xs: 2, sm: 3 }, py: 1.5 }}
        >
          Back
        </Button>
        
            <Button
              variant="contained"
              onClick={handleNext}
              disabled={loading}
              endIcon={<ArrowForward />}
                      sx={{
                        background: (t) => t.palette.gradients.primary,
                        '&:hover': { 
                          background: (t) => t.palette.gradients.primary,
                          transform: 'translateY(-1px)',
                          boxShadow: 4
                        },
                        borderRadius: 2,
                        textTransform: 'none',
                        fontWeight: 600,
                        px: 3,
                        py: 1.5
                      }}
                    >
                      {activeStep === 6 ? 'Continue to Review' : 'Next'}
            </Button>
        </Stack>
                </Box>
      )}

            </Card>
          </Box>
        </Container>
      </Box>

      {/* Camera Capture Dialog */}
      <CameraCapture
        open={cameraOpen}
        onCapture={handlePhotoCapture}
        onClose={() => {
          setCameraOpen(false);
          setCurrentCaptureRole(null);
        }}
      />

      {/* Link Existing User Dialog */}
      {conflictUser && (
        <LinkExistingUserDialog
          open={showLinkDialog}
          onClose={() => {
            setShowLinkDialog(false);
            setConflictUser(null);
          }}
          existingUser={conflictUser}
          onLinkSuccess={(data) => {
            // Check if KYC is already passed
            if (data.kycStatus === 'PASSED') {
              showSuccess('User Linked', 'Existing user with completed KYC linked to your client list');
              navigate('/agent/clients');
            } else {
              // KYC not complete - redirect to continue KYC with the existing user
              showSuccess('User Linked', 'User linked successfully. Continue completing their KYC.');
              navigate(`/agent/kyc?clientId=${data.clientUserId}`);
            }
          }}
        />
      )}
    </Box>
  );
}
