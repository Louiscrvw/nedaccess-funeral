import { Router } from 'express';
import { requireRole, requireAuth } from '../middleware/auth';
import { buildCertificatePayload, renderCertificatePdf } from '../services/certificates';
import { loadApplication, loadIdentityForApp, loadLatestKycSummary } from '../services/certificates.loaders';
import { audit } from '../services/audit';

export const router = Router();

router.get('/certificates/:applicationId.pdf', requireAuth, requireRole('admin'), async (req, res, next) => {
  try {
    const applicationId = Number(req.params.applicationId);
    const [application, kyc, identity] = await Promise.all([
      loadApplication(applicationId),
      loadLatestKycSummary(applicationId),
      loadIdentityForApp(applicationId),
    ]);
    if (!application) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Application not found' } });
    if (application.status !== 'SUBMITTED') return res.status(409).json({ error: { code: 'CONFLICT', message: 'Certificate available only for SUBMITTED applications' } });
    if (!kyc || kyc.status !== 'PASSED') return res.status(409).json({ error: { code: 'CONFLICT', message: 'KYC not PASSED' } });
    if (!identity) return res.status(409).json({ error: { code: 'CONFLICT', message: 'No identity extracted' } });

    const payload = await buildCertificatePayload({
      application,
      identity: identity as any,
      kyc: { id: kyc.id, status: 'PASSED', face_similarity: kyc.face_similarity, ...(kyc.selfieQuality ? { selfieQuality: kyc.selfieQuality } : {}), ...(kyc.notes ? { notes: kyc.notes } : {}), docs: kyc.docs },
      orgName: 'Pay Today',
      publicVerifyBaseUrl: (await import('../config/config')).config.certificates.publicVerifyUrl || 'https://verifytoday.io',
      secret: (await import('../config/config')).config.certificates.signingSecret || 'changeme',
    });
    const pdf = await renderCertificatePdf(payload);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="KYC_Certificate_${applicationId}.pdf"`);
    await audit({ actorId: req.user!.id, action: 'certificate.issue', resourceType: 'application', resourceId: String(applicationId), applicationId: String(applicationId), ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { certId: payload.certificateId } });
    res.send(pdf);
  } catch (e) {
    next(e);
  }
});

export default router;


