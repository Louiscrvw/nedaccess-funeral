import { useState, useEffect, useRef, useCallback } from 'react';
import {
  Box,
  Typography,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  RadioGroup,
  FormControlLabel,
  Radio,
  FormLabel,
  Stack,
  Alert,
  CircularProgress,
  Divider,
  InputAdornment,
} from '@mui/material';
import { api, LookupsApi, FuneralApi } from '../../lib/api';
import type { ClientLookupResult } from '../../lib/api';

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

interface IdentityEntryStepProps {
  data: IdentityData;
  onChange: (data: IdentityData) => void;
  docType: 'id' | 'licence' | 'passport';
}

interface CountryOption {
  value: string;
  label: string;
}

export default function IdentityEntryStep({ data, onChange, docType }: IdentityEntryStepProps) {
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [loadingCountries, setLoadingCountries] = useState(true);
  const [residenceOptions, setResidenceOptions] = useState<CountryOption[]>([]);
  const [titleOptions, setTitleOptions] = useState<CountryOption[]>([]);
  const [maritalStatusOptions, setMaritalStatusOptions] = useState<CountryOption[]>([]);
  const [qualificationOptions, setQualificationOptions] = useState<CountryOption[]>([]);
  const [error, setError] = useState<string | null>(null);

  // ICON client lookup state
  const [iconLoading, setIconLoading] = useState(false);
  const [iconResult, setIconResult] = useState<'found' | 'new' | 'error' | null>(null);
  const iconLookupRef = useRef<string | null>(null);
  const iconTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isPassport = docType === 'passport';

  useEffect(() => {
    const fetchCountries = async () => {
      try {
        setLoadingCountries(true);
        const response = await api.get('/lookups/country');
        setCountries(response.data || []);
      } catch (err) {
        console.error('Failed to load countries:', err);
        setError('Failed to load country list. Please refresh the page.');
      } finally {
        setLoadingCountries(false);
      }
    };

    const fetchResidenceOptions = async () => {
      try {
        const response = await api.get('/lookups/residence_status');
        setResidenceOptions(response.data || []);
      } catch (err) {
        console.error('Failed to load residence status options:', err);
      }
    };

    const fetchLookups = async () => {
      try {
        const [titleRes, maritalRes, qualRes] = await Promise.all([
          LookupsApi.list('title'),
          LookupsApi.list('marital_status'),
          LookupsApi.list('qualification_level'),
        ]);
        setTitleOptions(titleRes.data || []);
        setMaritalStatusOptions(maritalRes.data || []);
        setQualificationOptions(qualRes.data || []);
      } catch (err) {
        console.error('Failed to load lookups:', err);
      }
    };

    fetchCountries();
    fetchResidenceOptions();
    fetchLookups();
  }, []);

  const handleChange = (field: keyof IdentityData, value: any) => {
    onChange({
      ...data,
      [field]: value
    });
  };

  // Debounced ICON lookup when idNumber reaches 11 digits
  const performIconLookup = useCallback(async (idNumber: string) => {
    if (iconLookupRef.current === idNumber) return;
    iconLookupRef.current = idNumber;
    setIconLoading(true);
    setIconResult(null);

    try {
      const { data: result } = await FuneralApi.clientLookup(idNumber);

      if (result.isExistingClient && result.identity) {
        const updates: Partial<IdentityData> = {};
        const id = result.identity;
        if (id.firstName) updates.firstName = id.firstName;
        if (id.middleName) updates.middleName = id.middleName;
        if (id.lastName) updates.lastName = id.lastName;
        if (id.dateOfBirth) updates.dateOfBirth = id.dateOfBirth;
        if (id.gender) updates.sex = id.gender as IdentityData['sex'];
        if (id.nationality) updates.nationality = id.nationality;
        if (id.title) updates.title = id.title;
        if (id.maritalStatus) updates.maritalStatus = id.maritalStatus.toUpperCase();
        if (id.countryOfBirth) updates.countryOfBirth = id.countryOfBirth;
        if (id.multipleNationality !== undefined) updates.hasMultipleCitizenships = id.multipleNationality;

        onChange({ ...data, ...updates });
        setIconResult('found');
      } else if (result.error) {
        setIconResult('error');
      } else {
        setIconResult('new');
      }
    } catch {
      setIconResult('error');
    } finally {
      setIconLoading(false);
    }
  }, [data, onChange]);

  useEffect(() => {
    const digits = (data.idNumber || '').replace(/\D/g, '');
    if (digits.length === 11 && digits !== iconLookupRef.current) {
      if (iconTimerRef.current) clearTimeout(iconTimerRef.current);
      iconTimerRef.current = setTimeout(() => performIconLookup(digits), 600);
    }
    return () => {
      if (iconTimerRef.current) clearTimeout(iconTimerRef.current);
    };
  }, [data.idNumber, performIconLookup]);

  // Calculate age from date of birth
  const calculateAge = (dob: string): number | null => {
    if (!dob) return null;
    const birthDate = new Date(dob);
    const today = new Date();
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    return age;
  };

  const age = calculateAge(data.dateOfBirth);
  const isUnder18 = age !== null && age < 18;

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Typography variant="h5" sx={{ mb: 1, fontWeight: 600 }}>
        Verify Your Identity Details
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Please confirm your information from your ID document
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {isUnder18 && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          You must be at least 18 years old to complete KYC verification.
        </Alert>
      )}

      {iconResult === 'found' && (
        <Alert severity="success" sx={{ mb: 3 }}>
          Existing client found — identity details have been prefilled. Please review and confirm.
        </Alert>
      )}
      {iconResult === 'new' && (
        <Alert severity="info" sx={{ mb: 3 }}>
          New client — please fill in your identity details below.
        </Alert>
      )}
      {iconResult === 'error' && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          Could not verify client at this time. Please fill in your details manually.
        </Alert>
      )}

      <Stack spacing={3}>
        {/* Title */}
        <FormControl fullWidth size="small" required>
          <InputLabel required>Title *</InputLabel>
          <Select
            value={data.title || ''}
            onChange={(e) => handleChange('title', e.target.value)}
            label="Title *"
          >
            <MenuItem value=""><em>— Select title —</em></MenuItem>
            {titleOptions.map((t) => (
              <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>
            ))}
          </Select>
        </FormControl>

        {/* Name fields */}
        <TextField
          fullWidth
          required
          label="First Name"
          value={data.firstName}
          onChange={(e) => handleChange('firstName', e.target.value)}
          size="small"
        />

        <TextField
          fullWidth
          label="Middle Name"
          value={data.middleName || ''}
          onChange={(e) => handleChange('middleName', e.target.value)}
          size="small"
        />

        <TextField
          fullWidth
          required
          label="Last Name"
          value={data.lastName}
          onChange={(e) => handleChange('lastName', e.target.value)}
          size="small"
        />

        {/* Date of Birth */}
        <TextField
          fullWidth
          required
          label="Date of Birth"
          type="date"
          value={data.dateOfBirth}
          onChange={(e) => handleChange('dateOfBirth', e.target.value)}
          slotProps={{ inputLabel: { shrink: true } }}
          size="small"
          helperText={age !== null ? `Age: ${age} years` : ''}
          error={isUnder18}
        />

        {/* Sex */}
        <FormControl component="fieldset">
          <FormLabel component="legend" required>Sex</FormLabel>
          <RadioGroup
            row
            value={data.sex}
            onChange={(e) => handleChange('sex', e.target.value)}
          >
            <FormControlLabel value="M" control={<Radio />} label="Male" />
            <FormControlLabel value="F" control={<Radio />} label="Female" />
            <FormControlLabel value="Other" control={<Radio />} label="Other" />
          </RadioGroup>
        </FormControl>

        {/* Nationality */}
        <FormControl fullWidth size="small" required>
          <InputLabel>Nationality</InputLabel>
          <Select
            value={data.nationality}
            onChange={(e) => handleChange('nationality', e.target.value)}
            label="Nationality"
            disabled={loadingCountries}
          >
            {loadingCountries ? (
              <MenuItem disabled>
                <CircularProgress size={20} />
              </MenuItem>
            ) : (
              countries.map((country) => (
                <MenuItem key={country.value} value={country.value}>
                  {country.label}
                </MenuItem>
              ))
            )}
          </Select>
        </FormControl>

        {/* ID Number */}
        <TextField
          fullWidth
          required
          label="ID Number"
          value={data.idNumber}
          onChange={(e) => handleChange('idNumber', e.target.value)}
          size="small"
          slotProps={{
            input: {
              endAdornment: iconLoading ? (
                <InputAdornment position="end">
                  <CircularProgress size={20} />
                </InputAdornment>
              ) : undefined,
            },
          }}
        />

        {/* Extended fields */}
        <Typography variant="subtitle2" fontWeight={600} sx={{ mt: 2 }}>
          Additional Information (Required)
        </Typography>

        <FormControl fullWidth size="small" required>
          <InputLabel>Marital Status</InputLabel>
          <Select
            value={data.maritalStatus || ''}
            onChange={(e) => {
              const newStatus = e.target.value;
              // Batch all updates into a single onChange call
              onChange({
                ...data,
                maritalStatus: newStatus,
                // Clear spouse details if not married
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
          >
            <MenuItem value="">Select status</MenuItem>
            {maritalStatusOptions.map((ms) => (
              <MenuItem key={ms.value} value={ms.value.toUpperCase()}>{ms.label}</MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl fullWidth size="small" required>
          <InputLabel>Qualification Level</InputLabel>
          <Select
            value={data.qualificationLevel || ''}
            onChange={(e) => handleChange('qualificationLevel', e.target.value)}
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
        <Typography variant="subtitle2" fontWeight={600}>
          Compliance Information (Required)
        </Typography>

        <FormControl component="fieldset" required>
          <FormLabel component="legend">Do you hold multiple citizenships?</FormLabel>
          <RadioGroup
            row
            value={data.hasMultipleCitizenships === undefined ? '' : data.hasMultipleCitizenships ? 'yes' : 'no'}
            onChange={(e) => handleChange('hasMultipleCitizenships', e.target.value === 'yes')}
          >
            <FormControlLabel value="yes" control={<Radio />} label="Yes" />
            <FormControlLabel value="no" control={<Radio />} label="No" />
          </RadioGroup>
        </FormControl>

        <FormControl component="fieldset" required>
          <FormLabel component="legend">Are you a US Citizen?</FormLabel>
          <RadioGroup
            row
            value={data.isUsCitizen === undefined ? '' : data.isUsCitizen ? 'yes' : 'no'}
            onChange={(e) => handleChange('isUsCitizen', e.target.value === 'yes')}
          >
            <FormControlLabel value="yes" control={<Radio />} label="Yes" />
            <FormControlLabel value="no" control={<Radio />} label="No" />
          </RadioGroup>
        </FormControl>

        <FormControl component="fieldset" required>
          <FormLabel component="legend">Do you have any Tax obligations, Tax liabilities or Tax outside of Namibia?</FormLabel>
          <RadioGroup
            row
            value={data.hasForeignTaxObligations === undefined ? '' : data.hasForeignTaxObligations ? 'yes' : 'no'}
            onChange={(e) => handleChange('hasForeignTaxObligations', e.target.value === 'yes')}
          >
            <FormControlLabel value="yes" control={<Radio />} label="Yes" />
            <FormControlLabel value="no" control={<Radio />} label="No" />
          </RadioGroup>
        </FormControl>

        {/* Show details field if any compliance flag is true */}
        {(data.hasMultipleCitizenships || data.isUsCitizen || data.hasForeignTaxObligations) && (
          <TextField
            fullWidth
            required
            multiline
            rows={3}
            label="Compliance Details (Required)"
            value={data.complianceDetails || ''}
            onChange={(e) => handleChange('complianceDetails', e.target.value)}
            size="small"
            placeholder="Please provide details about your multiple citizenships, US citizenship, or foreign tax obligations"
            helperText={`${(data.complianceDetails || '').length} / 1000 characters`}
            inputProps={{ maxLength: 1000 }}
          />
        )}

        {/* Show married in community of property question when married */}
        {data.maritalStatus === 'MARRIED' && (
          <>
            <FormControl component="fieldset">
              <FormLabel component="legend">Married in Community of Property?</FormLabel>
              <RadioGroup
                row
                value={data.marriedInCommunityOfProperty ? 'yes' : 'no'}
                onChange={(e) => {
                  const isYes = e.target.value === 'yes';
                  // Batch all updates into a single onChange call
                  onChange({
                    ...data,
                    marriedInCommunityOfProperty: isYes,
                    // Clear spouse details if not married in community of property
                    ...(isYes ? {} : {
                      spouseFirstName: '',
                      spouseLastName: '',
                      spouseIdNumber: '',
                      spouseDateOfBirth: ''
                    })
                  });
                }}
              >
                <FormControlLabel value="yes" control={<Radio />} label="Yes" />
                <FormControlLabel value="no" control={<Radio />} label="No" />
              </RadioGroup>
            </FormControl>

            {/* Show spouse details when married in community of property */}
            {data.marriedInCommunityOfProperty && (
              <Box sx={{ pl: 2, borderLeft: 3, borderColor: 'primary.main', ml: 1 }}>
                <Typography variant="subtitle2" color="primary" sx={{ mb: 2, fontWeight: 600 }}>
                  Spouse Details
                </Typography>
                
                <Stack spacing={2}>
                  <TextField
                    fullWidth
                    required
                    label="Spouse First Name"
                    value={data.spouseFirstName || ''}
                    onChange={(e) => handleChange('spouseFirstName', e.target.value)}
                    size="small"
                  />

                  <TextField
                    fullWidth
                    required
                    label="Spouse Last Name"
                    value={data.spouseLastName || ''}
                    onChange={(e) => handleChange('spouseLastName', e.target.value)}
                    size="small"
                  />

                  <TextField
                    fullWidth
                    required
                    label="Spouse ID Number"
                    value={data.spouseIdNumber || ''}
                    onChange={(e) => {
                      const numericValue = e.target.value.replace(/\D/g, '');
                      const limitedValue = numericValue.slice(0, 11);
                      const currentYearLast2 = new Date().getFullYear() % 100;
                      const updates: Partial<IdentityData> = { spouseIdNumber: limitedValue };
                      if (limitedValue.length >= 6) {
                        const yy = limitedValue.slice(0, 2);
                        const mm = limitedValue.slice(2, 4);
                        const dd = limitedValue.slice(4, 6);
                        const fullYear = parseInt(yy, 10) > currentYearLast2 ? `19${yy}` : `20${yy}`;
                        const month = parseInt(mm, 10);
                        const day = parseInt(dd, 10);
                        if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
                          updates.spouseDateOfBirth = `${fullYear}-${mm}-${dd}`;
                        }
                      }
                      onChange({ ...data, ...updates });
                    }}
                    size="small"
                    helperText="Auto-fills Date of Birth — Namibian ID format: YYMMDD##### (11 digits)"
                    inputProps={{ maxLength: 11, inputMode: 'numeric' }}
                  />

                  <TextField
                    fullWidth
                    required
                    label="Spouse Date of Birth"
                    type="date"
                    value={data.spouseDateOfBirth || ''}
                    onChange={(e) => handleChange('spouseDateOfBirth', e.target.value)}
                    slotProps={{ inputLabel: { shrink: true } }}
                    size="small"
                  />
                </Stack>
              </Box>
            )}
          </>
        )}

        <TextField
          fullWidth
          label="Place of Birth"
          value={data.placeOfBirth || ''}
          onChange={(e) => handleChange('placeOfBirth', e.target.value)}
          size="small"
        />

        <FormControl fullWidth size="small">
          <InputLabel>Country of Birth</InputLabel>
          <Select
            value={data.countryOfBirth || ''}
            onChange={(e) => handleChange('countryOfBirth', e.target.value)}
            label="Country of Birth"
            disabled={loadingCountries}
          >
            <MenuItem value="">Select country</MenuItem>
            {countries.map((country) => (
              <MenuItem key={country.value} value={country.value}>
                {country.label}
              </MenuItem>
            ))}
          </Select>
        </FormControl>

        <FormControl fullWidth size="small" required>
          <InputLabel>Residence Status</InputLabel>
          <Select
            value={data.residenceStatus || ''}
            onChange={(e) => handleChange('residenceStatus', e.target.value)}
            label="Residence Status"
          >
            <MenuItem value="">Select status</MenuItem>
            {residenceOptions.map(opt => (
              <MenuItem key={opt.value} value={opt.value}>{opt.label}</MenuItem>
            ))}
          </Select>
        </FormControl>

        {/* Passport fields - only show if document type is passport */}
        {isPassport && (
          <>
            <Typography variant="subtitle2" color="text.secondary" sx={{ mt: 2 }}>
              Passport Information (Required)
            </Typography>

            <TextField
              fullWidth
              required
              label="Passport Issue Date"
              type="date"
              value={data.passportIssueDate || ''}
              onChange={(e) => handleChange('passportIssueDate', e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              size="small"
            />

            <TextField
              fullWidth
              required
              label="Passport Expiry Date"
              type="date"
              value={data.passportExpiryDate || ''}
              onChange={(e) => handleChange('passportExpiryDate', e.target.value)}
              slotProps={{ inputLabel: { shrink: true } }}
              size="small"
            />

            <TextField
              fullWidth
              required
              label="Passport Issue Place"
              value={data.passportIssuePlace || ''}
              onChange={(e) => handleChange('passportIssuePlace', e.target.value)}
              size="small"
            />

            <FormControl fullWidth size="small" required>
              <InputLabel>Passport Issue Country</InputLabel>
              <Select
                value={data.passportIssueCountry || ''}
                onChange={(e) => handleChange('passportIssueCountry', e.target.value)}
                label="Passport Issue Country"
                disabled={loadingCountries}
              >
                <MenuItem value="">Select country</MenuItem>
                {countries.map((country) => (
                  <MenuItem key={country.value} value={country.value}>
                    {country.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </>
        )}
      </Stack>
    </Box>
  );
}

