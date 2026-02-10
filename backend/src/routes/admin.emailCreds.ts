import { Router } from 'express';
import { requireAuth } from '../middleware/auth';
import { requirePermission } from '../middleware/permissions';
import { z } from 'zod';
import { sealSecret, openSecret } from '../services/secrets';
import rateLimit from 'express-rate-limit';
import { audit } from '../services/audit';
import { clearCredentialCache } from '../services/mailer';
import { emailCreds as QEmailCreds } from '../queries';

const router = Router();

// Rate limiter for write operations
const writeLimiter = rateLimit({ windowMs: 60_000, max: 10, standardHeaders: true, legacyHeaders: false });

// POST /admin/email/credentials — create or update
router.post('/email/credentials', requireAuth, requirePermission('settings.update'), writeLimiter, async (req, res) => {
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
    const enc = sealSecret(body.data.apiKey);
    
    // Check if this will be the only credential (auto-activate if so)
    const allCreds = await QEmailCreds.countEmailCredentials();
    const isFirstCredential = allCreds[0]?.count === 0;
    const shouldActivate = body.data.active || isFirstCredential;
    
    if (shouldActivate) {
      await QEmailCreds.deactivateAllEmailCredentials();
    }

    const exists = await QEmailCreds.checkEmailCredentialExists(body.data.name);
    
    if (exists.length) {
      await QEmailCreds.updateEmailCredential({
        name: body.data.name,
        apiKey: enc,
        fromEmail: body.data.fromEmail,
        fromName: body.data.fromName,
        isActive: shouldActivate ? 1 : 0
      });
    } else {
      await QEmailCreds.insertEmailCredential({
        name: body.data.name,
        apiKey: enc,
        fromEmail: body.data.fromEmail,
        fromName: body.data.fromName,
        provider: 'sendgrid',
        isActive: shouldActivate ? 1 : 0
      });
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
router.post('/email/credentials/validate', requireAuth, requirePermission('settings.update'), writeLimiter, async (req, res) => {
  const body = z.object({ name: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });

  try {
    const rows = await QEmailCreds.getEmailCredentialByName(body.data.name);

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
    await QEmailCreds.updateEmailCredentialValidatedAt(body.data.name);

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
router.get('/email/credentials', requireAuth, requirePermission('settings.update'), async (_req, res) => {
  try {
    const rows = await QEmailCreds.listEmailCredentials();

    res.json({ items: rows });
  } catch (err) {
    console.error('[EMAIL_CREDS] List error:', err);
    res.status(500).json({ error: 'email_creds_list_failed' });
  }
});

// POST /admin/email/credentials/activate { name }
router.post('/email/credentials/activate', requireAuth, requirePermission('settings.update'), writeLimiter, async (req, res) => {
  const body = z.object({ name: z.string().min(1) }).safeParse(req.body);
  if (!body.success) return res.status(400).json({ error: 'invalid_request' });

  try {
    // Check if credential exists
    const exists = await QEmailCreds.getEmailCredentialForActivation(body.data.name);
    if (!exists.length) return res.status(404).json({ error: 'not_found' });

    await QEmailCreds.deactivateAllEmailCredentials();
    await QEmailCreds.activateEmailCredential(body.data.name);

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
router.delete('/email/credentials/:name', requireAuth, requirePermission('settings.update'), writeLimiter, async (req, res) => {
  const name = String(req.params.name || '').trim();
  if (!name) return res.status(400).json({ error: 'invalid_request' });

  try {
    // Check if credential exists and if it's active
    const cred = await QEmailCreds.getEmailCredentialForDeletion(name);
    if (!cred.length) return res.status(404).json({ error: 'not_found' });
    
    if (cred[0]?.is_active) {
      return res.status(400).json({ error: 'cannot_delete_active_credential' });
    }

    await QEmailCreds.deleteEmailCredential(name);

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
