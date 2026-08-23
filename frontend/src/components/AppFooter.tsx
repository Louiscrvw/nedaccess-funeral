import { Box, Container, Typography, Link, Stack, alpha, type SxProps, type Theme } from '@mui/material';
import { EmailOutlined, PhoneOutlined, LocationOnOutlined } from '@mui/icons-material';
import branding from '../branding';
import { useCookieConsentContext } from '../contexts/CookieConsentContext';

function ContactItem({
  icon,
  href,
  children,
}: {
  icon: React.ReactNode;
  href?: string;
  children: React.ReactNode;
}) {
  const sx: SxProps<Theme> = {
    display: 'flex',
    alignItems: 'center',
    gap: 1.25,
    color: (t) => t.palette.footer.muted,
    fontSize: '0.875rem',
    lineHeight: 1.5,
    textDecoration: 'none',
    transition: 'color 0.18s',
    '&:hover': { color: (t) => t.palette.footer.text },
  };

  return href ? (
    <Link href={href} sx={sx}>
      <Box sx={{ display: 'flex', flexShrink: 0, opacity: 0.7, '& svg': { fontSize: 15 } }}>
        {icon}
      </Box>
      {children}
    </Link>
  ) : (
    <Box sx={{ ...sx, cursor: 'default' }}>
      <Box sx={{ display: 'flex', flexShrink: 0, opacity: 0.7, '& svg': { fontSize: 15 } }}>
        {icon}
      </Box>
      {children}
    </Box>
  );
}

export function AppFooter() {
  const { openPreferences } = useCookieConsentContext();

  return (
    <Box
      component="footer"
      sx={{
        bgcolor: (t) => t.palette.footer.bg,
        color: (t) => t.palette.footer.text,
        position: 'relative',
        zIndex: 2,
      }}
    >
      <Container maxWidth="lg" sx={{ py: { xs: 5, md: 6 } }}>
        {/* Main row */}
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', md: '1fr auto' },
            gap: { xs: 5, md: 8 },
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
                color: (t) => t.palette.footer.text,
                fontWeight: 700,
                fontSize: '0.7rem',
                letterSpacing: '0.1em',
                textTransform: 'uppercase',
              }}
            >
              Powered by Nedbank Namibia
            </Typography>
            <Typography
              sx={{
                color: (t) => t.palette.footer.muted,
                fontSize: '0.875rem',
                lineHeight: 1.75,
                letterSpacing: 0.1,
              }}
            >
              Seamless identity verification and digital onboarding for modern banking.
              Secure, reliable, and fully compliant.
            </Typography>
          </Stack>

          {/* Contact */}
          <Stack spacing={1.75}>
            <Typography
              sx={{
                color: (t) => alpha(t.palette.footer.muted, 0.75),
                fontSize: '0.7rem',
                fontWeight: 700,
                letterSpacing: 1.4,
                textTransform: 'uppercase',
                mb: 0.5,
              }}
            >
              Get in touch
            </Typography>
            <ContactItem icon={<EmailOutlined />} href={`mailto:${branding.supportEmail}`}>
              {branding.supportEmail}
            </ContactItem>
            <ContactItem icon={<PhoneOutlined />} href="tel:+264814578396">
              +264 814 578 396
            </ContactItem>
            <ContactItem icon={<PhoneOutlined />} href="tel:+264818162280">
              +264 818 162 280
            </ContactItem>
            <ContactItem icon={<LocationOnOutlined />}>
              Windhoek, Namibia
            </ContactItem>
          </Stack>
        </Box>

        {/* Bottom strip */}
        <Box
          sx={{
            mt: { xs: 5, md: 6 },
            pt: 3,
            borderTop: (t) => `1px solid ${alpha(t.palette.footer.muted, 0.2)}`,
            display: 'flex',
            flexDirection: { xs: 'column', sm: 'row' },
            alignItems: { xs: 'flex-start', sm: 'center' },
            justifyContent: 'space-between',
            gap: 2,
          }}
        >
          <Typography sx={{ color: (t) => alpha(t.palette.footer.muted, 0.75), fontSize: '0.78rem' }}>
            © {new Date().getFullYear()} {branding.brandName}. All rights reserved.
          </Typography>

          <Stack direction="row" spacing={3} alignItems="center">
            {[
              { label: 'Privacy Policy', href: '/privacy' },
              { label: 'Cookie Policy', href: '/cookie-policy' },
            ].map(({ label, href }) => (
              <Link
                key={href}
                href={href}
                sx={{
                  color: (t) => t.palette.footer.muted,
                  fontSize: '0.78rem',
                  textDecoration: 'none',
                  letterSpacing: 0.2,
                  transition: 'color 0.18s',
                  '&:hover': { color: (t) => t.palette.footer.text },
                }}
              >
                {label}
              </Link>
            ))}
            <Link
              component="button"
              onClick={openPreferences}
              sx={{
                color: (t) => t.palette.footer.muted,
                fontSize: '0.78rem',
                textDecoration: 'none',
                letterSpacing: 0.2,
                transition: 'color 0.18s',
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                p: 0,
                '&:hover': { color: (t) => t.palette.footer.text },
              }}
            >
              Cookie Preferences
            </Link>
          </Stack>
        </Box>
      </Container>
    </Box>
  );
}
