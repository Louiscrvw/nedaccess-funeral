import {
  Typography,
  Box,
  Stack,
  Paper,
  Skeleton,
  Chip,
  Avatar,
  Alert,
  Button,
  IconButton,
  Tooltip,
  Container,
} from '@mui/material';
// import ProtectedLayout from '../components/ProtectedLayout'; // Now provided by router
import { useQuery } from '@tanstack/react-query';
import { KycApi, ApplicationsApi, type DocumentsResponse, type Document } from '../lib/api';

import FolderIcon from '@mui/icons-material/Folder';
import DescriptionIcon from '@mui/icons-material/Description';
import ImageIcon from '@mui/icons-material/Image';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import AssignmentIcon from '@mui/icons-material/Assignment';

import RefreshIcon from '@mui/icons-material/Refresh';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { DocumentViewer } from '../components/DocumentViewer';
import { useState } from 'react';
import { formatDateTimeDMY } from '../lib/date';

/** Flat icon-chip + label + meta row, shared shape for both KYC and application document lists (PRD 04 §4.2/§4.3). */
function DocumentRow({
  icon,
  label,
  meta,
  typeChip,
  onView,
  isLast,
  iconSize = 40,
}: {
  icon: React.ReactNode;
  label: string;
  meta: string;
  typeChip?: string;
  onView: () => void;
  isLast: boolean;
  iconSize?: number;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.75,
        px: { xs: 2, sm: 2.5 },
        py: 1.75,
        borderBottom: isLast ? 'none' : '1px solid',
        borderColor: (t) => t.palette.surfaces.cardBorder,
      }}
    >
      <Box
        sx={{
          width: iconSize,
          height: iconSize,
          borderRadius: '10px',
          bgcolor: (t) => t.palette.surfaces.tintBg,
          color: 'primary.main',
          display: 'grid',
          placeItems: 'center',
          flexShrink: 0,
        }}
      >
        {icon}
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
          <Typography sx={{ fontWeight: 700, fontSize: 14.5 }}>{label}</Typography>
          {typeChip && (
            <Chip
              label={typeChip}
              size="small"
              variant="outlined"
              sx={{
                height: 20,
                fontSize: 11,
                fontWeight: 700,
                color: 'text.secondary',
                borderColor: (t) => t.palette.surfaces.cardBorderStrong,
              }}
            />
          )}
        </Box>
        <Typography sx={{ fontSize: 12.5, color: 'text.secondary', mt: 0.25 }}>{meta}</Typography>
      </Box>
      <Tooltip title="View document">
        <IconButton size="small" onClick={onView}>
          <VisibilityIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

function DocumentRowSkeleton() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75, px: { xs: 2, sm: 2.5 }, py: 1.75 }}>
      <Skeleton variant="rounded" width={40} height={40} sx={{ borderRadius: '10px' }} />
      <Box sx={{ flex: 1 }}>
        <Skeleton variant="text" width="55%" height={20} />
        <Skeleton variant="text" width="35%" height={16} />
      </Box>
      <Skeleton variant="circular" width={28} height={28} />
    </Box>
  );
}

/** Flat empty-state block (icon tile + heading + copy + optional CTA), matching the mockup's "Nothing here yet" pattern. */
function EmptyState({
  icon,
  title,
  copy,
  actionLabel,
  onAction,
}: {
  icon: React.ReactNode;
  title: string;
  copy: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Box sx={{ textAlign: 'center', py: 5, px: 3 }}>
      <Box
        sx={{
          width: 52,
          height: 52,
          borderRadius: '14px',
          bgcolor: (t) => t.palette.surfaces.tintBg,
          border: '1px solid',
          borderColor: (t) => t.palette.surfaces.cardBorder,
          mx: 'auto',
          mb: 1.75,
          display: 'grid',
          placeItems: 'center',
          color: 'text.secondary',
        }}
      >
        {icon}
      </Box>
      <Typography sx={{ fontWeight: 800, fontSize: 16, mb: 0.75 }}>{title}</Typography>
      <Typography variant="body2" color="text.secondary" sx={{ maxWidth: '34ch', mx: 'auto', mb: actionLabel ? 2.25 : 0, lineHeight: 1.55 }}>
        {copy}
      </Typography>
      {actionLabel && (
        <Button variant="contained" onClick={onAction} sx={{ minHeight: 46, px: 2.5 }}>
          {actionLabel}
        </Button>
      )}
    </Box>
  );
}

