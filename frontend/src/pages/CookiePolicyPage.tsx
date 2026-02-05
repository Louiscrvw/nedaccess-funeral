import { Box, Container, Typography, Paper, Table, TableBody, TableCell, TableContainer, TableHead, TableRow } from '@mui/material';
import { AppHeader } from '../components/AppHeader';
import { AppFooter } from '../components/AppFooter';

export function CookiePolicyPage() {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <AppHeader />
      <Box component="main" sx={{ flex: 1, py: 8 }}>
        <Container maxWidth="md">
          <Paper
            elevation={0}
            sx={{
              p: { xs: 3, md: 5 },
              borderRadius: 2,
              backgroundColor: 'background.paper',
            }}
          >
            <Typography
              variant="h3"
              component="h1"
              sx={{
                fontWeight: 700,
                mb: 4,
                color: 'text.primary',
              }}
            >
              Cookie Policy
            </Typography>
            <Box sx={{ '& > *:not(:last-child)': { mb: 3 } }}>
              <Typography variant="body2" sx={{ fontStyle: 'italic', color: 'text.secondary' }}>
                Effective Date: 29 January 2025
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                Introduction
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                This Cookie Policy explains how NedAccess uses cookies and similar tracking technologies when you visit our website and use our services. It explains what these technologies are and why we use them, as well as your rights to control our use of them.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                What Are Cookies?
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                Cookies are small text files that are placed on your device (computer, tablet, or mobile) when you visit a website. They are widely used to make websites work more efficiently and provide information to the website owners.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                How We Use Cookies
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                We use cookies for the following purposes:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>Essential Cookies:</strong> These cookies are necessary for the website to function properly. They enable core functionality such as security, network management, and accessibility.</li>
                <li><strong>Functional Cookies:</strong> These cookies allow the website to remember choices you make (such as your username, language, or region) and provide enhanced, personalized features.</li>
                <li><strong>Analytics Cookies:</strong> These cookies help us understand how visitors interact with our website by collecting and reporting information anonymously.</li>
                <li><strong>Marketing Cookies:</strong> These cookies are used to deliver advertisements that are relevant to you and your interests.</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                Cookies We Use
              </Typography>
              <TableContainer sx={{ mb: 3 }}>
                <Table>
                  <TableHead>
                    <TableRow>
                      <TableCell sx={{ fontWeight: 600 }}>Cookie Name</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>Category</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>Purpose</TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>Expiration</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    <TableRow>
                      <TableCell>accessToken</TableCell>
                      <TableCell>Essential</TableCell>
                      <TableCell>Stores authentication token for logged-in sessions</TableCell>
                      <TableCell>15 minutes</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>refreshToken</TableCell>
                      <TableCell>Essential</TableCell>
                      <TableCell>Used to refresh the access token when it expires</TableCell>
                      <TableCell>7 days</TableCell>
                    </TableRow>
                    <TableRow>
                      <TableCell>XSRF-TOKEN</TableCell>
                      <TableCell>Essential</TableCell>
                      <TableCell>Protects against Cross-Site Request Forgery (CSRF) attacks</TableCell>
                      <TableCell>Session</TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </TableContainer>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                Third-Party Cookies
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                Currently, we do not use any third-party cookies for analytics or advertising purposes. All cookies used on our website are first-party cookies set by NedAccess.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                Managing Cookies
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                You have the right to accept or reject cookies. Most web browsers automatically accept cookies, but you can usually modify your browser settings to decline cookies if you prefer. However, please note that:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Essential cookies cannot be disabled as they are necessary for the website to function</li>
                <li>Disabling cookies may affect your ability to use certain features of our website</li>
                <li>You can manage your cookie preferences through our cookie consent banner</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                How to Manage Cookies in Your Browser
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                You can control and manage cookies in various ways:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>Browser Settings:</strong> Most browsers allow you to refuse or accept cookies. You can also set your browser to notify you when cookies are being sent.</li>
                <li><strong>Cookie Preferences:</strong> Use our cookie consent banner to customize your preferences for non-essential cookies.</li>
                <li><strong>Privacy Settings:</strong> Visit your account privacy settings to manage cookie preferences.</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                Updates to This Cookie Policy
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We may update this Cookie Policy from time to time to reflect changes in our practices or for other operational, legal, or regulatory reasons. Please revisit this Cookie Policy regularly to stay informed about our use of cookies.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                Contact Us
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                If you have any questions about our use of cookies or this Cookie Policy, please contact us at:
              </Typography>
              <Box sx={{ mt: 2, p: 2, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Typography variant="body1" sx={{ mb: 1 }}><strong>Email:</strong> support@nedbank.com.na</Typography>
                <Typography variant="body1" sx={{ mb: 1 }}><strong>Phone:</strong> +264 61 299 1111</Typography>
                <Typography variant="body1"><strong>Address:</strong> Nedbank Namibia, 12-20 Dr Frans Indongo Street, Windhoek, Namibia</Typography>
              </Box>

              <Typography variant="body1" sx={{ lineHeight: 1.8, mt: 3, fontStyle: 'italic' }}>
                For more information about how we handle your personal data, please see our{' '}
                <Typography component="a" href="/privacy" sx={{ color: 'primary.main', textDecoration: 'none' }}>
                  Privacy Policy
                </Typography>
                .
              </Typography>
            </Box>
          </Paper>
        </Container>
      </Box>
      <AppFooter />
    </Box>
  );
}

export default CookiePolicyPage;
