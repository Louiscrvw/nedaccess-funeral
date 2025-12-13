import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { AppDataSource } from '../config/typeorm.ops';
import { z } from 'zod';
import { sealSecret, openSecret } from '../services/secrets';
import rateLimit from 'express-rate-limit';
import { audit } from '../services/audit';
import { clearCredentialCache } from '../services/mailer';

const router = Router();

// Rate limiter for write operations
const writeLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false });

// POST /admin/email/credentials — create or update
router.post('/email/credentials', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({
    name: z.string().min(3),
    apiKey: z.string().regex(/^SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/, 'Invalid SendGrid API key format'),
    fromEmail: z.string().email(),
    fromName: z.string().min(1),
    active: z.boolean().optional(),
  }).safeParse(req.body);

  if (!body.success) {
    return res.status(400).json({ error: 'invalid_request', details: body.error.issues });
  }

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    const enc = sealSecret(body.data.apiKey);
    
    // Check if this will be the only credential (auto-activate if so)
    const allCreds = await AppDataSource.query('SELECT COUNT(*) as count FROM email_credentials');
    const isFirstCredential = allCreds[0]?.count === 0;
    const shouldActivate = body.data.active || isFirstCredential;
    
    if (shouldActivate) {
      await AppDataSource.query('UPDATE email_credentials SET is_active=0');
    }

    const exists = await AppDataSource.query('SELECT TOP 1 name FROM email_credentials WHERE name=@0', [body.data.name]);
    
    if (exists.length) {
      await AppDataSource.query(
        'UPDATE email_credentials SET api_key=@1, from_email=@2, from_name=@3, is_active=@4, updated_at=GETUTCDATE() WHERE name=@0',
        [body.data.name, enc, body.data.fromEmail, body.data.fromName, shouldActivate ? 1 : 0]
      );
    } else {
      await AppDataSource.query(
        'INSERT INTO email_credentials (name, api_key, from_email, from_name, provider, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
        [body.data.name, enc, body.data.fromEmail, body.data.fromName, 'sendgrid', shouldActivate ? 1 : 0]
      );
    }

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.email.creds.upsert',
      resourceType: 'email_credentials',
      resourceId: body.data.name,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { fromEmail: body.data.fromEmail, active: !!shouldActivate }
    });

    // Clear the mailer cache so new credentials are loaded
    clearCredentialCache();

    res.status(201).json({ ok: true, reloaded: true });
  } catch (err) {
    console.error('[EMAIL_CREDS] Error:', err);
    res.status(500).json({ error: 'email_creds_upsert_failed', message: (err as Error).message });
  }
});

// POST /admin/email/credentials/validate — validate SendGrid API key
router.post('/email/credentials/validate', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({ name: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });

  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const rows = await AppDataSource.query(
      'SELECT TOP 1 api_key, from_email, from_name FROM email_credentials WHERE name=@0',
      [body.data.name]
    );

    if (!rows.length) return res.status(404).json({ error: 'not_found' });

    const apiKey = openSecret(String(rows[0].api_key));
    const fromEmail = String(rows[0].from_email);
    const fromName = String(rows[0].from_name);

    // Test with SendGrid by sending a sandbox test email
    const sgMailModule = await import('@sendgrid/mail');
    const sgMail = sgMailModule.default;
    sgMail.setApiKey(apiKey);

    // Send test email in sandbox mode (won't actually deliver)
    await sgMail.send({
      to: fromEmail, // Send to self in sandbox
      from: { email: fromEmail, name: fromName },
      subject: 'SendGrid API Key Validation',
      text: 'This is a test email to validate the SendGrid API key.',
      html: '<p>This is a test email to validate the SendGrid API key.</p>',
      mailSettings: {
        sandboxMode: {
          enable: true,
        },
      },
    });

    // Update validated_at timestamp
    await AppDataSource.query(
      'UPDATE email_credentials SET validated_at=GETUTCDATE() WHERE name=@0',
      [body.data.name]
    );

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.email.creds.validate',
      resourceType: 'email_credentials',
      resourceId: body.data.name,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { fromEmail }
    });

    res.json({ valid: true, testedAt: new Date().toISOString() });
  } catch (err) {
    console.error('[EMAIL_CREDS] Validation error:', err);
    res.status(500).json({ error: 'email_creds_validate_failed', message: String(err) });
  }
});

// GET /admin/email/credentials — list (redacted)
router.get('/email/credentials', requireAuth, requireRole('admin'), async (_req, res) => {
  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    const rows = await AppDataSource.query(
      'SELECT name, from_email, from_name, provider, is_active, validated_at, created_at, updated_at FROM email_credentials ORDER BY is_active DESC, name ASC'
    );

    res.json({ items: rows });
  } catch (err) {
    console.error('[EMAIL_CREDS] List error:', err);
    res.status(500).json({ error: 'email_creds_list_failed' });
  }
});

// POST /admin/email/credentials/activate { name }
router.post('/email/credentials/activate', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const body = z.object({ name: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });

  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if credential exists
    const exists = await AppDataSource.query('SELECT TOP 1 name FROM email_credentials WHERE name=@0', [body.data.name]);
    if (!exists.length) return res.status(404).json({ error: 'not_found' });

    await AppDataSource.query('UPDATE email_credentials SET is_active=0');
    await AppDataSource.query('UPDATE email_credentials SET is_active=1 WHERE name=@0', [body.data.name]);

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.email.creds.activate',
      resourceType: 'email_credentials',
      resourceId: body.data.name,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {}
    });

    // Clear the mailer cache so new credentials are loaded
    clearCredentialCache();

    res.json({ ok: true, active: body.data.name, reloaded: true });
  } catch (err) {
    console.error('[EMAIL_CREDS] Activate error:', err);
    res.status(500).json({ error: 'email_creds_activate_failed' });
  }
});

// DELETE /admin/email/credentials/:name
router.delete('/email/credentials/:name', requireAuth, requireRole('admin'), writeLimiter, async (req, res) => {
  const name = String(req.params.name || '').trim();
  if (!name) return res.status(400).json({ error: 'invalid_request' });

  try {
    if (!AppDataSource.isInitialized) await AppDataSource.initialize();

    // Check if credential exists and if it's active
    const cred = await AppDataSource.query('SELECT TOP 1 name, is_active FROM email_credentials WHERE name=@0', [name]);
    if (!cred.length) return res.status(404).json({ error: 'not_found' });
    
    if (cred[0]?.is_active) {
      return res.status(400).json({ error: 'cannot_delete_active_credential' });
    }

    await AppDataSource.query('DELETE FROM email_credentials WHERE name=@0', [name]);

    await audit({
      actorId: (req as any).user.id,
      action: 'admin.email.creds.delete',
      resourceType: 'email_credentials',
      resourceId: name,
      applicationId: null,
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: {}
    });

    res.status(204).send();
  } catch (err) {
    console.error('[EMAIL_CREDS] Delete error:', err);
    res.status(500).json({ error: 'email_creds_delete_failed' });
  }
});

export default router;

