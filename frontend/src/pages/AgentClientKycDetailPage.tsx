import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  type KycAddressApiRow,
  type LegacyPostalFlat,
  toResidentialFormState,
  parsePostalLine1,
  toPostalStructuredInitial,
  toPostalLegacyState,
} from '../lib/agentKycAddressEdit';
import {
  Box, Typography, Paper, Button, Chip, Grid, Divider, TextField,
  Select, MenuItem, FormControl, InputLabel, CircularProgress, Alert,
  Avatar, Checkbox, FormControlLabel, Stack, Card, CardContent,
  CardHeader, IconButton, Tooltip, FormGroup, Switch,
  LinearProgress, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions,
  Radio, RadioGroup, FormLabel,
} from '@mui/material';
import {
  Edit as EditIcon, Save as SaveIcon, Cancel as CancelIcon,
  ArrowBack as ArrowBackIcon, CheckCircle, HourglassEmpty,
  ReportProblem as ReportProblemIcon, CloudUpload as CloudUploadIcon,
} from '@mui/icons-material';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AgentApi, LookupsApi } from '../lib/api';
import { formatDateDMY } from '../lib/date';
import AddressEntryStep, { type AddressData as ResidentialAddressFormData } from '../components/kyc/AddressEntryStep';
import PostalAddressEntryStep, { type PostalAddressData } from '../components/kyc/PostalAddressEntryStep';
import EmploymentEntryStep, { INCOME_SOURCE_OPTIONS, type EmploymentData as EmploymentFormData } from '../components/kyc/EmploymentEntryStep';
import { DocumentPreview } from '../components/DocumentPreview';

// ─── types ────────────────────────────────────────────────────────────────────
interface ContactData {
  mobileCountryCode?: string;
  mobileNumber?: string;
  email?: string;
  allowEmail?: boolean;
  allowSms?: boolean;
  allowPhone?: boolean;
  allowDirectMail?: boolean;
}

interface EmploymentApiRow {
  employmentStatus?: string;
  incomeSources?: string;
  occupation?: string;
  designation?: string;
  employerName?: string;
  incomeFrequency?: string;
  totalMonthlyIncome?: string | number;
  srcfundsOtherDescription?: string;
}

interface KycDetail {
  client: {
    id: number;
    email: string;
    cellPhone: string;
    kycStatus: string;
    kycPassedAt: string;
    kycValidUntil: string;
    onboardedByAgentId: number | null;
    onboardedByAgentName: string | null;
  };
  identity: {
    title?: string;
    firstName?: string;
    lastName?: string;
    middleName?: string;
    dateOfBirth?: string;
    sex?: string;
    nationality?: string;
    idType?: string;
    idNumber?: string;
    documentType?: string;
    maritalStatus?: string;
    marriedInCommunityOfProperty?: boolean;
    spouseFirstName?: string;
    spouseLastName?: string;
    spouseIdNumber?: string;
    spouseDateOfBirth?: string;
    placeOfBirth?: string;
    countryOfBirth?: string;
    residenceStatus?: string;
    qualificationLevel?: string;
    passportIssueDate?: string;
    passportExpiryDate?: string;
    passportIssuePlace?: string;
    passportIssueCountry?: string;
  };
  compliance: {
    hasMultipleCitizenships?: boolean;
    isUsCitizen?: boolean;
    hasForeignTaxObligations?: boolean;
    complianceDetails?: string;
  };
  lifeHealthScreening?: {
    complete: boolean;
    lifeCoverRestricted: boolean;
    reason: string | null;
    answers: {
      cancelledPreviousFuneralPolicy: 'yes' | 'no';
      bpCholesterolDiabetes: 'yes' | 'no';
      tbOrHiv: 'yes' | 'no';
      declinedLifeMedical: 'yes' | 'no';
      lungsLiverKidneysEpilepsy: 'yes' | 'no';
      heartStrokeCancerParalysis: 'yes' | 'no';
    } | null;
  };
  documents: Array<{ id: number; docKey: string; mimeType: string; sizeBytes: number; capturedAt: string }>;
  addresses: {
    residential: KycAddressApiRow | null;
    postal: KycAddressApiRow | null;
  };
  employment: EmploymentApiRow | null;
  contact: ContactData | null;
  canVerify: boolean;
  isExpired: boolean;
  hasAnotherAgent: boolean;
}

type YesNoAnswer = 'yes' | 'no';

type LifeHealthEdit = {
  cancelledPreviousFuneralPolicy: YesNoAnswer | '';
  bpCholesterolDiabetes: YesNoAnswer | '';
  tbOrHiv: YesNoAnswer | '';
  declinedLifeMedical: YesNoAnswer | '';
  lungsLiverKidneysEpilepsy: YesNoAnswer | '';
  heartStrokeCancerParalysis: YesNoAnswer | '';
};

const LIFE_HEALTH_DETAIL_QUESTIONS: Array<{ key: keyof LifeHealthEdit; label: string }> = [
  { key: 'cancelledPreviousFuneralPolicy', label: 'Cancelled previous funeral policy in last 31 days (with proof)?' },
  { key: 'bpCholesterolDiabetes', label: 'Advised medicine for high BP / cholesterol / sugar / diabetes?' },
  { key: 'tbOrHiv', label: 'Ever had TB or HIV/AIDS?' },
  { key: 'declinedLifeMedical', label: 'Declined life insurance for medical reasons?' },
  { key: 'lungsLiverKidneysEpilepsy', label: 'Advised medicine for lungs / liver / kidneys / epilepsy?' },
  { key: 'heartStrokeCancerParalysis', label: 'Ever had heart problems, stroke, cancer or paralysis?' },
];

