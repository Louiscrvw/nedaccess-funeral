import { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import AdminLayout from '../../components/AdminLayout';
import { AdminApi } from '../../lib/api';
import {
  Box,
  Typography,
  Paper,
  Stack,
  Button,
  Chip,
  Alert,
  CircularProgress,
  Divider,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Grid,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import BadgeIcon from '@mui/icons-material/Badge';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import AccountCircleIcon from '@mui/icons-material/AccountCircle';
import { formatDateDMY, formatDateTimeDMY } from '../../lib/date';

function LabelValue({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.25 }}>
        {value ?? <span style={{ color: '#9e9e9e' }}>—</span>}
      </Typography>
    </Box>
  );
}

function kycStatusColor(status: string | null): 'success' | 'error' | 'warning' | 'default' {
  if (!status) return 'default';
  if (status === 'PASSED') return 'success';
  if (status === 'FAILED') return 'error';
  if (status === 'PENDING_REVIEW') return 'warning';
  return 'default';
}

function KycDocumentImages({ userId, sessionId }: { userId: string; sessionId: string }) {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['adminClientKycDocs', userId, sessionId],
    queryFn: async () => (await AdminApi.getClientKycDocuments(userId, sessionId)).data as any,
    staleTime: 5 * 60 * 1000,
  });

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1 }}>
        <CircularProgress size={16} />
        <Typography variant="caption" color="text.secondary">Loading documents…</Typography>
      </Box>
    );
  }

  if (isError) {
    return <Alert severity="warning" sx={{ mt: 1 }}>Could not load document images.</Alert>;
  }

  const slots = [
    { key: 'selfie', label: 'Selfie' },
    { key: 'id_front', label: 'ID Front' },
    { key: 'id_back', label: 'ID Back' },
    { key: 'id_hold', label: 'ID Hold' },
  ];

  const available = slots.filter((s) => data?.[s.key]);

  if (!available.length) {
    return <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>No document images stored.</Typography>;
  }

  return (
    <Grid container spacing={2} sx={{ mt: 1 }}>
      {available.map(({ key, label }) => (
        <Grid size={{ xs: 12, sm: 6, md: 3 }} key={key}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', mb: 0.5 }}>
            {label}
          </Typography>
          <Box
            component="img"
            src={data[key]}
            alt={label}
            sx={{
              width: '100%',
              borderRadius: 1,
              border: '1px solid',
              borderColor: 'divider',
              objectFit: 'contain',
              maxHeight: 200,
              bgcolor: 'grey.50',
            }}
            onError={(e) => {
              (e.target as HTMLImageElement).style.display = 'none';
            }}
          />
          <Button
            size="small"
            variant="text"
            href={data[key]}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ mt: 0.5, p: 0, minWidth: 0 }}
          >
            Open full size
          </Button>
        </Grid>
      ))}
    </Grid>
  );
}

