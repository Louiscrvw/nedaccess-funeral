import {
  Box,
  Button,
  Card,
  CardContent,
  Stack,
  Typography,
  Container,
  Alert,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Chip,
  LinearProgress,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { useKycStatus } from '../hooks/useKycStatus';
import { ProfileApi } from '../lib/api';
import KycFlow from '../components/kyc/KycFlow';
import CloseIcon from '@mui/icons-material/Close';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import PersonIcon from '@mui/icons-material/Person';
import ContactMailIcon from '@mui/icons-material/ContactMail';
import HomeIcon from '@mui/icons-material/Home';
import WorkIcon from '@mui/icons-material/Work';
import { useNotificationHelpers } from '../contexts/NotificationContext';
import type { CompleteProfile, IdentityFormData, ContactFormData, AddressFormData, EmploymentFormData } from '../types/profile';
import { IdentityForm } from '../components/profile/IdentityForm';
import { ContactForm } from '../components/profile/ContactForm';
import { AddressForm } from '../components/profile/AddressForm';
import { EmploymentForm } from '../components/profile/EmploymentForm';
import logger from '../lib/logger';

type ActiveSection = 'identity' | 'contact' | 'address' | 'employment' | null;

// Helper function to check profile completeness
function getProfileCompleteness(profile: CompleteProfile | null): {
  identity: boolean;
  contact: boolean;
  address: boolean;
  employment: boolean;
  overall: number; // percentage
} {
  if (!profile) {
    return { identity: false, contact: false, address: false, employment: false, overall: 0 };
  }
  
  const identity = !!(profile.identity?.first_name && profile.identity?.last_name && profile.identity?.date_of_birth && profile.identity?.id_number);
  const contact = !!(profile.contact?.email || profile.contact?.mobile_number);
  
  // Require BOTH postal and residential addresses
  const hasPostal = profile.addresses.some(addr => addr.address_type === 'POSTAL');
  const hasResidential = profile.addresses.some(addr => addr.address_type === 'RESIDENTIAL');
  const address = hasPostal && hasResidential;
  
  const employment = !!(profile.employment?.employment_status);
  
  const completed = [identity, contact, address, employment].filter(Boolean).length;
  const overall = Math.round((completed / 4) * 100);
  
  return { identity, contact, address, employment, overall };
}

export function KycPage() {
  const { isVerified } = useKycStatus();
  const { showSuccess, showError, showInfo } = useNotificationHelpers();
  
  const [profile, setProfile] = useState<CompleteProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [kycDialogOpen, setKycDialogOpen] = useState(false);
  const [expanded, setExpanded] = useState<ActiveSection>(null);

  // Load profile data
  useEffect(() => {
    loadProfile();
  }, []);

  // Auto-fill from KYC verification
  useEffect(() => {
    const kycData = localStorage.getItem('kyc_extracted_data');
    if (kycData && profile) {
      try {
        const extracted = JSON.parse(kycData);
        logger.info('KYC_PAGE', 'Found extracted KYC data in localStorage', extracted);
        
        // Auto-fill identity if not already filled
        if (!profile.identity || !profile.identity.first_name) {
          showInfo('KYC Data Found', 'We\'ve extracted your identity information from verification. Please review and save.');
          
          // Map gender/sex values
          let mappedSex: 'M' | 'F' | 'Other' = 'M';
          const genderValue = (extracted.sex || extracted.gender || 'M').toString().toUpperCase();
          if (genderValue === 'MALE' || genderValue === 'M') {
            mappedSex = 'M';
          } else if (genderValue === 'FEMALE' || genderValue === 'F') {
            mappedSex = 'F';
          } else {
            mappedSex = 'Other';
          }
          
          // Map ID type
          let mappedIdType = 'NATIONAL_ID';
          const idTypeValue = (extracted.id_type || extracted.idType || '').toString().toUpperCase();
          if (idTypeValue.includes('PASSPORT')) {
            mappedIdType = 'PASSPORT';
          } else if (idTypeValue.includes('DRIVER') || idTypeValue.includes('LICENSE')) {
            mappedIdType = 'DRIVERS_LICENSE';
          }
          
          // Create identity data from extraction
          const identityData: Partial<IdentityFormData> = {
            first_name: extracted.first_name || extracted.firstName || extracted.firstNames || '',
            middle_name: extracted.middle_name || extracted.middleName || extracted.middleNames || '',
            last_name: extracted.last_name || extracted.lastName || extracted.surname || '',
            date_of_birth: extracted.date_of_birth || extracted.dateOfBirth || extracted.dob || '',
            sex: mappedSex,
            nationality: extracted.nationality || extracted.country || 'Namibian',
            id_type: mappedIdType,
            id_number: extracted.id_number || extracted.idNumber || '',
          };
          
          // Auto-save identity
          handleAutoSaveIdentity(identityData);
        }
        
        // Auto-fill contact email if available from user profile
        if (!profile.contact && profile.user?.email) {
          logger.info('KYC_PAGE', 'Auto-filling email from user profile');
          handleAutoSaveContact({ email: profile.user.email });
        }
        
        // Clear the extracted data
        localStorage.removeItem('kyc_extracted_data');
      } catch (error) {
        logger.error('KYC_PAGE', 'Failed to parse extracted KYC data', { error });
      }
    }
  }, [profile]);

  async function loadProfile() {
    try {
      setLoading(true);
      const { data } = await ProfileApi.getComplete();
      setProfile(data as any); // Type mismatch between API and local types
      
      logger.debug('KYC_PAGE', 'Profile loaded', {
        hasIdentity: !!data.identity,
        hasContact: !!data.contact,
        addressCount: data.addresses?.length || 0,
        hasEmployment: !!data.employment,
      });
    } catch (err: any) {
      // If normalized API fails, try legacy
      logger.warn('KYC_PAGE', 'Failed to load profile from normalized endpoint', { error: err?.message });
      showError('Failed to load profile', 'Please try again');
    } finally {
      setLoading(false);
    }
  }

  async function handleAutoSaveIdentity(data: Partial<IdentityFormData>) {
    try {
      await ProfileApi.updateIdentity(data as any);
      await loadProfile();
      setExpanded('identity');
      showSuccess('Identity Auto-filled', 'Your identity information has been saved from verification.');
    } catch (err) {
      logger.error('KYC_PAGE', 'Failed to auto-save identity', { error: err });
      showError('Auto-save failed', 'Please manually enter your information');
    }
  }

  async function handleAutoSaveContact(data: Partial<ContactFormData>) {
    try {
      await ProfileApi.updateContact(data as any);
      await loadProfile();
      logger.info('KYC_PAGE', 'Contact email auto-filled successfully');
    } catch (err) {
      logger.error('KYC_PAGE', 'Failed to auto-save contact email', { error: err });
    }
  }

  async function handleIdentitySubmit(data: IdentityFormData) {
    await ProfileApi.updateIdentity(data as any); // Type mismatch with API - null vs undefined
    await loadProfile();
    setExpanded(null);
    showSuccess('Identity Updated', 'Your identity information has been saved successfully');
  }

  async function handleContactSubmit(data: ContactFormData) {
    await ProfileApi.updateContact(data as any); // Type mismatch with API - null vs undefined
    await loadProfile();
    setExpanded(null);
    showSuccess('Contact Updated', 'Your contact details have been saved successfully');
  }

  async function handleAddressSubmit(data: AddressFormData) {
    // Map snake_case to camelCase for API
    const apiData = {
      addressType: data.address_type,
      unitNumber: data.unit_number,
      buildingName: data.building_name,
      streetNumber: data.street_number,
      streetName: data.street_name,
      addressLine1: data.address_line1,
      addressLine2: data.address_line2,
      suburb: data.suburb,
      city: data.city,
      region: data.region,
      postalCode: data.postal_code,
      country: data.country,
      isPrimary: data.is_primary,
    };
    await ProfileApi.updateAddress(apiData as any);
    await loadProfile();
    setExpanded(null);
    showSuccess('Address Updated', 'Your address has been saved successfully');
  }

  async function handleEmploymentSubmit(data: EmploymentFormData) {
    await ProfileApi.updateEmployment(data as any); // Type mismatch with API - null vs undefined
    await loadProfile();
    setExpanded(null);
    showSuccess('Employment Updated', 'Your employment details have been saved successfully');
  }

  const completeness = getProfileCompleteness(profile);

  const handleAccordionChange = (section: ActiveSection) => (_event: React.SyntheticEvent, isExpanded: boolean) => {
    setExpanded(isExpanded ? section : null);
  };

  if (loading) {
    return (
      <Container maxWidth="md" sx={{ py: 4 }}>
        <Box sx={{ textAlign: 'center' }}>
          <Typography>Loading profile...</Typography>
        </Box>
      </Container>
    );
  }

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
              {/* Header */}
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
                  KYC Profile
                </Typography>
                <Typography variant="body1" sx={{ color: 'rgba(255,255,255,0.9)', mb: 2 }}>
                  Complete your profile to apply for Nedbank products
                </Typography>
                
                {/* Progress Bar */}
                <Box sx={{ mt: 3 }}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                    <Typography variant="body2" sx={{ color: 'rgba(255,255,255,0.9)' }}>
                      Profile Completion
                    </Typography>
                    <Typography variant="body2" sx={{ color: 'white', fontWeight: 600 }}>
                      {completeness.overall}%
                    </Typography>
                  </Stack>
                  <LinearProgress 
                    variant="determinate" 
                    value={completeness.overall} 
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

              <CardContent sx={{ p: 4 }}>
                  <Stack spacing={3}>
                  {/* KYC Verification Section */}
                    {isVerified ? (
                      <Card variant="outlined" sx={{ borderColor: 'success.main' }}>
                        <CardContent>
                          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ xs: 'stretch', sm: 'center' }} justifyContent="space-between">
                            <Box>
                              <Typography variant="h6" sx={{ color: 'success.main', display: 'flex', alignItems: 'center', gap: 1 }}>
                                <CheckCircleIcon />
                                Identity Verification Complete
                              </Typography>
                              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                              Your identity has been successfully verified.
                              </Typography>
                            </Box>
                          </Stack>
                        </CardContent>
                      </Card>
                    ) : (
                      <Card variant="outlined">
                        <CardContent>
                          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ xs: 'stretch', sm: 'center' }} justifyContent="space-between">
                            <Box>
                              <Typography variant="h6">Identity Verification</Typography>
                              <Typography variant="body2" sx={{ color: 'text.secondary' }}>
                              Complete verification to access Nedbank products and auto-prefill your details.
                              </Typography>
                            </Box>
                            <Button 
                              variant="contained" 
                              onClick={() => setKycDialogOpen(true)}
                              sx={{ background: (t) => t.palette.gradients.info, '&:hover': { background: (t) => t.palette.gradients.info } }}
                            >
                              Start Verification
                            </Button>
                          </Stack>
                        </CardContent>
                      </Card>
                    )}

                  {/* Identity Section */}
                  {profile?.identity?.verification_source === 'AWS' ? (
                    <Alert severity="success" icon={<PersonIcon />} sx={{ mb: 2 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
                        ✓ Identity Verified via KYC
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Your identity was automatically verified through our KYC process. No manual entry needed.
                      </Typography>
                    </Alert>
                  ) : (
                    <Accordion 
                      expanded={expanded === 'identity'} 
                      onChange={handleAccordionChange('identity')}
                      sx={{ border: '1px solid', borderColor: 'divider' }}
                    >
                      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                        <Stack direction="row" spacing={2} alignItems="center" sx={{ width: '100%' }}>
                          <PersonIcon color={completeness.identity ? 'success' : 'disabled'} />
                          <Typography sx={{ flexGrow: 1, fontWeight: 600 }}>Personal Identity</Typography>
                          <Chip 
                            label={completeness.identity ? 'Complete' : 'Incomplete'} 
                            size="small" 
                            color={completeness.identity ? 'success' : 'default'}
                          />
                        </Stack>
                      </AccordionSummary>
                      <AccordionDetails>
                        <IdentityForm
                          identity={profile?.identity || null}
                          onSubmit={handleIdentitySubmit}
                          onCancel={() => setExpanded(null)}
                        />
                      </AccordionDetails>
                    </Accordion>
                  )}

                  {/* Contact Section */}
                  <Accordion 
                    expanded={expanded === 'contact'} 
                    onChange={handleAccordionChange('contact')}
                    sx={{ border: '1px solid', borderColor: 'divider' }}
                  >
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Stack direction="row" spacing={2} alignItems="center" sx={{ width: '100%' }}>
                        <ContactMailIcon color={completeness.contact ? 'success' : 'disabled'} />
                        <Typography sx={{ flexGrow: 1, fontWeight: 600 }}>Contact Details</Typography>
                        <Chip 
                          label={completeness.contact ? 'Complete' : 'Incomplete'} 
                          size="small" 
                          color={completeness.contact ? 'success' : 'default'}
                        />
                                </Stack>
                    </AccordionSummary>
                    <AccordionDetails>
                      <ContactForm
                        contact={profile?.contact || null}
                        onSubmit={handleContactSubmit}
                        onCancel={() => setExpanded(null)}
                      />
                    </AccordionDetails>
                  </Accordion>

                  {/* Address Section */}
                  <Accordion 
                    expanded={expanded === 'address'} 
                    onChange={handleAccordionChange('address')}
                    sx={{ border: '1px solid', borderColor: 'divider' }}
                  >
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Stack direction="row" spacing={2} alignItems="center" sx={{ width: '100%' }}>
                        <HomeIcon color={completeness.address ? 'success' : 'disabled'} />
                        <Typography sx={{ flexGrow: 1, fontWeight: 600 }}>Addresses (Postal & Residential)</Typography>
                        <Chip 
                          label={completeness.address ? 'Complete' : 'Incomplete'} 
                          size="small" 
                          color={completeness.address ? 'success' : 'default'}
                        />
                      </Stack>
                    </AccordionSummary>
                    <AccordionDetails>
                      <Stack spacing={4}>
                        {/* Info Alert */}
                        <Alert severity="info" sx={{ mb: 2 }}>
                          Both postal and residential addresses are required for your profile.
                        </Alert>
                        
                        {/* Postal Address */}
                        <Box>
                          <Typography variant="subtitle1" sx={{ mb: 2, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
                            Postal Address
                            {profile?.addresses.some(a => a.address_type === 'POSTAL') && (
                              <CheckCircleIcon color="success" fontSize="small" />
                            )}
                          </Typography>
                          <AddressForm
                            address={profile?.addresses.find(a => a.address_type === 'POSTAL') || null}
                            onSubmit={handleAddressSubmit}
                            onCancel={() => setExpanded(null)}
                          />
                        </Box>
                        
                        {/* Residential Address */}
                        <Box>
                          <Typography variant="subtitle1" sx={{ mb: 2, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 1 }}>
                            Residential Address
                            {profile?.addresses.some(a => a.address_type === 'RESIDENTIAL') && (
                              <CheckCircleIcon color="success" fontSize="small" />
                            )}
                          </Typography>
                          <AddressForm
                            address={profile?.addresses.find(a => a.address_type === 'RESIDENTIAL') || null}
                            onSubmit={handleAddressSubmit}
                            onCancel={() => setExpanded(null)}
                          />
                        </Box>
                      </Stack>
                    </AccordionDetails>
                  </Accordion>

                  {/* Employment Section */}
                  <Accordion 
                    expanded={expanded === 'employment'} 
                    onChange={handleAccordionChange('employment')}
                    sx={{ border: '1px solid', borderColor: 'divider' }}
                  >
                    <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                      <Stack direction="row" spacing={2} alignItems="center" sx={{ width: '100%' }}>
                        <WorkIcon color={completeness.employment ? 'success' : 'disabled'} />
                        <Typography sx={{ flexGrow: 1, fontWeight: 600 }}>Employment & Income</Typography>
                        <Chip 
                          label={completeness.employment ? 'Complete' : 'Incomplete'} 
                          size="small" 
                          color={completeness.employment ? 'success' : 'default'}
                        />
                      </Stack>
                    </AccordionSummary>
                    <AccordionDetails>
                      <EmploymentForm
                        employment={profile?.employment || null}
                        onSubmit={handleEmploymentSubmit}
                        onCancel={() => setExpanded(null)}
                      />
                    </AccordionDetails>
                  </Accordion>

                  {/* Completion Status */}
                  {completeness.overall === 100 && (
                    <Alert severity="success">
                      <Typography variant="body2" fontWeight={600}>
                        Your profile is complete! You can now apply for Nedbank products.
                      </Typography>
                    </Alert>
                              )}
                            </Stack>
              </CardContent>
            </Card>
          </Box>
        </Container>
      </Box>

      {/* KYC Verification Dialog */}
      <Dialog 
        open={kycDialogOpen} 
        onClose={() => setKycDialogOpen(false)} 
        maxWidth="md"
        fullWidth
        PaperProps={{
          sx: {
            borderRadius: 4,
            maxHeight: '90vh'
          }
        }}
      >
        <DialogTitle sx={{ position: 'relative', pr: 6 }}>
          <Typography variant="h5" component="div" sx={{ fontWeight: 600 }}>
            Identity Verification
          </Typography>
          <IconButton
            onClick={() => setKycDialogOpen(false)}
            sx={{
              position: 'absolute',
              right: 16,
              top: 16,
            }}
          >
            <CloseIcon />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
            <KycFlow 
              onComplete={async () => {
                setKycDialogOpen(false);
              await loadProfile();
              showSuccess('Verification Complete', 'Your identity has been verified!');
              }}
              onCancel={() => setKycDialogOpen(false)}
            />
        </DialogContent>
      </Dialog>
    </Box>
  );
}
