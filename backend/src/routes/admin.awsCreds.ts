import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { z } from 'zod';
import { sealSecret, openSecret } from '../services/secrets';
import { STSClient, GetCallerIdentityCommand } from '@aws-sdk/client-sts';
import { refreshAwsClients } from '../config/aws';
import rateLimit from 'express-rate-limit';
import { audit } from '../services/audit';

const router = Router();

// POST /admin/aws/credentials — create or update
const writeLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false });

router.post('/aws/credentials', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({
    name: z.string().min(3),
    accessKeyId: z.string().min(10),
    secretAccessKey: z.string().min(10),
    region: z.string().min(2),
    active: z.boolean().optional(),
  }).safeParse(req.body);
  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.format() });
  }
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    const enc = sealSecret(body.data.secretAccessKey);
    
    // Check if this will be the only credential (auto-activate if so)
    const allCreds = await AppDataSource.query('SELECT COUNT(*) as count FROM aws_credentials');
    const isFirstCredential = allCreds[0].count === 0;
    const shouldActivate = body.data.active || isFirstCredential;
    
    if (shouldActivate) {
      await AppDataSource.query('UPDATE aws_credentials SET is_active=0');
    }
    const exists = await AppDataSource.query('SELECT TOP 1 credential_name FROM aws_credentials WHERE credential_name=@0', [body.data.name]);
    if (exists.length) {
      await AppDataSource.query('UPDATE aws_credentials SET access_key_id=@1, secret_access_key=@2, region=@3, is_active=@4, rotated_at=GETUTCDATE() WHERE credential_name=@0', [body.data.name, body.data.accessKeyId, enc, body.data.region, shouldActivate ? 1 : 0]);
    } else {
      await AppDataSource.query('INSERT INTO aws_credentials (credential_name, access_key_id, secret_access_key, region, service, is_active) VALUES (@0, @1, @2, @3, @4, @5)', [body.data.name, body.data.accessKeyId, enc, body.data.region, 'general', shouldActivate ? 1 : 0]);
    }
    await audit({ actorId: (req as any).user.id, action: 'admin.aws.creds.upsert', resourceType: 'aws_credentials', resourceId: body.data.name, applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { region: body.data.region, active: !!shouldActivate } });
    await refreshAwsClients();
    res.status(201).json({ ok: true, reloaded: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[AWS_CREDS] Error:', err);
    res.status(500).json({ error: 'aws_creds_upsert_failed', message: (err as Error).message });
  }
});

// POST /admin/aws/credentials/validate — call STS GetCallerIdentity
router.post('/aws/credentials/validate', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({ name: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT TOP 1 access_key_id, secret_access_key, region FROM aws_credentials WHERE credential_name=@0', [body.data.name]);
    if (!rows.length) return res.status(404).json({ error: 'not_found' });
    const ak = String(rows[0].access_key_id);
    const sk = openSecret(String(rows[0].secret_access_key));
    const region = String(rows[0].region);
    const sts = new STSClient({ region, credentials: { accessKeyId: ak, secretAccessKey: sk } });
    const out = await sts.send(new GetCallerIdentityCommand({}));
    await audit({ actorId: (req as any).user.id, action: 'admin.aws.creds.validate', resourceType: 'aws_credentials', resourceId: body.data.name, applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: { account: out.Account } });
    res.json({ account: out.Account, userId: out.UserId, arn: out.Arn });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'aws_creds_validate_failed', message: String(err) });
  }
});

// GET /admin/aws/credentials — list (redacted)
router.get('/aws/credentials', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const rows = await AppDataSource.query('SELECT credential_name as name, access_key_id, region, is_active, created_at, rotated_at FROM aws_credentials ORDER BY is_active DESC, credential_name ASC');
    res.json({ items: rows });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'aws_creds_list_failed' });
  }
});

// POST /admin/aws/credentials/activate { name }
router.post('/aws/credentials/activate', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({ name: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    await AppDataSource.query('UPDATE aws_credentials SET is_active=0');
    const r = await AppDataSource.query('UPDATE aws_credentials SET is_active=1 WHERE credential_name=@0', [body.data.name]);
    if ((r as any).affectedRows === 0) return res.status(404).json({ error: 'not_found' });
    await audit({ actorId: (req as any).user.id, action: 'admin.aws.creds.activate', resourceType: 'aws_credentials', resourceId: body.data.name, applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: {} });
    await refreshAwsClients();
    res.json({ ok: true, active: body.data.name, reloaded: true });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'aws_creds_activate_failed' });
  }
});

// DELETE /admin/aws/credentials/:name
router.delete('/aws/credentials/:name', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const name = String(req.params.name || '').trim();
  if (!name) return res.status(400).json({ error: 'invalid_request' });
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();
    const r = await AppDataSource.query('DELETE FROM aws_credentials WHERE credential_name=@0', [name]);
    if ((r as any).affectedRows === 0) return res.status(404).json({ error: 'not_found' });
    await audit({ actorId: (req as any).user.id, action: 'admin.aws.creds.delete', resourceType: 'aws_credentials', resourceId: name, applicationId: null, ip: (req.headers['x-forwarded-for'] as string) || req.ip || null, meta: {} });
    res.status(204).send();
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    res.status(500).json({ error: 'aws_creds_delete_failed' });
  }
});

export default router;

