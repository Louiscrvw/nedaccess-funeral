import { useState, useEffect, type ChangeEvent } from 'react';
import {
  Box,
  Typography,
  Container,
  Paper,
  Tabs,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Button,
  Chip,
  Stack,
  Card,
  CardContent,
  CircularProgress,
  TablePagination,
  Alert,
} from '@mui/material';
import {
  Visibility,
  PendingActions,
  CheckCircle,
  Cancel,
  Assessment,
} from '@mui/icons-material';
import { useQuery } from '@tanstack/react-query';
import { AdminApi, type OcrReviewItem, type OcrStatsResponse } from '../../lib/api';
import { useNavigate } from 'react-router-dom';
import { formatDateTimeDMY } from '../../lib/date';

type FilterStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL';

export function OcrReviewsPage() {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<FilterStatus>('PENDING');
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(25);

  // Fetch reviews
  const { data: reviewsData, isLoading: reviewsLoading } = useQuery({
    queryKey: ['admin-ocr-reviews', filter, page, rowsPerPage],
    queryFn: async () => {
      const status = filter === 'ALL' ? undefined : filter;
      const response = await AdminApi.getOcrReviews({
        status,
        limit: rowsPerPage,
        offset: page * rowsPerPage,
      });
      return response.data;
    },
    staleTime: 30000, // 30 seconds
  });

  // Fetch stats
  const { data: stats } = useQuery<OcrStatsResponse>({
    queryKey: ['admin-ocr-stats'],
    queryFn: async () => {
      const response = await AdminApi.getOcrStats();
      return response.data;
    },
    staleTime: 60000, // 1 minute
  });

  const reviews = reviewsData?.reviews || [];
  const totalReviews = reviewsData?.total || 0;

  const handleChangePage = (_: unknown, newPage: number) => {
    setPage(newPage);
  };

  const handleChangeRowsPerPage = (event: ChangeEvent<HTMLInputElement>) => {
    setRowsPerPage(parseInt(event.target.value, 10));
    setPage(0);
  };

  const getConfidenceColor = (confidence: number): 'success' | 'warning' | 'error' => {
    if (confidence >= 90) return 'success';
    if (confidence >= 70) return 'warning';
    return 'error';
  };

  const getStatusColor = (status: string): 'secondary' | 'success' | 'error' | 'warning' => {
    switch (status) {
      case 'APPROVED':
      case 'CORRECTED':
        return 'success';
      case 'REJECTED':
        return 'error';
      case 'PENDING':
        return 'warning';
      default:
        return 'secondary';
    }
  };

  return (
    <Container maxWidth="xl" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Alert severity="info" sx={{ borderRadius: 2 }}>
          OCR processing can be disabled when AWS is unavailable. When disabled, documents require manual review and no new OCR data will be generated.
        </Alert>
        {/* Header */}
        <Box>
          <Typography variant="h4" fontWeight={600} gutterBottom>
            OCR Review Dashboard
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Review and approve OCR-extracted data from customer documents
          </Typography>
        </Box>

        {/* Stats Cards */}
        {stats && (
          <Box sx={{ 
            display: 'grid', 
            gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr', md: 'repeat(4, 1fr)' }, 
            gap: 2 
          }}>
            <Card>
              <CardContent>
                <Stack direction="row" spacing={2} alignItems="center">
                  <PendingActions color="warning" sx={{ fontSize: 40 }} />
                  <Box>
                    <Typography variant="h4" fontWeight={600}>
                      {stats.pending}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Pending Reviews
                    </Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <Stack direction="row" spacing={2} alignItems="center">
                  <CheckCircle color="success" sx={{ fontSize: 40 }} />
                  <Box>
                    <Typography variant="h4" fontWeight={600}>
                      {stats.approved}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Approved
                    </Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Cancel color="error" sx={{ fontSize: 40 }} />
                  <Box>
                    <Typography variant="h4" fontWeight={600}>
                      {stats.rejected}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Rejected
                    </Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>

            <Card>
              <CardContent>
                <Stack direction="row" spacing={2} alignItems="center">
                  <Assessment color="info" sx={{ fontSize: 40 }} />
                  <Box>
                    <Typography variant="h4" fontWeight={600}>
                      {stats.avgConfidence != null ? stats.avgConfidence.toFixed(0) : '0'}%
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Avg Confidence
                    </Typography>
                  </Box>
                </Stack>
              </CardContent>
            </Card>
          </Box>
        )}

        {/* Filters */}
        <Paper>
          <Tabs
            value={filter}
            onChange={(_, value) => {
              setFilter(value);
              setPage(0);
            }}
            variant="scrollable"
            scrollButtons="auto"
          >
            <Tab label="Pending" value="PENDING" />
            <Tab label="Approved" value="APPROVED" />
            <Tab label="Rejected" value="REJECTED" />
            <Tab label="All" value="ALL" />
          </Tabs>
        </Paper>

        {/* Reviews Table */}
        <Paper>
          {reviewsLoading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', p: 4 }}>
              <CircularProgress />
            </Box>
          ) : reviews.length === 0 ? (
            <Alert severity="info" sx={{ m: 2 }}>
              No reviews found for this filter.
            </Alert>
          ) : (
            <>
              <TableContainer sx={{ overflowX: 'auto', maxWidth: '100%' }}>
                <Table sx={{ minWidth: { xs: 800, md: 950 } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell>App ID</TableCell>
                      <TableCell>Product</TableCell>
                      <TableCell>User Email</TableCell>
                      <TableCell align="center">Confidence</TableCell>
                      <TableCell align="center">Status</TableCell>
                      <TableCell>Created</TableCell>
                      <TableCell align="right">Actions</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {reviews.map((review: OcrReviewItem) => (
                      <TableRow key={review.review_id} hover>
                        <TableCell>
                          <Typography variant="body2" fontWeight={600}>
                            #{review.application_id}
                          </Typography>
                        </TableCell>
                        <TableCell>{review.product_name}</TableCell>
                        <TableCell>
                          <Typography variant="body2" noWrap sx={{ maxWidth: 200 }}>
                            {review.user_email}
                          </Typography>
                        </TableCell>
                        <TableCell align="center">
                          <Chip
                            label={`${review.confidence_score != null ? review.confidence_score.toFixed(0) : '0'}%`}
                            size="small"
                            color={getConfidenceColor(review.confidence_score || 0)}
                          />
                        </TableCell>
                        <TableCell align="center">
                          <Chip
                            label={review.status}
                            size="small"
                            color={getStatusColor(review.status)}
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2">
                            {formatDateTimeDMY(review.created_at)}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            variant="outlined"
                            startIcon={<Visibility />}
                            onClick={() => navigate(`/admin/ocr-reviews/${review.application_id}`)}
                          >
                            Review
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
              <TablePagination
                component="div"
                count={totalReviews}
                page={page}
                onPageChange={handleChangePage}
                rowsPerPage={rowsPerPage}
                onRowsPerPageChange={handleChangeRowsPerPage}
                rowsPerPageOptions={[10, 25, 50, 100]}
              />
            </>
          )}
        </Paper>
      </Stack>
    </Container>
  );
}