export function VaultPage() {
  const [viewerOpen, setViewerOpen] = useState(false);
  const [selectedDocument, setSelectedDocument] = useState<{
    id: number;
    name: string;
    mimeType: string;
    isKyc: boolean;
    applicationId?: number;
  } | null>(null);
  
  // Fetch KYC documents
  const { data: kycDocsData, isLoading: kycDocsLoading, error: kycDocsError, refetch: refetchKycDocs } = useQuery<DocumentsResponse>({
    queryKey: ['kycDocuments'],
    queryFn: async () => {
      const { data } = await KycApi.listDocuments();
      return data;
    },
    refetchOnWindowFocus: false,
    refetchOnMount: true,
    refetchOnReconnect: false,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });

  // Fetch draft applications to get their documents
  const { data: draftsData } = useQuery({
    queryKey: ['draftApplications'],
    queryFn: async () => {
      const { data } = await ApplicationsApi.getDrafts();
      return data;
    },
    refetchOnWindowFocus: false,
    refetchOnMount: true,
    refetchOnReconnect: false,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });

  const kycDocuments = kycDocsData?.items || [];
  const draftApplications = draftsData?.items || [];

  const handleViewDocument = async (documentId: number) => {
    if (selectedDocument?.isKyc) {
      const { data } = await KycApi.viewDocument(documentId);
      return data;
    } else if (selectedDocument?.applicationId) {
      const { data } = await ApplicationsApi.viewDocument(selectedDocument.applicationId, documentId);
      return data;
    }
    throw new Error('Invalid document type');
  };

  const openDocumentViewer = (doc: Document, isKyc: boolean, applicationId?: number) => {
    setSelectedDocument({
      id: doc.id,
      name: getDocumentTypeLabel(doc.docKey),
      mimeType: doc.mimeType,
      isKyc,
      applicationId
    });
    setViewerOpen(true);
  };

  const formatDate = (dateString: string) => formatDateTimeDMY(dateString) || dateString;

  const getDocumentIcon = (mimeType?: string) => {
    if (!mimeType) {
      return <DescriptionIcon />;
    }
    if (mimeType.startsWith('image/')) {
      return <ImageIcon />;
    } else if (mimeType === 'application/pdf') {
      return <PictureAsPdfIcon />;
    } else {
      return <DescriptionIcon />;
    }
  };

  const getDocumentTypeLabel = (docKey?: string) => {
    if (!docKey) {
      return 'Unknown Document';
    }
    const typeMap: Record<string, string> = {
      'kyc_selfie': 'Selfie',
      'kyc_id_front': 'ID Front',
      'kyc_id_back': 'ID Back',
      'kyc_id_hold': 'ID Hold',
      'kyc_certificate': 'KYC Certificate',
      'payslip': 'Payslip',
      'bank_statement': 'Bank Statement',
      'proof_of_address': 'Proof of Address',
      'employment_letter': 'Employment Letter',
    };
    return typeMap[docKey] || docKey.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  return (
    <Container maxWidth="md" disableGutters sx={{ mx: 'auto', width: '100%' }}>
      {/* Header */}
      <Box sx={{ textAlign: 'center', mb: 3.5 }}>
        <Avatar
          sx={{
            width: 64,
            height: 64,
            mx: 'auto',
            mb: 1.75,
            bgcolor: (t) => t.palette.header.bg,
          }}
        >
          <FolderIcon sx={{ fontSize: 30 }} />
        </Avatar>
        <Typography sx={{ fontSize: { xs: 24, sm: 30 }, fontWeight: 800, letterSpacing: '-0.02em', mb: 0.75 }}>
          Documents Vault
        </Typography>
        <Typography variant="body1" color="text.secondary">
          Manage and view all your uploaded documents
        </Typography>
      </Box>

      <Stack spacing={3}>
        {/* KYC Documents */}
        <Paper elevation={0} sx={{ borderRadius: '18px', boxShadow: (t) => t.palette.surfaces.cardShadowSoft, overflow: 'hidden' }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              px: { xs: 2, sm: 2.5 },
              py: 2,
              borderBottom: '1px solid',
              borderColor: (t) => t.palette.surfaces.cardBorder,
            }}
          >
            <Typography sx={{ fontWeight: 800, fontSize: 15 }}>Identity Documents</Typography>
            <Tooltip title="Refresh KYC documents">
              <IconButton size="small" onClick={() => refetchKycDocs()}>
                <RefreshIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>

          {kycDocsLoading ? (
            <Box>
              {[1, 2, 3].map((i) => (
                <DocumentRowSkeleton key={i} />
              ))}
            </Box>
          ) : kycDocsError ? (
            <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
              <Alert severity="error">Failed to load KYC documents. Please try again.</Alert>
            </Box>
          ) : kycDocuments.length === 0 ? (
            <EmptyState
              icon={<FolderIcon />}
              title="No KYC Documents"
              copy="Complete your identity verification to see your documents here."
            />
          ) : (
            <Box>
              {kycDocuments.map((doc: Document, idx) => (
                <DocumentRow
                  key={doc.id}
                  icon={getDocumentIcon(doc.mimeType)}
                  label={getDocumentTypeLabel(doc.docKey)}
                  meta={formatDate(doc.createdAt)}
                  onView={() => openDocumentViewer(doc, true)}
                  isLast={idx === kycDocuments.length - 1}
                />
              ))}
            </Box>
          )}
        </Paper>

        {/* Application Documents */}
        <Box>
          <Typography sx={{ fontWeight: 800, fontSize: 19, mb: 1.75 }}>Application Documents</Typography>
          {draftApplications.length === 0 ? (
            <Paper elevation={0} sx={{ borderRadius: '18px', boxShadow: (t) => t.palette.surfaces.cardShadowSoft }}>
              <EmptyState
                icon={<AssignmentIcon />}
                title="No Application Documents"
                copy="Start an application to see your uploaded documents here."
                actionLabel="Browse Products"
                onAction={() => { window.location.href = '/products'; }}
              />
            </Paper>
          ) : (
            <Stack spacing={2.5}>
              {draftApplications.map((app) => (
                <ApplicationDocumentsCard
                  key={app.id}
                  applicationId={app.id}
                  applicationName={app.product_name}
                  onViewDocument={openDocumentViewer}
                />
              ))}
            </Stack>
          )}
        </Box>
      </Stack>

      {/* Document Viewer */}
      {selectedDocument && (
        <DocumentViewer
          open={viewerOpen}
          onClose={() => setViewerOpen(false)}
          documentId={selectedDocument.id}
          documentName={selectedDocument.name}
          mimeType={selectedDocument.mimeType}
          onViewDocument={handleViewDocument}
        />
      )}
    </Container>
  );
}