// ─── helpers ────────────────────────────────────────────────────────────────────
function apiEmploymentToForm(emp: EmploymentApiRow | null): EmploymentFormData {
  const sources = emp?.incomeSources
    ? emp.incomeSources.split(',').map((s: string) => s.trim()).filter(Boolean)
    : [];
  return {
    incomeSources: sources,
    occupation: emp?.occupation ?? '',
    designation: emp?.designation ?? '',
    employerName: emp?.employerName ?? '',
    incomeFrequency: emp?.incomeFrequency ?? '',
    totalMonthlyIncome: emp?.totalMonthlyIncome != null && emp.totalMonthlyIncome !== ''
      ? Number(emp.totalMonthlyIncome)
      : undefined,
    srcfundsOtherDescription: emp?.srcfundsOtherDescription ?? '',
  };
}

// ─── helper components ────────────────────────────────────────────────────────
function SectionCard({
  title,
  icon,
  children,
  onEdit,
  editing,
  onSave,
  onCancel,
  saving,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  onEdit?: () => void;
  editing?: boolean;
  onSave?: () => Promise<void>;
  onCancel?: () => void;
  saving?: boolean;
}) {
  return (
    <Card variant="outlined" sx={{ mb: 2 }}>
      <CardHeader
        avatar={<Box sx={{ color: 'primary.main', display: 'flex' }}>{icon}</Box>}
        title={<Typography variant="subtitle1" fontWeight={600}>{title}</Typography>}
        action={
          onEdit && !editing ? (
            <Tooltip title="Edit">
              <IconButton size="small" onClick={onEdit}>
                <EditIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          ) : editing ? (
            <Stack direction="row" spacing={1}>
              <Button
                size="small"
                variant="contained"
                startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <SaveIcon fontSize="small" />}
                onClick={onSave}
                disabled={saving}
              >
                Save
              </Button>
              <Button size="small" variant="outlined" startIcon={<CancelIcon fontSize="small" />} onClick={onCancel} disabled={saving}>
                Cancel
              </Button>
            </Stack>
          ) : null
        }
        sx={{ pb: 1 }}
      />
      <Divider />
      <CardContent sx={{ pt: 2 }}>{children}</CardContent>
    </Card>
  );
}

function InfoRow({ label, value }: { label: string; value?: string | React.ReactNode }) {
  return (
    <Box sx={{ display: 'flex', mb: 1, gap: 2 }}>
      <Typography variant="body2" color="text.secondary" sx={{ minWidth: 180, flexShrink: 0 }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 500 }}>
        {value || <span style={{ color: '#aaa' }}>—</span>}
      </Typography>
    </Box>
  );
}

function KycStatusChip({ status }: { status?: string }) {
  const map: Record<string, { label: string; color: 'success' | 'error' | 'warning' | 'default'; icon: React.ReactElement }> = {
    PASSED:  { label: 'Passed',  color: 'success', icon: <CheckCircle fontSize="small" /> },
    FAILED:  { label: 'Failed',  color: 'error',   icon: <ReportProblemIcon fontSize="small" /> },
    PENDING: { label: 'Pending', color: 'warning',  icon: <HourglassEmpty fontSize="small" /> },
    NONE:    { label: 'No KYC',  color: 'default',  icon: <HourglassEmpty fontSize="small" /> },
  };
  const s = status ? map[status] ?? map.NONE : map.NONE;
  return <Chip icon={s.icon} label={s.label} color={s.color} size="medium" />;
}

function sexLabel(sex?: string) {
  if (!sex) return undefined;
  return sex === 'M' ? 'Male' : sex === 'F' ? 'Female' : sex;
}

function AddressReadOnly({ a }: { a: KycAddressApiRow | null }) {
  if (!a) {
    return <Typography variant="body2" color="text.secondary">—</Typography>;
  }
  const hasAny = [
    a.unitNumber, a.buildingName, a.streetNumber, a.streetName,
    a.addressLine1, a.addressLine2, a.suburb, a.city, a.region, a.postalCode, a.country,
  ].some(Boolean);
  if (!hasAny) {
    return <Typography variant="body2" color="text.secondary">—</Typography>;
  }
  return (
    <>
      {a.unitNumber ? <InfoRow label="Unit Number" value={a.unitNumber} /> : null}
      {a.buildingName ? <InfoRow label="Building Name" value={a.buildingName} /> : null}
      {a.streetNumber ? <InfoRow label="Street Number" value={a.streetNumber} /> : null}
      {a.streetName ? <InfoRow label="Street Name" value={a.streetName} /> : null}
      {a.addressLine1 ? <InfoRow label="Address Line 1" value={a.addressLine1} /> : null}
      {a.addressLine2 ? <InfoRow label="Address Line 2" value={a.addressLine2} /> : null}
      {a.suburb ? <InfoRow label="Suburb" value={a.suburb} /> : null}
      {a.city ? <InfoRow label="City" value={a.city} /> : null}
      {a.region ? <InfoRow label="Region" value={a.region} /> : null}
      {a.postalCode ? <InfoRow label="Postal Code" value={a.postalCode} /> : null}
      {a.country ? <InfoRow label="Country" value={a.country} /> : null}
    </>
  );
}

