import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { requireRecentKyc } from '../middleware/kycPolicy';
import { requireAgentOrOwner, skipKycForAgents } from '../middleware/agent';
import { AppDataSource } from '../config/typeorm.ops';
import { fetchFormByProductId } from '../services/forms';
import type { Field, GroupField } from '../types/form';
import { audit } from '../services/audit';

const router = Router();

const limiter = rateLimit({ windowMs: 60_000, max: 20, standardHeaders: true, legacyHeaders: false });

const bodySchema = z.object({ data: z.unknown() });

function zodForField(field: Field): z.ZodTypeAny {
  switch (field.type) {
    case 'text':
    case 'alphanumeric': {
      let s = z.string();
      if (typeof (field as any).minLength === 'number') s = s.min((field as any).minLength);
      if (typeof (field as any).maxLength === 'number') s = s.max((field as any).maxLength);
      if (typeof (field as any).pattern === 'string') s = s.regex(new RegExp((field as any).pattern));
      return s;
    }
    case 'numeric': {
      let n = z.number();
      if (typeof (field as any).min === 'number') n = n.min((field as any).min);
      if (typeof (field as any).max === 'number') n = n.max((field as any).max);
      return n;
    }
    case 'boolean':
      return z.boolean();
    case 'date':
      return z.string();
    case 'dropdown': {
      let s = z.string();
      const opts = (field as any).options;
      if (Array.isArray(opts) && opts.length > 0) {
        const values = opts.map((o: any) => o.value);
        s = s.refine((v) => values.includes(v), { message: 'invalid_option' });
      }
      return s;
    }
    case 'group': {
      const objShape: Record<string, z.ZodTypeAny> = {};
      for (const f of (field as GroupField).fields) {
        if (f.type === 'repeater') continue; // not supported inside group for now
        const base = zodForField(f as any);
        objShape[f.key] = (f as any).required === true ? base : base.optional();
      }
      return z.object(objShape);
    }
    default:
      return z.any();
  }
}

function zodForSection(section: any): z.ZodTypeAny {
  // Base section (no type) treated as group
  if (section.type === 'repeater') {
    const itemShape: Record<string, z.ZodTypeAny> = {};
    for (const f of section.fields as Field[]) {
      if (f.type === 'group' || f.type === 'repeater') continue; // keep scalar-only for repeater items for now
      itemShape[f.key] = zodForField(f);
    }
    return z.array(z.object(itemShape));
  }
  // group-like section
  const objShape: Record<string, z.ZodTypeAny> = {};
  for (const f of section.fields as Field[]) {
    if (f.type === 'repeater') continue; // not allowed at top-level group payload
    const base = zodForField(f);
    objShape[f.key] = (f as any).required === true ? base : base.optional();
  }
  return z.object(objShape);
}

router.put('/:id/section/:sectionKey', requireAuth, limiter, requireAgentOrOwner(), skipKycForAgents(), async (req, res) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const applicationId = req.params.id;
  const sectionKey = String(req.params.sectionKey || '').trim();
  if (!sectionKey) return res.status(400).json({ error: 'sectionKey_required' });

  try {
    const { lookupApplication } = await import('../utils/applicationLookup');
    const appLookup = await lookupApplication(applicationId, 'id, product_id');
    if (!appLookup) return res.status(404).json({ error: 'application_not_found' });

    const form = await fetchFormByProductId(Number(appLookup.app.product_id));
    if (!form) return res.status(400).json({ error: 'form_not_found' });

    const section = form.sections.find((s: any) => s.key === sectionKey);
    if (!section) return res.status(404).json({ error: 'section_not_found' });

    // Only group or repeater allowed
    if ((section as any).type && (section as any).type !== 'repeater' && (section as any).type !== 'group') {
      return res.status(400).json({ error: 'section_not_group_or_repeater' });
    }

    const validator = zodForSection(section);
    const result = validator.safeParse(parsed.data.data);
    if (!result.success) return res.status(400).json({ error: 'validation_failed', details: result.error.format() });

    const itemsCount = Array.isArray(result.data) ? result.data.length : 1;

    const exists = await AppDataSource.query('SELECT TOP 1 1 FROM application_section_answers WHERE application_id=@0 AND section_key=@1', [applicationId, sectionKey]);
    const val = JSON.stringify(result.data);
    if (exists && exists.length) {
      await AppDataSource.query('UPDATE application_section_answers SET section_json=@2, updated_at=GETUTCDATE() WHERE application_id=@0 AND section_key=@1', [applicationId, sectionKey, val]);
    } else {
      await AppDataSource.query('INSERT INTO application_section_answers (application_id, section_key, section_json) VALUES (@0, @1, @2)', [applicationId, sectionKey, val]);
    }

    await audit({
      actorId: req.user!.id,
      action: 'section.save',
      resourceType: 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { sectionKey, itemsCount },
    });

    return res.json({ ok: true, itemsCount });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'save_failed' });
  }
});

export default router;


