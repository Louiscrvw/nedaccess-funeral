import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Stack, Typography, TextField, Button, Alert } from '@mui/material';
import { ProfileApi, type CompleteProfileResponse, type UserProfile } from '../lib/api';

export default function ProfileSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [form, setForm] = useState<UserProfile>({
    marital_status: '',
    cellphone_number: '',
    residential: { line1: '', line2: '', city: '', postal_code: '', country: '' },
    postal: { line1: '', line2: '', city: '', postal_code: '', country: '' },
  });

  useEffect(() => {
    (async () => {
      try {
        const { data } = await ProfileApi.getComplete();
        const resp = data as CompleteProfileResponse;
        
        // Extract data from normalized structure
        const residentialAddr = resp.addresses?.find(a => a.address_type === 'RESIDENTIAL');
        const postalAddr = resp.addresses?.find(a => a.address_type === 'POSTAL');
        const employment = resp.employment;
        
        setForm({
          marital_status: employment?.married_in_community_of_property ? 'MARRIED' : '',
          cellphone_number: resp.contact?.mobile_country_code && resp.contact?.mobile_number 
            ? `${resp.contact.mobile_country_code}${resp.contact.mobile_number}` 
            : resp.user?.cellPhone ?? '',
          residential: {
            line1: residentialAddr?.address_line_1 ?? '',
            line2: residentialAddr?.address_line_2 ?? '',
            city: residentialAddr?.city ?? '',
            postal_code: residentialAddr?.postal_code ?? '',
            country: residentialAddr?.country ?? '',
          },
          postal: {
            line1: postalAddr?.address_line_1 ?? '',
            line2: postalAddr?.address_line_2 ?? '',
            city: postalAddr?.city ?? '',
            postal_code: postalAddr?.postal_code ?? '',
            country: postalAddr?.country ?? '',
          },
        });
      } catch (e: any) {
        setError('Failed to load profile');
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const save = async () => {
    setError(null);
    setSuccess(null);
    try {
      await ProfileApi.update(form as UserProfile);
      setSuccess('Profile updated');
    } catch (e: any) {
      setError('Failed to update profile');
    }
  };

  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700, mb: 2 }}>Profile Settings</Typography>
      <Card>
        <CardContent>
          {loading ? (
            <Typography>Loading...</Typography>
          ) : (
            <Stack spacing={2}>
              {error && <Alert severity="error">{error}</Alert>}
              {success && <Alert severity="success">{success}</Alert>}
              <TextField label="Marital Status" value={form.marital_status || ''} onChange={(e) => setForm({ ...form, marital_status: e.target.value })} fullWidth />
              <TextField label="Cellphone Number" value={form.cellphone_number || ''} onChange={(e) => setForm({ ...form, cellphone_number: e.target.value })} fullWidth />
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mt: 2 }}>Residential Address</Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label="Line 1" value={form.residential?.line1 || ''} onChange={(e) => setForm({ ...form, residential: { ...form.residential!, line1: e.target.value } })} fullWidth />
                <TextField label="Line 2" value={form.residential?.line2 || ''} onChange={(e) => setForm({ ...form, residential: { ...form.residential!, line2: e.target.value } })} fullWidth />
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label="City" value={form.residential?.city || ''} onChange={(e) => setForm({ ...form, residential: { ...form.residential!, city: e.target.value } })} fullWidth />
                <TextField label="Postal Code" value={form.residential?.postal_code || ''} onChange={(e) => setForm({ ...form, residential: { ...form.residential!, postal_code: e.target.value } })} fullWidth />
                <TextField label="Country" value={form.residential?.country || ''} onChange={(e) => setForm({ ...form, residential: { ...form.residential!, country: e.target.value } })} fullWidth />
              </Stack>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, mt: 2 }}>Postal Address</Typography>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label="Line 1" value={form.postal?.line1 || ''} onChange={(e) => setForm({ ...form, postal: { ...form.postal!, line1: e.target.value } })} fullWidth />
                <TextField label="Line 2" value={form.postal?.line2 || ''} onChange={(e) => setForm({ ...form, postal: { ...form.postal!, line2: e.target.value } })} fullWidth />
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label="City" value={form.postal?.city || ''} onChange={(e) => setForm({ ...form, postal: { ...form.postal!, city: e.target.value } })} fullWidth />
                <TextField label="Postal Code" value={form.postal?.postal_code || ''} onChange={(e) => setForm({ ...form, postal: { ...form.postal!, postal_code: e.target.value } })} fullWidth />
                <TextField label="Country" value={form.postal?.country || ''} onChange={(e) => setForm({ ...form, postal: { ...form.postal!, country: e.target.value } })} fullWidth />
              </Stack>
              <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
                <Button variant="contained" onClick={save}>Save</Button>
              </Box>
            </Stack>
          )}
        </CardContent>
      </Card>
    </Box>
  );
}


