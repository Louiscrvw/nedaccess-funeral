import { AppDataSource } from '../config/typeorm.ops';
import { formJsonSchema, type FormJson } from '../validation/formSchema';
import { env } from '../config/env';
import { evaluateWhen, isVisible, isRequired, isSectionVisible } from './visibility';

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

  const { applicationAnswers: QAnswers } = await import('../queries');
  const scalarsRows = await QAnswers.getApplicationScalarAnswers(applicationId, answersTable);
  const scalars: Record<string, unknown> = {};
  for (const r of scalarsRows) {
    try {
      scalars[r.field_key] = JSON.parse(r.field_value);
    } catch {
      scalars[r.field_key] = r.field_value;
    }
  }

  const { applicationSections: QSections } = await import('../queries');
  const sectionRows = await QSections.getApplicationSectionAnswers(applicationId, sectionsTable);
  const sections: Record<string, unknown> = {};
  for (const r of sectionRows) {
    try {
      sections[r.section_key] = typeof r.section_data === 'string' ? JSON.parse(r.section_data) : r.section_data;
    } catch {
      sections[r.section_key] = r.section_data;
    }
  }

  // IMPORTANT: Use correct documents table based on application type
  const docsTable = isAgentApplication ? 'agent_application_documents' : 'application_documents';
  const docs = await QAnswers.getApplicationDocuments(applicationId, docsTable);

  return { scalars, sections, documents: docs };
}

export type ValidationFailure = { path: string; message: string };

