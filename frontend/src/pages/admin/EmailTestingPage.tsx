import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { AdminApi } from '../../lib/api';
import AdminLayout from '../../components/AdminLayout';
import {
  Box,
  Typography,
  Paper,
  Stack,
  TextField,
  Button,
  Alert,
  Chip,
  CircularProgress,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Tooltip,
  Divider,
} from '@mui/material';
import {
  ExpandMore as ExpandMoreIcon,
  Send as SendIcon,
  CheckCircle as CheckCircleIcon,
  Error as ErrorIcon,
  Email as EmailIcon,
} from '@mui/icons-material';

interface Scenario {
  scenario: string;
  category: string;
  label: string;
  description: string;
}

interface ScenarioTestResult {
  ok: boolean;
  sentAt?: string;
  error?: string;
}

const CATEGORY_ORDER = [
  'Authentication',
  'Profile',
  'KYC',
  'Applications',
  'Internal / Ops',
  'Income Verification',
  'Data Rights (POPIA)',
  'Demo',
];

export default function EmailTestingPage() {
  const [globalEmail, setGlobalEmail] = useState('');
  const [perScenarioEmail, setPerScenarioEmail] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, ScenarioTestResult>>({});
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [pageError, setPageError] = useState<string | null>(null);

  // Custom email state
  const [customTo, setCustomTo] = useState('');
  const [customSubject, setCustomSubject] = useState('');
  const [customHtml, setCustomHtml] = useState('');
  const [customText, setCustomText] = useState('');
  const [customCc, setCustomCc] = useState('');
  const [customBcc, setCustomBcc] = useState('');
  const [customSending, setCustomSending] = useState(false);
  const [customResult, setCustomResult] = useState<{ ok: boolean; message?: string } | null>(null);

  const handleSendCustom = async () => {
    const to = customTo.trim();
    if (!to || !customSubject.trim() || !customHtml.trim()) {
      setCustomResult({ ok: false, message: 'To, Subject, and HTML Body are required.' });
      return;
    }
    setCustomSending(true);
    setCustomResult(null);
    try {
      const cc = customCc.trim() ? customCc.split(',').map(e => e.trim()).filter(Boolean) : undefined;
      const bcc = customBcc.trim() ? customBcc.split(',').map(e => e.trim()).filter(Boolean) : undefined;
      const { data } = await AdminApi.sendCustomEmailTest({
        to,
        subject: customSubject.trim(),
        html: customHtml,
        text: customText || undefined,
        cc,
        bcc,
      });
      setCustomResult({ ok: true, message: `Sent at ${data.sentAt}${data.messageId ? ` (ID: ${data.messageId})` : ''}` });
    } catch (err: any) {
      const detail = err?.response?.data?.message || err?.response?.data?.error || String(err?.message || err);
      setCustomResult({ ok: false, message: detail });
    } finally {
      setCustomSending(false);
    }
  };

  const scenariosQuery = useQuery({
    queryKey: ['emailTestScenarios'],
    queryFn: async () => {
      const { data } = await AdminApi.listEmailScenarios();
      return (data.scenarios || []) as Scenario[];
    },
  });

  const sendMutation = useMutation({
    mutationFn: ({ scenario, email }: { scenario: string; email: string }) =>
      AdminApi.sendEmailTest({ scenario, email }),
  });

  const getEmail = (scenario: string) =>
    perScenarioEmail[scenario]?.trim() || globalEmail.trim();

  const handleSend = async (scenario: string) => {
    const email = getEmail(scenario);
    if (!email) {
      setPageError('Enter a target email address (use the global field or the per-scenario field).');
      return;
    }
    setPageError(null);
    setPending(p => ({ ...p, [scenario]: true }));
    setResults(r => {
      const next = { ...r };
      delete next[scenario];
      return next;
    });
    try {
      await sendMutation.mutateAsync({ scenario, email });
      setResults(r => ({ ...r, [scenario]: { ok: true, sentAt: new Date().toISOString() } }));
    } catch (err: any) {
      const detail = err?.response?.data?.error || err?.response?.data?.message || String(err?.message || err);
      setResults(r => ({ ...r, [scenario]: { ok: false, error: detail } }));
    } finally {
      setPending(p => ({ ...p, [scenario]: false }));
    }
  };

  const handleSendAll = async (scenarios: Scenario[]) => {
    for (const s of scenarios) {
      await handleSend(s.scenario);
    }
  };

  const scenarios = scenariosQuery.data ?? [];

  const grouped: Record<string, Scenario[]> = {};
  for (const s of scenarios) {
    if (!grouped[s.category]) grouped[s.category] = [];
    grouped[s.category].push(s);
  }

  const categories = CATEGORY_ORDER.filter(c => grouped[c]);

  const sentCount = Object.values(results).filter(r => r.ok).length;
  const failedCount = Object.values(results).filter(r => !r.ok).length;

  return (
    <AdminLayout>
      <Box>
        <Typography variant="h5" sx={{ fontWeight: 600, mb: 0.5 }}>Email Testing</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Send test emails to any address using real sample data. Requires an active notifications service config.
        </Typography>

        {pageError && <Alert severity="warning" sx={{ mb: 2 }} onClose={() => setPageError(null)}>{pageError}</Alert>}

        {/* Global email + summary */}
        <Paper sx={{ p: 2, mb: 2 }}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems={{ sm: 'flex-end' }}>
            <TextField
              label="Default target email"
              value={globalEmail}
              onChange={e => setGlobalEmail(e.target.value)}
              type="email"
              placeholder="test@example.com"
              helperText="Used for all scenarios unless overridden per-scenario"
              sx={{ flex: 1 }}
              size="small"
            />
            {(sentCount > 0 || failedCount > 0) && (
              <Stack direction="row" spacing={1} alignItems="center">
                {sentCount > 0 && <Chip icon={<CheckCircleIcon />} label={`${sentCount} sent`} color="success" size="small" />}
                {failedCount > 0 && <Chip icon={<ErrorIcon />} label={`${failedCount} failed`} color="error" size="small" />}
              </Stack>
            )}
          </Stack>
        </Paper>

        {/* Custom Email Section */}
        <Paper sx={{ p: 2.5, mb: 3 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1.5 }}>
            <EmailIcon color="primary" />
            <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>Custom Email</Typography>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Send a custom email with raw HTML content via the notifications service endpoint.
          </Typography>

          <Stack spacing={2}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="To"
                value={customTo}
                onChange={e => setCustomTo(e.target.value)}
                type="email"
                placeholder="recipient@example.com"
                size="small"
                required
                sx={{ flex: 1 }}
              />
              <TextField
                label="Subject"
                value={customSubject}
                onChange={e => setCustomSubject(e.target.value)}
                placeholder="Email subject"
                size="small"
                required
                sx={{ flex: 2 }}
              />
            </Stack>

            <TextField
              label="HTML Body"
              value={customHtml}
              onChange={e => setCustomHtml(e.target.value)}
              multiline
              minRows={6}
              maxRows={20}
              placeholder="<h1>Hello</h1><p>Your HTML email content here...</p>"
              size="small"
              required
              InputProps={{ sx: { fontFamily: 'monospace', fontSize: 13 } }}
            />

            <TextField
              label="Text Body (optional fallback)"
              value={customText}
              onChange={e => setCustomText(e.target.value)}
              multiline
              minRows={2}
              maxRows={6}
              placeholder="Plain text fallback for email clients that don't support HTML"
              size="small"
              InputProps={{ sx: { fontFamily: 'monospace', fontSize: 13 } }}
            />

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
              <TextField
                label="CC (comma-separated)"
                value={customCc}
                onChange={e => setCustomCc(e.target.value)}
                placeholder="cc1@example.com, cc2@example.com"
                size="small"
                sx={{ flex: 1 }}
              />
              <TextField
                label="BCC (comma-separated)"
                value={customBcc}
                onChange={e => setCustomBcc(e.target.value)}
                placeholder="bcc@example.com"
                size="small"
                sx={{ flex: 1 }}
              />
            </Stack>

            <Stack direction="row" spacing={2} alignItems="center">
              <Button
                variant="contained"
                startIcon={customSending ? <CircularProgress size={16} color="inherit" /> : <SendIcon />}
                onClick={handleSendCustom}
                disabled={customSending || !customTo.trim() || !customSubject.trim() || !customHtml.trim()}
                sx={{ background: (t) => t.palette.gradients.primary }}
              >
                Send Custom Email
              </Button>
              {customResult && (
                <Alert severity={customResult.ok ? 'success' : 'error'} sx={{ flex: 1, py: 0 }} onClose={() => setCustomResult(null)}>
                  {customResult.message}
                </Alert>
              )}
            </Stack>
          </Stack>
        </Paper>

        <Divider sx={{ mb: 2 }} />
        <Typography variant="subtitle1" sx={{ fontWeight: 600, mb: 1.5 }}>Template-Based Scenarios</Typography>

        {scenariosQuery.isLoading ? (
          <Box sx={{ textAlign: 'center', py: 4 }}><CircularProgress /></Box>
        ) : (
          categories.map(category => {
            const catScenarios = grouped[category] ?? [];
            const catSent = catScenarios.filter(s => results[s.scenario]?.ok).length;
            const catFailed = catScenarios.filter(s => results[s.scenario] && !results[s.scenario]?.ok).length;

            return (
              <Accordion key={category} defaultExpanded sx={{ mb: 1 }}>
                <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                  <Stack direction="row" spacing={1} alignItems="center" sx={{ width: '100%', pr: 1 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 600, flex: 1 }}>{category}</Typography>
                    <Chip label={`${catScenarios.length} scenarios`} size="small" variant="outlined" />
                    {catSent > 0 && <Chip icon={<CheckCircleIcon />} label={catSent} color="success" size="small" />}
                    {catFailed > 0 && <Chip icon={<ErrorIcon />} label={catFailed} color="error" size="small" />}
                    <Tooltip title={`Send all ${category} test emails`}>
                      <Button
                        size="small"
                        variant="outlined"
                        onClick={e => { e.stopPropagation(); handleSendAll(catScenarios); }}
                        disabled={!globalEmail.trim()}
                        sx={{ whiteSpace: 'nowrap' }}
                      >
                        Send all
                      </Button>
                    </Tooltip>
                  </Stack>
                </AccordionSummary>
                <AccordionDetails sx={{ pt: 0 }}>
                  <Stack spacing={1}>
                    {catScenarios.map(s => {
                      const result = results[s.scenario];
                      const isBusy = pending[s.scenario];
                      const email = getEmail(s.scenario);

                      return (
                        <Paper key={s.scenario} variant="outlined" sx={{ p: 1.5 }}>
                          <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} alignItems={{ md: 'center' }}>
                            <Box sx={{ flex: 1, minWidth: 0 }}>
                              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                                <Typography variant="body2" sx={{ fontWeight: 600 }}>{s.label}</Typography>
                                <Chip label={s.scenario} size="small" variant="outlined" sx={{ fontFamily: 'monospace', fontSize: 11 }} />
                                {result?.ok && (
                                  <Chip icon={<CheckCircleIcon />} label="Sent" color="success" size="small" />
                                )}
                                {result && !result.ok && (
                                  <Tooltip title={result.error || 'Unknown error'}>
                                    <Chip icon={<ErrorIcon />} label="Failed" color="error" size="small" />
                                  </Tooltip>
                                )}
                              </Stack>
                              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.25 }}>
                                {s.description}
                              </Typography>
                            </Box>
                            <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
                              <TextField
                                size="small"
                                placeholder={globalEmail || 'override email'}
                                value={perScenarioEmail[s.scenario] ?? ''}
                                onChange={e => setPerScenarioEmail(prev => ({ ...prev, [s.scenario]: e.target.value }))}
                                sx={{ width: 200 }}
                                type="email"
                              />
                              <Button
                                size="small"
                                variant="contained"
                                startIcon={isBusy ? <CircularProgress size={14} color="inherit" /> : <SendIcon />}
                                onClick={() => handleSend(s.scenario)}
                                disabled={isBusy || !email}
                                sx={{ whiteSpace: 'nowrap', background: (t) => t.palette.gradients.primary }}
                              >
                                Send
                              </Button>
                            </Stack>
                          </Stack>
                        </Paper>
                      );
                    })}
                  </Stack>
                </AccordionDetails>
              </Accordion>
            );
          })
        )}
      </Box>
    </AdminLayout>
  );
}
