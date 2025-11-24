import { Box, Container, Typography, Link, Stack, Divider } from '@mui/material';
import { Security } from '@mui/icons-material';
import branding from '../branding';

const footerLinks = {
  product: [
    { label: 'Features', href: '#features' },
    { label: 'Pricing', href: '#pricing' },
    { label: 'API Documentation', href: '#api' },
    { label: 'Integration Guide', href: '#integration' },
  ],
  company: [
    { label: 'About Us', href: '#about' },
    { label: 'Careers', href: '#careers' },
    { label: 'Contact', href: '#contact' },
    { label: 'Blog', href: '#blog' },
  ],
  legal: [
    { label: 'Privacy Policy', href: '#privacy' },
    { label: 'Terms of Service', href: '#terms' },
    { label: 'Security', href: '#security' },
    { label: 'Compliance', href: '#compliance' },
  ],
  support: [
    { label: 'Status', href: '#status' },
    { label: 'Support', href: '#support' },
    { label: 'Community', href: '#community' },
    { label: 'Help Center', href: '#help' },
  ],
};

export function LandingFooter() {
  return (
    <Box
      component="footer"
      sx={{
        background: (theme) => theme.palette.footer.bg,
        borderTop: (theme) => `1px solid ${theme.palette.footer.divider}`,
        py: 8,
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
              sm: 'repeat(2, 1fr)',
              md: '2fr repeat(4, 1fr)',
            },
            gap: 6,
          }}
        >
          {/* Brand Section */}
          <Box>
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
                  lineHeight: 1.6,
                  maxWidth: '300px',
                }}
              >
                Seamless identity verification for modern businesses. Secure, reliable, and compliant solutions that scale with your business needs.
              </Typography>
            </Stack>
          </Box>

          {/* Product Links */}
          <Box>
            <Stack spacing={2}>
              <Typography
                variant="h6"
                sx={{
                  fontWeight: 600,
                  color: (theme) => theme.palette.footer.text,
                  fontSize: '1rem',
                }}
              >
                Product
              </Typography>
              <Stack spacing={1.5}>
                {footerLinks.product.map((link, index) => (
                  <Link
                    key={index}
                    href={link.href}
                    sx={{
                      color: (theme) => theme.palette.footer.muted,
                      textDecoration: 'none',
                      fontSize: '0.875rem',
                      transition: 'color 0.2s ease-in-out',
                      '&:hover': {
                        color: (theme) => theme.palette.footer.text,
                      },
                    }}
                  >
                    {link.label}
                  </Link>
                ))}
              </Stack>
            </Stack>
          </Box>

          {/* Company Links */}
          <Box>
            <Stack spacing={2}>
              <Typography
                variant="h6"
                sx={{
                  fontWeight: 600,
                  color: (theme) => theme.palette.footer.text,
                  fontSize: '1rem',
                }}
              >
                Company
              </Typography>
              <Stack spacing={1.5}>
                {footerLinks.company.map((link, index) => (
                  <Link
                    key={index}
                    href={link.href}
                    sx={{
                      color: (theme) => theme.palette.footer.muted,
                      textDecoration: 'none',
                      fontSize: '0.875rem',
                      transition: 'color 0.2s ease-in-out',
                      '&:hover': {
                        color: (theme) => theme.palette.footer.text,
                      },
                    }}
                  >
                    {link.label}
                  </Link>
                ))}
              </Stack>
            </Stack>
          </Box>

          {/* Legal Links */}
          <Box>
            <Stack spacing={2}>
              <Typography
                variant="h6"
                sx={{
                  fontWeight: 600,
                  color: (theme) => theme.palette.footer.text,
                  fontSize: '1rem',
                }}
              >
                Legal
              </Typography>
              <Stack spacing={1.5}>
                {footerLinks.legal.map((link, index) => (
                  <Link
                    key={index}
                    href={link.href}
                    sx={{
                      color: (theme) => theme.palette.footer.muted,
                      textDecoration: 'none',
                      fontSize: '0.875rem',
                      transition: 'color 0.2s ease-in-out',
                      '&:hover': {
                        color: (theme) => theme.palette.footer.text,
                      },
                    }}
                  >
                    {link.label}
                  </Link>
                ))}
              </Stack>
            </Stack>
          </Box>

          {/* Support Links */}
          <Box>
            <Stack spacing={2}>
              <Typography
                variant="h6"
                sx={{
                  fontWeight: 600,
                  color: (theme) => theme.palette.footer.text,
                  fontSize: '1rem',
                }}
              >
                Support
              </Typography>
              <Stack spacing={1.5}>
                {footerLinks.support.map((link, index) => (
                  <Link
                    key={index}
                    href={link.href}
                    sx={{
                      color: (theme) => theme.palette.footer.muted,
                      textDecoration: 'none',
                      fontSize: '0.875rem',
                      transition: 'color 0.2s ease-in-out',
                      '&:hover': {
                        color: (theme) => theme.palette.footer.text,
                      },
                    }}
                  >
                    {link.label}
                  </Link>
                ))}
              </Stack>
            </Stack>
          </Box>
        </Box>

        {/* Bottom Section */}
        <Divider sx={{ my: 4, borderColor: (theme) => theme.palette.footer.divider }} />
        <Box
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', md: 'row' },
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 2,
          }}
        >
          <Typography
            variant="body2"
            sx={{
              color: (theme) => theme.palette.footer.muted,
              fontSize: '0.875rem',
            }}
          >
            (c) {new Date().getFullYear()} {branding.brandName}. All rights reserved.
          </Typography>
          <Box
            component="img"
            src={branding.assetPaths.footerLogo}
            alt={`${branding.brandName} Footer Logo`}
            sx={{
              height: 24,
              width: 'auto',
              opacity: 0.8,
              '&:hover': {
                opacity: 1,
              },
              transition: 'opacity 0.2s ease-in-out',
            }}
          />
          <Stack
            direction="row"
            spacing={4}
            sx={{
              mt: { xs: 2, md: 0 },
            }}
          >
            {footerLinks.support.slice(0, 3).map((link, index) => (
              <Link
                key={index}
                href={link.href}
                sx={{
                  color: 'text.secondary',
                  textDecoration: 'none',
                  fontSize: '0.875rem',
                  transition: 'color 0.2s ease-in-out',
                  '&:hover': {
                    color: 'primary.main',
                  },
                }}
              >
                {link.label}
              </Link>
            ))}
          </Stack>
        </Box>
      </Container>
    </Box>
  );
}
