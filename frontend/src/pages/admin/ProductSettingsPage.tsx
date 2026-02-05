import { useState, useEffect } from 'react';
import {
  Container,
  Paper,
  Typography,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  TextField,
  Button,
  List,
  ListItem,
  ListItemText,
  IconButton,
  Alert,
  Box,
  Divider,
  CircularProgress,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';

export default function ProductSettingsPage() {
  const [selectedProductId, setSelectedProductId] = useState<number | ''>('');
  const [newEmail, setNewEmail] = useState('');
  const [emailList, setEmailList] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  
  const queryClient = useQueryClient();
  
  // Fetch products
  const { data: products, isLoading: loadingProducts } = useQuery({
    queryKey: ['admin', 'products'],
    queryFn: async () => {
      const response = await api.get('/admin/products');
      return response.data;
    },
  });
  
  // Fetch credit team emails for selected product
  const { data: settingData, isLoading: loadingSettings } = useQuery({
    queryKey: ['admin', 'product-settings', selectedProductId, 'credit_team_emails'],
    queryFn: async () => {
      const response = await api.get(
        `/admin/products/${selectedProductId}/settings/credit_team_emails`
      );
      return response.data;
    },
    enabled: selectedProductId !== '',
  });
  
  // Update email list when settings load
  useEffect(() => {
    if (settingData?.value) {
      try {
        const emails = JSON.parse(settingData.value);
        setEmailList(Array.isArray(emails) ? emails : []);
      } catch {
        setEmailList([]);
      }
    } else {
      setEmailList([]);
    }
  }, [settingData]);
  
  // Save mutation
  const saveMutation = useMutation({
    mutationFn: async (emails: string[]) => {
      const response = await api.put(
        `/admin/products/${selectedProductId}/settings/credit_team_emails`,
        { value: JSON.stringify(emails) }
      );
      return response.data;
    },
    onSuccess: () => {
      setSuccess('Credit team emails saved successfully');
      setError(null);
      queryClient.invalidateQueries({
        queryKey: ['admin', 'product-settings', selectedProductId, 'credit_team_emails'],
      });
    },
    onError: (err: any) => {
      setError(err.response?.data?.message || 'Failed to save settings');
      setSuccess(null);
    },
  });
  
  const handleAddEmail = () => {
    const trimmed = newEmail.trim();
    if (!trimmed) {
      setError('Email address cannot be empty');
      return;
    }
    
    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(trimmed)) {
      setError('Invalid email format');
      return;
    }
    
    if (emailList.includes(trimmed)) {
      setError('Email already in list');
      return;
    }
    
    setEmailList([...emailList, trimmed]);
    setNewEmail('');
    setError(null);
    setSuccess(null);
  };
  
  const handleRemoveEmail = (email: string) => {
    setEmailList(emailList.filter(e => e !== email));
    setSuccess(null);
  };
  
  const handleSave = () => {
    if (emailList.length === 0) {
      setError('At least one email address is required');
      return;
    }
    saveMutation.mutate(emailList);
  };
  
  return (
    <Container maxWidth="md" sx={{ py: 4 }}>
      <Paper sx={{ p: 3 }}>
        <Typography variant="h4" gutterBottom>
          Product Settings
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          Configure credit team email notifications per product
        </Typography>
        
        {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
        {success && <Alert severity="success" sx={{ mb: 2 }} onClose={() => setSuccess(null)}>{success}</Alert>}
        
        {loadingProducts ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress />
          </Box>
        ) : (
          <>
            <FormControl fullWidth sx={{ mb: 3 }}>
              <InputLabel>Select Product</InputLabel>
              <Select
                value={selectedProductId}
                onChange={(e) => {
                  setSelectedProductId(e.target.value as number);
                  setError(null);
                  setSuccess(null);
                }}
                label="Select Product"
              >
                <MenuItem value="">-- Select Product --</MenuItem>
                {products?.map((product: any) => (
                  <MenuItem key={product.id} value={product.id}>
                    {product.name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            
            {selectedProductId !== '' && (
              <>
                <Divider sx={{ my: 3 }} />
                
                <Typography variant="h6" gutterBottom>
                  Credit Team Email Addresses
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  These email addresses will receive notifications when applications enter credit review.
                </Typography>
                
                {loadingSettings ? (
                  <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}>
                    <CircularProgress size={24} />
                  </Box>
                ) : (
                  <>
                    <Box sx={{ display: 'flex', gap: 1, mb: 2 }}>
                      <TextField
                        fullWidth
                        label="Add Email Address"
                        value={newEmail}
                        onChange={(e) => setNewEmail(e.target.value)}
                        onKeyPress={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddEmail();
                          }
                        }}
                        placeholder="email@nedbank.com.na"
                        size="small"
                      />
                      <Button
                        variant="contained"
                        startIcon={<AddIcon />}
                        onClick={handleAddEmail}
                        sx={{ minWidth: 100 }}
                      >
                        Add
                      </Button>
                    </Box>
                    
                    {emailList.length > 0 ? (
                      <>
                        <List sx={{ bgcolor: 'background.paper', borderRadius: 1, border: 1, borderColor: 'divider' }}>
                          {emailList.map((email) => (
                            <ListItem
                              key={email}
                              secondaryAction={
                                <IconButton
                                  edge="end"
                                  aria-label="delete"
                                  onClick={() => handleRemoveEmail(email)}
                                  color="error"
                                >
                                  <DeleteIcon />
                                </IconButton>
                              }
                            >
                              <ListItemText primary={email} />
                            </ListItem>
                          ))}
                        </List>
                        
                        <Box sx={{ mt: 3, display: 'flex', justifyContent: 'flex-end', gap: 2 }}>
                          <Button
                            variant="outlined"
                            onClick={() => {
                              if (settingData?.value) {
                                try {
                                  const emails = JSON.parse(settingData.value);
                                  setEmailList(Array.isArray(emails) ? emails : []);
                                } catch {
                                  setEmailList([]);
                                }
                              } else {
                                setEmailList([]);
                              }
                              setSuccess(null);
                              setError(null);
                            }}
                          >
                            Reset
                          </Button>
                          <Button
                            variant="contained"
                            color="primary"
                            onClick={handleSave}
                            disabled={saveMutation.isPending}
                          >
                            {saveMutation.isPending ? 'Saving...' : 'Save Email List'}
                          </Button>
                        </Box>
                      </>
                    ) : (
                      <Alert severity="info">
                        No email addresses configured. Add at least one email to receive credit team notifications.
                      </Alert>
                    )}
                  </>
                )}
              </>
            )}
          </>
        )}
      </Paper>
    </Container>
  );
}
