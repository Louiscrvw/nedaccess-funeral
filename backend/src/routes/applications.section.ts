import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { requireAuth, requireOwnerOrRole } from '../middleware/auth';
import { requireRecentKyc } from '../middleware/kycPolicy';
import { requireAgentOrOwner, skipKycForAgents } from '../middleware/agent';
import { verifyApplicationOwnership, verifyApplicationStatus } from '../middleware/applicationOwnership';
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
      const isRequired = (f as any).required === true;
      const hasVisibleWhen = !!(f as any).visibleWhen;
      let base = zodForField(f);
      
      // For required numeric fields (without visibleWhen), ensure they're numbers (not null)
      if (f.type === 'numeric' && isRequired && !hasVisibleWhen) {
        let numSchema: z.ZodNumber = z.number();
        if (typeof (f as any).min === 'number') numSchema = numSchema.min((f as any).min);
        if (typeof (f as any).max === 'number') numSchema = numSchema.max((f as any).max);
        base = numSchema;
      }
      
      // Fields with visibleWhen should always be optional in the schema,
      // since their "required" state is conditional on visibility.
      // The frontend handles visibility-based required validation.
      const isSchemaRequired = isRequired && !hasVisibleWhen;
      itemShape[f.key] = isSchemaRequired ? base : base.optional();
    }
    return z.array(z.object(itemShape));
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

router.put('/:id/section/:sectionKey', requireAuth, verifyApplicationOwnership, verifyApplicationStatus(['DRAFT', 'RETURNED', 'APPLICATION']), limiter, requireAgentOrOwner(), skipKycForAgents(), async (req, res) => {
  const parsed = bodySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'invalid_body', details: parsed.error.format() });
  const applicationId = Number(req.params.id);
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

    // Check if this is an agent application and use the appropriate table
    const isAgentApplication = appLookup.isAgentApplication;
    const val = JSON.stringify(result.data);

    if (isAgentApplication) {
      // Use agent_application_section_answers table
      const queries = await import('../queries');
      const exists = await queries.agentApplications.getAgentApplicationSectionAnswer(applicationId, sectionKey);
      if (exists && exists.length) {
        console.log(`[SECTION_SAVE] Updating agent section: app=${applicationId}, section=${sectionKey}, items=${itemsCount}`);
        await queries.agentApplications.updateAgentApplicationSectionAnswer(applicationId, sectionKey, val);
        console.log(`[SECTION_SAVE] Agent section updated successfully`);
      } else {
        console.log(`[SECTION_SAVE] Inserting agent section: app=${applicationId}, section=${sectionKey}, items=${itemsCount}`);
        await queries.agentApplications.insertAgentApplicationSectionAnswer(applicationId, sectionKey, val);
        console.log(`[SECTION_SAVE] Agent section inserted successfully`);
      }
    } else {
      // Use application_section_answers table (regular applications)
      const exists = await QApplications.getApplicationSectionAnswer(applicationId, sectionKey);
      if (exists && exists.length) {
        console.log(`[SECTION_SAVE] Updating regular section: app=${applicationId}, section=${sectionKey}, items=${itemsCount}`);
        await QApplications.updateApplicationSectionAnswer(applicationId, sectionKey, val);
        console.log(`[SECTION_SAVE] Regular section updated successfully`);
      } else {
        console.log(`[SECTION_SAVE] Inserting regular section: app=${applicationId}, section=${sectionKey}, items=${itemsCount}`);
        await QApplications.insertApplicationSectionAnswer(applicationId, sectionKey, val);
        console.log(`[SECTION_SAVE] Regular section inserted successfully`);
      }
    }

    await audit({
      actorId: req.user!.id,
      action: 'section.save',
      resourceType: isAgentApplication ? 'agent_application' : 'application',
      resourceId: String(applicationId),
      applicationId: String(applicationId),
      ip: (req.headers['x-forwarded-for'] as string) || req.ip || null,
      meta: { sectionKey, itemsCount, isAgentApplication },
    });

    return res.json({ ok: true, itemsCount });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
    return res.status(500).json({ error: 'save_failed' });
  }
});

export default router;


