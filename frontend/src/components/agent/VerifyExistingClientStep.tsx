import { useState, useEffect, useRef } from 'react';
import {
  Box,
  Card,
  CardContent,
  Typography,
  Button,
  Alert,
  AlertTitle,
  Tabs,
  Tab,
  TextField,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
  Chip,
  Stack,
  Divider,
  IconButton,
  Tooltip,
  Grid,
} from '@mui/material';
import {
  CheckCircle as CheckCircleIcon,
  Warning as WarningIcon,
  Person as PersonIcon,
  Description as DescriptionIcon,
  Home as HomeIcon,
  ZoomIn as ZoomInIcon,
  Edit as EditIcon,
  Save as SaveIcon,
  Cancel as CancelIcon
} from '@mui/icons-material';
import { AgentApi } from '../../lib/api';
import { formatDateLong } from '../../lib/date';
import { logger } from '../../lib/logger';
import AddressEntryStep, { type AddressData as ResidentialAddressFormData } from '../kyc/AddressEntryStep';
import PostalAddressEntryStep, { type PostalAddressData } from '../kyc/PostalAddressEntryStep';
import {
  type KycAddressApiRow,
  type LegacyPostalFlat,
  toResidentialFormState,
  parsePostalLine1,
  toPostalStructuredInitial,
  toPostalLegacyState,
} from '../../lib/agentKycAddressEdit';

interface VerifyExistingClientStepProps {
  clientUserId: number;
  onVerified: (clientId: number) => void;
  onStartNewKyc: () => void;
  onCancel?: () => void;
}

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
      id={`verify-tabpanel-${index}`}
      aria-labelledby={`verify-tab-${index}`}
      {...other}
    >
      {value === index && <Box sx={{ p: 3 }}>{children}</Box>}
    </div>
  );
}

