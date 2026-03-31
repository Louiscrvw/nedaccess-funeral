import { useEffect, useState, useMemo, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Box,
  Card,
  CardContent,
  Stack,
  Typography,
  TextField,
  Button,
  Alert,
  Tabs,
  Tab,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  FormControlLabel,
  Checkbox,
  CircularProgress,
  Divider,
  InputAdornment,
  IconButton,
  Autocomplete,
  FormLabel,
  RadioGroup,
  Radio,
  Grid,
  Paper
} from '@mui/material';
import { 
  Visibility, 
  VisibilityOff, 
  Email as EmailIcon,
  Download as DownloadIcon,
  Policy as PolicyIcon,
  Cookie as CookieIcon,
  Warning as WarningIcon,
  DeleteForever as DeleteForeverIcon
} from '@mui/icons-material';
import { ProfileApi, LookupsApi, type CompleteProfileResponse } from '../lib/api';
import { EmailChangeDialog } from '../components/profile/EmailChangeDialog';
import { useAuthStore } from '../app/auth';
import { PhoneInput } from '../components/form/PhoneInput';
import { validatePhone } from '../lib/validators';
import { useQuery } from '@tanstack/react-query';

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function TabPanel(props: TabPanelProps) {
  const { children, value, index, ...other } = props;
  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`profile-tabpanel-${index}`}
      aria-labelledby={`profile-tab-${index}`}
      {...other}
    >
      {value === index && <Box sx={{ py: { xs: 2, sm: 3 }, px: { xs: 0, sm: 0 }, overflowX: 'auto' }}>{children}</Box>}
    </div>
  );
}

interface LookupOption { value: string; label: string; }

const matchDesignation = (text: string, options: LookupOption[]): string => {
  if (!text || options.length === 0) return '';
  const input = text.toUpperCase().trim();
  const inputWords = input.split(/[\s\-\/,()]+/).filter(w => w.length > 1);

  const scored = options.map(o => {
    const label = o.label.toUpperCase();
    const labelWords = label.split(/[\s\-\/,()]+/).filter(w => w.length > 1);
    let score = 0;

    if (label === input) return { value: o.value, score: 1000 };
    if (label.startsWith(input)) score += 200;
    if (label.includes(input)) score += 120;

    for (const iw of inputWords) {
      for (const lw of labelWords) {
        if (lw === iw) score += 80;
        else if (lw.startsWith(iw) && iw.length >= 4) score += iw.length * 4;
        else if (iw.startsWith(lw) && lw.length >= 4) score += lw.length * 2;
      }
    }

    if (score > 0) score -= (label.length - input.length) * 0.1;
    return { value: o.value, score };
  });

  const best = scored.reduce((a, b) => (b.score > a.score ? b : a), { value: '', score: 0 });
  return best.score > 0 ? best.value : '';
};

