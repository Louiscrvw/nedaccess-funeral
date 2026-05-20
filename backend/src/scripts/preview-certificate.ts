import { buildCertificatePayload, renderCertificatePdf } from '../services/certificates';
import fs from 'node:fs/promises';

(async () => {
  const payload = await buildCertificatePayload({
    application: { id: 123, product: { keySlug: 'unsecured_lending' } },
    identity: { first_names: 'Phillip', surname: 'Gofuta', id_type: 'ID_CARD', id_number: '90071412341', dob: '1990-07-14', country: 'Namibia' },
    kyc: { id: 456, status: 'PASSED', face_similarity: 92.1, selfieQuality: { sharpness: 70, brightness: 55, eyesOpen: true }, notes: '', docs: [{ key: 'id_copy', label: 'ID Copy', mimeType: 'application/pdf' }] },
    userId: 999,
    orgName: 'NedAccess',
    publicVerifyBaseUrl: (await import('../config/config')).config.certificates.publicVerifyUrl || 'https://nedaccess.today.com.na',
    secret: (await import('../config/config')).config.certificates.signingSecret || 'changeme',
  });
  const pdf = await renderCertificatePdf(payload);
  const outPath = 'storage/kyc_certificate_sample.pdf';
  await fs.mkdir('storage', { recursive: true });
  await fs.writeFile(outPath, pdf);
  // eslint-disable-next-line no-console
  console.log('Wrote', outPath);
})();


