import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  CircularProgress,
  Divider,
  Fade,
  FormControlLabel,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import CalculateOutlinedIcon from '@mui/icons-material/CalculateOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';

interface ReviewQuoteSectionProps {
  formData: Record<string, any>;
  sectionDataMap: Record<string, any[]>;
  funeralQuoteLoading: boolean;
  funeralQuoteError: string | null;
  funeralQuoteIsTimeout?: boolean;
  onFieldChange: (key: string, value: any) => void;
  onRetryQuote?: () => void;
  productKey?: string;
}

const COVER_PLAN_LABELS: Record<string, string> = {
  myself: 'Myself only',
  myself_and_dependants: 'Myself & Dependants',
  dependants_only: 'Dependants only',
};

const FIXED_PACKAGE_LABELS: Record<string, string> = {
  individual_30k: 'Individual — N$30 000 cover',
  family_package: 'Family Package — N$30 000 cover',
};

const LOADING_MESSAGES = [
  'Consulting with Nedbank...',
  'Tallying up your cover amounts...',
  'Checking your dependants...',
  'Calculating rider benefits...',
  'Running the premium maths...',
  'Verifying policy details...',
  'Almost there — hang tight...',
  'Dotting the i\'s and crossing the t\'s...',
];

function QuoteLoadingOverlay() {
  const [msgIndex, setMsgIndex] = useState(0);
  const [fadeIn, setFadeIn] = useState(true);

  useEffect(() => {
    const cycle = setInterval(() => {
      setFadeIn(false);
      setTimeout(() => {
        setMsgIndex((i) => (i + 1) % LOADING_MESSAGES.length);
        setFadeIn(true);
      }, 350);
    }, 2200);
    return () => clearInterval(cycle);
  }, []);

  return (
    <Box
      sx={{
        py: 5,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 2.5,
      }}
    >
      <Box sx={{ position: 'relative', display: 'inline-flex' }}>
        <CircularProgress size={56} thickness={3} color="primary" />
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <CalculateOutlinedIcon fontSize="small" color="primary" />
        </Box>
      </Box>

      <Fade in={fadeIn} timeout={300}>
        <Typography
          variant="body2"
          color="text.secondary"
          fontWeight={500}
          sx={{ textAlign: 'center', minHeight: 22 }}
        >
          {LOADING_MESSAGES[msgIndex]}
        </Typography>
      </Fade>

      <Typography variant="caption" color="text.disabled">
        This usually takes a few seconds
      </Typography>
    </Box>
  );
}

