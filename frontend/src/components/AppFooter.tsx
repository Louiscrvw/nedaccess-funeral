import { Box, Container, Typography, Link, Stack, Divider } from '@mui/material';
import { Security, Email, Phone, LocationOn } from '@mui/icons-material';
import branding from '../branding';

export function AppFooter() {
  return (
    <Box
      component="footer"
      sx={{
        background: (theme) => theme.palette.footer.bg,
        color: (theme) => theme.palette.footer.text,
        py: { xs: 10, md: 12 },
        px: 4,
        position: 'relative',
        zIndex: 2,
      }}
    >
      <Container maxWidth="lg">
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: {
              xs: '1fr',
              md: 'repeat(2, 1fr)',
              lg: 'repeat(4, 1fr)',
            },
            gap: 6,
          }}
        >
          {/* Brand Section */}
          <Box sx={{ mt: { xs: 4, md: 0 } }}>
            <Stack spacing={3}>
              <Stack direction="row" alignItems="center" spacing={2}>
                <Security sx={{ fontSize: 32, color: 'white' }} />
                <Typography
                  variant="h5"
                  sx={{
                    fontWeight: 700,
                    color: (theme) => theme.palette.footer.text,
                  }}
                >
                  {branding.brandName}
                </Typography>
              </Stack>
              <Typography
                variant="body2"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  lineHeight: 1.6,
                  maxWidth: '300px',
                }}
              >
                Seamless identity verification for modern businesses. Secure, reliable, and compliant solutions that scale with your business needs.
              </Typography>
            </Stack>
          </Box>

          {/* Quick Links */}
          <Box sx={{ mt: { xs: 4, md: 0 } }}>
            <Typography
              variant="h6"
              sx={{
                fontWeight: 600,
                color: (theme) => theme.palette.footer.text,
                fontSize: '1.125rem',
                mb: 3,
              }}
            >
              Quick Links
            </Typography>
            <Stack spacing={1}>
              <Link
                href="/products"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: (theme) => theme.palette.paytoday.accent,
                  },
                }}
              >
                Browse Products
              </Link>
              <Link
                href="/kyc"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: (theme) => theme.palette.paytoday.accent,
                  },
                }}
              >
                KYC Verification
              </Link>
              <Link
                href="/privacy"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: (theme) => theme.palette.paytoday.accent,
                  },
                }}
              >
                Privacy Policy
              </Link>
            </Stack>
          </Box>

          {/* Services */}
          <Box sx={{ mt: { xs: 4, md: 0 } }}>
            <Typography
              variant="h6"
              sx={{
                fontWeight: 600,
                color: (theme) => theme.palette.footer.text,
                fontSize: '1.125rem',
                mb: 3,
              }}
            >
              Services
            </Typography>
            <Stack spacing={1}>
              <Link
                href="/kyc"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: (theme) => theme.palette.paytoday.accent,
                  },
                }}
              >
                Identity Verification
              </Link>
              <Link
                href="/applications"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: (theme) => theme.palette.paytoday.accent,
                  },
                }}
              >
                Application Processing
              </Link>
              <Link
                href="/admin"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: (theme) => theme.palette.paytoday.accent,
                  },
                }}
              >
                Admin Portal
              </Link>
              <Link
                href="/reports"
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: { xs: '0.875rem', md: '1rem' },
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: (theme) => theme.palette.paytoday.accent,
                  },
                }}
              >
                Analytics & Reports
              </Link>
            </Stack>
          </Box>

          {/* Contact Info */}
          <Box sx={{ mt: { xs: 4, md: 0 } }}>
            <Typography
              variant="h6"
              sx={{
                fontWeight: 600,
                color: (theme) => theme.palette.footer.text,
                fontSize: '1.125rem',
                mb: 3,
              }}
            >
              Contact Info
            </Typography>
            <Stack spacing={2}>
              <Stack direction="row" alignItems="center" spacing={2}>
                <Email sx={{ fontSize: 16, color: (theme) => theme.palette.footer.muted, flexShrink: 0 }} />
                <Typography
                  sx={{
                    color: (theme) => theme.palette.footer.muted,
                    fontSize: { xs: '0.875rem', md: '1rem' },
                  }}
                >
                {branding.supportEmail}
                </Typography>
              </Stack>
              <Stack direction="row" alignItems="center" spacing={2}>
                <Phone sx={{ fontSize: 16, color: (theme) => theme.palette.footer.muted, flexShrink: 0 }} />
                <Typography
                  sx={{
                    color: (theme) => theme.palette.footer.muted,
                    fontSize: { xs: '0.875rem', md: '1rem' },
                  }}
                >
                  +264814578396
                </Typography>
              </Stack>
              <Stack direction="row" alignItems="center" spacing={2}>
                <Phone sx={{ fontSize: 16, color: (theme) => theme.palette.footer.muted, flexShrink: 0 }} />
                <Typography
                  sx={{
                    color: (theme) => theme.palette.footer.muted,
                    fontSize: { xs: '0.875rem', md: '1rem' },
                  }}
                >
                  +264818162280
                </Typography>
              </Stack>
              <Stack direction="row" alignItems="center" spacing={2}>
                <LocationOn sx={{ fontSize: 16, color: (theme) => theme.palette.footer.muted, flexShrink: 0 }} />
                <Typography
                  sx={{
                    color: (theme) => theme.palette.footer.muted,
                    fontSize: { xs: '0.875rem', md: '1rem' },
                  }}
                >
                  Windhoek, Namibia
                </Typography>
              </Stack>
            </Stack>
          </Box>
        </Box>

        {/* Bottom Section */}
        <Divider sx={{ mt: 4, pt: 4, borderColor: (theme) => theme.palette.footer.divider }} />
        <Box
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', md: 'row' },
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <Box sx={{ mb: { xs: 4, md: 0 } }}>
            <Box
              component="img"
              src={branding.assetPaths.footerLogo}
              alt={`${branding.brandName} Footer Logo`}
              sx={{
                height: { xs: 32, md: 40 },
                width: 'auto',
              }}
            />
          </Box>
          <Typography
            sx={{
              color: (theme) => theme.palette.footer.muted,
              fontSize: { xs: '0.75rem', md: '0.875rem' },
            }}
          >
            (c) {new Date().getFullYear()} {branding.brandName}. All rights reserved.
          </Typography>
        </Box>
      </Container>
    </Box>
  );
}