import {
  Box,
  Typography,
  TextField,
  Stack,
  FormControlLabel,
  Checkbox,
  Alert
} from '@mui/material';

interface ContactData {
  mobileCountryCode: string;
  mobileNumber: string;
  email: string;
  allowEmail?: boolean;
  allowSms?: boolean;
  allowPhone?: boolean;
  allowDirectMail?: boolean;
}

interface ContactEntryStepProps {
  data: ContactData;
  onChange: (data: ContactData) => void;
}

export default function ContactEntryStep({ data, onChange }: ContactEntryStepProps) {
  const handleChange = (field: keyof ContactData, value: any) => {
    onChange({
      ...data,
      [field]: value
    });
  };

  return (
    <Box sx={{ width: '100%', maxWidth: 600, mx: 'auto' }}>
      <Typography variant="h5" sx={{ mb: 1, fontWeight: 600 }}>
        Contact Information
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
        Please confirm your contact details and communication preferences
      </Typography>

      <Stack spacing={3}>
        {/* Email - read-only, from user account */}
        <TextField
          fullWidth
          required
          label="Email Address"
          type="email"
          value={data.email}
          size="small"
          disabled
          helperText="Email from your account (cannot be changed here)"
        />

        {/* Mobile Number */}
        <Stack direction="row" spacing={1}>
          <TextField
            label="Country Code"
            value={data.mobileCountryCode}
            onChange={(e) => handleChange('mobileCountryCode', e.target.value)}
            size="small"
            sx={{ width: 120 }}
            placeholder="+264"
          />
          <TextField
            fullWidth
            required
            label="Mobile Number"
            value={data.mobileNumber}
            onChange={(e) => handleChange('mobileNumber', e.target.value)}
            size="small"
            placeholder="811234567"
          />
        </Stack>

        {/* Communication Preferences */}
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Communication Preferences
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            How would you like us to contact you?
          </Typography>

          <Stack spacing={1}>
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.allowEmail || false}
                  onChange={(e) => handleChange('allowEmail', e.target.checked)}
                />
              }
              label="Email"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.allowSms || false}
                  onChange={(e) => handleChange('allowSms', e.target.checked)}
                />
              }
              label="SMS"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.allowPhone || false}
                  onChange={(e) => handleChange('allowPhone', e.target.checked)}
                />
              }
              label="Phone Call"
            />
            <FormControlLabel
              control={
                <Checkbox
                  checked={data.allowDirectMail || false}
                  onChange={(e) => handleChange('allowDirectMail', e.target.checked)}
                />
              }
              label="Direct Mail"
            />
          </Stack>
        </Box>

        <Alert severity="info">
          We will use your contact information to keep you updated about your applications and account.
        </Alert>
      </Stack>
    </Box>
  );
}