function formatCurrency(value: any): string {
  const n = Number(value);
  if (isNaN(n)) return '—';
  const abs = Math.abs(n);
  const formatted = abs.toLocaleString('en-NA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `(N$ ${formatted})` : `N$ ${formatted}`;
}

const RIDER_LABELS: Record<string, string> = {
  OLI_COVTYPE_FUNFAMSUP:  'Rider — Family Supporter',
  OLI_COVTYPE_FAMCB:      'Rider — Cash Back Benefit',
  OLI_COVTYPE_WAIVERDEATH: 'Rider — Waiver of Premium',
};

const RIDER_COV_TYPES = new Set(Object.keys(RIDER_LABELS));

const RELATIONSHIP_LABELS: Record<string, string> = {
  spouse:          'Spouse',
  child:           'Child',
  parent:          'Parent',
  grandparent:     'Grandparent',
  sibling:         'Sibling',
  cousin:          'Cousin',
  domestic_worker: 'Domestic Worker',
  relatives:       'Relative',
};

function buildDependantIndex(dependants: any[]): {
  regular: any[];
  domestic: any[];
} {
  const regular: any[] = [];
  const domestic: any[] = [];
  for (const dep of dependants ?? []) {
    const rel = String(
      dep?.relationship_to_you ?? dep?.category_all ?? dep?.category ?? ''
    ).toLowerCase();
    if (rel === 'domestic_worker') {
      domestic.push(dep);
    } else {
      regular.push(dep);
    }
  }
  return { regular, domestic };
}

function resolveCoverageLabel(
  cov: { id: string; covType?: string },
  depIndex: { regular: any[]; domestic: any[] },
  familyPackages: Array<{ cover_amount: number; members: any[] }>,
): string {
  const id = cov.id ?? '';
  const covType = cov.covType ?? '';

  if (covType && RIDER_LABELS[covType]) return RIDER_LABELS[covType];
  if (id.toUpperCase() === 'MAINMEMBER') return 'Main Member';

  const depMatch = id.match(/^DEPENDENT(\d+)$/i);
  if (depMatch) {
    const dep = depIndex.regular[Number(depMatch[1]) - 1];
    if (dep?.first_name) {
      const rel = RELATIONSHIP_LABELS[String(dep.relationship_to_you ?? '').toLowerCase()] ?? '';
      return rel ? `${dep.first_name} — ${rel}` : dep.first_name;
    }
    return `Dependent ${depMatch[1]}`;
  }

  const dwMatch = id.match(/^DEPDOMESTICWORKER(\d+)$/i);
  if (dwMatch) {
    const dep = depIndex.domestic[Number(dwMatch[1]) - 1];
    if (dep?.first_name) return `${dep.first_name} — Domestic Worker`;
    return `Domestic Worker ${dwMatch[1]}`;
  }

  const fpMatch = id.match(/^FAMILYPACKAGE(\d+)$/i);
  if (fpMatch) {
    const pkg = familyPackages[Number(fpMatch[1]) - 1];
    if (pkg) {
      const spouseCount = (pkg.members ?? []).filter(
        (m: any) => String(m.relationship_to_you ?? '').toLowerCase() === 'spouse',
      ).length;
      const childCount = (pkg.members ?? []).filter(
        (m: any) => String(m.relationship_to_you ?? '').toLowerCase() === 'child',
      ).length;
      const parts: string[] = [];
      if (spouseCount > 0) parts.push(`${spouseCount} Spouse`);
      if (childCount > 0) parts.push(`${childCount} Child${childCount !== 1 ? 'ren' : ''}`);
      return `Family Package ${fpMatch[1]}${parts.length > 0 ? ` — ${parts.join(', ')}` : ''}`;
    }
    return `Family Package ${fpMatch[1]}`;
  }

  return id || 'Unknown';
}

interface SummaryRowProps {
  label: string;
  value: string;
  bold?: boolean;
  negative?: boolean;
}

function SummaryRow({ label, value, bold, negative }: SummaryRowProps) {
  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        py: 0.5,
      }}
    >
      <Typography
        variant="body2"
        color={bold ? 'text.primary' : 'text.secondary'}
        fontWeight={bold ? 600 : 400}
      >
        {label}
      </Typography>
      <Typography
        variant="body2"
        fontWeight={bold ? 700 : 400}
        color={negative ? 'success.main' : 'text.primary'}
      >
        {negative && value !== '—' ? `−${value}` : value}
      </Typography>
    </Box>
  );
}

