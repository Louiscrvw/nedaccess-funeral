import { 
  Box, 
  Typography, 
  Card, 
  CardContent, 
  Chip, 
  Avatar, 
  Divider,
  Stack,
  Paper,
  LinearProgress
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import PersonIcon from '@mui/icons-material/Person';
import BadgeIcon from '@mui/icons-material/Badge';
import CalendarTodayIcon from '@mui/icons-material/CalendarToday';
import PublicIcon from '@mui/icons-material/Public';
import FaceIcon from '@mui/icons-material/Face';
// Simple date formatting function

interface KycResultsProps {
  data: {
    identity: {
      surname: string;
      first_names: string;
      id_type: string;
      id_number: string;
      dob: string;
      country: string;
      gender: string | null;
    };
    comparisons: Array<{
      compared_to: string;
      similarity: string;
      threshold: string;
      passed: number;
      created_at: string;
    }>;
  };
}

export function KycResults({ data }: KycResultsProps) {
  const { identity, comparisons } = data;
  
  const formatDate = (dateString: string) => {
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
      });
    } catch {
      return dateString;
    }
  };

  const getSimilarityColor = (similarity: string, threshold: string) => {
    const sim = parseFloat(similarity);
    const thresh = parseFloat(threshold);
    
    if (sim >= thresh) {
      return 'success' as const;
    } else if (sim >= thresh * 0.8) {
      return 'warning' as const;
    } else {
      return 'error' as const;
    }
  };

  const getSimilarityLabel = (similarity: string, threshold: string) => {
    const sim = parseFloat(similarity);
    const thresh = parseFloat(threshold);
    
    if (sim >= thresh) {
      return 'Excellent Match';
    } else if (sim >= thresh * 0.8) {
      return 'Good Match';
    } else {
      return 'Poor Match';
    }
  };

  return (
    <Box sx={{ maxWidth: 800, mx: 'auto' }}>
      {/* Header */}
      <Box sx={{ textAlign: 'center', mb: 4 }}>
        <Avatar 
          sx={{ 
            width: 80, 
            height: 80, 
            mx: 'auto', 
            mb: 2,
            bgcolor: 'success.main',
            fontSize: '2rem'
          }}
        >
          <CheckCircleIcon sx={{ fontSize: 40 }} />
        </Avatar>
        <Typography variant="h4" sx={{ fontWeight: 700, mb: 1, color: 'success.main' }}>
          Verification Successful
        </Typography>
        <Typography variant="body1" color="text.secondary">
          Your identity has been successfully verified
        </Typography>
      </Box>

      {/* Identity Information */}
      <Card sx={{ mb: 3, overflow: 'hidden' }}>
        <Box sx={{ 
          background: (t) => t.palette.gradients.primary, 
          color: 'white', 
          p: 3 
        }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <PersonIcon sx={{ mr: 1 }} />
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              Verified Identity
            </Typography>
          </Box>
        </Box>
        
        <CardContent sx={{ p: 3 }}>
          <Stack spacing={3}>
            {/* Name */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Avatar sx={{ bgcolor: 'primary.light', width: 40, height: 40 }}>
                <PersonIcon />
              </Avatar>
              <Box sx={{ flex: 1 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                  Full Name
                </Typography>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {identity.first_names} {identity.surname}
                </Typography>
              </Box>
            </Box>

            <Divider />

            {/* ID Information */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Avatar sx={{ bgcolor: 'secondary.light', width: 40, height: 40 }}>
                <BadgeIcon />
              </Avatar>
              <Box sx={{ flex: 1 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                  ID Number
                </Typography>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {identity.id_number}
                </Typography>
                <Chip 
                  label={identity.id_type.replace('_', ' ')} 
                  size="small" 
                  sx={{ mt: 1 }}
                  color="primary"
                  variant="outlined"
                />
              </Box>
            </Box>

            <Divider />

            {/* Date of Birth */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Avatar sx={{ bgcolor: 'info.light', width: 40, height: 40 }}>
                <CalendarTodayIcon />
              </Avatar>
              <Box sx={{ flex: 1 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                  Date of Birth
                </Typography>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {formatDate(identity.dob)}
                </Typography>
              </Box>
            </Box>

            <Divider />

            {/* Country */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Avatar sx={{ bgcolor: 'success.light', width: 40, height: 40 }}>
                <PublicIcon />
              </Avatar>
              <Box sx={{ flex: 1 }}>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                  Country
                </Typography>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {identity.country}
                </Typography>
              </Box>
            </Box>

            {identity.gender && (
              <>
                <Divider />
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                  <Avatar sx={{ bgcolor: 'warning.light', width: 40, height: 40 }}>
                    <FaceIcon />
                  </Avatar>
                  <Box sx={{ flex: 1 }}>
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                      Gender
                    </Typography>
                    <Typography variant="h6" sx={{ fontWeight: 600 }}>
                      {identity.gender}
                    </Typography>
                  </Box>
                </Box>
              </>
            )}
          </Stack>
        </CardContent>
      </Card>

      {/* Face Comparison Results */}
      <Card sx={{ overflow: 'hidden' }}>
        <Box sx={{ 
          background: (t) => t.palette.gradients.info, 
          color: 'white', 
          p: 3 
        }}>
          <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
            <FaceIcon sx={{ mr: 1 }} />
            <Typography variant="h6" sx={{ fontWeight: 600 }}>
              Face Comparison Results
            </Typography>
          </Box>
        </Box>
        
        <CardContent sx={{ p: 3 }}>
          <Stack spacing={2}>
            {comparisons.map((comparison, index) => (
              <Paper 
                key={index}
                sx={{ 
                  p: 3, 
                  border: '1px solid',
                  borderColor: (t) => t.palette[getSimilarityColor(comparison.similarity, comparison.threshold)].main,
                  bgcolor: (t) => `${t.palette[getSimilarityColor(comparison.similarity, comparison.threshold)].main}14`
                }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600, textTransform: 'capitalize' }}>
                    {comparison.compared_to.replace('_', ' ')} Comparison
                  </Typography>
                  <Chip 
                    label={comparison.passed ? 'PASSED' : 'FAILED'}
                    color={comparison.passed ? 'success' : 'error'}
                    variant="filled"
                    size="small"
                  />
                </Box>
                
                <Box sx={{ mb: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                    <Typography variant="body2" color="text.secondary">
                      Similarity Score
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {comparison.similarity}%
                    </Typography>
                  </Box>
                  <LinearProgress 
                    variant="determinate" 
                    value={parseFloat(comparison.similarity)} 
                    sx={{ 
                      height: 8, 
                      borderRadius: 4,
                      bgcolor: 'action.hover',
                      '& .MuiLinearProgress-bar': {
                        bgcolor: (t) => t.palette[getSimilarityColor(comparison.similarity, comparison.threshold)].main
                      }
                    }} 
                  />
                </Box>
                
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2" color="text.secondary">
                    Threshold: {comparison.threshold}%
                  </Typography>
                  <Typography 
                    variant="body2" 
                    sx={{ 
                      fontWeight: 600,
                      color: (t) => t.palette[getSimilarityColor(comparison.similarity, comparison.threshold)].main
                    }}
                  >
                    {getSimilarityLabel(comparison.similarity, comparison.threshold)}
                  </Typography>
                </Box>
              </Paper>
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
