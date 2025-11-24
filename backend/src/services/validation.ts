import { AppDataSource } from '../config/typeorm.ops';
import { formJsonSchema, type FormJson } from '../validation/formSchema';
import { env } from '../config/env';
import { evaluateWhen, isVisible, isSectionVisible } from './visibility';

export type CollectedData = {
  scalars: Record<string, unknown>;
  sections: Record<string, unknown>;
  documents: Array<{ doc_key: string; mime_type: string; size_bytes: number }>;
};

export async function collectCurrentAnswers(applicationId: number, isAgentApplication: boolean = false): Promise<CollectedData> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Determine table names based on application type
  const answersTable = isAgentApplication ? 'agent_application_answers' : 'application_answers';
  const sectionsTable = isAgentApplication ? 'agent_application_section_answers' : 'application_section_answers';

  const scalarsRows = await AppDataSource.query(
    `SELECT field_key, field_value FROM ${answersTable} WHERE application_id=@0`,
    [applicationId]
  );
  const scalars: Record<string, unknown> = {};
  for (const r of scalarsRows) {
    try {
      scalars[r.field_key] = JSON.parse(r.field_value);
    } catch {
      scalars[r.field_key] = r.field_value;
    }
  }

  const sectionRows = await AppDataSource.query(
    `SELECT section_key, section_data FROM ${sectionsTable} WHERE application_id=@0`,
    [applicationId]
  );
  const sections: Record<string, unknown> = {};
  for (const r of sectionRows) {
    try {
      sections[r.section_key] = typeof r.section_data === 'string' ? JSON.parse(r.section_data) : r.section_data;
    } catch {
      sections[r.section_key] = r.section_data;
    }
  }

  const docs = await AppDataSource.query(
    'SELECT doc_key, mime_type, size_bytes FROM application_documents WHERE application_id=@0',
    [applicationId]
  );

  return { scalars, sections, documents: docs };
}

export type ValidationFailure = { path: string; message: string };

export function evaluateRequirements(form: FormJson, data: CollectedData, userRoles?: string[]): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Combine scalars and sections for condition evaluation
  const allAnswers = { ...data.scalars, ...(data.sections as any) };
  const ctx = { answers: allAnswers };

  // Fields (sections)
  for (const section of form.sections) {
    // Check section visibility first - skip entire section if hidden
    const sectionLike = { key: section.key, visibleWhen: (section as any).visibleWhen };
    const sectionVisible = isSectionVisible(sectionLike, ctx);
    if (!sectionVisible) {
      continue; // Skip hidden sections completely
    }

    // Skip sections without fields (e.g., TermsAndConditionsSection)
    if (!('fields' in section)) {
      continue;
    }

    const isRepeater = (section as any).type === 'repeater';
    for (const field of section.fields) {
      // Check if field is agent-only and if user is agent
      const isAgent = userRoles?.includes('agent') || userRoles?.includes('admin') || userRoles?.includes('ops');
      const isAgentField = (field as any).userside === false;
      
      // Skip agent-only fields for non-agents (non-agents can't see/fill these fields)
      if (isAgentField && !isAgent) continue;
      
      // Use isVisible which properly handles userside property and user roles
      const visible = isVisible(field as any, { 
        answers: { ...data.scalars, ...(data.sections as any) }, 
        userRoles: userRoles || [] 
      });
      
      // Check if field is required (either explicitly required or via requiredWhen condition)
      const required = (field.required === true) || (!!(field as any).requiredWhen && evaluateWhen((field as any).requiredWhen as any, { answers: { ...data.scalars, ...(data.sections as any) } }));
      
      // Skip validation if field is not required or not visible
      // For agents submitting agent-only fields: isAgent=true, isAgentField=true, visible=true (from isVisible), required=true
      // So validation will proceed correctly
      if (!required || !visible) continue;

      // Where to look
      let value: unknown;
      if (isRepeater) {
        // minimal check: repeater presence if required (item-level validation is handled on save)
        const arr = data.sections[section.key];
        if (!Array.isArray(arr) || arr.length === 0) {
          failures.push({ path: `${section.key}`, message: 'required section items missing' });
        }
        continue;
      } else {
        // group/base section: expect value under sections[section.key][field.key] OR scalar path section.key.field
        const groupObj = data.sections[section.key] as Record<string, unknown> | undefined;
        if (groupObj && Object.prototype.hasOwnProperty.call(groupObj, field.key)) {
          value = (groupObj as any)[field.key];
        } else {
          value = data.scalars[`${section.key}.${field.key}`];
        }
      }

      if (value === undefined || value === null || (typeof value === 'string' && value.length === 0)) {
        failures.push({ path: `${section.key}.${field.key}`, message: 'required' });
      }
    }
  }

  // Documents
  if (Array.isArray(form.documents)) {
    for (const d of form.documents) {
      const visible = true; // documents have no visibleWhen; only requiredWhen used
      const required = d.required === true || (!!d.requiredWhen && evaluateWhen(d.requiredWhen as any, { answers: { ...data.scalars, ...(data.sections as any) } }));
      if (!required || !visible) continue;
      const found = data.documents.find((x) => x.doc_key === d.key);
      if (!found) {
        failures.push({ path: `documents.${d.key}`, message: 'required' });
        continue;
      }
      if (Array.isArray(d.accept) && d.accept.length > 0 && !d.accept.includes(found.mime_type)) {
        failures.push({ path: `documents.${d.key}`, message: 'invalid_mime' });
      }
      if (typeof d.maxSizeMB === 'number') {
        const maxBytes = d.maxSizeMB * 1024 * 1024;
        if (found.size_bytes > maxBytes) {
          failures.push({ path: `documents.${d.key}`, message: 'too_large' });
        }
      }
      // Additional compliance checks
      if (d.key === 'proof_of_address') {
        // If we stored issue_date in answers
        const issued = data.scalars['address.issue_date'];
        if (typeof issued === 'string') {
          const ageMs = Date.now() - Date.parse(issued);
          const maxMs = env.ADDRESS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
          if (!(ageMs >= 0 && ageMs <= maxMs)) {
            failures.push({ path: `documents.${d.key}`, message: `proof_of_address_older_than_${env.ADDRESS_MAX_AGE_DAYS}_days` });
          }
        }
      }
      if (d.key === 'bank_statement') {
        const start = data.scalars['bank.period_start'];
        const end = data.scalars['bank.period_end'];
        if (typeof start === 'string' && typeof end === 'string') {
          const covDays = (Date.parse(end) - Date.parse(start)) / (24 * 60 * 60 * 1000);
          if (!(covDays >= env.BANK_MIN_COVERAGE_DAYS - 1)) {
            failures.push({ path: `documents.${d.key}`, message: `bank_coverage_${Math.floor(covDays)}d_below_required_${env.BANK_MIN_COVERAGE_DAYS}d` });
          }
        }
      }
    }
  }

  return failures;
}


