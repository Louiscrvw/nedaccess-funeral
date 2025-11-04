import { Router } from 'express';
import crypto from 'node:crypto';
import { AppDataSource } from '../config/typeorm.ops';
import { decryptPath } from '../services/paths';
import fs from 'node:fs';
import { config } from '../config/config';

const router = Router();

// GET /downloads/:token
// token shape: kind=appdoc|kycdoc&id=<id>&exp=<unix>&sig=<hmac>
router.get('/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '');
    const parts = new URLSearchParams(token.replace(/&/g, '&'));
    const kind = parts.get('kind');
    const id = Number(parts.get('id'));
    const exp = Number(parts.get('exp'));
    const sig = parts.get('sig') || '';
    if (!kind || !id || !exp || !sig) return res.status(400).send('Invalid token');
    if (Date.now() > exp * 1000) return res.status(410).send('Link expired');
    const payload = `kind=${kind}&id=${id}&exp=${exp}`;
    const secret = config.certificates.downloadSigningSecret || config.certificates.signingSecret || 'changeme';
    const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    if (sig !== expected) return res.status(400).send('Invalid signature');

    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    let row: any;
    if (kind === 'appdoc') {
      const r = await AppDataSource.query('SELECT TOP 1 file_path, mime_type FROM application_documents WHERE id=@0', [id]);
      if (!r.length) return res.status(404).send('Not found');
      row = r[0];
    } else if (kind === 'kycdoc') {
      const r = await AppDataSource.query('SELECT TOP 1 file_path, mime_type FROM kyc_documents WHERE id=@0', [id]);
      if (!r.length) return res.status(404).send('Not found');
      row = r[0];
    } else {
      return res.status(400).send('Invalid kind');
    }

    const fp = row.file_path as string;
    if (fp.startsWith('{')) return res.status(501).send('S3 streaming not supported');
    const localPath = decryptPath(fp);
    const stream = fs.createReadStream(localPath);
    stream.on('error', () => res.status(404).send('File missing'));
    res.setHeader('Content-Type', row.mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', 'inline');
    stream.pipe(res);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).send('Internal error');
  }
});

export default router;