export default function ProfileSettingsPage() {
  const user = useAuthStore((s) => s.user);
  const location = useLocation();
  const navigate = useNavigate();
  
  // Check if user is a regular user (not admin/agent/ops)
  const userRoles = (user?.roles || ['user']) as string[];
  const isRegularUser = userRoles.length === 1 && userRoles[0] === 'user';
  
  // If user is on /complete-profile, they were redirected due to incomplete profile
  // Start on the Contact tab (index 2) since that's typically what's missing
  const isCompleteProfileRoute = location.pathname === '/complete-profile';
  const [activeTab, setActiveTab] = useState(isCompleteProfileRoute ? 2 : 0);
  const [loading, setLoading] = useState(true);
  const [showProfileIncompleteAlert, setShowProfileIncompleteAlert] = useState(isCompleteProfileRoute);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [profileData, setProfileData] = useState<CompleteProfileResponse | null>(null);
  
  // Password change state
  const [canChangePassword, setCanChangePassword] = useState(false);
  const [isPayTodayUser, setIsPayTodayUser] = useState(false);
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordForm, setPasswordForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });

  // Email change dialog
  const [emailDialogOpen, setEmailDialogOpen] = useState(false);

  // Identity form
  const [identityForm, setIdentityForm] = useState<{
    title: string;
    firstName: string;
    middleName: string;
    lastName: string;
    sex: 'M' | 'F' | 'Other' | '';
    nationality: string;
    placeOfBirth: string;
    countryOfBirth: string;
    residenceStatus: string;
    qualificationLevel: string;
    passportIssueDate: string;
    passportExpiryDate: string;
    passportIssuePlace: string;
    passportIssueCountry: string;
    hasMultipleCitizenships?: boolean;
    isUsCitizen?: boolean;
    hasForeignTaxObligations?: boolean;
    complianceDetails: string;
    maritalStatus: string;
    marriedInCommunityOfProperty: boolean;
    spouseFirstName: string;
    spouseLastName: string;
    spouseIdNumber: string;
    spouseDateOfBirth: string;
  }>({
    title: '',
    firstName: '',
    middleName: '',
    lastName: '',
    sex: '',
    nationality: '',
    placeOfBirth: '',
    countryOfBirth: '',
    residenceStatus: '',
    qualificationLevel: '',
    passportIssueDate: '',
    passportExpiryDate: '',
    passportIssuePlace: '',
    passportIssueCountry: '',
    hasMultipleCitizenships: undefined,
    isUsCitizen: undefined,
    hasForeignTaxObligations: undefined,
    complianceDetails: '',
    maritalStatus: '',
    marriedInCommunityOfProperty: false,
    spouseFirstName: '',
    spouseLastName: '',
    spouseIdNumber: '',
    spouseDateOfBirth: ''
  });

  // Contact form
  const [contactForm, setContactForm] = useState({
    mobileCountryCode: '+264',
    mobileNumber: '',
    email: '',
    allowEmail: true,
    allowSms: true,
    allowPhone: true,
    allowDirectMail: false
  });
  
  // Contact form validation errors
  const [contactErrors, setContactErrors] = useState<{ mobile?: string }>({});

  // Address forms
  const [residentialForm, setResidentialForm] = useState({
    unitNumber: '',
    buildingName: '',
    streetNumber: '',
    streetName: '',
    addressLine1: '',
    addressLine2: '',
    suburb: '',
    city: '',
    region: '',
    postalCode: '',
    country: 'Namibia'
  });

  const [postalForm, setPostalForm] = useState({
    postalAddressType: 'PO BOX' as 'PO BOX' | 'PRIVATE BAG',
    postalNumber: '',
    addressLine2: ''
  });

  // Employment form
  const [employmentForm, setEmploymentForm] = useState({
    incomeSources: [] as string[],
    employmentStatus: '',
    occupation: '',
    designation: '',
    employerName: '',
    incomeFrequency: '',
    totalMonthlyIncome: '',
    marriedInCommunityOfProperty: false,
    srcfundsSalary: false,
    srcfundsBusiness: false,
    srcfundsInvestment: false,
    srcfundsPension: false,
    srcfundsOther: false,
    srcfundsOtherDescription: ''
  });

  // Lookup queries for dropdowns
  const { data: countries = [] } = useQuery({
    queryKey: ['lookups', 'country'],
    queryFn: async () => {
      const res = await LookupsApi.list('country');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  const { data: regions = [] } = useQuery({
    queryKey: ['lookups', 'region'],
    queryFn: async () => {
      const res = await LookupsApi.list('region');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  const { data: maritalStatuses = [] } = useQuery({
    queryKey: ['lookups', 'marital_status'],
    queryFn: async () => {
      const res = await LookupsApi.list('marital_status');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  const { data: residenceStatuses = [] } = useQuery({
    queryKey: ['lookups', 'residence_status'],
    queryFn: async () => {
      const res = await LookupsApi.list('residence_status');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  const { data: designationOptions = [] } = useQuery({
    queryKey: ['lookups', 'designation'],
    queryFn: async () => {
      const res = await LookupsApi.list('designation');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  const { data: titleOptions = [] } = useQuery({
    queryKey: ['lookups', 'title'],
    queryFn: async () => {
      const res = await LookupsApi.list('title');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  const { data: qualificationOptions = [] } = useQuery({
    queryKey: ['lookups', 'qualification_level'],
    queryFn: async () => {
      const res = await LookupsApi.list('qualification_level');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000 // 10 minutes
  });

  const { data: _employmentStatusOptions = [] } = useQuery({
    queryKey: ['lookups', 'employment_status'],
    queryFn: async () => {
      const res = await LookupsApi.list('employment_status');
      return res.data as Array<{ value: string; label: string }>;
    },
    enabled: false, // no longer needed - income_sources replaces this dropdown
    staleTime: 10 * 60 * 1000
  });

  const { data: incomeFrequencyOptions = [] } = useQuery({
    queryKey: ['lookups', 'income_frequency'],
    queryFn: async () => {
      const res = await LookupsApi.list('income_frequency');
      return res.data as Array<{ value: string; label: string }>;
    },
    staleTime: 10 * 60 * 1000
  });

  useEffect(() => {
    loadProfile();
    checkPasswordCapability();
  }, []);

  const handleOccupationBlur = useCallback(() => {
    if (employmentForm.occupation && !employmentForm.designation && designationOptions.length > 0) {
      const matched = matchDesignation(employmentForm.occupation, designationOptions);
      if (matched) setEmploymentForm(prev => ({ ...prev, designation: matched }));
    }
  }, [employmentForm.occupation, employmentForm.designation, designationOptions]);

  const loadProfile = async () => {
    try {
      setLoading(true);
      const { data } = await ProfileApi.getComplete();
      setProfileData(data);

      // Populate identity form
      if (data.identity) {
        setIdentityForm({
          title: data.identity.title || '',
          firstName: data.identity.first_name || '',
          middleName: data.identity.middle_name || '',
          lastName: data.identity.last_name || '',
          sex: data.identity.sex || '',
          nationality: data.identity.nationality || '',
          placeOfBirth: data.identity.place_of_birth || '',
          countryOfBirth: data.identity.country_of_birth || '',
          residenceStatus: data.identity.residence_status || '',
          qualificationLevel: data.identity.qualification_level || '',
          passportIssueDate: data.identity.passport_issue_date || '',
          passportExpiryDate: data.identity.passport_expiry_date || '',
          passportIssuePlace: data.identity.passport_issue_place || '',
          passportIssueCountry: data.identity.passport_issue_country || '',
          hasMultipleCitizenships: data.identity.has_multiple_citizenships ?? undefined,
          isUsCitizen: data.identity.is_us_citizen ?? undefined,
          hasForeignTaxObligations: data.identity.has_foreign_tax_obligations ?? undefined,
          complianceDetails: data.identity.compliance_details || '',
          maritalStatus: data.identity.marital_status || '',
          marriedInCommunityOfProperty: data.identity.married_in_community_of_property ?? false,
          spouseFirstName: data.identity.spouse_first_name || '',
          spouseLastName: data.identity.spouse_last_name || '',
          spouseIdNumber: data.identity.spouse_id_number || '',
          spouseDateOfBirth: data.identity.spouse_date_of_birth || ''
        });
      }

      // Populate contact form
      if (data.contact) {
        setContactForm({
          mobileCountryCode: data.contact.mobile_country_code || '+264',
          mobileNumber: data.contact.mobile_number || '',
          email: data.contact.email || '',
          allowEmail: data.contact.allow_email ?? true,
          allowSms: data.contact.allow_sms ?? true,
          allowPhone: data.contact.allow_phone ?? true,
          allowDirectMail: data.contact.allow_direct_mail ?? false
        });
      }

      // Populate address forms
      const residential = data.addresses?.find(a => a.address_type === 'RESIDENTIAL');
      if (residential) {
        setResidentialForm({
          unitNumber: residential.unit_number || '',
          buildingName: residential.building_name || '',
          streetNumber: residential.street_number || '',
          streetName: residential.street_name || '',
          addressLine1: residential.address_line_1 || '',
          addressLine2: residential.address_line_2 || '',
          suburb: residential.suburb || '',
          city: residential.city || '',
          region: residential.region || '',
          postalCode: residential.postal_code || '',
          country: residential.country || 'Namibia'
        });
      }

      const postal = data.addresses?.find(a => a.address_type === 'POSTAL');
      if (postal) {
        // Parse address_line_1 to extract postal type and number
        const addressLine1 = postal.address_line_1 || '';
        let postalAddressType: 'PO BOX' | 'PRIVATE BAG' = 'PO BOX';
        let postalNumber = '';
        
        if (addressLine1.toUpperCase().startsWith('PRIVATE BAG')) {
          postalAddressType = 'PRIVATE BAG';
          postalNumber = addressLine1.replace(/^PRIVATE BAG\s*/i, '').trim();
        } else if (addressLine1.toUpperCase().startsWith('PO BOX') || addressLine1.toUpperCase().startsWith('P.O. BOX')) {
          postalAddressType = 'PO BOX';
          postalNumber = addressLine1.replace(/^P\.?O\.?\s*BOX\s*/i, '').trim();
        } else {
          // Fallback: use entire line as number if it doesn't match pattern
          postalNumber = addressLine1;
        }
        
        setPostalForm({
          postalAddressType,
          postalNumber,
          addressLine2: postal.address_line_2 || ''
        });
      }

      // Populate employment form
      if (data.employment) {
        // Parse income_sources or derive from legacy fields
        let incomeSources: string[] = [];
        if (data.employment.income_sources) {
          incomeSources = data.employment.income_sources.split(',').map((s: string) => s.trim()).filter(Boolean);
        } else {
          // Legacy fallback
          if (data.employment.employment_status === 'EMPLOYED')      incomeSources.push('PERMANENT_EMPLOYEE');
          if (data.employment.employment_status === 'SELF_EMPLOYED') incomeSources.push('SELF_EMPLOYED');
          if (data.employment.employment_status === 'RETIRED')       incomeSources.push('PENSIONER');
          if (data.employment.srcfunds_business && !incomeSources.includes('SELF_EMPLOYED')) incomeSources.push('SELF_EMPLOYED');
          if (data.employment.srcfunds_pension  && !incomeSources.includes('PENSIONER'))     incomeSources.push('PENSIONER');
          if (data.employment.srcfunds_other)                                                incomeSources.push('OTHER');
          incomeSources = [...new Set(incomeSources)];
        }
        setEmploymentForm({
          incomeSources,
          employmentStatus: data.employment.employment_status || '',
          occupation: data.employment.occupation || '',
          designation: data.employment.designation || '',
          employerName: data.employment.employer_name || '',
          incomeFrequency: data.employment.income_frequency || '',
          totalMonthlyIncome: data.employment.total_monthly_income?.toString() || '',
          marriedInCommunityOfProperty: data.employment.married_in_community_of_property ?? false,
          srcfundsSalary: data.employment.srcfunds_salary ?? false,
          srcfundsBusiness: data.employment.srcfunds_business ?? false,
          srcfundsInvestment: data.employment.srcfunds_investment ?? false,
          srcfundsPension: data.employment.srcfunds_pension ?? false,
          srcfundsOther: data.employment.srcfunds_other ?? false,
          srcfundsOtherDescription: data.employment.srcfunds_other_description || ''
        });
      }

    } catch (err) {
      console.error('Failed to load profile:', err);
      setError('Failed to load profile data');
    } finally {
      setLoading(false);
    }
  };

  const checkPasswordCapability = async () => {
    try {
      const { data } = await ProfileApi.canChangePassword();
      setCanChangePassword(data.canChangePassword);
      setIsPayTodayUser(data.isPayTodayUser);
    } catch (err) {
      console.error('Failed to check password capability:', err);
    }
  };

  const handlePasswordChange = async () => {
    setError(null);
    setSuccess(null);

    if (!passwordForm.currentPassword || !passwordForm.newPassword || !passwordForm.confirmPassword) {
      setError('All password fields are required');
      return;
    }

    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setError('New passwords do not match');
      return;
    }

    if (passwordForm.newPassword.length < 8) {
      setError('Password must be at least 8 characters long');
      return;
    }

    setSaving(true);
    try {
      await ProfileApi.changePassword({
        currentPassword: passwordForm.currentPassword,
        newPassword: passwordForm.newPassword
      });
      setSuccess('Password changed successfully');
      setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err: any) {
      const errorMessage = err?.response?.data?.message || err?.response?.data?.error || 'Failed to change password';
      setError(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleIdentitySave = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      // Validate compliance details if any compliance flag is true
      if ((identityForm.hasMultipleCitizenships || identityForm.isUsCitizen || identityForm.hasForeignTaxObligations) &&
          !identityForm.complianceDetails.trim()) {
        setError('Please provide compliance details when any compliance question is answered as "Yes"');
        setSaving(false);
        return;
      }

      // Filter out empty strings and prepare data for API
      const updateData: any = {};
      Object.entries(identityForm).forEach(([key, value]) => {
        // Include non-empty strings and boolean values (but not undefined)
        if (value !== '' && value !== undefined) {
          updateData[key] = value;
        }
      });
      
      await ProfileApi.updateIdentity(updateData);
      setSuccess('Identity information updated successfully');
      await loadProfile();
    } catch (err: any) {
      const errorMessage = err?.response?.data?.message || err?.response?.data?.error || 'Failed to update identity';
      setError(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleContactSave = async () => {
    setSaving(true);
    setError(null);
    setSuccess(null);
    setContactErrors({});

    try {
      // Validate mobile number before submission
      const fullMobile = `${contactForm.mobileCountryCode}${contactForm.mobileNumber}`;
      if (contactForm.mobileNumber) {
        const validation = validatePhone(fullMobile, contactForm.mobileCountryCode);
        if (!validation.valid) {
          setContactErrors({ mobile: validation.error });
          setError('Please fix the mobile number format');
          setSaving(false);
          return;
        }
      }

      await ProfileApi.updateContact(contactForm);
      setSuccess('Contact information updated successfully');
      await loadProfile();
    } catch (err: any) {
      const errorMessage = err?.response?.data?.message || err?.response?.data?.error || 'Failed to update contact';
      setError(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleAddressSave = async (type: 'RESIDENTIAL' | 'POSTAL') => {
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      if (type === 'RESIDENTIAL') {
        await ProfileApi.updateAddress({
          addressType: type,
          ...residentialForm
        });
      } else {
        // Postal address - construct addressLine1 from type + number
        const addressLine1 = postalForm.postalNumber 
          ? `${postalForm.postalAddressType} ${postalForm.postalNumber}`
          : '';
        
        await ProfileApi.updateAddress({
          addressType: type,
          addressLine1,
          addressLine2: postalForm.addressLine2
        });
      }
      setSuccess(`${type === 'RESIDENTIAL' ? 'Residential' : 'Postal'} address updated successfully`);
      await loadProfile();
    } catch (err: any) {
      const errorMessage = err?.response?.data?.message || err?.response?.data?.error || 'Failed to update address';
      setError(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  const handleEmploymentSave = async () => {
    if (employmentForm.incomeSources.length === 0) {
      setError('Please select at least one source of income.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      await ProfileApi.updateEmployment({
        incomeSources: employmentForm.incomeSources,
        occupation: employmentForm.occupation || undefined,
        designation: employmentForm.designation || undefined,
        employerName: employmentForm.employerName || undefined,
        incomeFrequency: employmentForm.incomeFrequency || undefined,
        totalMonthlyIncome: employmentForm.totalMonthlyIncome ? parseFloat(employmentForm.totalMonthlyIncome) : undefined,
        marriedInCommunityOfProperty: employmentForm.marriedInCommunityOfProperty,
        srcfundsOtherDescription: employmentForm.srcfundsOtherDescription || undefined,
      });
      setSuccess('Employment details updated successfully');
      await loadProfile();
    } catch (err: any) {
      const errorMessage = err?.response?.data?.message || err?.response?.data?.error || 'Failed to update employment';
      setError(errorMessage);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box sx={{ maxWidth: 1200, mx: 'auto', p: { xs: 1, sm: 3 }, width: '100%', boxSizing: 'border-box' }}>
      <Typography variant="h4" sx={{ fontWeight: 700, mb: 3, fontSize: { xs: '1.5rem', sm: '2rem' } }}>
        Profile Settings
      </Typography>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
      {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>{success}</Alert>}
      
      {showProfileIncompleteAlert && (
        <Alert 
          severity="warning" 
          sx={{ mb: 2 }} 
          onClose={() => setShowProfileIncompleteAlert(false)}
        >
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            Profile Incomplete
          </Typography>
          <Typography variant="body2">
            Please complete your contact details (including mobile number) to submit applications.
            Fill in the required fields in the Contact tab below.
          </Typography>
        </Alert>
      )}

      {isRegularUser && (
        <Alert severity="info" sx={{ mb: 2 }}>
          <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
            Identity Information is Read-Only
          </Typography>
          <Typography variant="body2">
            Your verified identity details (name, ID, nationality, etc.) are managed through the KYC verification process and cannot be edited directly.
            You can freely update your contact details, addresses, and employment information below.
          </Typography>
        </Alert>
      )}

      <Card sx={{ overflow: 'hidden' }}>
        <CardContent sx={{ p: { xs: 2, sm: 3 }, '&:last-child': { pb: { xs: 2, sm: 3 } } }}>
          <Tabs
            value={activeTab}
            onChange={(_, newValue) => {
              setActiveTab(newValue);
              setError(null);
              setSuccess(null);
            }}
            variant="scrollable"
            scrollButtons="auto"
            sx={{ 
              borderBottom: 1, 
              borderColor: 'divider',
              minHeight: { xs: 48, sm: 48 },
              '& .MuiTab-root': {
                minWidth: { xs: 80, sm: 120 },
                fontSize: { xs: '0.75rem', sm: '0.875rem' },
                px: { xs: 1, sm: 2 }
              }
            }}
          >
            <Tab label="Security" />
            <Tab label="Identity" />
            <Tab label="Contact" />
            <Tab label="Addresses" />
            <Tab label="Employment" />
            <Tab label="Privacy & Data" />
          </Tabs>

          {/* Security Tab */}
          <TabPanel value={activeTab} index={0}>
            <Stack spacing={3}>
              <Typography variant="h6" sx={{ fontWeight: 600 }}>Password</Typography>

              {isPayTodayUser ? (
                <Alert severity="info">
                  Your password is managed by PayToday. Please use PayToday to change your password.
                </Alert>
              ) : canChangePassword ? (
                <>
                  <TextField
                    label="Current Password"
                    type={showCurrentPassword ? 'text' : 'password'}
                    value={passwordForm.currentPassword}
                    onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                    fullWidth
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            onClick={() => setShowCurrentPassword(!showCurrentPassword)}
                            edge="end"
                          >
                            {showCurrentPassword ? <VisibilityOff /> : <Visibility />}
                          </IconButton>
                        </InputAdornment>
                      )
                    }}
                  />

                  <TextField
                    label="New Password"
                    type={showNewPassword ? 'text' : 'password'}
                    value={passwordForm.newPassword}
                    onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                    fullWidth
                    helperText="Minimum 8 characters"
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            onClick={() => setShowNewPassword(!showNewPassword)}
                            edge="end"
                          >
                            {showNewPassword ? <VisibilityOff /> : <Visibility />}
                          </IconButton>
                        </InputAdornment>
                      )
                    }}
                  />

                  <TextField
                    label="Confirm New Password"
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={passwordForm.confirmPassword}
                    onChange={(e) => setPasswordForm({ ...passwordForm, confirmPassword: e.target.value })}
                    fullWidth
                    InputProps={{
                      endAdornment: (
                        <InputAdornment position="end">
                          <IconButton
                            onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                            edge="end"
                          >
                            {showConfirmPassword ? <VisibilityOff /> : <Visibility />}
                          </IconButton>
                        </InputAdornment>
                      )
                    }}
                  />

                  <Button
                    variant="contained"
                    onClick={handlePasswordChange}
                    disabled={saving}
                    sx={{ alignSelf: 'flex-start' }}
                  >
                    {saving ? <CircularProgress size={24} /> : 'Change Password'}
                  </Button>
                </>
              ) : (
                <Alert severity="warning">
                  Password change is not available for your account type.
                </Alert>
              )}
            </Stack>
          </TabPanel>

          {/* Identity Tab */}
          <TabPanel value={activeTab} index={1}>
            <Stack spacing={3}>
              <Typography variant="h6" sx={{ fontWeight: 600 }}>Personal Information</Typography>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <FormControl fullWidth>
                  <InputLabel>Title</InputLabel>
                  <Select
                    value={identityForm.title}
                    onChange={(e) => setIdentityForm({ ...identityForm, title: e.target.value })}
                    label="Title"
                    disabled={isRegularUser}
                  >
                    <MenuItem value="">Select title</MenuItem>
                    {titleOptions.map((t) => (
                      <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>
                    ))}
                  </Select>
                </FormControl>

                <TextField
                  label="First Name"
                  value={identityForm.firstName}
                  onChange={(e) => setIdentityForm({ ...identityForm, firstName: e.target.value })}
                  fullWidth
                  disabled={isRegularUser}
                />
              </Stack>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Middle Name"
                  value={identityForm.middleName}
                  onChange={(e) => setIdentityForm({ ...identityForm, middleName: e.target.value })}
                  fullWidth
                  disabled={isRegularUser}
                />

                <TextField
                  label="Last Name"
                  value={identityForm.lastName}
                  onChange={(e) => setIdentityForm({ ...identityForm, lastName: e.target.value })}
                  fullWidth
                  disabled={isRegularUser}
                />
              </Stack>

              <Alert severity="info" sx={{ my: 2 }}>
                <strong>ID Number</strong> and <strong>Date of Birth</strong> cannot be changed after verification. 
                Please contact support if you need to update these fields.
              </Alert>

              {profileData?.identity && (
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    label="ID Number"
                    value={profileData.identity.id_number || 'Not set'}
                    disabled
                    fullWidth
                    helperText="This field is locked after verification"
                  />

                  <TextField
                    label="Date of Birth"
                    value={profileData.identity.date_of_birth || 'Not set'}
                    disabled
                    fullWidth
                    helperText="This field is locked after verification"
                  />
                </Stack>
              )}

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <FormControl component="fieldset" disabled={isRegularUser} fullWidth>
                  <FormLabel component="legend">Sex</FormLabel>
                  <RadioGroup
                    row
                    value={identityForm.sex}
                    onChange={(e) => setIdentityForm({ ...identityForm, sex: e.target.value as 'M' | 'F' | 'Other' })}
                  >
                    <FormControlLabel value="M" control={<Radio />} label="Male" />
                    <FormControlLabel value="F" control={<Radio />} label="Female" />
                    <FormControlLabel value="Other" control={<Radio />} label="Other" />
                  </RadioGroup>
                </FormControl>

                <Autocomplete
                  options={countries}
                  getOptionLabel={(option) => typeof option === 'string' ? option : option.label}
                  value={countries.find(c => c.value === identityForm.nationality || c.label === identityForm.nationality) || null}
                  onChange={(_, newValue) => {
                    setIdentityForm({
                      ...identityForm,
                      nationality: newValue ? (typeof newValue === 'string' ? newValue : newValue.value) : ''
                    });
                  }}
                  isOptionEqualToValue={(option, value) => option.value === value?.value || option.label === value?.label}
                  renderInput={(params) => <TextField {...params} label="Nationality" disabled={isRegularUser} />}
                  fullWidth
                  freeSolo
                  disabled={isRegularUser}
                  onInputChange={(_, inputValue, reason) => {
                    if (reason === 'input') {
                      setIdentityForm({ ...identityForm, nationality: inputValue });
                    }
                  }}
                />
              </Stack>

              <Divider sx={{ my: 2 }} />
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Extended Information</Typography>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label="Place of Birth"
                  value={identityForm.placeOfBirth}
                  onChange={(e) => setIdentityForm({ ...identityForm, placeOfBirth: e.target.value })}
                  fullWidth
                  disabled={isRegularUser}
                />

                <Autocomplete
                  options={countries}
                  getOptionLabel={(option) => typeof option === 'string' ? option : option.label}
                  value={countries.find(c => c.value === identityForm.countryOfBirth || c.label === identityForm.countryOfBirth) || null}
                  onChange={(_, newValue) => {
                    setIdentityForm({
                      ...identityForm,
                      countryOfBirth: newValue ? (typeof newValue === 'string' ? newValue : newValue.value) : ''
                    });
                  }}
                  isOptionEqualToValue={(option, value) => option.value === value?.value || option.label === value?.label}
                  renderInput={(params) => <TextField {...params} label="Country of Birth" disabled={isRegularUser} />}
                  fullWidth
                  freeSolo
                  disabled={isRegularUser}
                  onInputChange={(_, inputValue, reason) => {
                    if (reason === 'input') {
                      setIdentityForm({ ...identityForm, countryOfBirth: inputValue });
                    }
                  }}
                />
              </Stack>

              <FormControl fullWidth>
                <InputLabel>Residence Status</InputLabel>
                <Select
                  value={identityForm.residenceStatus}
                  onChange={(e) => setIdentityForm({ ...identityForm, residenceStatus: e.target.value })}
                  label="Residence Status"
                  disabled={isRegularUser}
                >
                  <MenuItem value="">Select status</MenuItem>
                  {residenceStatuses.map(opt => (
                    <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              <FormControl fullWidth>
                <InputLabel>Marital Status</InputLabel>
                <Select
                  value={identityForm.maritalStatus}
                  onChange={(e) => {
                    const newStatus = e.target.value;
                    setIdentityForm({
                      ...identityForm,
                      maritalStatus: newStatus,
                      ...(newStatus !== 'MARRIED' ? {
                        marriedInCommunityOfProperty: false,
                        spouseFirstName: '',
                        spouseLastName: '',
                        spouseIdNumber: '',
                        spouseDateOfBirth: ''
                      } : {})
                    });
                  }}
                  label="Marital Status"
                  disabled={isRegularUser}
                >
                  {maritalStatuses.map((ms) => (
                    <MenuItem key={ms.value} value={ms.value.toUpperCase()}>{ms.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              {/* Married in Community of Property + Spouse Details */}
              {identityForm.maritalStatus === 'MARRIED' && (
                <>
                  <FormControl component="fieldset" disabled={isRegularUser}>
                    <FormLabel component="legend">Married in Community of Property?</FormLabel>
                    <RadioGroup
                      row
                      value={identityForm.marriedInCommunityOfProperty ? 'yes' : 'no'}
                      onChange={(e) => {
                        const isYes = e.target.value === 'yes';
                        setIdentityForm({
                          ...identityForm,
                          marriedInCommunityOfProperty: isYes,
                          ...(!isYes ? {
                            spouseFirstName: '',
                            spouseLastName: '',
                            spouseIdNumber: '',
                            spouseDateOfBirth: ''
                          } : {})
                        });
                      }}
                    >
                      <FormControlLabel value="yes" control={<Radio />} label="Yes" />
                      <FormControlLabel value="no" control={<Radio />} label="No" />
                    </RadioGroup>
                  </FormControl>

                  {identityForm.marriedInCommunityOfProperty && (
                    <Box sx={{ pl: 2, borderLeft: 3, borderColor: 'primary.main', ml: 1 }}>
                      <Typography variant="subtitle2" color="primary" sx={{ mb: 2, fontWeight: 600 }}>
                        Spouse Details
                      </Typography>
                      <Stack spacing={2}>
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                          <TextField
                            label="Spouse First Name"
                            value={identityForm.spouseFirstName}
                            onChange={(e) => setIdentityForm({ ...identityForm, spouseFirstName: e.target.value })}
                            fullWidth
                            disabled={isRegularUser}
                          />
                          <TextField
                            label="Spouse Last Name"
                            value={identityForm.spouseLastName}
                            onChange={(e) => setIdentityForm({ ...identityForm, spouseLastName: e.target.value })}
                            fullWidth
                            disabled={isRegularUser}
                          />
                        </Stack>
                        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                          <TextField
                            label="Spouse ID Number"
                            value={identityForm.spouseIdNumber}
                            onChange={(e) => setIdentityForm({ ...identityForm, spouseIdNumber: e.target.value })}
                            fullWidth
                            helperText="Format: YYMMDD#####"
                            disabled={isRegularUser}
                          />
                          <TextField
                            label="Spouse Date of Birth"
                            type="date"
                            value={identityForm.spouseDateOfBirth}
                            onChange={(e) => setIdentityForm({ ...identityForm, spouseDateOfBirth: e.target.value })}
                            fullWidth
                            slotProps={{ inputLabel: { shrink: true } }}
                            disabled={isRegularUser}
                          />
                        </Stack>
                      </Stack>
                    </Box>
                  )}
                </>
              )}

              <FormControl fullWidth>
                <InputLabel>Qualification Level</InputLabel>
                <Select
                  value={identityForm.qualificationLevel}
                  onChange={(e) => setIdentityForm({ ...identityForm, qualificationLevel: e.target.value })}
                  label="Qualification Level"
                  disabled={isRegularUser}
                >
                  <MenuItem value="">Not specified</MenuItem>
                  {qualificationOptions.map((q) => (
                    <MenuItem key={q.value} value={q.value}>{q.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>

              {/* Compliance Information */}
              <Divider sx={{ my: 3 }} />
              <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 2 }}>Compliance</Typography>

              <FormControl component="fieldset" disabled={isRegularUser}>
                <FormLabel component="legend">Do you hold multiple citizenships?</FormLabel>
                <RadioGroup
                  row
                  value={identityForm.hasMultipleCitizenships === undefined ? '' : identityForm.hasMultipleCitizenships ? 'yes' : 'no'}
                  onChange={(e) => setIdentityForm({ ...identityForm, hasMultipleCitizenships: e.target.value === 'yes' })}
                >
                  <FormControlLabel value="yes" control={<Radio />} label="Yes" />
                  <FormControlLabel value="no" control={<Radio />} label="No" />
                </RadioGroup>
              </FormControl>

              <FormControl component="fieldset" disabled={isRegularUser}>
                <FormLabel component="legend">Are you a US Citizen?</FormLabel>
                <RadioGroup
                  row
                  value={identityForm.isUsCitizen === undefined ? '' : identityForm.isUsCitizen ? 'yes' : 'no'}
                  onChange={(e) => setIdentityForm({ ...identityForm, isUsCitizen: e.target.value === 'yes' })}
                >
                  <FormControlLabel value="yes" control={<Radio />} label="Yes" />
                  <FormControlLabel value="no" control={<Radio />} label="No" />
                </RadioGroup>
              </FormControl>

              <FormControl component="fieldset" disabled={isRegularUser}>
                <FormLabel component="legend">Do you have any Tax obligations, Tax liabilities or Tax outside of Namibia?</FormLabel>
                <RadioGroup
                  row
                  value={identityForm.hasForeignTaxObligations === undefined ? '' : identityForm.hasForeignTaxObligations ? 'yes' : 'no'}
                  onChange={(e) => setIdentityForm({ ...identityForm, hasForeignTaxObligations: e.target.value === 'yes' })}
                >
                  <FormControlLabel value="yes" control={<Radio />} label="Yes" />
                  <FormControlLabel value="no" control={<Radio />} label="No" />
                </RadioGroup>
              </FormControl>

              {/* Show details field if any compliance flag is true */}
              {(identityForm.hasMultipleCitizenships || identityForm.isUsCitizen || identityForm.hasForeignTaxObligations) && (
                <TextField
                  fullWidth
                  required
                  multiline
                  rows={3}
                  label="Compliance Details (Required)"
                  value={identityForm.complianceDetails}
                  onChange={(e) => setIdentityForm({ ...identityForm, complianceDetails: e.target.value })}
                  placeholder="Please provide details about your multiple citizenships, US citizenship, or foreign tax obligations"
                  helperText={`${identityForm.complianceDetails.length} / 1000 characters`}
                  inputProps={{ maxLength: 1000 }}
                  disabled={isRegularUser}
                />
              )}

              {profileData?.identity?.id_type === 'PASSPORT' && (
                <>
                  <Divider sx={{ my: 2 }} />
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Passport Information</Typography>

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <TextField
                      label="Passport Issue Date"
                      type="date"
                      value={identityForm.passportIssueDate}
                      onChange={(e) => setIdentityForm({ ...identityForm, passportIssueDate: e.target.value })}
                      fullWidth
                      slotProps={{ inputLabel: { shrink: true } }}
                      disabled={isRegularUser}
                    />

                    <TextField
                      label="Passport Expiry Date"
                      type="date"
                      value={identityForm.passportExpiryDate}
                      onChange={(e) => setIdentityForm({ ...identityForm, passportExpiryDate: e.target.value })}
                      fullWidth
                      slotProps={{ inputLabel: { shrink: true } }}
                      disabled={isRegularUser}
                    />
                  </Stack>

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <TextField
                      label="Passport Issue Place"
                      value={identityForm.passportIssuePlace}
                      onChange={(e) => setIdentityForm({ ...identityForm, passportIssuePlace: e.target.value })}
                      fullWidth
                      disabled={isRegularUser}
                    />

                    <TextField
                      label="Passport Issue Country"
                      value={identityForm.passportIssueCountry}
                      onChange={(e) => setIdentityForm({ ...identityForm, passportIssueCountry: e.target.value })}
                      fullWidth
                      disabled={isRegularUser}
                    />
                  </Stack>
                </>
              )}

              {!isRegularUser && (
                <Button
                  variant="contained"
                  onClick={handleIdentitySave}
                  disabled={saving}
                  sx={{ alignSelf: 'flex-start' }}
                >
                  {saving ? <CircularProgress size={24} /> : 'Save Identity Information'}
                </Button>
              )}
            </Stack>
          </TabPanel>

          {/* Contact Tab */}
          <TabPanel value={activeTab} index={2}>
            <Stack spacing={3}>
              <Typography variant="h6" sx={{ fontWeight: 600 }}>Contact Information</Typography>

              <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 2, alignItems: { xs: 'stretch', sm: 'flex-end' } }}>
                <TextField
                  label="Email Address"
                  value={contactForm.email}
                  disabled
                  fullWidth
                  helperText="Use the button to change your email"
                />
                <Button
                  variant="outlined"
                  startIcon={<EmailIcon />}
                  onClick={() => setEmailDialogOpen(true)}
                  sx={{ minWidth: { xs: '100%', sm: 150 }, height: 56 }}
                >
                  Change Email
                </Button>
              </Box>

              <PhoneInput
                label="Mobile Number"
                value={`${contactForm.mobileCountryCode}${contactForm.mobileNumber}`}
                onChange={(value) => {
                  // Parse country code and number from E.164 format
                  const countryCode = value.match(/^\+\d{1,3}/)?.[0] || '+264';
                  const number = value.slice(countryCode.length);
                  setContactForm({ 
                    ...contactForm, 
                    mobileCountryCode: countryCode,
                    mobileNumber: number
                  });
                  setContactErrors({ ...contactErrors, mobile: undefined });
                }}
                error={contactErrors.mobile}
                countryCode={contactForm.mobileCountryCode}
                fullWidth
              />

              <Divider sx={{ my: 2 }} />
              <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Marketing Preferences</Typography>

              <Stack spacing={1}>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={contactForm.allowEmail}
                      onChange={(e) => setContactForm({ ...contactForm, allowEmail: e.target.checked })}
                    />
                  }
                  label="Allow Email Communications"
                />

                <FormControlLabel
                  control={
                    <Checkbox
                      checked={contactForm.allowSms}
                      onChange={(e) => setContactForm({ ...contactForm, allowSms: e.target.checked })}
                    />
                  }
                  label="Allow SMS Communications"
                />

                <FormControlLabel
                  control={
                    <Checkbox
                      checked={contactForm.allowPhone}
                      onChange={(e) => setContactForm({ ...contactForm, allowPhone: e.target.checked })}
                    />
                  }
                  label="Allow Phone Communications"
                />

                <FormControlLabel
                  control={
                    <Checkbox
                      checked={contactForm.allowDirectMail}
                      onChange={(e) => setContactForm({ ...contactForm, allowDirectMail: e.target.checked })}
                    />
                  }
                  label="Allow Direct Mail"
                />
              </Stack>

              <Button
                variant="contained"
                onClick={handleContactSave}
                disabled={saving}
                sx={{ alignSelf: 'flex-start' }}
              >
                {saving ? <CircularProgress size={24} /> : 'Save Contact Information'}
              </Button>
            </Stack>
          </TabPanel>

          {/* Addresses Tab */}
          <TabPanel value={activeTab} index={3}>
            <Stack spacing={4}>
              {/* Residential Address */}
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Residential Address</Typography>

                <Stack spacing={2}>
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <TextField
                      label="Unit Number"
                      value={residentialForm.unitNumber}
                      onChange={(e) => setResidentialForm({ ...residentialForm, unitNumber: e.target.value })}
                      fullWidth
                    />

                    <TextField
                      label="Building Name"
                      value={residentialForm.buildingName}
                      onChange={(e) => setResidentialForm({ ...residentialForm, buildingName: e.target.value })}
                      fullWidth
                    />
                  </Stack>

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <TextField
                      label="Street Number"
                      value={residentialForm.streetNumber}
                      onChange={(e) => setResidentialForm({ ...residentialForm, streetNumber: e.target.value })}
                      fullWidth
                    />

                    <TextField
                      label="Street Name"
                      value={residentialForm.streetName}
                      onChange={(e) => setResidentialForm({ ...residentialForm, streetName: e.target.value })}
                      fullWidth
                    />
                  </Stack>

                  <TextField
                    label="Address Line 1"
                    value={residentialForm.addressLine1}
                    onChange={(e) => setResidentialForm({ ...residentialForm, addressLine1: e.target.value })}
                    fullWidth
                  />

                  <TextField
                    label="Address Line 2"
                    value={residentialForm.addressLine2}
                    onChange={(e) => setResidentialForm({ ...residentialForm, addressLine2: e.target.value })}
                    fullWidth
                  />

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <TextField
                      label="Suburb"
                      value={residentialForm.suburb}
                      onChange={(e) => setResidentialForm({ ...residentialForm, suburb: e.target.value })}
                      fullWidth
                    />

                    <TextField
                      label="City"
                      value={residentialForm.city}
                      onChange={(e) => setResidentialForm({ ...residentialForm, city: e.target.value })}
                      fullWidth
                    />
                  </Stack>

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <Autocomplete
                      options={regions}
                      getOptionLabel={(option) => typeof option === 'string' ? option : option.label}
                      value={regions.find(r => r.value === residentialForm.region || r.label === residentialForm.region) || null}
                      onChange={(_, newValue) => {
                        if (typeof newValue === 'string') {
                          setResidentialForm({ ...residentialForm, region: newValue });
                        } else {
                          setResidentialForm({ 
                            ...residentialForm, 
                            region: newValue ? newValue.label : '' 
                          });
                        }
                      }}
                      isOptionEqualToValue={(option, value) => option.value === value?.value || option.label === value?.label}
                      renderInput={(params) => <TextField {...params} label="Region" />}
                      fullWidth
                      freeSolo
                      onInputChange={(_, inputValue, reason) => {
                        if (reason === 'input') {
                          setResidentialForm({ ...residentialForm, region: inputValue });
                        }
                      }}
                    />

                    <TextField
                      label="Postal Code"
                      value={residentialForm.postalCode}
                      onChange={(e) => setResidentialForm({ ...residentialForm, postalCode: e.target.value })}
                      fullWidth
                    />
                  </Stack>

                  <Autocomplete
                    options={countries}
                    getOptionLabel={(option) => typeof option === 'string' ? option : option.label}
                    value={countries.find(c => c.value === residentialForm.country || c.label === residentialForm.country) || null}
                    onChange={(_, newValue) => {
                      if (typeof newValue === 'string') {
                        setResidentialForm({ ...residentialForm, country: newValue });
                      } else {
                        setResidentialForm({ 
                          ...residentialForm, 
                          country: newValue ? newValue.label : '' 
                        });
                      }
                    }}
                    isOptionEqualToValue={(option, value) => option.value === value?.value || option.label === value?.label}
                    renderInput={(params) => <TextField {...params} label="Country" />}
                    fullWidth
                    freeSolo
                    onInputChange={(_, inputValue, reason) => {
                      if (reason === 'input') {
                        setResidentialForm({ ...residentialForm, country: inputValue });
                      }
                    }}
                  />

                  <Button
                    variant="contained"
                    onClick={() => handleAddressSave('RESIDENTIAL')}
                    disabled={saving}
                    sx={{ alignSelf: 'flex-start' }}
                  >
                    {saving ? <CircularProgress size={24} /> : 'Save Residential Address'}
                  </Button>
                </Stack>
              </Box>

              <Divider />

              {/* Postal Address */}
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 2 }}>Postal Address</Typography>

                <Stack spacing={2}>
                  {/* Address Line 1: Postal Type + Number */}
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                    <FormControl sx={{ minWidth: { xs: '100%', sm: 180 } }}>
                      <InputLabel>Address Type</InputLabel>
                      <Select
                        value={postalForm.postalAddressType}
                        onChange={(e) => setPostalForm({ 
                          ...postalForm, 
                          postalAddressType: e.target.value as 'PO BOX' | 'PRIVATE BAG' 
                        })}
                        label="Address Type"
                      >
                        <MenuItem value="PO BOX">PO BOX</MenuItem>
                        <MenuItem value="PRIVATE BAG">PRIVATE BAG</MenuItem>
                      </Select>
                    </FormControl>

                    <TextField
                      label="Number"
                      value={postalForm.postalNumber}
                      onChange={(e) => setPostalForm({ ...postalForm, postalNumber: e.target.value })}
                      fullWidth
                      placeholder="e.g., 12345"
                      helperText={`Will be saved as: ${postalForm.postalAddressType} ${postalForm.postalNumber || '...'}`}
                    />
                  </Stack>

                  {/* Address Line 2 */}
                  <TextField
                    label="Address Line 2 (Optional)"
                    value={postalForm.addressLine2}
                    onChange={(e) => setPostalForm({ ...postalForm, addressLine2: e.target.value })}
                    fullWidth
                    placeholder="Additional address information"
                  />

                  <Button
                    variant="contained"
                    onClick={() => handleAddressSave('POSTAL')}
                    disabled={saving}
                    sx={{ alignSelf: 'flex-start' }}
                  >
                    {saving ? <CircularProgress size={24} /> : 'Save Postal Address'}
                  </Button>
                </Stack>
              </Box>
            </Stack>
          </TabPanel>

          {/* Employment Tab */}
          <TabPanel value={activeTab} index={4}>
            {(() => {
              const INCOME_SOURCE_OPTIONS = [
                { value: 'PERMANENT_EMPLOYEE', label: 'Permanent Employee' },
                { value: 'SELF_EMPLOYED',      label: 'Self Employed' },
                { value: 'COMMISSION_EARNER',  label: 'Commission Earner' },
                { value: 'DIRECTOR_OWN',       label: 'Director Of Own Small Business Or Unlisted Company' },
                { value: 'DIRECTOR_LISTED',    label: 'Director Of A Listed Company' },
                { value: 'MEMBER_CC',          label: 'Member Of Close Corporation' },
                { value: 'PENSIONER',          label: 'Pensioner' },
                { value: 'MAINTENANCE',        label: 'Maintenance' },
                { value: 'COURT_ORDER',        label: 'Court Order' },
                { value: 'OTHER',              label: 'Other' },
              ];
              const EMPLOYER_KEYS  = ['PERMANENT_EMPLOYEE', 'COMMISSION_EARNER', 'DIRECTOR_LISTED'];
              const BUSINESS_KEYS  = ['SELF_EMPLOYED', 'DIRECTOR_OWN', 'MEMBER_CC'];
              const sel = employmentForm.incomeSources;
              const needsEmployer  = sel.some(s => EMPLOYER_KEYS.includes(s));
              const needsBusiness  = sel.some(s => BUSINESS_KEYS.includes(s));
              const showDetailFields = needsEmployer || needsBusiness;
              const showOtherDesc  = sel.includes('OTHER');

              const toggleSource = (val: string) => {
                const next = sel.includes(val) ? sel.filter(s => s !== val) : [...sel, val];
                setEmploymentForm(prev => ({ ...prev, incomeSources: next }));
              };

              return (
                <Stack spacing={3}>
                  <Typography variant="h6" sx={{ fontWeight: 600 }}>Employment Details</Typography>

                  {/* ── Sources of Income ── */}
                  <Box>
                    <Typography variant="subtitle2" sx={{ mb: 0.5, fontWeight: 600 }}>
                      Sources of Income *
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                      Select all that apply
                    </Typography>

                    <Paper variant="outlined" sx={{ p: 1.5 }}>
                      <Grid container spacing={0.5}>
                        {INCOME_SOURCE_OPTIONS.map(opt => (
                          <Grid key={opt.value} size={{ xs: 12, sm: 6 }}>
                            <FormControlLabel
                              control={
                                <Checkbox
                                  size="small"
                                  checked={sel.includes(opt.value)}
                                  onChange={() => toggleSource(opt.value)}
                                />
                              }
                              label={<Typography variant="body2">{opt.label}</Typography>}
                              sx={{ mr: 0, width: '100%' }}
                            />
                          </Grid>
                        ))}
                      </Grid>
                    </Paper>

                    {sel.length === 0 && (
                      <Alert severity="warning" sx={{ mt: 1, py: 0.5 }}>
                        Please select at least one source of income.
                      </Alert>
                    )}

                    {showOtherDesc && (
                      <TextField
                        label="Please specify other source"
                        value={employmentForm.srcfundsOtherDescription}
                        onChange={(e) => setEmploymentForm(prev => ({ ...prev, srcfundsOtherDescription: e.target.value }))}
                        fullWidth
                        multiline
                        rows={2}
                        sx={{ mt: 1.5 }}
                      />
                    )}
                  </Box>

                  {/* ── Conditional employment details ── */}
                  {showDetailFields && (
                    <>
                      <Divider />
                      <Typography variant="subtitle2" sx={{ fontWeight: 600, color: 'text.secondary' }}>
                        Employment Details
                      </Typography>

                      {needsEmployer && (
                        <>
                          <TextField
                            label="Occupation"
                            value={employmentForm.occupation}
                            onChange={(e) => setEmploymentForm(prev => ({ ...prev, occupation: e.target.value }))}
                            onBlur={handleOccupationBlur}
                            fullWidth
                          />

                          <Autocomplete
                            options={designationOptions}
                            getOptionLabel={(o) => o.label}
                            value={designationOptions.find(o => o.value === employmentForm.designation) || null}
                            onChange={(_, selected) => setEmploymentForm(prev => ({ ...prev, designation: selected?.value || '' }))}
                            renderInput={(params) => (
                              <TextField {...params} label="Designation (select one that best matches your occupation)" fullWidth />
                            )}
                          />
                        </>
                      )}

                      <TextField
                        label={needsEmployer ? 'Employer Name' : 'Business / Employer Name'}
                        value={employmentForm.employerName}
                        onChange={(e) => setEmploymentForm(prev => ({ ...prev, employerName: e.target.value }))}
                        fullWidth
                      />

                      {needsEmployer && (
                        <FormControl fullWidth>
                          <InputLabel>Income Frequency</InputLabel>
                          <Select
                            value={employmentForm.incomeFrequency}
                            onChange={(e) => setEmploymentForm(prev => ({ ...prev, incomeFrequency: e.target.value }))}
                            label="Income Frequency"
                          >
                            {incomeFrequencyOptions.map(opt => (
                              <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
                            ))}
                          </Select>
                        </FormControl>
                      )}
                    </>
                  )}

                  {/* ── Total monthly income – always shown ── */}
                  <TextField
                    label="Total Monthly Income"
                    type="number"
                    value={employmentForm.totalMonthlyIncome}
                    onChange={(e) => setEmploymentForm(prev => ({ ...prev, totalMonthlyIncome: e.target.value }))}
                    fullWidth
                    InputProps={{ startAdornment: <InputAdornment position="start">N$</InputAdornment> }}
                  />

                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={employmentForm.marriedInCommunityOfProperty}
                        onChange={(e) => setEmploymentForm(prev => ({ ...prev, marriedInCommunityOfProperty: e.target.checked }))}
                      />
                    }
                    label="Married in Community of Property"
                  />

                  <Button
                    variant="contained"
                    onClick={handleEmploymentSave}
                    disabled={saving}
                    sx={{ alignSelf: 'flex-start' }}
                  >
                    {saving ? <CircularProgress size={24} /> : 'Save Employment Details'}
                  </Button>
                </Stack>
              );
            })()}
          </TabPanel>

          {/* Privacy & Data Tab */}
          <TabPanel value={activeTab} index={5}>
            <Stack spacing={4}>
              <Box>
                <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
                  Your Data Rights
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                  Manage your personal data and privacy preferences in compliance with data protection regulations.
                </Typography>
              </Box>

              {/* Data Export Section removed - feature was non-functional */}

              <Divider />

              {/* Privacy Settings Section */}
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1, display: 'flex', alignItems: 'center', gap: 1 }}>
                  <PolicyIcon />
                  Privacy Settings
                </Typography>
                <Stack spacing={2}>
                  <Box>
                    <Typography variant="body2" sx={{ mb: 1 }}>
                      Review our privacy practices and manage your cookie preferences.
                    </Typography>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                      <Button 
                        variant="outlined" 
                        onClick={() => navigate('/privacy')}
                        startIcon={<PolicyIcon />}
                      >
                        View Privacy Policy
                      </Button>
                      <Button 
                        variant="outlined" 
                        onClick={() => navigate('/cookie-policy')}
                        startIcon={<CookieIcon />}
                      >
                        Cookie Settings
                      </Button>
                    </Stack>
                  </Box>
                </Stack>
              </Box>

              <Divider />

              {/* Danger Zone - Account Deletion */}
              <Box sx={{ 
                border: '1px solid',
                borderColor: 'error.main',
                borderRadius: 2,
                p: 3,
                backgroundColor: 'error.light',
                opacity: 0.9
              }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1, display: 'flex', alignItems: 'center', gap: 1, color: 'error.dark' }}>
                  <WarningIcon />
                  Danger Zone
                </Typography>
                <Typography variant="body2" sx={{ mb: 2, color: 'error.dark' }}>
                  Permanently delete your account and all associated data. This action cannot be undone.
                </Typography>
                <Button 
                  variant="contained" 
                  color="error"
                  onClick={() => navigate('/account-deletion')}
                  startIcon={<DeleteForeverIcon />}
                >
                  Delete My Account
                </Button>
              </Box>
            </Stack>
          </TabPanel>
        </CardContent>
      </Card>

      <EmailChangeDialog
        open={emailDialogOpen}
        onClose={() => setEmailDialogOpen(false)}
        currentEmail={contactForm.email}
      />
    </Box>
  );
}