export default function ReviewQuoteSection({
  formData,
  sectionDataMap,
  funeralQuoteLoading,
  funeralQuoteError,
  funeralQuoteIsTimeout,
  onFieldChange,
  onRetryQuote,
  productKey,
}: ReviewQuoteSectionProps) {
  const coverPlan: string =
    formData['setup_plan.cover_plan'] ||
    formData['package_selection.package_type'] ||
    '';
  const coverPlanLabel =
    COVER_PLAN_LABELS[coverPlan] ??
    FIXED_PACKAGE_LABELS[coverPlan] ??
    coverPlan;
  const selfCoverAmount = formData['setup_plan.self_cover_amount'];
  const hasSelfCover = coverPlan === 'myself' || coverPlan === 'myself_and_dependants';
  const hasDependants = coverPlan === 'myself_and_dependants' || coverPlan === 'dependants_only';
  const dependantsCount = sectionDataMap?.['dependants']?.length ?? 0;
  const familyPackages: Array<{ cover_amount: number; members: any[] }> =
    (sectionDataMap?.['family_packages'] ?? []) as any[];

  const policyName = formData['review_quote.policy_name'] || 'Build your own (BYO)';
  const trackingId = formData['review_quote.tracking_id'];

  // Premium fields — from formData after useFuneralApi populates them
  const grossPremium    = formData['review_quote.gross_premium'];
  const discountAmount  = formData['review_quote.discount_amount'];
  const discountPct     = formData['review_quote.discount_percentage'];
  const adminFee        = formData['review_quote.admin_fee'];
  const totalPremium    = formData['review_quote.total_premium'];
  const commissionPct   = formData['review_quote.commission_percent'] ?? formData['consultant.commission_percent'];

  const discountLabel = 'Discount';

  const coverages: Array<{ id: string; currentAmt: number; modalPremAmt: number; covType?: string; label?: string }> =
    Array.isArray(formData['review_quote.coverages']) ? formData['review_quote.coverages'] : [];

  const depIndex = buildDependantIndex(sectionDataMap?.['dependants'] ?? []);

  const acceptTcs: boolean = formData['review_quote.accept_tcs'] === true;

  const hasPremiumData = !funeralQuoteLoading && !funeralQuoteError && Number(totalPremium) > 0;

  return (
    <Stack spacing={2}>
      {/* ── Policy details ── */}
      <Card variant="outlined">
        <CardContent>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2 }}>
            <InfoOutlinedIcon fontSize="small" color="primary" />
            <Typography variant="subtitle1" fontWeight={600}>
              Policy details
            </Typography>
          </Box>

          <Stack spacing={0.5}>
            <SummaryRow label="Policy name" value={policyName} />
            {trackingId && (
              <SummaryRow label="Quote reference" value={String(trackingId)} />
            )}
            {coverPlanLabel && (
              <SummaryRow label="Cover plan" value={coverPlanLabel} />
            )}
            {productKey === 'life_cover' && (
              <>
                <SummaryRow
                  label="Death cover"
                  value={formatCurrency(formData['death_cover.death_cover_amount'])}
                />
                {formData['death_cover.add_accidental_death'] && (
                  <SummaryRow
                    label="Accidental Death (Death)"
                    value={formatCurrency(formData['death_cover.accidental_death_cover_amount'])}
                  />
                )}
                {formData['death_cover.add_funeral_rider'] && (
                  <SummaryRow
                    label="Funeral rider"
                    value={formatCurrency(formData['death_cover.funeral_rider_cover_amount'])}
                  />
                )}
                {formData['funeral_main.include_funeral_main'] && (
                  <SummaryRow
                    label="Funeral main"
                    value={formatCurrency(formData['funeral_main.cover_amount'])}
                  />
                )}
                {formData['death_cover.add_grocery'] && (
                  <SummaryRow
                    label="Grocery"
                    value={formatCurrency(formData['death_cover.grocery_cover_amount'])}
                  />
                )}
                {formData['death_cover.add_funeral_family'] && (
                  <SummaryRow
                    label="Funeral Family"
                    value={formatCurrency(formData['funeral_family_cover.cover_amount'])}
                  />
                )}
              </>
            )}
            {hasSelfCover && selfCoverAmount !== undefined && (
              <SummaryRow
                label="Your cover"
                value={formatCurrency(selfCoverAmount)}
              />
            )}
            {hasDependants && (
              <SummaryRow
                label="Dependants covered"
                value={dependantsCount > 0 ? String(dependantsCount) : '—'}
              />
            )}
            {familyPackages.length > 0 && (
              <>
                <SummaryRow
                  label="Family packages"
                  value={`${familyPackages.length} package${familyPackages.length !== 1 ? 's' : ''}`}
                />
                {familyPackages.map((pkg, i) => {
                  const spouseCount = (pkg.members ?? []).filter(
                    (m: any) => m.relationship_to_you?.toLowerCase() === 'spouse',
                  ).length;
                  const childCount = (pkg.members ?? []).filter(
                    (m: any) => m.relationship_to_you?.toLowerCase() === 'child',
                  ).length;
                  const memberParts: string[] = [];
                  if (spouseCount > 0) memberParts.push(`${spouseCount} Spouse`);
                  if (childCount > 0) memberParts.push(`${childCount} Child${childCount !== 1 ? 'ren' : ''}`);
                  return (
                    <SummaryRow
                      key={i}
                      label={`  Package ${i + 1}`}
                      value={`${formatCurrency(pkg.cover_amount)} · ${memberParts.join(', ') || 'No members'}`}
                    />
                  );
                })}
              </>
            )}
          </Stack>
        </CardContent>
      </Card>

      {/* ── Premium breakdown ── */}
      <Card variant="outlined">
        <CardContent>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: funeralQuoteLoading ? 0 : 2 }}>
            <InfoOutlinedIcon fontSize="small" color="primary" />
            <Typography variant="subtitle1" fontWeight={600}>
              Premium breakdown
            </Typography>
          </Box>

          {funeralQuoteLoading ? (
            <QuoteLoadingOverlay />
          ) : funeralQuoteError ? (
            <Box sx={{ py: 2 }}>
              <Alert
                severity="error"
                icon={<ErrorOutlineIcon />}
                sx={{ mb: 1 }}
              >
                <Typography variant="body2" fontWeight={600} gutterBottom>
                  Could not retrieve your quote
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {funeralQuoteError}
                </Typography>
              </Alert>
              {funeralQuoteIsTimeout && onRetryQuote ? (
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<RefreshIcon />}
                  onClick={onRetryQuote}
                  sx={{ mt: 1 }}
                >
                  Try again
                </Button>
              ) : (
                <Typography variant="caption" color="text.secondary">
                  Go back and check your details, then return here to try again.
                </Typography>
              )}
            </Box>
          ) : (
            <>
              {coverages.length > 0 && (
                <>
                  <Typography variant="caption" color="text.secondary" fontWeight={600} sx={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>
                    Cover per member
                  </Typography>
                  <TableContainer sx={{ overflowX: 'auto' }}>
                  <Table size="small" sx={{ mb: 1.5 }}>
                    <TableHead>
                      <TableRow>
                        <TableCell sx={{ py: 0.5, pl: 0, fontWeight: 700, fontSize: '0.75rem', color: 'text.secondary', borderBottom: '1px solid', borderColor: 'divider' }}>
                          Member
                        </TableCell>
                        <TableCell align="right" sx={{ py: 0.5, fontWeight: 700, fontSize: '0.75rem', color: 'text.secondary', borderBottom: '1px solid', borderColor: 'divider' }}>
                          Cover amount
                        </TableCell>
                        <TableCell align="right" sx={{ py: 0.5, pr: 0, fontWeight: 700, fontSize: '0.75rem', color: 'text.secondary', borderBottom: '1px solid', borderColor: 'divider' }}>
                          Monthly premium
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {coverages.map((cov, i) => {
                        const isRider = RIDER_COV_TYPES.has(cov.covType ?? '');
                        const showCover = productKey === 'life_cover' || !isRider;
                        return (
                          <TableRow key={`${cov.id}-${i}`}>
                            <TableCell sx={{ py: 0.5, pl: 0, fontSize: '0.8125rem', borderBottom: 'none' }}>
                              {cov.label || resolveCoverageLabel(cov, depIndex, familyPackages)}
                            </TableCell>
                            <TableCell align="right" sx={{ py: 0.5, fontSize: '0.8125rem', fontVariantNumeric: 'tabular-nums', borderBottom: 'none' }}>
                              {showCover ? formatCurrency(cov.currentAmt) : '—'}
                            </TableCell>
                            <TableCell align="right" sx={{ py: 0.5, pr: 0, fontSize: '0.8125rem', fontVariantNumeric: 'tabular-nums', borderBottom: 'none' }}>
                              {formatCurrency(cov.modalPremAmt)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                  </TableContainer>
                  <Divider sx={{ mb: 1.5 }} />
                </>
              )}
              <Stack spacing={0.5}>
                <SummaryRow
                  label="Gross premium"
                  value={formatCurrency(grossPremium)}
                />
                {Number(discountAmount) > 0 && productKey !== 'funeral_fixed' && (
                  <SummaryRow
                    label={discountLabel}
                    value={formatCurrency(discountAmount)}
                    negative
                  />
                )}
                <SummaryRow
                  label="Policy fee"
                  value={formatCurrency(adminFee)}
                />
                {productKey === 'life_cover' && Number(commissionPct) > 0 && (
                  <SummaryRow
                    label="Commission"
                    value={`${Number(commissionPct)}%`}
                  />
                )}
              </Stack>

              <Divider sx={{ my: 1.5 }} />

              <SummaryRow
                label="Total monthly premium"
                value={formatCurrency(totalPremium)}
                bold
              />
            </>
          )}
        </CardContent>
      </Card>

      {/* ── Confirmation ── */}
      <Card
        variant="outlined"
        sx={{
          borderColor: acceptTcs ? 'success.main' : 'divider',
          transition: 'border-color 0.2s',
        }}
      >
        <CardContent>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, mb: hasPremiumData ? 1 : 0 }}>
            <CheckCircleOutlineIcon
              fontSize="small"
              color={acceptTcs ? 'success' : 'disabled'}
              sx={{ mt: 0.25 }}
            />
            <Typography variant="subtitle1" fontWeight={600}>
              Confirmation
            </Typography>
          </Box>

          {hasPremiumData && (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              Total monthly premium: <strong>{formatCurrency(totalPremium)}</strong>
            </Typography>
          )}

          <FormControlLabel
            control={
              <Checkbox
                checked={acceptTcs}
                disabled={funeralQuoteLoading || !!funeralQuoteError}
                onChange={(e) =>
                  onFieldChange('review_quote.accept_tcs', e.target.checked)
                }
                color="success"
              />
            }
            label={
              <Typography variant="body2">
                Can the client afford the quoted premiums and you have explained the various benefits
              </Typography>
            }
          />
        </CardContent>
      </Card>
    </Stack>
  );
}
