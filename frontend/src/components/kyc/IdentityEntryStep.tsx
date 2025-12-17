import { useState, useEffect } from 'react';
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
  Divider
} from '@mui/material';
import { api } from '../../lib/api';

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
  const [error, setError] = useState<string | null>(null);

  const isPassport = docType === 'passport';

  useEffect(() => {
    // Fetch countries from dropdown API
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

    fetchCountries();
  }, []);

  const handleChange = (field: keyof IdentityData, value: any) => {
    onChange({
      ...data,
      [field]: value
    });
  };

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

      <Stack spacing={3}>
        {/* Title */}
        <FormControl fullWidth size="small">
          <InputLabel>Title</InputLabel>
          <Select
            value={data.title || ''}
            onChange={(e) => handleChange('title', e.target.value)}
            label="Title"
          >
            <MenuItem value="">Select title</MenuItem>
            <MenuItem value="Mr">Mr</MenuItem>
            <MenuItem value="Mrs">Mrs</MenuItem>
            <MenuItem value="Ms">Ms</MenuItem>
            <MenuItem value="Miss">Miss</MenuItem>
            <MenuItem value="Dr">Dr</MenuItem>
            <MenuItem value="Prof">Prof</MenuItem>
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
          InputLabelProps={{ shrink: true }}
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
        />

        {/* Extended fields */}
        <Typography variant="subtitle2" color="text.secondary" sx={{ mt: 2 }}>
          Additional Information (Optional)
        </Typography>

        <FormControl fullWidth size="small">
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
            <MenuItem value="SINGLE">Single</MenuItem>
            <MenuItem value="MARRIED">Married</MenuItem>
            <MenuItem value="DIVORCED">Divorced</MenuItem>
            <MenuItem value="WIDOWED">Widowed</MenuItem>
            <MenuItem value="SEPARATED">Separated</MenuItem>
          </Select>
        </FormControl>

        <FormControl fullWidth size="small">
          <InputLabel>Qualification Level</InputLabel>
          <Select
            value={data.qualificationLevel || ''}
            onChange={(e) => handleChange('qualificationLevel', e.target.value)}
            label="Qualification Level"
          >
            <MenuItem value="">Not specified</MenuItem>
            <MenuItem value="Graduate">Graduate</MenuItem>
            <MenuItem value="Other">Other</MenuItem>
            <MenuItem value="Postgraduate degree (Other)">Postgraduate degree (Other)</MenuItem>
            <MenuItem value="Postgraduate degree in a specialised field">Postgraduate degree in a specialised field</MenuItem>
          </Select>
        </FormControl>

        {/* Compliance Information */}
        <Divider sx={{ my: 2 }} />
        <Typography variant="subtitle2" color="text.secondary">
          Compliance Information
        </Typography>

        <FormControl component="fieldset">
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

        <FormControl component="fieldset">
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

        <FormControl component="fieldset">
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
                    onChange={(e) => handleChange('spouseIdNumber', e.target.value)}
                    size="small"
                    helperText="Format: YYMMDD#####"
                  />

                  <TextField
                    fullWidth
                    required
                    label="Spouse Date of Birth"
                    type="date"
                    value={data.spouseDateOfBirth || ''}
                    onChange={(e) => handleChange('spouseDateOfBirth', e.target.value)}
                    InputLabelProps={{ shrink: true }}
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

        <FormControl fullWidth size="small">
          <InputLabel>Residence Status</InputLabel>
          <Select
            value={data.residenceStatus || ''}
            onChange={(e) => handleChange('residenceStatus', e.target.value)}
            label="Residence Status"
          >
            <MenuItem value="">Select status</MenuItem>
            <MenuItem value="CITIZEN">Citizen</MenuItem>
            <MenuItem value="PERMANENT_RESIDENT">Permanent Resident</MenuItem>
            <MenuItem value="TEMPORARY_RESIDENT">Temporary Resident</MenuItem>
            <MenuItem value="WORK_PERMIT">Work Permit</MenuItem>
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
              InputLabelProps={{ shrink: true }}
              size="small"
            />

            <TextField
              fullWidth
              required
              label="Passport Expiry Date"
              type="date"
              value={data.passportExpiryDate || ''}
              onChange={(e) => handleChange('passportExpiryDate', e.target.value)}
              InputLabelProps={{ shrink: true }}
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