export function evaluateRequirements(form: FormJson, data: CollectedData, userRoles?: string[]): ValidationFailure[] {
  const failures: ValidationFailure[] = [];

  // Log validation start with summary
  console.log('[VALIDATION_START]', {
    productKey: form.productKey,
    totalSections: form.sections?.length || 0,
    totalDocuments: form.documents?.length || 0,
    userRoles,
    scalarCount: Object.keys(data.scalars).length,
    sectionCount: Object.keys(data.sections).length,
    documentCount: data.documents.length
  });

  // Combine scalars and sections for condition evaluation
  const allAnswers = { ...data.scalars, ...(data.sections as any) };
  const ctx = { answers: allAnswers };

  // Fields (sections)
  for (const section of form.sections) {
    // Check section visibility first - skip entire section if hidden
    const sectionLike = { key: section.key, visibleWhen: (section as any).visibleWhen };
    const sectionVisible = isSectionVisible(sectionLike, ctx);
    
    console.log(`[VALIDATION_SECTION] ${section.key}`, {
      visible: sectionVisible,
      hasFields: 'fields' in section,
      fieldCount: ('fields' in section) ? section.fields.length : 0,
      type: (section as any).type || 'normal'
    });
    
    if (!sectionVisible) {
      console.log(`[VALIDATION_SECTION] Skipping hidden section: ${section.key}`);
      continue; // Skip hidden sections completely
    }

    // Skip sections without fields (e.g., TermsAndConditionsSection)
    if (!('fields' in section)) {
      console.log(`[VALIDATION_SECTION] Skipping section without fields: ${section.key}`);
      continue;
    }

    // Handle repeater sections separately
    const isRepeater = (section as any).type === 'repeater';
    if (isRepeater) {
      // Validate repeater section separately
      const arr = data.sections[section.key];
      
      console.log(`[VALIDATION_REPEATER] ${section.key}`, {
        isArray: Array.isArray(arr),
        length: Array.isArray(arr) ? arr.length : 0,
        data: arr
      });
      
      // Check if array exists and has items (only once per section)
      if (!Array.isArray(arr) || arr.length === 0) {
        console.log(`[VALIDATION_FAILURE] Required repeater empty: ${section.key}`);
        failures.push({ 
          path: section.key, 
          message: 'At least one item required' 
        });
        continue; // Skip to next section
      }
      
      // Validate each item in the array
      for (let itemIndex = 0; itemIndex < arr.length; itemIndex++) {
        const item = arr[itemIndex];
        
        console.log(`[VALIDATION_REPEATER_ITEM] ${section.key}[${itemIndex}]`, {
          item
        });
        
        // Validate each field within the item
        for (const field of section.fields) {
          // Check agent-only fields
          const isAgent = userRoles?.includes('agent') || userRoles?.includes('admin') || userRoles?.includes('ops');
          const isAgentField = (field as any).userside === false;
          if (isAgentField && !isAgent) {
            console.log(`[VALIDATION_REPEATER_FIELD] Skipping agent-only field: ${section.key}[${itemIndex}].${field.key}`);
            continue;
          }
          
          // Evaluate visibility using ITEM data (not global form data)
          const visible = isVisible(field as any, {
            answers: item, // Use item data for visibility
            sectionJson: item,
            userRoles: userRoles || []
          });
          
          // Evaluate required using ITEM data
          const required = isRequired(field as any, {
            answers: item,
            sectionJson: item
          });
          
          console.log(`[VALIDATION_REPEATER_FIELD] ${section.key}[${itemIndex}].${field.key}`, {
            type: field.type,
            required,
            visible,
            value: item[field.key]
          });
          
          if (!required || !visible) {
            if (!visible) console.log(`[VALIDATION_REPEATER_FIELD] Skipping (not visible): ${section.key}[${itemIndex}].${field.key}`);
            if (!required) console.log(`[VALIDATION_REPEATER_FIELD] Skipping (not required): ${section.key}[${itemIndex}].${field.key}`);
            continue;
          }
          
          // Check if field has value in item
          const value = item[field.key];
          const isEmpty = value === undefined || value === null || 
                          (typeof value === 'string' && value.trim().length === 0);
          
          if (isEmpty) {
            console.log(`[VALIDATION_FAILURE] Required field missing in ${section.key}[${itemIndex}].${field.key}`);
            failures.push({
              path: `${section.key}[${itemIndex}].${field.key}`,
              message: `${field.label || field.key} is required`
            });
          }
        }
      }
      
      continue; // Skip to next section (don't process fields again)
    }

    // Process regular (non-repeater) sections
    for (const field of section.fields) {
      // Check if field is agent-only and if user is agent
      const isAgent = userRoles?.includes('agent') || userRoles?.includes('admin') || userRoles?.includes('ops');
      const isAgentField = (field as any).userside === false;
      
      // Skip agent-only fields for non-agents (non-agents can't see/fill these fields)
      if (isAgentField && !isAgent) {
        console.log(`[VALIDATION_FIELD] Skipping agent-only field for non-agent: ${section.key}.${field.key}`);
        continue;
      }
      
      // Use isVisible which properly handles userside property and user roles
      const visible = isVisible(field as any, { 
        answers: { ...data.scalars, ...(data.sections as any) }, 
        userRoles: userRoles || [] 
      });
      
      // Check if field is required (either explicitly required or via requiredWhen condition)
      const required = (field.required === true) || (!!(field as any).requiredWhen && evaluateWhen((field as any).requiredWhen as any, { answers: { ...data.scalars, ...(data.sections as any) } }));
      
      console.log(`[VALIDATION_FIELD] ${section.key}.${field.key}`, {
        type: field.type,
        required,
        visible,
        isAgentField,
        isAgent,
        userside: (field as any).userside
      });
      
      // Skip validation if field is not required or not visible
      // For agents submitting agent-only fields: isAgent=true, isAgentField=true, visible=true (from isVisible), required=true
      // So validation will proceed correctly
      if (!required || !visible) {
        if (!visible) console.log(`[VALIDATION_FIELD] Skipping (not visible): ${section.key}.${field.key}`);
        if (!required) console.log(`[VALIDATION_FIELD] Skipping (not required): ${section.key}.${field.key}`);
        continue;
      }

      // Where to look (for regular sections, not repeaters)
      let value: unknown;
      // group/base section: expect value under sections[section.key][field.key] OR scalar path section.key.field
      const groupObj = data.sections[section.key] as Record<string, unknown> | undefined;
      if (groupObj && Object.prototype.hasOwnProperty.call(groupObj, field.key)) {
        value = (groupObj as any)[field.key];
      } else {
        value = data.scalars[`${section.key}.${field.key}`];
      }

      const isEmpty = value === undefined || value === null || (typeof value === 'string' && value.length === 0);
      
      console.log(`[VALIDATION_VALUE] ${section.key}.${field.key}`, {
        value: typeof value === 'string' && value.length > 50 ? `${String(value).substring(0, 50)}...` : value,
        valueType: typeof value,
        isEmpty
      });

      if (isEmpty) {
        console.log(`[VALIDATION_FAILURE] Required field empty: ${section.key}.${field.key}`);
        failures.push({ path: `${section.key}.${field.key}`, message: 'required' });
      }
    }
  }

  // Documents
  console.log('[VALIDATION_DOCUMENTS]', {
    definedCount: form.documents?.length || 0,
    uploadedCount: data.documents.length,
    uploadedKeys: data.documents.map(d => d.doc_key)
  });
  
  if (Array.isArray(form.documents)) {
    for (const d of form.documents) {
      // Check if document is visible based on visibleWhen condition
      const visible = !d.visibleWhen || evaluateWhen(d.visibleWhen as any, { answers: { ...data.scalars, ...(data.sections as any) } });
      const required = d.required === true || (!!d.requiredWhen && evaluateWhen(d.requiredWhen as any, { answers: { ...data.scalars, ...(data.sections as any) } }));
      
      console.log(`[VALIDATION_DOCUMENT] ${d.key}`, {
        required,
        visible,
        hasVisibleWhen: !!d.visibleWhen,
        hasRequiredWhen: !!d.requiredWhen
      });
      
      if (!visible) {
        // Document not visible - skip validation entirely
        console.log(`[VALIDATION_DOCUMENT] Skipping (not visible): ${d.key}`);
        continue;
      }
      
      if (!required) {
        // Document visible but not required - skip validation
        console.log(`[VALIDATION_DOCUMENT] Skipping (not required): ${d.key}`);
        continue;
      }
      
      const found = data.documents.find((x) => x.doc_key === d.key);
      if (!found) {
        console.log(`[VALIDATION_FAILURE] Required document missing: ${d.key}`);
        failures.push({ path: `documents.${d.key}`, message: 'required' });
        continue;
      }
      
      console.log(`[VALIDATION_DOCUMENT] ${d.key} found`, {
        mimeType: found.mime_type,
        sizeBytes: found.size_bytes
      });
      
      if (Array.isArray(d.accept) && d.accept.length > 0 && !d.accept.includes(found.mime_type)) {
        console.log(`[VALIDATION_FAILURE] Invalid mime type for ${d.key}: ${found.mime_type}`);
        failures.push({ path: `documents.${d.key}`, message: 'invalid_mime' });
      }
      if (typeof d.maxSizeMB === 'number') {
        const maxBytes = d.maxSizeMB * 1024 * 1024;
        if (found.size_bytes > maxBytes) {
          console.log(`[VALIDATION_FAILURE] Document too large ${d.key}: ${found.size_bytes} > ${maxBytes}`);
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
            console.log(`[VALIDATION_FAILURE] Proof of address too old: ${Math.floor(ageMs / (24 * 60 * 60 * 1000))} days`);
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
            console.log(`[VALIDATION_FAILURE] Bank statement coverage too short: ${Math.floor(covDays)} days`);
            failures.push({ path: `documents.${d.key}`, message: `bank_coverage_${Math.floor(covDays)}d_below_required_${env.BANK_MIN_COVERAGE_DAYS}d` });
          }
        }
      }
    }
  }

  console.log('[VALIDATION_END]', {
    totalFailures: failures.length,
    failurePaths: failures.map(f => f.path)
  });

  return failures;
}