// ─── main page ────────────────────────────────────────────────────────────────
export default function AgentClientKycDetailPage() {
  const { clientId } = useParams<{ clientId: string }>();
  const navigate = useNavigate();

  const [data, setData] = useState<KycDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [residentialEdit, setResidentialEdit] = useState<ResidentialAddressFormData>(toResidentialFormState(null));
  const [postalStructuredEdit, setPostalStructuredEdit] = useState(false);
  const [postalStructured, setPostalStructured] = useState<PostalAddressData | null>(null);
  const [postalLegacy, setPostalLegacy] = useState<LegacyPostalFlat>(toPostalLegacyState(null));
  const postalSnapshotRef = useRef<KycAddressApiRow | null>(null);

  const [contactEdit, setContactEdit] = useState<ContactData>({});
  const [employmentDraft, setEmploymentDraft] = useState<EmploymentFormData>(apiEmploymentToForm(null));
  const [employmentStepKey, setEmploymentStepKey] = useState(0);

  const [identityEdit, setIdentityEdit] = useState<{
    title: string;
    maritalStatus: string;
    qualificationLevel: string;
  }>({ title: '', maritalStatus: '', qualificationLevel: '' });

  const [complianceEdit, setComplianceEdit] = useState<{
    hasMultipleCitizenships: boolean;
    isUsCitizen: boolean;
    hasForeignTaxObligations: boolean;
    complianceDetails: string;
  }>({ hasMultipleCitizenships: false, isUsCitizen: false, hasForeignTaxObligations: false, complianceDetails: '' });

  const [lifeHealthEdit, setLifeHealthEdit] = useState<LifeHealthEdit>({
    cancelledPreviousFuneralPolicy: '',
    bpCholesterolDiabetes: '',
    tbOrHiv: '',
    declinedLifeMedical: '',
    lungsLiverKidneysEpilepsy: '',
    heartStrokeCancerParalysis: '',
  });

  type DocSlot = 'id_front' | 'id_back';
  const [docUploadState, setDocUploadState] = useState<Record<DocSlot, { uploading: boolean; progress: number; error: string | null }>>({
    id_front: { uploading: false, progress: 0, error: null },
    id_back:  { uploading: false, progress: 0, error: null },
  });
  const [docConfirmSlot, setDocConfirmSlot] = useState<DocSlot | null>(null);
  const [pendingDocFile, setPendingDocFile] = useState<{ slot: DocSlot; file: File } | null>(null);
  const idFrontInputRef = useRef<HTMLInputElement>(null);
  const idBackInputRef = useRef<HTMLInputElement>(null);

  const { data: designationLookups = [] } = useQuery({
    queryKey: ['lookups', 'designation', 'agent-kyc-detail'],
    queryFn: async () => (await LookupsApi.list('designation')).data as Array<{ value: string; label: string }>,
    staleTime: 10 * 60 * 1000,
  });

  const { data: incomeFrequencyLookups = [] } = useQuery({
    queryKey: ['lookups', 'income_frequency', 'agent-kyc-detail'],
    queryFn: async () => (await LookupsApi.list('income_frequency')).data as Array<{ value: string; label: string }>,
    staleTime: 10 * 60 * 1000,
  });

  const { data: titleOptions = [] } = useQuery({
    queryKey: ['lookups', 'title', 'agent-kyc-detail'],
    queryFn: async () => (await LookupsApi.list('title')).data as Array<{ value: string; label: string }>,
    staleTime: 10 * 60 * 1000,
  });

  const { data: maritalStatusOptions = [] } = useQuery({
    queryKey: ['lookups', 'marital_status', 'agent-kyc-detail'],
    queryFn: async () => (await LookupsApi.list('marital_status')).data as Array<{ value: string; label: string }>,
    staleTime: 10 * 60 * 1000,
  });

  const { data: qualificationOptions = [] } = useQuery({
    queryKey: ['lookups', 'qualification_level', 'agent-kyc-detail'],
    queryFn: async () => (await LookupsApi.list('qualification_level')).data as Array<{ value: string; label: string }>,
    staleTime: 10 * 60 * 1000,
  });

  const load = useCallback(async () => {
    if (!clientId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await AgentApi.getClientVerificationStatus(Number(clientId));
      setData(res.data as KycDetail);
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Failed to load KYC details');
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => { load(); }, [load]);

  function startEdit(section: string) {
    if (!data) return;
    setSaveError(null);
    setEditingSection(section);
    if (section === 'residential') {
      setResidentialEdit(toResidentialFormState(data.addresses.residential));
    }
    if (section === 'postal') {
      const postal = data.addresses.postal;
      postalSnapshotRef.current = postal ? { ...postal } : null;
      const parsed = parsePostalLine1(postal?.addressLine1);
      if (parsed && postal) {
        setPostalStructuredEdit(true);
        setPostalStructured(toPostalStructuredInitial(postal, parsed));
      } else {
        setPostalStructuredEdit(false);
        setPostalStructured(null);
        setPostalLegacy({
          ...toPostalLegacyState(postal),
          country: postal?.country || 'Namibia',
        });
      }
    }
    if (section === 'contact') {
      setContactEdit({
        mobileCountryCode: data.contact?.mobileCountryCode ?? '+264',
        mobileNumber: data.contact?.mobileNumber ?? '',
        email: data.contact?.email ?? '',
        allowEmail: data.contact?.allowEmail ?? true,
        allowSms: data.contact?.allowSms ?? true,
        allowPhone: data.contact?.allowPhone ?? true,
        allowDirectMail: data.contact?.allowDirectMail ?? false,
      });
    }
    if (section === 'employment') {
      setEmploymentDraft(apiEmploymentToForm(data.employment));
      setEmploymentStepKey(k => k + 1);
    }
    if (section === 'identity') {
      setIdentityEdit({
        title: data.identity.title ?? '',
        maritalStatus: data.identity.maritalStatus ?? '',
        qualificationLevel: data.identity.qualificationLevel ?? '',
      });
    }
    if (section === 'compliance') {
      setComplianceEdit({
        hasMultipleCitizenships: data.compliance.hasMultipleCitizenships ?? false,
        isUsCitizen: data.compliance.isUsCitizen ?? false,
        hasForeignTaxObligations: data.compliance.hasForeignTaxObligations ?? false,
        complianceDetails: data.compliance.complianceDetails ?? '',
      });
    }
    if (section === 'lifeHealth') {
      const a = data.lifeHealthScreening?.answers;
      setLifeHealthEdit({
        cancelledPreviousFuneralPolicy: a?.cancelledPreviousFuneralPolicy ?? '',
        bpCholesterolDiabetes: a?.bpCholesterolDiabetes ?? '',
        tbOrHiv: a?.tbOrHiv ?? '',
        declinedLifeMedical: a?.declinedLifeMedical ?? '',
        lungsLiverKidneysEpilepsy: a?.lungsLiverKidneysEpilepsy ?? '',
        heartStrokeCancerParalysis: a?.heartStrokeCancerParalysis ?? '',
      });
    }
  }

  function cancelEdit() {
    setEditingSection(null);
    setSaveError(null);
  }

  function handleDocFileSelected(slot: DocSlot, file: File) {
    const existingDoc = data?.documents.find(d => d.docKey === slot);
    if (existingDoc) {
      setPendingDocFile({ slot, file });
      setDocConfirmSlot(slot);
    } else {
      void uploadDoc(slot, file);
    }
  }

  async function uploadDoc(slot: DocSlot, file: File) {
    if (!clientId || !data) return;
    const role = slot === 'id_front' ? 'ID_FRONT' : 'ID_BACK';
    setDocUploadState(prev => ({ ...prev, [slot]: { uploading: true, progress: 0, error: null } }));
    try {
      await AgentApi.replaceKycDocument(
        { clientUserId: String(data.client.id), role: role as 'ID_FRONT' | 'ID_BACK', file, fileName: file.name },
        (pct) => setDocUploadState(prev => ({ ...prev, [slot]: { ...prev[slot], progress: pct } }))
      );
      setDocUploadState(prev => ({ ...prev, [slot]: { uploading: false, progress: 100, error: null } }));
      await load();
    } catch (e: any) {
      const msg = e?.response?.data?.message || 'Upload failed. Please try again.';
      setDocUploadState(prev => ({ ...prev, [slot]: { uploading: false, progress: 0, error: msg } }));
    }
  }

  function confirmDocReplace() {
    if (!pendingDocFile) return;
    const { slot, file } = pendingDocFile;
    setDocConfirmSlot(null);
    setPendingDocFile(null);
    void uploadDoc(slot, file);
  }

  async function saveSection(section: string) {
    if (!clientId || !data) return;
    setSaving(true);
    setSaveError(null);
    try {
      if (section === 'residential') {
        await AgentApi.updateClientDetails(Number(clientId), {
          residentialAddress: {
            unitNumber: residentialEdit.unitNumber || undefined,
            buildingName: residentialEdit.buildingName || undefined,
            streetNumber: residentialEdit.streetNumber || undefined,
            streetName: residentialEdit.streetName || undefined,
            addressLine1: residentialEdit.addressLine1,
            addressLine2: residentialEdit.addressLine2 || undefined,
            suburb: residentialEdit.suburb || undefined,
            city: residentialEdit.city,
            region: residentialEdit.region,
            postalCode: residentialEdit.postalCode || undefined,
            country: residentialEdit.country,
          },
        });
      } else if (section === 'postal') {
        const snap = postalSnapshotRef.current;
        if (postalStructuredEdit && postalStructured) {
          await AgentApi.updateClientDetails(Number(clientId), {
            postalAddress: {
              unitNumber: snap?.unitNumber || undefined,
              buildingName: snap?.buildingName || undefined,
              streetNumber: snap?.streetNumber || undefined,
              streetName: snap?.streetName || undefined,
              addressLine1: postalStructured.addressLine1,
              addressLine2: postalStructured.addressLine2 || undefined,
              suburb: snap?.suburb || undefined,
              city: postalStructured.city,
              region: postalStructured.region,
              postalCode: postalStructured.postalCode || undefined,
              country: postalStructured.country,
            },
          });
        } else {
          await AgentApi.updateClientDetails(Number(clientId), {
            postalAddress: {
              unitNumber: snap?.unitNumber || undefined,
              buildingName: snap?.buildingName || undefined,
              streetNumber: snap?.streetNumber || undefined,
              streetName: snap?.streetName || undefined,
              addressLine1: postalLegacy.addressLine1,
              addressLine2: postalLegacy.addressLine2 || undefined,
              suburb: postalLegacy.suburb || undefined,
              city: postalLegacy.city,
              region: postalLegacy.region,
              postalCode: postalLegacy.postalCode || undefined,
              country: postalLegacy.country,
            },
          });
        }
      } else if (section === 'contact') {
        await AgentApi.updateClientDetails(Number(clientId), { contact: contactEdit });
      } else if (section === 'employment') {
        await AgentApi.updateClientDetails(Number(clientId), {
          employment: {
            incomeSources: employmentDraft.incomeSources,
            occupation: employmentDraft.occupation || undefined,
            designation: employmentDraft.designation || undefined,
            employerName: employmentDraft.employerName || undefined,
            incomeFrequency: employmentDraft.incomeFrequency || undefined,
            totalMonthlyIncome: employmentDraft.totalMonthlyIncome != null && !Number.isNaN(Number(employmentDraft.totalMonthlyIncome))
              ? Number(employmentDraft.totalMonthlyIncome)
              : undefined,
            srcfundsOtherDescription: employmentDraft.srcfundsOtherDescription || undefined,
          },
        });
      } else if (section === 'identity') {
        await AgentApi.updateClientIdentity(String(clientId), {
          title: identityEdit.title || undefined,
          marital_status: identityEdit.maritalStatus || undefined,
          qualification_level: identityEdit.qualificationLevel || undefined,
        });
      } else if (section === 'compliance') {
        await AgentApi.updateClientIdentity(String(clientId), {
          has_multiple_citizenships: complianceEdit.hasMultipleCitizenships,
          is_us_citizen: complianceEdit.isUsCitizen,
          has_foreign_tax_obligations: complianceEdit.hasForeignTaxObligations,
          compliance_details: complianceEdit.complianceDetails || undefined,
        });
      } else if (section === 'lifeHealth') {
        const missing = LIFE_HEALTH_DETAIL_QUESTIONS.filter((q) => !lifeHealthEdit[q.key]);
        if (missing.length > 0) {
          setSaveError('Please answer all MyCover Life health questions');
          setSaving(false);
          return;
        }
        await AgentApi.upsertLifeHealthScreening(Number(clientId), {
          cancelledPreviousFuneralPolicy: lifeHealthEdit.cancelledPreviousFuneralPolicy as YesNoAnswer,
          bpCholesterolDiabetes: lifeHealthEdit.bpCholesterolDiabetes as YesNoAnswer,
          tbOrHiv: lifeHealthEdit.tbOrHiv as YesNoAnswer,
          declinedLifeMedical: lifeHealthEdit.declinedLifeMedical as YesNoAnswer,
          lungsLiverKidneysEpilepsy: lifeHealthEdit.lungsLiverKidneysEpilepsy as YesNoAnswer,
          heartStrokeCancerParalysis: lifeHealthEdit.heartStrokeCancerParalysis as YesNoAnswer,
        });
      }
      setEditingSection(null);
      await load();
    } catch (e: any) {
      setSaveError(e?.response?.data?.error || 'Failed to save changes');
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (error || !data) {
    return (
      <Box sx={{ p: 3 }}>
        <Button startIcon={<ArrowBackIcon />} onClick={() => navigate(-1)} sx={{ mb: 2 }}>
          Back
        </Button>
        <Alert severity="error">{error || 'No data found'}</Alert>
      </Box>
    );
  }

  const { client, identity, compliance, documents, addresses, employment, contact, lifeHealthScreening } = data;
  const fullName = [identity.title, identity.firstName, identity.middleName, identity.lastName]
    .filter(Boolean).join(' ');
  const initials = [identity.firstName, identity.lastName]
    .filter(Boolean).map(n => n![0]).join('').toUpperCase();

  const docImageUrl = (docKey: 'id_front' | 'id_back') =>
    AgentApi.getClientDocumentUrl(client.id, docKey);

  const incomeSourcesDisplay = employment?.incomeSources
    ? employment.incomeSources.split(',')
        .map(s => s.trim())
        .filter(Boolean)
        .map(v => INCOME_SOURCE_OPTIONS.find(o => o.value === v)?.label ?? v)
        .join(', ')
    : undefined;

  const designationDisplay = employment?.designation
    ? designationLookups.find(o => o.value === employment.designation)?.label ?? employment.designation
    : undefined;

  const incomeFrequencyDisplay = employment?.incomeFrequency
    ? incomeFrequencyLookups.find(o => o.value === employment.incomeFrequency)?.label ?? employment.incomeFrequency
    : undefined;

  return (
    <Box sx={{ p: { xs: 2, md: 3 }, maxWidth: 900, mx: 'auto', width: '100%' }}>
      <Button
        startIcon={<ArrowBackIcon />}
        onClick={() => navigate(`/agent/clients/${clientId}`)}
        sx={{ mb: 2 }}
      >
        Back to Client
      </Button>

      {saveError && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setSaveError(null)}>
          {saveError}
        </Alert>
      )}

      {lifeHealthScreening && !lifeHealthScreening.complete && (
        <Alert severity="info" sx={{ mb: 2 }}>
          MyCover Life health questions are incomplete. Complete them below before starting a MyCover Life application.
        </Alert>
      )}
      {lifeHealthScreening?.lifeCoverRestricted && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {lifeHealthScreening.reason || 'This client is not eligible for MyCover Life based on their waiting-period / health answers.'}
        </Alert>
      )}

      <Paper
        variant="outlined"
        sx={{
          p: { xs: 2, sm: 3 },
          mb: 3,
          display: 'flex',
          flexDirection: { xs: 'column', sm: 'row' },
          alignItems: { xs: 'center', sm: 'flex-start' },
          gap: { xs: 2, sm: 3 },
        }}
      >
        <Avatar sx={{ width: { xs: 56, sm: 72 }, height: { xs: 56, sm: 72 }, bgcolor: 'primary.main', fontSize: { xs: 22, sm: 28 }, flexShrink: 0 }}>
          {initials || '?'}
        </Avatar>
        <Box sx={{ flex: 1, width: '100%', textAlign: { xs: 'center', sm: 'left' } }}>
          <Typography variant="h5" fontWeight={700}>{fullName || client.email}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>{client.email}</Typography>
          <Stack direction="row" gap={1} alignItems="center" flexWrap="wrap" justifyContent={{ xs: 'center', sm: 'flex-start' }}>
            <KycStatusChip status={client.kycStatus} />
            {data.isExpired && <Chip label="Expired" color="error" size="small" variant="outlined" />}
            {client.kycPassedAt && (
              <Typography variant="caption" color="text.secondary">
                Passed: {formatDateDMY(client.kycPassedAt)}
              </Typography>
            )}
            {client.kycValidUntil && (
              <Typography variant="caption" color="text.secondary">
                Valid until: {formatDateDMY(client.kycValidUntil)}
              </Typography>
            )}
          </Stack>
          {client.onboardedByAgentName && (
            <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block', textAlign: { xs: 'center', sm: 'left' } }}>
              Onboarded by: {client.onboardedByAgentName}
            </Typography>
          )}
        </Box>
      </Paper>

      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 6 }}>

          <SectionCard
            title="Identity"
            icon={<span style={{ fontSize: 20 }}>🪪</span>}
            onEdit={() => startEdit('identity')}
            editing={editingSection === 'identity'}
            onSave={() => saveSection('identity')}
            onCancel={cancelEdit}
            saving={saving}
          >
            <InfoRow label="Document Type" value={identity.documentType || identity.idType} />
            {editingSection === 'identity' ? (
              <FormControl size="small" fullWidth sx={{ mt: 1 }}>
                <InputLabel>Title</InputLabel>
                <Select
                  value={identityEdit.title}
                  label="Title"
                  onChange={e => setIdentityEdit(p => ({ ...p, title: e.target.value }))}
                >
                  <MenuItem value=""><em>— Not specified —</em></MenuItem>
                  {titleOptions.map(o => (
                    <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            ) : (
              <InfoRow label="Title" value={identity.title} />
            )}
            <InfoRow label="First Name" value={identity.firstName} />
            <InfoRow label="Middle Name" value={identity.middleName} />
            <InfoRow label="Last Name" value={identity.lastName} />
            <InfoRow label="Date of Birth" value={formatDateDMY(identity.dateOfBirth)} />
            <InfoRow label="Sex" value={sexLabel(identity.sex)} />
            <InfoRow label="Nationality" value={identity.nationality} />
            <InfoRow label="ID Number" value={identity.idNumber} />
            {editingSection === 'identity' ? (
              <Stack spacing={2} sx={{ mt: 1, mb: 1 }}>
                <FormControl size="small" fullWidth>
                  <InputLabel>Marital Status</InputLabel>
                  <Select
                    value={identityEdit.maritalStatus}
                    label="Marital Status"
                    onChange={e => setIdentityEdit(p => ({ ...p, maritalStatus: e.target.value }))}
                  >
                    <MenuItem value=""><em>— Not specified —</em></MenuItem>
                    {maritalStatusOptions.map(o => (
                      <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
                <FormControl size="small" fullWidth>
                  <InputLabel>Qualification Level</InputLabel>
                  <Select
                    value={identityEdit.qualificationLevel}
                    label="Qualification Level"
                    onChange={e => setIdentityEdit(p => ({ ...p, qualificationLevel: e.target.value }))}
                  >
                    <MenuItem value=""><em>— Not specified —</em></MenuItem>
                    {qualificationOptions.map(o => (
                      <MenuItem key={o.value} value={o.value}>{o.label}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              </Stack>
            ) : (
              <>
                <InfoRow label="Marital Status" value={identity.maritalStatus} />
                <InfoRow label="Qualification Level" value={identity.qualificationLevel} />
              </>
            )}
            {identity.marriedInCommunityOfProperty && (
              <InfoRow label="Community of Property" value="Yes" />
            )}
            {(identity.spouseFirstName || identity.spouseLastName) && <>
              <Divider sx={{ my: 1 }} />
              <InfoRow label="Spouse Name" value={[identity.spouseFirstName, identity.spouseLastName].filter(Boolean).join(' ')} />
              <InfoRow label="Spouse ID Number" value={identity.spouseIdNumber} />
              <InfoRow label="Spouse Date of Birth" value={formatDateDMY(identity.spouseDateOfBirth)} />
            </>}
            <Divider sx={{ my: 1 }} />
            <InfoRow label="Place of Birth" value={identity.placeOfBirth} />
            <InfoRow label="Country of Birth" value={identity.countryOfBirth} />
            <InfoRow label="Residence Status" value={identity.residenceStatus} />
            {(identity.passportIssueDate || identity.passportExpiryDate) && <>
              <Divider sx={{ my: 1 }} />
              <InfoRow label="Passport Issue Date" value={formatDateDMY(identity.passportIssueDate)} />
              <InfoRow label="Passport Expiry" value={formatDateDMY(identity.passportExpiryDate)} />
              <InfoRow label="Passport Issue Place" value={identity.passportIssuePlace} />
              <InfoRow label="Passport Issue Country" value={identity.passportIssueCountry} />
            </>}
          </SectionCard>

          <SectionCard
            title="Compliance"
            icon={<span style={{ fontSize: 20 }}>🛡️</span>}
            onEdit={() => startEdit('compliance')}
            editing={editingSection === 'compliance'}
            onSave={() => saveSection('compliance')}
            onCancel={cancelEdit}
            saving={saving}
          >
            {editingSection === 'compliance' ? (
              <Stack spacing={1}>
                <FormControlLabel
                  control={
                    <Switch
                      checked={complianceEdit.hasMultipleCitizenships}
                      onChange={e => setComplianceEdit(p => ({ ...p, hasMultipleCitizenships: e.target.checked }))}
                    />
                  }
                  label="Multiple Citizenships"
                />
                <FormControlLabel
                  control={
                    <Switch
                      checked={complianceEdit.isUsCitizen}
                      onChange={e => setComplianceEdit(p => ({ ...p, isUsCitizen: e.target.checked }))}
                    />
                  }
                  label="US Citizen"
                />
                <FormControlLabel
                  control={
                    <Switch
                      checked={complianceEdit.hasForeignTaxObligations}
                      onChange={e => setComplianceEdit(p => ({ ...p, hasForeignTaxObligations: e.target.checked }))}
                    />
                  }
                  label="Foreign Tax Obligations"
                />
                {(complianceEdit.hasMultipleCitizenships || complianceEdit.isUsCitizen || complianceEdit.hasForeignTaxObligations) && (
                  <TextField
                    label="Compliance Details"
                    size="small"
                    fullWidth
                    multiline
                    minRows={2}
                    value={complianceEdit.complianceDetails}
                    onChange={e => setComplianceEdit(p => ({ ...p, complianceDetails: e.target.value }))}
                  />
                )}
              </Stack>
            ) : (
              <>
                <InfoRow label="Multiple Citizenships" value={compliance.hasMultipleCitizenships ? 'Yes' : 'No'} />
                <InfoRow label="US Citizen" value={compliance.isUsCitizen ? 'Yes' : 'No'} />
                <InfoRow label="Foreign Tax Obligations" value={compliance.hasForeignTaxObligations ? 'Yes' : 'No'} />
                {compliance.complianceDetails && (
                  <InfoRow label="Details" value={compliance.complianceDetails} />
                )}
              </>
            )}
          </SectionCard>

          <SectionCard
            title="MyCover Life Health"
            icon={<span style={{ fontSize: 20 }}>♥</span>}
            onEdit={() => startEdit('lifeHealth')}
            editing={editingSection === 'lifeHealth'}
            onSave={() => saveSection('lifeHealth')}
            onCancel={cancelEdit}
            saving={saving}
          >
            {editingSection === 'lifeHealth' ? (
              <Stack spacing={2}>
                {LIFE_HEALTH_DETAIL_QUESTIONS.map((q) => (
                  <FormControl key={q.key} component="fieldset" required fullWidth>
                    <FormLabel component="legend" sx={{ mb: 0.5, color: 'text.primary' }}>
                      {q.label}
                    </FormLabel>
                    <RadioGroup
                      row
                      value={lifeHealthEdit[q.key]}
                      onChange={(e) =>
                        setLifeHealthEdit((prev) => ({
                          ...prev,
                          [q.key]: e.target.value as YesNoAnswer,
                        }))
                      }
                    >
                      <FormControlLabel value="yes" control={<Radio size="small" />} label="Yes" />
                      <FormControlLabel value="no" control={<Radio size="small" />} label="No" />
                    </RadioGroup>
                  </FormControl>
                ))}
              </Stack>
            ) : lifeHealthScreening?.complete && lifeHealthScreening.answers ? (
              <>
                {LIFE_HEALTH_DETAIL_QUESTIONS.map((q) => (
                  <InfoRow
                    key={q.key}
                    label={q.label}
                    value={lifeHealthScreening.answers![q.key] === 'yes' ? 'Yes' : 'No'}
                  />
                ))}
                <InfoRow
                  label="MyCover Life status"
                  value={lifeHealthScreening.lifeCoverRestricted ? 'Restricted' : 'Eligible'}
                />
              </>
            ) : (
              <Typography variant="body2" color="text.secondary">
                Not completed yet. Click Edit to capture waiting-period and underwriting answers.
              </Typography>
            )}
          </SectionCard>

        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>

          <SectionCard
            title="ID Documents"
            icon={<span style={{ fontSize: 20 }}>📄</span>}
            onEdit={() => startEdit('documents')}
            editing={editingSection === 'documents'}
            onSave={async () => setEditingSection(null)}
            onCancel={cancelEdit}
            saving={false}
          >
            {/* Hidden file inputs */}
            <input
              ref={idFrontInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleDocFileSelected('id_front', file);
                e.target.value = '';
              }}
            />
            <input
              ref={idBackInputRef}
              type="file"
              accept="image/jpeg,image/jpg,image/png,application/pdf"
              style={{ display: 'none' }}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleDocFileSelected('id_back', file);
                e.target.value = '';
              }}
            />

            <Stack spacing={2}>
              {(['id_front', 'id_back'] as const).map(docKey => {
                const doc = documents.find(d => d.docKey === docKey);
                const label = docKey === 'id_front' ? 'ID Front' : 'ID Back';
                const inputRef = docKey === 'id_front' ? idFrontInputRef : idBackInputRef;
                const uploadSt = docUploadState[docKey];

                return (
                  <Box key={docKey}>
                    <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 0.5 }}>
                      <Typography variant="caption" color="text.secondary">
                        {label}{doc ? ` · ${formatDateDMY(doc.capturedAt)}` : ' · Not uploaded'}
                      </Typography>
                      {editingSection === 'documents' && (
                        <Button
                          size="small"
                          variant="outlined"
                          startIcon={<CloudUploadIcon fontSize="small" />}
                          onClick={() => inputRef.current?.click()}
                          disabled={uploadSt.uploading}
                          sx={{ ml: 1, flexShrink: 0 }}
                        >
                          {doc ? 'Replace' : 'Upload'}
                        </Button>
                      )}
                    </Stack>

                    {uploadSt.uploading && (
                      <LinearProgress variant="determinate" value={uploadSt.progress} sx={{ mb: 1, borderRadius: 1 }} />
                    )}
                    {uploadSt.error && (
                      <Alert severity="error" sx={{ mb: 1 }} onClose={() => setDocUploadState(prev => ({ ...prev, [docKey]: { ...prev[docKey], error: null } }))}>
                        {uploadSt.error}
                      </Alert>
                    )}

                    {doc ? (
                      <DocumentPreview
                        preview={docImageUrl(docKey)}
                        mimeType={doc.mimeType}
                        alt={docKey}
                        maxHeight={200}
                      />
                    ) : (
                      <Box
                        sx={{
                          width: '100%',
                          height: 80,
                          borderRadius: 1,
                          border: '1px dashed',
                          borderColor: 'divider',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Typography variant="caption" color="text.secondary">No document</Typography>
                      </Box>
                    )}
                  </Box>
                );
              })}
            </Stack>

            {/* Replace document confirmation dialog */}
            <Dialog open={docConfirmSlot !== null} onClose={() => { setDocConfirmSlot(null); setPendingDocFile(null); }} maxWidth="xs" fullWidth>
              <DialogTitle>Replace {docConfirmSlot === 'id_front' ? 'ID Front' : 'ID Back'}?</DialogTitle>
              <DialogContent>
                <DialogContentText>
                  This will permanently replace the existing document. The KYC status will remain unchanged.
                </DialogContentText>
              </DialogContent>
              <DialogActions>
                <Button onClick={() => { setDocConfirmSlot(null); setPendingDocFile(null); }}>Cancel</Button>
                <Button onClick={confirmDocReplace} variant="contained" color="primary">Replace</Button>
              </DialogActions>
            </Dialog>
          </SectionCard>

          <SectionCard
            title="Contact Details"
            icon={<span style={{ fontSize: 20 }}>📱</span>}
            onEdit={() => startEdit('contact')}
            editing={editingSection === 'contact'}
            onSave={() => saveSection('contact')}
            onCancel={cancelEdit}
            saving={saving}
          >
            {editingSection === 'contact' ? (
              <Stack spacing={2}>
                <Stack direction="row" spacing={1}>
                  <FormControl size="small" sx={{ minWidth: 110 }}>
                    <InputLabel>Country Code</InputLabel>
                    <Select
                      value={contactEdit.mobileCountryCode ?? '+264'}
                      label="Country Code"
                      onChange={e => setContactEdit(p => ({ ...p, mobileCountryCode: e.target.value }))}
                    >
                      {['+264', '+27', '+1', '+44', '+49', '+61', '+353', '+31', '+32', '+33'].map(c => (
                        <MenuItem key={c} value={c}>{c}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <TextField
                    label="Mobile Number"
                    size="small"
                    fullWidth
                    value={contactEdit.mobileNumber ?? ''}
                    onChange={e => setContactEdit(p => ({ ...p, mobileNumber: e.target.value }))}
                  />
                </Stack>
                <TextField
                  label="Email"
                  size="small"
                  fullWidth
                  value={contactEdit.email ?? ''}
                  onChange={e => setContactEdit(p => ({ ...p, email: e.target.value }))}
                />
                <Typography variant="caption" color="text.secondary">Communication Preferences</Typography>
                <FormGroup row>
                  <FormControlLabel
                    control={<Checkbox size="small" checked={!!contactEdit.allowEmail} onChange={e => setContactEdit(p => ({ ...p, allowEmail: e.target.checked }))} />}
                    label="Email"
                  />
                  <FormControlLabel
                    control={<Checkbox size="small" checked={!!contactEdit.allowSms} onChange={e => setContactEdit(p => ({ ...p, allowSms: e.target.checked }))} />}
                    label="SMS"
                  />
                  <FormControlLabel
                    control={<Checkbox size="small" checked={!!contactEdit.allowPhone} onChange={e => setContactEdit(p => ({ ...p, allowPhone: e.target.checked }))} />}
                    label="Phone"
                  />
                  <FormControlLabel
                    control={<Checkbox size="small" checked={!!contactEdit.allowDirectMail} onChange={e => setContactEdit(p => ({ ...p, allowDirectMail: e.target.checked }))} />}
                    label="Direct Mail"
                  />
                </FormGroup>
              </Stack>
            ) : (
              <>
                <InfoRow
                  label="Mobile Number"
                  value={contact
                    ? `${contact.mobileCountryCode ?? ''} ${contact.mobileNumber ?? ''}`.trim() || undefined
                    : undefined}
                />
                <InfoRow label="Email" value={contact?.email} />
                <InfoRow
                  label="Communication Prefs"
                  value={contact ? [
                    contact.allowEmail && 'Email',
                    contact.allowSms && 'SMS',
                    contact.allowPhone && 'Phone',
                    contact.allowDirectMail && 'Direct Mail',
                  ].filter(Boolean).join(', ') || 'None' : undefined}
                />
              </>
            )}
          </SectionCard>

        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>
          <SectionCard
            title="Residential Address"
            icon={<span style={{ fontSize: 20 }}>🏠</span>}
            onEdit={() => startEdit('residential')}
            editing={editingSection === 'residential'}
            onSave={() => saveSection('residential')}
            onCancel={cancelEdit}
            saving={saving}
          >
            {editingSection === 'residential' ? (
              <AddressEntryStep hideIntro data={residentialEdit} onChange={setResidentialEdit} />
            ) : (
              <AddressReadOnly a={addresses.residential} />
            )}
          </SectionCard>
        </Grid>

        <Grid size={{ xs: 12, md: 6 }}>
          <SectionCard
            title="Postal Address"
            icon={<span style={{ fontSize: 20 }}>📬</span>}
            onEdit={() => startEdit('postal')}
            editing={editingSection === 'postal'}
            onSave={() => saveSection('postal')}
            onCancel={cancelEdit}
            saving={saving}
          >
            {editingSection === 'postal' ? (
              postalStructuredEdit && postalStructured ? (
                <PostalAddressEntryStep data={postalStructured} onChange={setPostalStructured} />
              ) : (
                <>
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
                    This postal address is not in PO Box / Private Bag format (legacy). Use free-text lines; region and country are plain text.
                  </Typography>
                  <PostalLegacyAddressForm value={postalLegacy} onChange={setPostalLegacy} />
                </>
              )
            ) : (
              <AddressReadOnly a={addresses.postal} />
            )}
          </SectionCard>
        </Grid>

        <Grid size={{ xs: 12 }}>
          <SectionCard
            title="Employment"
            icon={<span style={{ fontSize: 20 }}>💼</span>}
            onEdit={() => startEdit('employment')}
            editing={editingSection === 'employment'}
            onSave={() => saveSection('employment')}
            onCancel={cancelEdit}
            saving={saving}
          >
            {editingSection === 'employment' ? (
              <EmploymentEntryStep key={employmentStepKey} data={employmentDraft} onChange={setEmploymentDraft} />
            ) : (
              <Grid container spacing={1}>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <InfoRow label="Income Sources" value={incomeSourcesDisplay} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <InfoRow label="Employment Status" value={employment?.employmentStatus} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <InfoRow label="Occupation" value={employment?.occupation} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <InfoRow label="Designation" value={designationDisplay} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <InfoRow label="Employer" value={employment?.employerName} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <InfoRow label="Income Frequency" value={incomeFrequencyDisplay} />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <InfoRow
                    label="Monthly Income"
                    value={employment?.totalMonthlyIncome != null
                      ? `N$ ${Number(employment.totalMonthlyIncome).toLocaleString()}`
                      : undefined}
                  />
                </Grid>
                {employment?.srcfundsOtherDescription ? (
                  <Grid size={{ xs: 12 }}>
                    <InfoRow label="Other income description" value={employment.srcfundsOtherDescription} />
                  </Grid>
                ) : null}
              </Grid>
            )}
          </SectionCard>
        </Grid>
      </Grid>
    </Box>
  );
}

function PostalLegacyAddressForm({
  value,
  onChange,
}: {
  value: LegacyPostalFlat;
  onChange: (v: LegacyPostalFlat) => void;
}) {
  const f = (key: keyof LegacyPostalFlat) => (e: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [key]: e.target.value });

  return (
    <Grid container spacing={2}>
      <Grid size={{ xs: 12 }}>
        <TextField label="Address Line 1" size="small" fullWidth value={value.addressLine1} onChange={f('addressLine1')} />
      </Grid>
      <Grid size={{ xs: 12 }}>
        <TextField label="Address Line 2" size="small" fullWidth value={value.addressLine2} onChange={f('addressLine2')} />
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField label="Suburb" size="small" fullWidth value={value.suburb} onChange={f('suburb')} />
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField label="City" size="small" fullWidth required value={value.city} onChange={f('city')} />
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField label="Region" size="small" fullWidth required value={value.region} onChange={f('region')} />
      </Grid>
      <Grid size={{ xs: 12, sm: 6 }}>
        <TextField label="Postal Code" size="small" fullWidth value={value.postalCode} onChange={f('postalCode')} />
      </Grid>
      <Grid size={{ xs: 12 }}>
        <TextField label="Country" size="small" fullWidth required value={value.country} onChange={f('country')} />
      </Grid>
    </Grid>
  );
}
