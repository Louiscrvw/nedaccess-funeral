import { Router } from 'express';
import { audit } from '../services/audit';
import lookups from './lookups';
import forms from './forms';
import formsPrefill from './forms.prefill';
import products from './products';
import appAnswers from './applications.answers';
import appSection from './applications.section';
import appSubmit from './applications.submit';
import appCancel from './applications.cancel';
import appMetadata from './applications.metadata';
import appOffer from './applications.offer';
import appUpdate from './applications.update';
import appSignature from './applications.signature';
import documents from './documents';
import kycLiveness from './kyc.liveness';
import kycMobileHandoff from './kyc.mobileHandoff';
import kycIdentity from './kyc.identity';
import kyc from './kyc';
import appPrefill from './applications.prefill';
import appPayslip from './applications.payslip';
import appBank from './applications.bank';
import appAddress from './applications.address';
import integrations from './integrations';
import admin from './admin';
import adminForms from './admin.forms';
import adminAgentProfiles from './admin.agentProfiles';
import adminDropdowns from './admin.dropdowns';
import uploads from './uploads';
import auth from './auth';
import certificates from './certificates';
import publicVerify from './public.verify';
import downloads from './downloads';
import adminNotifications from './admin.notifications';
import adminAwsCreds from './admin.awsCreds';
import adminEmailCreds from './admin.emailCreds';
import adminNotificationsConfig from './admin.notificationsConfig';
import adminEmailTests from './admin.emailTests';
import adminAwsConfig from './admin.awsConfig';
import adminSystemSettings from './admin.systemSettings';
import adminOcrReviews from './admin.ocrReviews';
import adminIncomeVerifications from './admin.incomeVerifications';
import adminInvoiceVerifications from './admin.invoiceVerifications';
import applicationsOcr from './applications.ocr';
import userNotifications from './notifications';
import adminReports from './admin.reports';
import adminDashboard from './admin.dashboard';
import adminSftpExports from './admin.sftpExports';
import adminDownloads from './admin.downloads';
import adminTempUploads from './admin.tempUploads';
import adminSecurityEvents from './admin.securityEvents';
import adminWorkflow from './admin.workflow';
import agents from './agents';
import agentClients from './agent-clients';
// agentApplications deleted - unified with applications
import agentForms from './agent-forms';
import agentClientManagement from './agent-client-management';
import agentKyc from './agent-kyc';
import agentAddresses from './agent-addresses';
import profile from './profile';
import agentProfile from './agentProfile';
import workflowApplications from './workflow.applications';
import orchestration from './orchestration';
import dataSubjectRights from './dataSubjectRights';
import featureFlags from './featureFlags';
import funeral from './funeral';
import life from './life';
import adminApiConfigurations from './admin.apiConfigurations';
import adminFuneralApiTest from './admin.funeralApiTest';
import adminExternalApiLogs from './admin.externalApiLogs';
import adminFuneralPayloadTemplates from './admin.funeralPayloadTemplates';
import adminAgentGroups from './admin.agentGroups';
import adminClients from './admin.clients';
import adminKycReset from './admin.kycReset';
import adminCreditCheckApiTest from './admin.creditCheckApiTest';
import keycloakSso from './keycloak-sso';

const router = Router();

router.get('/', (_req, res) => {
  res.json({ message: 'NedAccess API' });
});

router.use('/lookups', lookups);
router.use('/', formsPrefill);
router.use('/forms', forms);
router.use('/products', products);
router.use('/applications', appAnswers);
router.use('/applications', appSection);
router.use('/applications', appSubmit);
router.use('/applications', appCancel);
router.use('/applications', appMetadata);
router.use('/applications', appOffer);
router.use('/applications', appUpdate);
router.use('/applications', appSignature);
router.use('/', documents);
router.use('/', kycLiveness);
router.use('/', kycMobileHandoff);
router.use('/', kycIdentity);
router.use('/', kyc);
router.use('/', appPrefill);
router.use('/', appPayslip);
router.use('/', appBank);
router.use('/', appAddress);
router.use('/', profile);
router.use('/integrations', integrations);
router.use('/admin', admin);
router.use('/admin', adminForms);
router.use('/admin', adminAgentProfiles);
router.use('/admin', adminDropdowns);
router.use('/', uploads);
router.use('/', auth);
router.use('/', keycloakSso);
router.use('/certificates', certificates);
router.use('/', publicVerify);
router.use('/downloads', downloads);
router.use('/admin', adminNotifications);
router.use('/admin', adminAwsCreds);
router.use('/admin', adminEmailCreds);
router.use('/admin', adminNotificationsConfig);
router.use('/admin', adminEmailTests);
router.use('/admin', adminAwsConfig);
router.use('/admin', adminSystemSettings);
router.use('/admin', adminOcrReviews);
router.use('/', adminIncomeVerifications);
router.use('/', adminInvoiceVerifications);
router.use('/', applicationsOcr);
router.use('/admin', adminReports);
router.use('/admin', adminDashboard);
router.use('/admin', adminSftpExports);
router.use('/admin', adminDownloads);
router.use('/admin', adminTempUploads);
router.use('/', userNotifications);
router.use('/agents', agents);
router.use('/', agentClients);
// agentApplications route removed - agents use /applications now
router.use('/', agentForms);
router.use('/', agentClientManagement);
router.use('/', agentKyc);
router.use('/', agentAddresses);
router.use('/', agentProfile);
router.use('/', workflowApplications);
router.use('/orchestrate', orchestration);
router.use('/', dataSubjectRights);
router.use('/', featureFlags);
router.use('/funeral', funeral);
router.use('/life', life);
router.use('/admin', adminApiConfigurations);
router.use('/admin', adminFuneralApiTest);
router.use('/admin', adminExternalApiLogs);
router.use('/admin', adminFuneralPayloadTemplates);
router.use('/admin', adminSecurityEvents);
router.use('/admin/workflow', adminWorkflow);
router.use('/admin', adminAgentGroups);
router.use('/admin', adminClients);
router.use('/admin', adminKycReset);
router.use('/admin', adminCreditCheckApiTest);

// Debug helper to list registered routes (temporary diagnostic)
router.get('/__routes', (_req, res) => {
  const stack: any[] = (router as any).stack || [];
  const routes: string[] = [];
  for (const layer of stack) {
    if (layer.route && layer.route.path) {
      const methods = Object.keys(layer.route.methods || {}).map((m) => m.toUpperCase());
      routes.push(`${methods.join(',')} ${layer.route.path}`);
    } else if (layer.name === 'router' && layer.handle && layer.regexp) {
      // nested router base path (best-effort)
      routes.push(`ROUTER ${layer.regexp}`);
    }
  }
  res.json({ routes });
});

export default router;

router.post('/audit-test', async (req, res) => {
  try {
    const result = await audit({
      actorId: String(req.body?.actorId ?? 'test-user'),
      action: String(req.body?.action ?? 'TEST'),
      resourceType: String(req.body?.resourceType ?? 'test_resource'),
      resourceId: String(req.body?.resourceId ?? 'rid-1'),
      applicationId: req.body?.applicationId ?? null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: req.body?.meta ?? null,
    });
    res.status(201).json({ id: result.id });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'audit_failed' });
  }
});


