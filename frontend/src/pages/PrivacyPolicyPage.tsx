import { Box, Container, Typography, Paper, Link } from '@mui/material';
import { AppHeader } from '../components/AppHeader';
import { AppFooter } from '../components/AppFooter';

export function PrivacyPolicyPage() {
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
              Privacy Policy
            </Typography>
            <Box sx={{ '& > *:not(:last-child)': { mb: 3 } }}>
              <Typography variant="body2" sx={{ fontStyle: 'italic', color: 'text.secondary' }}>
                Effective Date: 29 January 2025<br />
                Version: 2025-01-29
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                Introduction
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                At NedAccess, we are committed to protecting your privacy and ensuring a safe online experience. As part of Nedbank Namibia, we provide digital identity verification, Know Your Customer (KYC) services, and application processing for financial products. This Privacy Policy outlines the information we collect, how it is used, and the measures we take to safeguard your personal data.
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                This privacy notice applies to all users of our NedAccess platform, including our website and mobile application, which are used to complete identity verification, submit financial product applications, and access related services. It is important that you read this privacy notice carefully before submitting any personal information. By submitting your personal information to NedAccess, you consent to the processing of your personal information as set out in this privacy notice.
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                The provisions of this privacy notice are subject to mandatory, unalterable provisions of applicable laws, including Namibian data protection legislation.
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8, fontWeight: 500 }}>
                Please do not submit any personal information to NedAccess if you do not agree to any of the provisions of this privacy notice. If you do not consent to the provisions of this privacy notice, or parts of the privacy notice, NedAccess may not be able to provide its identity verification and application processing services to you.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                1. What is Personal Information?
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                Personal information is data that can be used to identify you, information you share with us, information we gather during identity verification and application processing, and information about your relationship with Nedbank Namibia. This information includes:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Your full name, date of birth, gender, and nationality</li>
                <li>Your marital status and family information</li>
                <li>Identity documents (ID card, passport, driver's license)</li>
                <li>Biometric information (facial recognition, liveness detection, fingerprints)</li>
                <li>Residential address and proof of residence documents</li>
                <li>Contact information (email address, phone number, physical address)</li>
                <li>Financial information (income, employment details, bank statements)</li>
                <li>Employment history and occupation</li>
                <li>Bank account details and transaction information</li>
                <li>Device information (IP address, device identifiers, operating system, browser type)</li>
                <li>Documents uploaded for verification (utility bills, payslips, bank statements)</li>
                <li>Application data for financial products (loan applications, insurance applications)</li>
                <li>Communication records between you and NedAccess or Nedbank</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                2. Information We Collect
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                When you use NedAccess, we collect the following types of information:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>Personal Information:</strong> When you register or complete identity verification, we collect your name, date of birth, ID number, contact details, and other identifying information.</li>
                <li><strong>Identity Verification Data:</strong> We collect copies of your identity documents, selfie photos, liveness detection videos, and biometric data to verify your identity.</li>
                <li><strong>Financial Information:</strong> For loan and product applications, we collect employment details, income information, bank statements, and related financial documents.</li>
                <li><strong>Document Scans:</strong> We process uploaded documents using Optical Character Recognition (OCR) to extract relevant information automatically.</li>
                <li><strong>Application Data:</strong> Details of your applications for financial products, including answers to application questions and supporting documentation.</li>
                <li><strong>Device and Usage Information:</strong> We collect information about your device, IP address, browser type, and how you interact with our platform.</li>
                <li><strong>Cookies and Tracking Technologies:</strong> We use cookies to remember your login session, preferences, and to improve user experience.</li>
                <li><strong>Communication Records:</strong> We record and monitor communications for quality assurance, training, and security purposes.</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                3. Why We Collect and Process Your Information
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                To provide identity verification, KYC services, and financial product application processing, we need to collect, use, and store personal information so we can:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Verify your identity and prevent fraud</li>
                <li>Comply with Know Your Customer (KYC) and Anti-Money Laundering (AML) regulations</li>
                <li>Create and manage your user account</li>
                <li>Process applications for financial products and services</li>
                <li>Assess creditworthiness and verify income information</li>
                <li>Communicate with you about your applications and services</li>
                <li>Detect and prevent fraudulent activities</li>
                <li>Meet regulatory and legal requirements</li>
                <li>Improve our services and user experience</li>
                <li>Provide customer support and respond to inquiries</li>
                <li>Conduct risk assessments and credit checks</li>
                <li>Generate certificates and confirmation documents</li>
                <li>Monitor and analyze service usage for quality improvement</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8, fontWeight: 500 }}>
                It is your right to refuse to provide personal information, but this refusal will prevent us from providing identity verification and application processing services to you. We collect only information that is necessary and relevant to the services we provide.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                4. How We Collect Your Personal Information
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Directly from you when you register, upload documents, or submit applications</li>
                <li>From your device when you use our website or mobile application</li>
                <li>From identity documents you submit for verification</li>
                <li>Through biometric verification (facial recognition, liveness detection)</li>
                <li>From third-party verification services (credit bureaus, identity verification providers)</li>
                <li>Through OCR processing of your uploaded documents</li>
                <li>From Nedbank Namibia systems and databases</li>
                <li>From other financial institutions when processing applications</li>
                <li>Through fraud prevention agencies and security services</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                5. Where We Process Your Personal Information
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                Your information is processed on NedAccess servers located in secure data centers. We use cloud services and third-party providers to ensure reliable and secure service delivery.
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                Personal information, including biometric data and document scans, is uploaded to secure NedAccess servers for verification and processing. Your acceptance of this Privacy Policy permits NedAccess to transfer and process this data, enabling us to efficiently and accurately deliver identity verification and application services.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                6. How We Use Your Information
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We use the information we collect for the following purposes:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>To verify your identity and complete KYC checks</li>
                <li>To process applications for loans, insurance, and other financial products</li>
                <li>To assess creditworthiness and verify income</li>
                <li>To detect and prevent fraud, money laundering, and other financial crimes</li>
                <li>To communicate with you about your applications and account</li>
                <li>To comply with legal and regulatory obligations</li>
                <li>To improve our services and develop new features</li>
                <li>To provide customer support</li>
                <li>To generate certificates and official documents</li>
                <li>To conduct security assessments and risk management</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                7. How We Share Your Information
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We may share your information with third parties in the following circumstances:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>Nedbank Namibia:</strong> As our parent organization, we share information with Nedbank for product processing, credit decisions, and service delivery.</li>
                <li><strong>Identity Verification Providers:</strong> We use third-party services (including AWS Rekognition for facial recognition and liveness detection) to verify identity documents and biometric data.</li>
                <li><strong>Credit Bureaus:</strong> We may share information with credit bureaus for credit assessment purposes.</li>
                <li><strong>Fraud Prevention Agencies:</strong> To detect and prevent fraud and financial crime.</li>
                <li><strong>Document Processing Services:</strong> We use OCR services (including AWS Textract) to extract information from uploaded documents.</li>
                <li><strong>Cloud Service Providers:</strong> We use secure cloud storage for data processing and storage.</li>
                <li><strong>Legal Requirements:</strong> We disclose information when required by law, court order, or regulatory authorities.</li>
                <li><strong>Business Transfers:</strong> In the event of a merger, acquisition, or sale of assets, your information may be transferred as part of the transaction.</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                8. Data Security
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We take the security of your personal data very seriously:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>All data is encrypted both in transit (using HTTPS/TLS) and at rest</li>
                <li>Biometric data and sensitive documents are handled with the highest security standards</li>
                <li>Access to personal information is restricted to authorized personnel only</li>
                <li>We use industry-standard security measures including firewalls, intrusion detection, and regular security audits</li>
                <li>All authentication sessions use secure, encrypted connections</li>
                <li>We implement multi-factor authentication where appropriate</li>
                <li>Regular security assessments and penetration testing are conducted</li>
                <li>All employees and contractors are bound by confidentiality agreements</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                9. Your Rights and Choices
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                Under applicable data protection laws, you have the right to:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li><strong>Right to Access:</strong> Request a copy of all your personal data. You can request a data export through your account settings or by contacting us.</li>
                <li><strong>Right to Rectification:</strong> Correct or update any inaccurate information through your profile settings or by contacting us.</li>
                <li><strong>Right to Erasure:</strong> Request deletion of your account and personal data (subject to legal retention requirements). You can delete your account through the account deletion page in your settings.</li>
                <li><strong>Right to Data Portability:</strong> Receive your data in a structured, machine-readable format. Use the data export feature in your account settings.</li>
                <li><strong>Right to Object:</strong> Object to certain processing activities, such as marketing communications. Manage your preferences in your account settings.</li>
                <li><strong>Right to Restrict Processing:</strong> Request that we limit how we process your data in certain circumstances.</li>
                <li><strong>Right to Withdraw Consent:</strong> Withdraw consent for data processing (where consent is the legal basis) at any time through your privacy settings.</li>
                <li><strong>Right to Lodge a Complaint:</strong> File a complaint with the relevant data protection authority if you believe your rights have been violated.</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                <strong>How to Exercise Your Rights:</strong>
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Access your data: Visit <Link href="/data-export" sx={{ color: 'primary.main' }}>Data Export</Link> page to request a copy</li>
                <li>Delete your account: Visit <Link href="/account-deletion" sx={{ color: 'primary.main' }}>Account Deletion</Link> page</li>
                <li>Manage consents: Visit your Privacy Settings (coming soon)</li>
                <li>Contact us: Email support@nedbank.com.na or use the contact details provided at the end of this policy</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We will respond to your request within 30 days as required by law.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                10. Data Retention
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We retain your personal information only for as long as necessary for the purposes described in this policy, or as required by law. Specific retention periods include:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Identity verification records: 5 years from account closure (as required by AML/KYC regulations)</li>
                <li>Application records: 7 years (as required by financial services regulations)</li>
                <li>Transaction records: 7 years (as required by tax legislation)</li>
                <li>Communication records: 3-5 years for quality and dispute resolution purposes</li>
                <li>Biometric data: Retained only as long as your account is active, unless required by law</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                If we need to keep your personal information for historical, statistical, or research purposes, we will do so with appropriate safeguards to prevent the records from being used for any other purpose.
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We will take all reasonable steps to destroy or de-identify personal information when it is no longer required, subject to regulatory obligations.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                11. Third-Party Links
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                NedAccess may contain links to third-party websites or services, including Nedbank's main website. We are not responsible for the privacy practices of those third parties. We encourage you to review their privacy policies before providing any personal information.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                12. Permissions Requested by the App
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                To provide secure and efficient identity verification services, our mobile application may request the following permissions:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>Camera Access:</strong> Required to capture selfie photos, liveness detection videos, and scan identity documents and supporting documents.</li>
                <li><strong>Photo Library Access:</strong> Allows you to upload existing photos of documents from your device's photo library.</li>
                <li><strong>Biometric Authentication:</strong> Used for secure login using fingerprint or facial recognition (data stored locally on your device only).</li>
                <li><strong>Location Services:</strong> May be used for fraud prevention and to comply with regulatory requirements (optional).</li>
                <li><strong>Push Notifications:</strong> To inform you about application status updates, verification results, and important security alerts.</li>
                <li><strong>Storage Access:</strong> To temporarily store documents and photos before secure upload to our servers.</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                13. How We Use Data Collected from Permissions
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>Camera and Photos:</strong> Used exclusively for capturing and uploading identity documents and verification photos. These images are encrypted during transmission and storage.</li>
                <li><strong>Biometric Authentication:</strong> Used only for secure login. Biometric data is stored locally on your device and never transmitted to our servers.</li>
                <li><strong>Notifications:</strong> Used to keep you informed about your verification status, application progress, security alerts, and important updates. You can manage notifications in your device settings.</li>
                <li><strong>Location:</strong> If enabled, location data may be used for fraud detection and regulatory compliance. This is optional and you can disable it at any time.</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                14. Sharing of Data with Third-Party Service Providers
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We share data with third-party service providers only as necessary to deliver our services:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>AWS (Amazon Web Services):</strong> For cloud storage, OCR processing (Textract), and facial recognition/liveness detection (Rekognition).</li>
                <li><strong>Identity Verification Services:</strong> To validate identity documents and prevent fraud.</li>
                <li><strong>Credit Bureaus:</strong> For credit checks when processing loan applications.</li>
                <li><strong>Nedbank Systems:</strong> For processing financial product applications and credit decisions.</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                All third-party service providers are required to maintain appropriate security measures and use your data only for the purposes we specify. We do not sell your personal information to third parties.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                14.1. AWS Data Processing Disclosure
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                <strong>Amazon Web Services (AWS) Processing:</strong> We use AWS services for critical functions including:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1.5, lineHeight: 1.8 } }}>
                <li><strong>AWS Textract:</strong> Optical Character Recognition (OCR) to extract text and data from identity documents, bank statements, and payslips</li>
                <li><strong>AWS Rekognition:</strong> Facial recognition and liveness detection to verify your identity by comparing your selfie with your ID document photo</li>
                <li><strong>AWS S3:</strong> Secure cloud storage for temporary document storage during processing</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                <strong>Data Location:</strong> Your data may be processed in AWS data centers located in:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>United States (us-east-1 region) - Default for non-EU users</li>
                <li>European Union (eu-west-1 or eu-central-1 regions) - For EU users when configured</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                <strong>Data Processing Agreement:</strong> We have a Data Processing Agreement (DPA) with AWS that ensures:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Your data is processed only for the purposes we specify</li>
                <li>AWS implements appropriate technical and organizational measures to protect your data</li>
                <li>AWS complies with applicable data protection laws including GDPR</li>
                <li>Your data is not used by AWS for their own purposes</li>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mb: 2 }}>
                <strong>Your Consent:</strong> By using our services, you consent to the processing of your biometric data and documents by AWS as described above. 
                You can withdraw this consent at any time, but this may limit your ability to use certain features of our service.
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                For more information about AWS's privacy practices, please visit:{' '}
                <Link href="https://aws.amazon.com/privacy/" target="_blank" rel="noopener noreferrer" sx={{ color: 'primary.main' }}>
                  AWS Privacy Policy
                </Link>
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                15. How We Protect Your Information
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We implement comprehensive security measures to protect your personal information:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>End-to-end encryption for all data transmission</li>
                <li>Encrypted storage for all sensitive data at rest</li>
                <li>Secure authentication using industry-standard protocols</li>
                <li>Regular security audits and vulnerability assessments</li>
                <li>Access controls and monitoring of all system access</li>
                <li>Employee training on data protection and security</li>
                <li>Incident response procedures for security breaches</li>
                <li>Compliance with international information security standards</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                16. Your Choices on Permissions
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                You have full control over the permissions granted to NedAccess. You can disable or revoke permissions at any time through your device settings. However, please note:
              </Typography>
              <Box component="ul" sx={{ pl: 3, '& li': { mb: 1, lineHeight: 1.8 } }}>
                <li>Disabling camera access will prevent identity verification and document uploads</li>
                <li>Disabling notifications means you won't receive important status updates</li>
                <li>Some features may not function properly if certain permissions are revoked</li>
                <li>Essential permissions (camera, photos) are required to use identity verification services</li>
              </Box>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                17. Children's Privacy
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                NedAccess is not intended for use by individuals under the age of 18. We do not knowingly collect personal information from children. If we become aware that we have collected information from a child under 18, we will take steps to delete such information.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                18. International Data Transfers
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                Your personal information may be transferred to and processed in countries outside Namibia, including to servers and service providers located in other jurisdictions. When we transfer data internationally, we ensure appropriate safeguards are in place to protect your information in accordance with this Privacy Policy and applicable data protection laws.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                19. Changes to This Privacy Policy
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                We may update this Privacy Policy from time to time to reflect changes in our practices, technology, legal requirements, or other factors. Any changes will be posted on this page with an updated "Effective Date." We encourage you to review this policy periodically to stay informed about how we protect your information.
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                If we make material changes to this Privacy Policy, we will notify you through the NedAccess platform or by email.
              </Typography>

              <Typography variant="h5" sx={{ fontWeight: 600, mt: 4, mb: 2 }}>
                20. Contact Us
              </Typography>
              <Typography variant="body1" sx={{ lineHeight: 1.8 }}>
                If you have any questions, concerns, or requests regarding this Privacy Policy or our data practices, please contact us at:
              </Typography>
              <Box sx={{ mt: 2, p: 2, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Typography variant="body1" sx={{ mb: 1 }}><strong>Email:</strong> support@nedbank.com.na</Typography>
                <Typography variant="body1" sx={{ mb: 1 }}><strong>Phone:</strong> +264 61 299 1111</Typography>
                <Typography variant="body1"><strong>Address:</strong> Nedbank Namibia, 12-20 Dr Frans Indongo Street, Windhoek, Namibia</Typography>
              </Box>
              <Typography variant="body1" sx={{ lineHeight: 1.8, mt: 3, fontStyle: 'italic' }}>
                By using NedAccess, you acknowledge that you have read, understood, and agree to be bound by this Privacy Policy.
              </Typography>
            </Box>
          </Paper>
        </Container>
      </Box>
      <AppFooter />
    </Box>
  );
}

export default PrivacyPolicyPage;

