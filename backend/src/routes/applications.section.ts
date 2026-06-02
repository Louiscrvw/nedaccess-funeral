import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth } from '../middleware/auth';
import { requireRecentKyc } from '../middleware/kycPolicy';
import { skipKycForAgents } from '../middleware/agent';
import { verifyApplicationStatus } from '../middleware/applicationOwnership';
import { fetchFormByProductId } from '../services/forms';
import type { Field, GroupField } from '../types/form';
import { audit } from '../services/audit';
import { applications as QApplications } from '../queries';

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
      let n = z.number().nullable();
      if (typeof (field as any).min === 'number') n = n.refine((v) => v === null || v >= (field as any).min, { message: `Must be at least ${(field as any).min}` });
      if (typeof (field as any).max === 'number') n = n.refine((v) => v === null || v <= (field as any).max, { message: `Must be at most ${(field as any).max}` });
      return n;
    }
    case 'boolean':
      return z.boolean();
    case 'date':
      return z.string();
    case 'dropdown':
    case 'radio': {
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
  // family_packages: array of { cover_amount, members[] } — passthrough, no strict field validation
  if (section.type === 'family_packages') {
    return z.array(
      z.object({
        cover_amount: z.number(),
        members: z.array(z.record(z.string(), z.any())),
      }).passthrough()
    );
  }
  // Base section (no type) treated as group
  if (section.type === 'repeater') {
    const itemShape: Record<string, z.ZodTypeAny> = {};
    for (const f of section.fields as Field[]) {
      if (f.type === 'group' || f.type === 'repeater') continue;
      const base = zodForField(f);
      // All repeater item fields are optional at the backend level.
      // The frontend enforces required validation before submission.
      // Making them optional here provides backward compatibility when
      // new required fields are added to an existing repeater (old saved
      // rows won't have them and must still pass validation).
      itemShape[f.key] = base.optional();
    }
    // Allow auto-generated system fields that are not in the form schema
    itemShape['dependant_id'] = z.string().optional();
    return z.array(z.object(itemShape).passthrough());
  }
  // group-like section
  const objShape: Record<string, z.ZodTypeAny> = {};
  for (const f of section.fields as Field[]) {
    if (f.type === 'repeater') continue; // not allowed at top-level group payload
    const base = zodForField(f);
    const isRequired = (f as any).required === true;
    const hasVisibleWhen = !!(f as any).visibleWhen;
    // Fields with visibleWhen should always be optional in the schema
    const isSchemaRequired = isRequired && !hasVisibleWhen;
    objShape[f.key] = isSchemaRequired ? base : base.optional();
  }
  return z.object(objShape);
}

router.put('/:id/section/:sectionKey', requireAuth, verifyApplicationStatus(['DRAFT', 'RETURNED', 'APPLICATION', 'PENDING_CORRECTION']), limiter, skipKycForAgents(), async (req, res) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const applicationId = Number(req.params.id);
  const sectionKey = String(req.params.sectionKey || '').trim();
  if (!sectionKey) return res.status(400).json({ error: 'sectionKey_required' });

  try {
    const appLookup = await QApplications.getApplicationProductInfo(applicationId);
    if (!appLookup || appLookup.length === 0) return res.status(404).json({ error: 'application_not_found' });

    const form = await fetchFormByProductId(Number(appLookup[0].product_id));
    if (!form) return res.status(400).json({ error: 'form_not_found' });

    let section = form.sections.find((s: any) => s.key === sectionKey);

    // If not found as top-level, search within multi_group sections' groups
    if (!section) {
      for (const s of form.sections) {
        if ((s as any).type === 'multi_group' && Array.isArray((s as any).groups)) {
          const group = (s as any).groups.find((g: any) => g.key === sectionKey);
          if (group) {
            section = {
              key: group.key,
              title: group.title,
              type: group.groupType === 'repeater' ? 'repeater' : undefined,
              fields: group.fields,
              itemLabel: group.itemLabel,
            } as any;
            break;
          }
        }
      }
    }

    if (!section) return res.status(404).json({ error: 'section_not_found' });

    // Only group, repeater, or family_packages allowed
    if (
      (section as any).type &&
      (section as any).type !== 'repeater' &&
      (section as any).type !== 'group' &&
      (section as any).type !== 'family_packages'
    ) {
      return res.status(400).json({ error: 'section_not_group_or_repeater' });
    }

    const validator = zodForSection(section);
    const result = validator.safeParse(parsed.data.data);
    if (!result.success) return res.status(400).json({ error: 'validation_failed', details: result.error.format() });

    const itemsCount = Array.isArray(result.data) ? result.data.length : 1;

    // Unified table - no conditional logic needed
    const val = JSON.stringify(result.data);

    // Use unified application_section_answers table
    const exists = await QApplications.getApplicationSectionAnswer(applicationId, sectionKey);
    if (exists && exists.length) {
      console.log(`[SECTION_SAVE] Updating section: app=${applicationId}, section=${sectionKey}, items=${itemsCount}`);
      await QApplications.updateApplicationSectionAnswer(applicationId, sectionKey, val);
      console.log(`[SECTION_SAVE] Section updated successfully`);
    } else {
      console.log(`[SECTION_SAVE] Inserting section: app=${applicationId}, section=${sectionKey}, items=${itemsCount}`);
      await QApplications.insertApplicationSectionAnswer(applicationId, sectionKey, val);
      console.log(`[SECTION_SAVE] Section inserted successfully`);
    }

    await audit({
      actorId: req.user!.id,
      action: 'section.save',
      resourceType: 'application', // Unified table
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