// Component for individual application documents
function ApplicationDocumentsCard({ 
  applicationId, 
  applicationName, 
  onViewDocument 
}: { 
  applicationId: number; 
  applicationName: string;
  onViewDocument: (doc: Document, isKyc: boolean, applicationId?: number) => void;
}) {
  const { data: appDocsData, isLoading: appDocsLoading, error: appDocsError, refetch: refetchAppDocs } = useQuery<DocumentsResponse>({
    queryKey: ['applicationDocuments', applicationId],
    queryFn: async () => {
      const { data } = await ApplicationsApi.listDocuments(applicationId);
      return data;
    },
    refetchOnWindowFocus: false,
    refetchOnMount: true,
    refetchOnReconnect: false,
    staleTime: 5 * 60 * 1000, // 5 minutes
    gcTime: 10 * 60 * 1000, // 10 minutes
  });

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const formatDate = (dateString: string) => formatDateTimeDMY(dateString) || dateString;

  const getDocumentTypeLabel = (docKey?: string) => {
    if (!docKey) {
      return 'Document';
    }
    const typeMap: Record<string, string> = {
      'payslip': 'Payslip',
      'bank_statement': 'Bank Statement',
      'proof_of_address': 'Proof of Address',
      'employment_letter': 'Employment Letter',
    };
    return typeMap[docKey] || docKey.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
  };

  const getDocumentIcon = (mimeType?: string) => {
    if (!mimeType) {
      return <DescriptionIcon />;
    }
    if (mimeType.startsWith('image/')) {
      return <ImageIcon />;
    } else if (mimeType === 'application/pdf') {
      return <PictureAsPdfIcon />;
    } else {
      return <DescriptionIcon />;
    }
  };

  const appDocuments = appDocsData?.items || [];

  return (
    <Paper elevation={0} sx={{ borderRadius: '18px', boxShadow: (t) => t.palette.surfaces.cardShadowSoft, overflow: 'hidden' }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          px: { xs: 2, sm: 2.5 },
          py: 2,
          borderBottom: '1px solid',
          borderColor: (t) => t.palette.surfaces.cardBorder,
        }}
      >
        <Typography sx={{ fontWeight: 800, fontSize: 15 }}>{applicationName}</Typography>
        <Tooltip title="Refresh documents">
          <IconButton size="small" onClick={() => refetchAppDocs()}>
            <RefreshIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      </Box>
      {appDocsLoading ? (
        <Box>
          {[1, 2].map((i) => (
            <DocumentRowSkeleton key={i} />
          ))}
        </Box>
      ) : appDocsError ? (
        <Box sx={{ p: { xs: 2, sm: 2.5 } }}>
          <Alert severity="error">Failed to load documents for this application.</Alert>
        </Box>
      ) : appDocuments.length === 0 ? (
        <EmptyState
          icon={<DescriptionIcon />}
          title="No documents yet"
          copy="No documents uploaded for this application yet."
        />
      ) : (
        <Box>
          {appDocuments.map((doc: Document, idx) => (
            <DocumentRow
              key={doc.id}
              icon={getDocumentIcon(doc.mimeType)}
              label={getDocumentTypeLabel(doc.docKey)}
              meta={`${formatFileSize(doc.sizeBytes)} \u2022 ${formatDate(doc.createdAt)}`}
              typeChip="Application"
              onView={() => onViewDocument(doc, false, applicationId)}
              isLast={idx === appDocuments.length - 1}
              iconSize={36}
            />
          ))}
        </Box>
      )}
    </Paper>
  );
}

export default VaultPage;
