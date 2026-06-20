import { Box, Container, Typography, Link, Stack } from '@mui/material';
import branding from '../branding';

export function LandingFooter() {
  return (
    <Box
      component="footer"
      sx={{
        background: (theme) => theme.palette.footer.bg,
        borderTop: (theme) => `1px solid ${theme.palette.footer.divider}`,
        py: { xs: 5, md: 8 },
        position: 'relative',
        zIndex: 2,
      }}
    >
      <Container maxWidth="lg">
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr auto' },
            gap: { xs: 4, md: 8 },
            alignItems: 'start',
          }}
        >
          {/* Brand */}
          <Stack spacing={2.5} sx={{ maxWidth: 380 }}>
            <Box
              component="img"
              src={branding.assetPaths.footerLogo}
              alt={branding.brandName}
              sx={{ height: 36, width: 'auto', objectFit: 'contain', objectPosition: 'left' }}
            />
            <Typography
              sx={{
                color: (theme) => theme.palette.footer.muted,
                fontSize: '0.875rem',
                lineHeight: 1.75,
                letterSpacing: 0.1,
              }}
            >
              Seamless identity verification and digital onboarding for modern banking.
              Secure, reliable, and fully compliant.
            </Typography>
          </Stack>

          {/* Legal links */}
          <Stack spacing={1.75}>
            <Typography
              sx={{
                color: 'rgba(255,255,255,0.35)',
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: 1.4,
                textTransform: 'uppercase',
                mb: 0.5,
              }}
            >
              Legal
            </Typography>
            {[
              { label: 'Privacy Policy', href: '/privacy' },
              { label: 'Cookie Policy', href: '/cookie-policy' },
            ].map(({ label, href }) => (
              <Link
                key={href}
                href={href}
                sx={{
                  color: (theme) => theme.palette.footer.muted,
                  textDecoration: 'none',
                  fontSize: '0.875rem',
                  transition: 'color 0.18s',
                  '&:hover': { color: (theme) => theme.palette.footer.text },
                }}
              >
                {label}
              </Link>
            ))}
          </Stack>
        </Box>

        {/* Bottom strip */}
        <Box
          sx={{
            mt: { xs: 4, md: 6 },
            pt: 3,
            borderTop: '1px solid rgba(255,255,255,0.1)',
            display: 'flex',
            flexDirection: { xs: 'column', sm: 'row' },
            alignItems: { xs: 'flex-start', sm: 'center' },
            justifyContent: 'space-between',
            gap: 2,
          }}
        >
          <Typography sx={{ color: 'rgba(255,255,255,0.35)', fontSize: '0.78rem' }}>
            © {new Date().getFullYear()} {branding.brandName}. All rights reserved.
          </Typography>
        </Box>
      </Container>
    </Box>
  );
}