export default function AdminClientDetailPage() {
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const [expandedSession, setExpandedSession] = useState<string | false>(false);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['adminClientDetail', userId],
    queryFn: async () => (await AdminApi.getClientDetail(userId!)).data as any,
    enabled: !!userId,
  });

  if (isLoading) {
    return (
      <AdminLayout>
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
          <CircularProgress />
        </Box>
      </AdminLayout>
    );
  }

  if (isError || !data) {
    return (
      <AdminLayout>
        <Alert severity="error" sx={{ mb: 2 }}>Failed to load client details.</Alert>
        <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/admin/clients')}>Back to Clients</Button>
      </AdminLayout>
    );
  }

  const { user, identity, kyc_sessions } = data as {
    user: any;
    identity: any | null;
    kyc_sessions: any[];
  };

  const userRoles: string[] = (() => {
    try {
      if (Array.isArray(user.roles)) return user.roles;
      if (typeof user.roles === 'string') return JSON.parse(user.roles);
      return ['user'];
    } catch {
      return ['user'];
    }
  })();

  const fullName = [identity?.first_name, identity?.last_name].filter(Boolean).join(' ') || null;
  const pageTitle = fullName || user.email;

  return (
    <AdminLayout>
      <Box>
        {/* Header */}
        <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 3 }}>
          <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/admin/clients')} size="small" sx={{ mr: 1 }}>
            Clients
          </Button>
          <Typography variant="h5" sx={{ fontWeight: 600 }}>{pageTitle}</Typography>
        </Stack>

        {/* Account Info */}
        <Paper sx={{ p: 3, mb: 2 }}>
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
            <AccountCircleIcon color="action" fontSize="small" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Account</Typography>
          </Stack>
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <LabelValue label="User ID" value={user.id} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 4 }}>
              <LabelValue label="Email" value={user.email} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <LabelValue label="Cell Phone" value={user.cell_phone} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 2 }}>
              <LabelValue
                label="Status"
                value={
                  user.disabled_at
                    ? <Chip size="small" label="Disabled" color="default" />
                    : <Chip size="small" label="Active" color="success" />
                }
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <LabelValue
                label="Roles"
                value={
                  <Stack direction="row" spacing={0.5} flexWrap="wrap" sx={{ mt: 0.5 }}>
                    {userRoles.map((r: string) => (
                      <Chip key={r} size="small" label={r}
                        color={r === 'admin' ? 'error' : r === 'agent' ? 'info' : 'secondary'}
                      />
                    ))}
                  </Stack>
                }
              />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, md: 3 }}>
              <LabelValue label="Registered" value={user.created_at ? formatDateTimeDMY(user.created_at) : '—'} />
            </Grid>
          </Grid>
        </Paper>

        {/* Identity */}
        <Paper sx={{ p: 3, mb: 2 }}>
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
            <BadgeIcon color="action" fontSize="small" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>Identity</Typography>
            {identity?.verification_source && (
              <Chip
                size="small"
                label={identity.verification_source === 'AWS' ? 'AWS Verified' : 'Agent Verified'}
                color={identity.verification_source === 'AWS' ? 'info' : 'warning'}
              />
            )}
          </Stack>

          {!identity ? (
            <Alert severity="info">No identity record found for this client.</Alert>
          ) : (
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6, md: 2 }}>
                <LabelValue label="Title" value={identity.title} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="First Name" value={identity.first_name} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Middle Name" value={identity.middle_name} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Last Name" value={identity.last_name} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Date of Birth" value={identity.date_of_birth ? formatDateDMY(identity.date_of_birth) : null} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 2 }}>
                <LabelValue label="Sex" value={identity.sex} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Nationality" value={identity.nationality} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Residence Status" value={identity.residence_status} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Marital Status" value={identity.marital_status} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Place of Birth" value={identity.place_of_birth} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Country of Birth" value={identity.country_of_birth} />
              </Grid>

              <Grid size={{ xs: 12 }}><Divider /></Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="ID Type" value={identity.id_type} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 4 }}>
                <LabelValue
                  label="ID Number"
                  value={
                    identity.id_number
                      ? <Typography variant="body2" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{identity.id_number}</Typography>
                      : null
                  }
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="CIS Number" value={identity.cis_number} />
              </Grid>

              {identity.id_type === 'PASSPORT' && (
                <>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Passport Issue Date" value={identity.passport_issue_date ? formatDateDMY(identity.passport_issue_date) : null} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Passport Expiry Date" value={identity.passport_expiry_date ? formatDateDMY(identity.passport_expiry_date) : null} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Passport Issue Place" value={identity.passport_issue_place} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Passport Issue Country" value={identity.passport_issue_country} />
                  </Grid>
                </>
              )}

              <Grid size={{ xs: 12 }}><Divider /></Grid>

              <Grid size={{ xs: 12 }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Compliance
                </Typography>
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue
                  label="Multiple Citizenships"
                  value={identity.has_multiple_citizenships === null ? null : identity.has_multiple_citizenships ? 'Yes' : 'No'}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue
                  label="US Citizen"
                  value={identity.is_us_citizen === null ? null : identity.is_us_citizen ? 'Yes' : 'No'}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue
                  label="Foreign Tax Obligations"
                  value={identity.has_foreign_tax_obligations === null ? null : identity.has_foreign_tax_obligations ? 'Yes' : 'No'}
                />
              </Grid>
              {identity.compliance_details && (
                <Grid size={{ xs: 12 }}>
                  <LabelValue label="Compliance Details" value={identity.compliance_details} />
                </Grid>
              )}

              {identity.married_in_community_of_property && (
                <>
                  <Grid size={{ xs: 12 }}><Divider /></Grid>
                  <Grid size={{ xs: 12 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                      Spouse (Married in Community of Property)
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Spouse First Name" value={identity.spouse_first_name} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Spouse Last Name" value={identity.spouse_last_name} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Spouse ID Number" value={identity.spouse_id_number} />
                  </Grid>
                  <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                    <LabelValue label="Spouse Date of Birth" value={identity.spouse_date_of_birth ? formatDateDMY(identity.spouse_date_of_birth) : null} />
                  </Grid>
                </>
              )}

              <Grid size={{ xs: 12 }}><Divider /></Grid>

              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Verification Source" value={identity.verification_source} />
              </Grid>
              <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                <LabelValue label="Verified At" value={identity.verified_at ? formatDateTimeDMY(identity.verified_at) : null} />
              </Grid>
            </Grid>
          )}
        </Paper>

        {/* KYC Sessions */}
        <Paper sx={{ p: 3, mb: 2 }}>
          <Stack direction="row" alignItems="center" spacing={1} sx={{ mb: 2 }}>
            <FingerprintIcon color="action" fontSize="small" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>KYC Sessions</Typography>
            <Chip size="small" label={kyc_sessions.length} color="default" />
          </Stack>

          {kyc_sessions.length === 0 ? (
            <Alert severity="info">No KYC sessions found for this client.</Alert>
          ) : (
            kyc_sessions.map((session: any) => (
              <Accordion
                key={session.id}
                expanded={expandedSession === session.id}
                onChange={(_, isExpanded) => setExpandedSession(isExpanded ? session.id : false)}
                sx={{ mb: 1 }}
              >
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Stack direction="row" alignItems="center" spacing={2} sx={{ width: '100%', mr: 2 }}>
                    <Chip size="small" label={session.status} color={kycStatusColor(session.status)} />
                    <Typography variant="body2" sx={{ fontWeight: 500 }}>
                      {session.kind} — {session.document_type ?? 'N/A'}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {session.created_at ? formatDateTimeDMY(session.created_at) : '—'}
                    </Typography>
                    {session.verification_method && (
                      <Chip
                        size="small"
                        label={session.verification_method === 'AWS_AUTOMATED' ? 'AWS' : 'Agent'}
                        color="default"
                        variant="outlined"
                      />
                    )}
                  </Stack>
                </AccordionSummary>
                <AccordionDetails>
                  <Grid container spacing={2} sx={{ mb: 2 }}>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <LabelValue label="Session ID" value={session.session_id ?? '—'} />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <LabelValue label="Processed At" value={session.processed_at ? formatDateTimeDMY(session.processed_at) : null} />
                    </Grid>
                    <Grid size={{ xs: 12, sm: 6, md: 3 }}>
                      <LabelValue label="Expires At" value={session.expires_at ? formatDateDMY(session.expires_at) : null} />
                    </Grid>
                    {session.notes && (
                      <Grid size={{ xs: 12 }}>
                        <LabelValue label="Notes" value={session.notes} />
                      </Grid>
                    )}
                  </Grid>

                  <Divider sx={{ mb: 2 }} />
                  <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.5, display: 'block', mb: 1 }}>
                    Documents
                  </Typography>

                  {userId && (
                    <KycDocumentImages userId={userId} sessionId={String(session.id)} />
                  )}
                </AccordionDetails>
              </Accordion>
            ))
          )}
        </Paper>
      </Box>
    </AdminLayout>
  );
}
