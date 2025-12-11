import { 
  Typography, 
  Box, 
  Stack, 
  Card, 
  CardContent, 
  Skeleton, 
  Chip, 
  Avatar,
  Alert,
  Button,
  Paper,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  IconButton,
  Tooltip,
  Container
} from '@mui/material';
// import ProtectedLayout from '../components/ProtectedLayout'; // Now provided by router
import { useQuery } from '@tanstack/react-query';
import { KycApi, ApplicationsApi, type DocumentsResponse, type Document } from '../lib/api';

import FolderIcon from '@mui/icons-material/Folder';
import DescriptionIcon from '@mui/icons-material/Description';
import ImageIcon from '@mui/icons-material/Image';
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf';
import SecurityIcon from '@mui/icons-material/Security';
import AssignmentIcon from '@mui/icons-material/Assignment';

import RefreshIcon from '@mui/icons-material/Refresh';
import VisibilityIcon from '@mui/icons-material/Visibility';
import { DocumentViewer } from '../components/DocumentViewer';
import { useState } from 'react';
// Using native JavaScript date formatting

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

  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      const dd = String(date.getDate()).padStart(2, '0');
      const mm = String(date.getMonth() + 1).padStart(2, '0');
      const yyyy = date.getFullYear();
      const hh = String(date.getHours()).padStart(2, '0');
      const min = String(date.getMinutes()).padStart(2, '0');
      return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
    } catch {
      return dateString;
    }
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
    <Box sx={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <Box sx={{ flexGrow: 1, py: 4 }}>
        <Container maxWidth="lg">
          {/* Header */}
          <Box sx={{ textAlign: 'center', mb: 4 }}>
            <Avatar 
              sx={{ 
                width: 80, 
                height: 80, 
                mx: 'auto', 
                mb: 2,
                background: (t) => t.palette.gradients.primary,
                fontSize: '2rem'
              }}
            >
              <FolderIcon sx={{ fontSize: 40 }} />
            </Avatar>
            <Typography variant="h4" sx={{ fontWeight: 700, mb: 1 }}>
              Documents Vault
            </Typography>
            <Typography variant="body1" color="text.secondary">
              Manage and view all your uploaded documents
            </Typography>
          </Box>

          <Stack spacing={3}>
            {/* KYC Documents */}
            <Card elevation={24} sx={{ borderRadius: 4, overflow: 'hidden' }}>
              <CardContent sx={{ p: 0 }}>
                <Box sx={{ background: (t) => t.palette.gradients.primary, color: 'white', p: 3 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center' }}>
                      <SecurityIcon sx={{ mr: 1 }} />
                      <Typography variant="h6" sx={{ fontWeight: 700 }}>Banking Application Documents</Typography>
                    </Box>
                    <Tooltip title="Refresh KYC documents">
                      <IconButton size="small" onClick={() => refetchKycDocs()} sx={{ color: 'white' }}>
                        <RefreshIcon />
                      </IconButton>
                    </Tooltip>
                  </Box>
                </Box>
                <Box sx={{ p: 3 }}>
                  {kycDocsLoading ? (
                    <Stack spacing={2}>
                      {[1, 2, 3].map((i) => (
                        <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                          <Skeleton variant="circular" width={40} height={40} />
                          <Box sx={{ flex: 1 }}>
                            <Skeleton variant="text" width="60%" height={20} />
                            <Skeleton variant="text" width="40%" height={16} />
                          </Box>
                          <Skeleton variant="rectangular" width={80} height={24} />
                        </Box>
                      ))}
                    </Stack>
                  ) : kycDocsError ? (
                    <Alert severity="error" sx={{ mb: 2 }}>
                      Failed to load KYC documents. Please try again.
                    </Alert>
                  ) : kycDocuments.length === 0 ? (
                    <Box sx={{ textAlign: 'center', py: 4 }}>
                      <FolderIcon sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
                      <Typography variant="h6" color="text.secondary" sx={{ mb: 1 }}>
                        No KYC Documents
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Complete your identity verification to see your documents here.
                      </Typography>
                    </Box>
                  ) : (
                    <List>
                      {kycDocuments.map((doc: Document) => (
                        <ListItem 
                          key={doc.id}
                          sx={{ 
                            border: '1px solid',
                            borderColor: 'divider',
                            borderRadius: 2,
                            mb: 1,
                            bgcolor: 'background.paper'
                          }}
                        >
                          <ListItemIcon>
                            <Avatar sx={{ bgcolor: 'primary.light' }}>
                              {getDocumentIcon(doc.mimeType)}
                            </Avatar>
                          </ListItemIcon>
                          <ListItemText
                            disableTypography
                            primary={
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
                                <Typography component="span" variant="subtitle1" sx={{ fontWeight: 700 }}>
                                  {getDocumentTypeLabel(doc.docKey)}
                                </Typography>
                              </Box>
                            }
                            secondary={
                              <Box>
                                <Typography component="span" variant="body2" color="text.secondary">
                                  {formatDate(doc.createdAt)}
                                </Typography>
                              </Box>
                            }
                          />
                          <Box sx={{ ml: 'auto' }}>
                            <Tooltip title="View document">
                              <IconButton size="small" onClick={() => openDocumentViewer(doc, true)}>
                                <VisibilityIcon />
                              </IconButton>
                            </Tooltip>
                          </Box>
                        </ListItem>
                      ))}
                    </List>
                  )}
                </Box>
              </CardContent>
            </Card>

            {/* Application Documents */}
            <Card elevation={24} sx={{ borderRadius: 4, overflow: 'hidden' }}>
              <CardContent sx={{ p: 0 }}>
                <Box sx={{ background: (t) => t.palette.gradients.info, color: 'white', p: 3 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center' }}>
                    <AssignmentIcon sx={{ mr: 1 }} />
                    <Typography variant="h6" sx={{ fontWeight: 700 }}>Application Documents</Typography>
                  </Box>
                </Box>
                <Box sx={{ p: 3 }}>
                  {draftApplications.length === 0 ? (
                    <Box sx={{ textAlign: 'center', py: 4 }}>
                      <AssignmentIcon sx={{ fontSize: 64, color: 'text.secondary', mb: 2 }} />
                      <Typography variant="h6" color="text.secondary" sx={{ mb: 1 }}>
                        No Application Documents
                      </Typography>
                      <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
                        Start an application to see your uploaded documents here.
                      </Typography>
                      <Button 
                        variant="contained" 
                        onClick={() => window.location.href = '/products'}
                        sx={{
                          py: 1.25,
                          borderRadius: 2,
                          background: (t) => t.palette.gradients.info,
                          '&:hover': { background: (t) => t.palette.gradients.info, transform: 'translateY(-1px)', boxShadow: 4 }
                        }}
                      >
                        Browse Products
                      </Button>
                    </Box>
                  ) : (
                    <Stack spacing={3}>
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
              </CardContent>
            </Card>
          </Stack>
        </Container>
      </Box>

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
    </Box>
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

  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      const dd = String(date.getDate()).padStart(2, '0');
      const mm = String(date.getMonth() + 1).padStart(2, '0');
      const yyyy = date.getFullYear();
      const hh = String(date.getHours()).padStart(2, '0');
      const min = String(date.getMinutes()).padStart(2, '0');
      return `${dd}/${mm}/${yyyy} ${hh}:${min}`;
    } catch {
      return dateString;
    }
  };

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
    <Paper elevation={8} sx={{ p: 3, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 2 }}>
        <Typography variant="h6" sx={{ fontWeight: 700 }}>
          {applicationName}
        </Typography>
        <Tooltip title="Refresh documents">
          <IconButton size="small" onClick={() => refetchAppDocs()}>
            <RefreshIcon />
          </IconButton>
        </Tooltip>
      </Box>
      {appDocsLoading ? (
        <Stack spacing={2}>
          {[1, 2].map((i) => (
            <Box key={i} sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Skeleton variant="circular" width={32} height={32} />
              <Box sx={{ flex: 1 }}>
                <Skeleton variant="text" width="50%" height={18} />
                <Skeleton variant="text" width="30%" height={14} />
              </Box>
            </Box>
          ))}
        </Stack>
      ) : appDocsError ? (
        <Alert severity="error">
          Failed to load documents for this application.
        </Alert>
      ) : appDocuments.length === 0 ? (
        <Box sx={{ textAlign: 'center', py: 2 }}>
          <DescriptionIcon sx={{ fontSize: 48, color: 'text.secondary', mb: 1 }} />
          <Typography variant="body2" color="text.secondary">
            No documents uploaded for this application yet.
          </Typography>
        </Box>
      ) : (
        <List dense>
          {appDocuments.map((doc: Document) => (
            <ListItem 
              key={doc.id}
              sx={{ 
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 2,
                mb: 1,
                bgcolor: 'background.paper'
              }}
            >
              <ListItemIcon>
                <Avatar sx={{ bgcolor: 'secondary.light', width: 32, height: 32 }}>
                  {getDocumentIcon(doc.mimeType)}
                </Avatar>
              </ListItemIcon>
              <ListItemText
                disableTypography
                primary={
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Typography component="span" variant="body2" sx={{ fontWeight: 700 }}>
                      {getDocumentTypeLabel(doc.docKey)}
                    </Typography>
                    <Chip label="Application" size="small" color="secondary" variant="outlined" />
                  </Box>
                }
                secondary={
                  <Typography component="span" variant="caption" color="text.secondary">
                    {formatFileSize(doc.sizeBytes)} • {formatDate(doc.createdAt)}
                  </Typography>
                }
              />
              <Box sx={{ ml: 'auto' }}>
                <Tooltip title="View document">
                  <IconButton size="small" onClick={() => onViewDocument(doc, false, applicationId)}>
                    <VisibilityIcon />
                  </IconButton>
                </Tooltip>
              </Box>
            </ListItem>
          ))}
        </List>
      )}
    </Paper>
  );
}

export default VaultPage;