export function VerifyExistingClientStep({
  clientUserId,
  onVerified,
  onStartNewKyc,
  onCancel
}: VerifyExistingClientStepProps) {
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [verificationDetails, setVerificationDetails] = useState<any>(null);
  const [currentTab, setCurrentTab] = useState(0);
  const [confirmDialogOpen, setConfirmDialogOpen] = useState(false);
  const [takeoverDialogOpen, setTakeoverDialogOpen] = useState(false);
  const [selectedDocument, setSelectedDocument] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Edit mode state
  const [editMode, setEditMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editPhone, setEditPhone] = useState('');
  const [editResidential, setEditResidential] = useState<ResidentialAddressFormData>(toResidentialFormState(null));
  const [postalStructured, setPostalStructured] = useState(false);
  const [editPostalStructured, setEditPostalStructured] = useState<PostalAddressData | null>(null);
  const [editPostalLegacy, setEditPostalLegacy] = useState<LegacyPostalFlat>(toPostalLegacyState(null));
  const postalSnapRef = useRef<KycAddressApiRow | null>(null);

  useEffect(() => {
    fetchVerificationDetails();
  }, [clientUserId]);

  const fetchVerificationDetails = async () => {
    try {
      setLoading(true);
      setError(null);
      const response = await AgentApi.getClientVerificationStatus(clientUserId);
      setVerificationDetails(response.data);
      logger.info('VERIFY_EXISTING_CLIENT', 'Fetched verification details', { clientUserId });
    } catch (err: any) {
      logger.error('VERIFY_EXISTING_CLIENT', 'Failed to fetch details', { error: err });
      setError(err.response?.data?.message || 'Failed to load client details');
    } finally {
      setLoading(false);
    }
  };

  const enterEditMode = () => {
    const { client, addresses } = verificationDetails || {};
    setEditPhone(client?.cellPhone || '');
    setEditResidential(toResidentialFormState(addresses?.residential ?? null));
    const postal = addresses?.postal ?? null;
    postalSnapRef.current = postal ? { ...postal } : null;
    const parsed = parsePostalLine1(postal?.addressLine1);
    if (parsed && postal) {
      setPostalStructured(true);
      setEditPostalStructured(toPostalStructuredInitial(postal, parsed));
    } else {
      setPostalStructured(false);
      setEditPostalStructured(null);
      setEditPostalLegacy({
        ...toPostalLegacyState(postal),
        country: postal?.country || 'Namibia',
      });
    }
    setSaveError(null);
    setEditMode(true);
  };

  const handleSaveDetails = async () => {
    try {
      setSaving(true);
      setSaveError(null);

      const body: any = {};
      if (editPhone) body.cellPhone = editPhone;
      if (
        editResidential.addressLine1
        && editResidential.city
        && editResidential.region
        && editResidential.country
      ) {
        body.residentialAddress = {
          unitNumber: editResidential.unitNumber || undefined,
          buildingName: editResidential.buildingName || undefined,
          streetNumber: editResidential.streetNumber || undefined,
          streetName: editResidential.streetName || undefined,
          addressLine1: editResidential.addressLine1,
          addressLine2: editResidential.addressLine2 || undefined,
          suburb: editResidential.suburb || undefined,
          city: editResidential.city,
          region: editResidential.region,
          postalCode: editResidential.postalCode || undefined,
          country: editResidential.country,
        };
      }
      const snap = postalSnapRef.current;
      if (postalStructured && editPostalStructured?.addressLine1 && editPostalStructured.city && editPostalStructured.region && editPostalStructured.country) {
        body.postalAddress = {
          unitNumber: snap?.unitNumber || undefined,
          buildingName: snap?.buildingName || undefined,
          streetNumber: snap?.streetNumber || undefined,
          streetName: snap?.streetName || undefined,
          addressLine1: editPostalStructured.addressLine1,
          addressLine2: editPostalStructured.addressLine2 || undefined,
          suburb: snap?.suburb || undefined,
          city: editPostalStructured.city,
          region: editPostalStructured.region,
          postalCode: editPostalStructured.postalCode || undefined,
          country: editPostalStructured.country,
        };
      } else if (
        !postalStructured
        && editPostalLegacy.addressLine1
        && editPostalLegacy.city
        && editPostalLegacy.region
        && editPostalLegacy.country
      ) {
        body.postalAddress = {
          unitNumber: snap?.unitNumber || undefined,
          buildingName: snap?.buildingName || undefined,
          streetNumber: snap?.streetNumber || undefined,
          streetName: snap?.streetName || undefined,
          addressLine1: editPostalLegacy.addressLine1,
          addressLine2: editPostalLegacy.addressLine2 || undefined,
          suburb: editPostalLegacy.suburb || undefined,
          city: editPostalLegacy.city,
          region: editPostalLegacy.region,
          postalCode: editPostalLegacy.postalCode || undefined,
          country: editPostalLegacy.country,
        };
      }

      await AgentApi.updateClientDetails(clientUserId, body);
      logger.info('VERIFY_EXISTING_CLIENT', 'Client details updated', { clientUserId });
      setEditMode(false);
      // Refresh details
      await fetchVerificationDetails();
    } catch (err: any) {
      logger.error('VERIFY_EXISTING_CLIENT', 'Failed to save details', { error: err });
      setSaveError(err.response?.data?.message || 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyClick = () => {
    if (verificationDetails?.hasAnotherAgent) {
      setTakeoverDialogOpen(true);
    } else {
      setConfirmDialogOpen(true);
    }
  };

  const handleConfirmVerification = async () => {
    try {
      setVerifying(true);
      setError(null);
      
      await AgentApi.verifyExistingClient({
        clientUserId,
        confirmed: true,
        notes: notes || undefined
      });
      
      logger.info('VERIFY_EXISTING_CLIENT', 'Client verified and linked', { clientUserId });
      setConfirmDialogOpen(false);
      setTakeoverDialogOpen(false);
      onVerified(clientUserId);
    } catch (err: any) {
      logger.error('VERIFY_EXISTING_CLIENT', 'Verification failed', { error: err });
      setError(err.response?.data?.message || 'Failed to verify client');
      setVerifying(false);
    }
  };

  const formatDate = (dateString: string | null) => {
    if (!dateString) return 'N/A';
    return formatDateLong(dateString) || 'N/A';
  };

  const handleDocumentView = (docKey: string) => {
    setSelectedDocument(docKey);
  };

  const closeDocumentView = () => {
    setSelectedDocument(null);
  };

  if (loading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight="400px">
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Alert severity="error" sx={{ mb: 2 }}>
        <AlertTitle>Error</AlertTitle>
        {error}
        <Box mt={2}>
          <Button variant="outlined" onClick={fetchVerificationDetails} sx={{ mr: 1 }}>
            Retry
          </Button>
          {onCancel && (
            <Button variant="outlined" onClick={onCancel}>
              Cancel
            </Button>
          )}
        </Box>
      </Alert>
    );
  }

  if (!verificationDetails) {
    return (
      <Alert severity="warning">
        <AlertTitle>No Data</AlertTitle>
        Client verification details not found.
      </Alert>
    );
  }

  const { client, identity, documents, addresses, canVerify, isExpired, hasAnotherAgent, otherAgentName } = verificationDetails;

  return (
    <Box>
      {/* KYC Status Alert */}
      {canVerify ? (
        <Alert severity="success" icon={<CheckCircleIcon />} sx={{ mb: 3 }}>
          <AlertTitle>Client Already Verified</AlertTitle>
          This client has completed KYC verification and is valid until {formatDate(client.kycValidUntil)}.
          You can verify their identity and link them to your account.
        </Alert>
      ) : isExpired ? (
        <Alert severity="warning" icon={<WarningIcon />} sx={{ mb: 3 }}>
          <AlertTitle>KYC Expired</AlertTitle>
          This client's KYC verification expired on {formatDate(client.kycValidUntil)}.
          You need to perform a full KYC verification.
          <Box mt={2}>
            <Button variant="contained" color="warning" onClick={onStartNewKyc}>
              Start New KYC
            </Button>
          </Box>
        </Alert>
      ) : (
        <Alert severity="info" sx={{ mb: 3 }}>
          <AlertTitle>KYC Not Completed</AlertTitle>
          This client has not completed KYC verification. You need to perform full KYC.
          <Box mt={2}>
            <Button variant="contained" onClick={onStartNewKyc}>
              Start KYC Process
            </Button>
          </Box>
        </Alert>
      )}

      {/* Agent Assignment Warning */}
      {hasAnotherAgent && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          <AlertTitle>Client Assigned to Another Agent</AlertTitle>
          This client is currently assigned to <strong>{otherAgentName}</strong>.
          If you proceed, you will take over this client.
        </Alert>
      )}

      {canVerify && (
        <>
          {/* Tabs */}
          <Card sx={{ mb: 3 }}>
            <Tabs value={currentTab} onChange={(_, newValue) => setCurrentTab(newValue)}>
              <Tab icon={<PersonIcon />} label="Identity Details" />
              <Tab icon={<DescriptionIcon />} label="Documents" />
              <Tab icon={<HomeIcon />} label="Addresses" />
            </Tabs>

            {/* Identity Details Tab */}
            <TabPanel value={currentTab} index={0}>
              <Stack spacing={2}>
                {/* Edit toggle header */}
                <Box display="flex" justifyContent="flex-end" alignItems="center">
                  {editMode ? (
                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        variant="outlined"
                        color="inherit"
                        startIcon={<CancelIcon />}
                        onClick={() => { setEditMode(false); setSaveError(null); }}
                        disabled={saving}
                      >
                        Cancel
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        color="primary"
                        startIcon={saving ? <CircularProgress size={14} /> : <SaveIcon />}
                        onClick={handleSaveDetails}
                        disabled={saving}
                      >
                        Save Changes
                      </Button>
                    </Stack>
                  ) : (
                    <Tooltip title="Edit contact details">
                      <IconButton size="small" onClick={enterEditMode}>
                        <EditIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </Box>

                {saveError && (
                  <Alert severity="error">{saveError}</Alert>
                )}

                {/* Identity fields — always read-only */}
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    label="First Name"
                    value={identity?.firstName || 'N/A'}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                  <TextField
                    label="Last Name"
                    value={identity?.lastName || 'N/A'}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                </Stack>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    label="Date of Birth"
                    value={formatDate(identity?.dateOfBirth)}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                  <TextField
                    label="Sex"
                    value={identity?.sex || 'N/A'}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                </Stack>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    label="ID Number"
                    value={identity?.idNumber || 'N/A'}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                  <TextField
                    label="Nationality"
                    value={identity?.nationality || 'N/A'}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                </Stack>
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField
                    label="Document Type"
                    value={identity?.documentType || 'N/A'}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                  <TextField
                    label="Marital Status"
                    value={identity?.maritalStatus || 'N/A'}
                    fullWidth
                    InputProps={{ readOnly: true }}
                  />
                </Stack>
                <TextField
                  label="Email"
                  value={client?.email || 'N/A'}
                  fullWidth
                  InputProps={{ readOnly: true }}
                />
                {/* Phone — editable in edit mode */}
                <TextField
                  label="Phone"
                  value={editMode ? editPhone : (client?.cellPhone || 'N/A')}
                  fullWidth
                  InputProps={{ readOnly: !editMode }}
                  onChange={editMode ? (e) => setEditPhone(e.target.value) : undefined}
                  helperText={editMode ? 'You can update the client\'s phone number' : undefined}
                />
              </Stack>
            </TabPanel>

            {/* Documents Tab */}
            <TabPanel value={currentTab} index={1}>
              {documents && documents.length > 0 ? (
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  {documents.map((doc: any) => (
                    <Card key={doc.id} variant="outlined" sx={{ flex: 1 }}>
                      <CardContent>
                        <Typography variant="h6" gutterBottom>
                          {doc.docKey === 'id_front' ? 'ID Front' : 'ID Back'}
                        </Typography>
                        <Stack direction="row" spacing={1} mb={1}>
                          <Chip label={doc.mimeType} size="small" />
                          <Chip label={`${(doc.sizeBytes / 1024).toFixed(0)} KB`} size="small" />
                        </Stack>
                        <Typography variant="body2" color="text.secondary" gutterBottom>
                          Uploaded: {formatDate(doc.capturedAt)}
                        </Typography>
                        <Button
                          variant="contained"
                          startIcon={<ZoomInIcon />}
                          onClick={() => handleDocumentView(doc.docKey)}
                          fullWidth
                        >
                          View Document
                        </Button>
                      </CardContent>
                    </Card>
                  ))}
                </Stack>
              ) : (
                <Alert severity="info">No documents found</Alert>
              )}
            </TabPanel>

            {/* Addresses Tab */}
            <TabPanel value={currentTab} index={2}>
              {editMode ? (
                <Stack spacing={3}>
                  <Alert severity="info" icon={<EditIcon />}>
                    Editing address details. Changes will be saved when you click "Save Changes" on the Identity tab.
                  </Alert>

                  <Divider />
                  <Typography variant="subtitle1" fontWeight={600}>Residential Address</Typography>
                  <AddressEntryStep hideIntro data={editResidential} onChange={setEditResidential} />

                  <Divider />
                  <Typography variant="subtitle1" fontWeight={600}>Postal Address</Typography>
                  {postalStructured && editPostalStructured ? (
                    <PostalAddressEntryStep data={editPostalStructured} onChange={setEditPostalStructured} />
                  ) : (
                    <Stack spacing={2}>
                      <Typography variant="caption" color="text.secondary">
                        Legacy postal (not PO Box / Private Bag): free-text lines below.
                      </Typography>
                      <Grid container spacing={2}>
                        <Grid size={{ xs: 12 }}>
                          <TextField
                            label="Address Line 1"
                            value={editPostalLegacy.addressLine1}
                            fullWidth
                            size="small"
                            onChange={(e) => setEditPostalLegacy(p => ({ ...p, addressLine1: e.target.value }))}
                          />
                        </Grid>
                        <Grid size={{ xs: 12 }}>
                          <TextField
                            label="Address Line 2"
                            value={editPostalLegacy.addressLine2}
                            fullWidth
                            size="small"
                            onChange={(e) => setEditPostalLegacy(p => ({ ...p, addressLine2: e.target.value }))}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="Suburb"
                            value={editPostalLegacy.suburb}
                            fullWidth
                            size="small"
                            onChange={(e) => setEditPostalLegacy(p => ({ ...p, suburb: e.target.value }))}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="City"
                            value={editPostalLegacy.city}
                            fullWidth
                            size="small"
                            required
                            onChange={(e) => setEditPostalLegacy(p => ({ ...p, city: e.target.value }))}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="Region"
                            value={editPostalLegacy.region}
                            fullWidth
                            size="small"
                            required
                            onChange={(e) => setEditPostalLegacy(p => ({ ...p, region: e.target.value }))}
                          />
                        </Grid>
                        <Grid size={{ xs: 12, sm: 6 }}>
                          <TextField
                            label="Postal Code"
                            value={editPostalLegacy.postalCode}
                            fullWidth
                            size="small"
                            onChange={(e) => setEditPostalLegacy(p => ({ ...p, postalCode: e.target.value }))}
                          />
                        </Grid>
                        <Grid size={{ xs: 12 }}>
                          <TextField
                            label="Country"
                            value={editPostalLegacy.country}
                            fullWidth
                            size="small"
                            required
                            onChange={(e) => setEditPostalLegacy(p => ({ ...p, country: e.target.value }))}
                          />
                        </Grid>
                      </Grid>
                    </Stack>
                  )}
                </Stack>
              ) : (
                <Stack direction={{ xs: 'column', md: 'row' }} spacing={3}>
                  {addresses?.residential && (
                    <Box sx={{ flex: 1 }}>
                      <Typography variant="h6" gutterBottom>
                        Residential Address
                      </Typography>
                      <Stack spacing={0.5}>
                        {addresses.residential.unitNumber && (
                          <Typography variant="body2">Unit: {addresses.residential.unitNumber}</Typography>
                        )}
                        {addresses.residential.buildingName && (
                          <Typography variant="body2">Building: {addresses.residential.buildingName}</Typography>
                        )}
                        {(addresses.residential.streetNumber || addresses.residential.streetName) && (
                          <Typography variant="body2">
                            {[addresses.residential.streetNumber, addresses.residential.streetName].filter(Boolean).join(' ')}
                          </Typography>
                        )}
                        <Typography variant="body2">{addresses.residential.addressLine1 || 'N/A'}</Typography>
                        {addresses.residential.addressLine2 && (
                          <Typography variant="body2">{addresses.residential.addressLine2}</Typography>
                        )}
                        <Typography variant="body2">
                          {[addresses.residential.suburb, addresses.residential.city, addresses.residential.region].filter(Boolean).join(', ') || 'N/A'}
                        </Typography>
                        <Typography variant="body2">{addresses.residential.postalCode || 'N/A'}</Typography>
                        <Typography variant="body2">{addresses.residential.country || 'N/A'}</Typography>
                      </Stack>
                    </Box>
                  )}
                  {addresses?.postal && (
                    <Box sx={{ flex: 1 }}>
                      <Typography variant="h6" gutterBottom>
                        Postal Address
                      </Typography>
                      <Stack spacing={0.5}>
                        {addresses.postal.unitNumber && (
                          <Typography variant="body2">Unit: {addresses.postal.unitNumber}</Typography>
                        )}
                        {addresses.postal.buildingName && (
                          <Typography variant="body2">Building: {addresses.postal.buildingName}</Typography>
                        )}
                        {(addresses.postal.streetNumber || addresses.postal.streetName) && (
                          <Typography variant="body2">
                            {[addresses.postal.streetNumber, addresses.postal.streetName].filter(Boolean).join(' ')}
                          </Typography>
                        )}
                        <Typography variant="body2">{addresses.postal.addressLine1 || 'N/A'}</Typography>
                        {addresses.postal.addressLine2 && (
                          <Typography variant="body2">{addresses.postal.addressLine2}</Typography>
                        )}
                        <Typography variant="body2">
                          {[addresses.postal.suburb, addresses.postal.city, addresses.postal.region].filter(Boolean).join(', ') || 'N/A'}
                        </Typography>
                        <Typography variant="body2">{addresses.postal.postalCode || 'N/A'}</Typography>
                        <Typography variant="body2">{addresses.postal.country || 'N/A'}</Typography>
                      </Stack>
                    </Box>
                  )}
                  {!addresses?.residential && !addresses?.postal && (
                    <Alert severity="info">No addresses found</Alert>
                  )}
                </Stack>
              )}
            </TabPanel>
          </Card>

          {/* Action Buttons */}
          <Box display="flex" gap={2} justifyContent="flex-end">
            {onCancel && (
              <Button variant="outlined" onClick={onCancel}>
                Cancel
              </Button>
            )}
            <Button
              variant="contained"
              color="primary"
              size="large"
              onClick={handleVerifyClick}
              disabled={verifying}
            >
              {hasAnotherAgent ? 'Take Over and Verify Client' : 'Verify and Link Client'}
            </Button>
          </Box>
        </>
      )}

      {/* Confirmation Dialog */}
      <Dialog open={confirmDialogOpen} onClose={() => !verifying && setConfirmDialogOpen(false)}>
        <DialogTitle>Confirm Client Verification</DialogTitle>
        <DialogContent>
          <Typography gutterBottom>
            Please confirm that you have verified the client's identity matches their profile.
          </Typography>
          <Box mt={2}>
            <TextField
              label="Notes (Optional)"
              multiline
              rows={3}
              fullWidth
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add any notes about the verification..."
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDialogOpen(false)} disabled={verifying}>
            Cancel
          </Button>
          <Button
            onClick={handleConfirmVerification}
            variant="contained"
            color="primary"
            disabled={verifying}
          >
            {verifying ? <CircularProgress size={24} /> : 'Confirm'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Takeover Dialog */}
      <Dialog open={takeoverDialogOpen} onClose={() => !verifying && setTakeoverDialogOpen(false)}>
        <DialogTitle>Confirm Client Takeover</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>
            <AlertTitle>Warning</AlertTitle>
            This client is currently assigned to <strong>{otherAgentName}</strong>.
          </Alert>
          <Typography gutterBottom>
            Are you sure you want to take over this client? The client will be reassigned to you.
          </Typography>
          <Box mt={2}>
            <TextField
              label="Notes (Optional)"
              multiline
              rows={3}
              fullWidth
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add reason for takeover..."
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setTakeoverDialogOpen(false)} disabled={verifying}>
            Cancel
          </Button>
          <Button
            onClick={handleConfirmVerification}
            variant="contained"
            color="warning"
            disabled={verifying}
          >
            {verifying ? <CircularProgress size={24} /> : 'Confirm Takeover'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Document Viewer Dialog */}
      <Dialog
        open={!!selectedDocument}
        onClose={closeDocumentView}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle>
          {selectedDocument === 'id_front' ? 'ID Front' : 'ID Back'}
        </DialogTitle>
        <DialogContent>
          {selectedDocument && (
            <Box
              component="img"
              src={AgentApi.getClientDocumentUrl(clientUserId, selectedDocument as 'id_front' | 'id_back')}
              alt={selectedDocument}
              sx={{
                width: '100%',
                height: 'auto',
                maxHeight: '70vh',
                objectFit: 'contain'
              }}
            />
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDocumentView}>Close</Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
