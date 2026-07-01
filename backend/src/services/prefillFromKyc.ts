import type { FormJson, Field, Section } from '../types/form';
import { applications as QApplications, identities as QIdentities, contactDetails as QContactDetails, addresses as QAddresses, employmentDetails as QEmploymentDetails, users as QUsers, applicationAnswers as QApplicationAnswers } from '../queries';

function flattenPrefillTargets(form: FormJson): Array<{ path: string; sourceKey: string; fieldType?: string }> {
  const targets: Array<{ path: string; sourceKey: string; fieldType?: string }> = [];
  for (const section of form.sections as Section[]) {
    const base = (section as any).type === 'repeater' ? null : section.key;
    if (!base) continue;
    if (!('fields' in section)) continue;
    for (const field of section.fields as Field[]) {
      const src = (field as any).prefillFromKyc as string | undefined;
      if (!src) continue;
      targets.push({ path: `${base}.${field.key}`, sourceKey: src, fieldType: field.type });
    }
  }
  return targets;
}

export async function prefillFromKyc(applicationId: number, form: FormJson) {
  // Get application to find user_id and agent info
  const appRows = await QApplications.getApplicationUserForPrefill(applicationId);
  if (!appRows.length) return { updated: [] as string[] };
  const userId = appRows[0].user_id;
  const agentId = appRows[0].onboarded_by_agent_id;

  // Get identity from normalized table
  const ident = await QIdentities.getIdentityForPrefill(userId);

  // Get contact details
  const contact = await QContactDetails.getContactDetailsForPrefill(userId);

  // Get addresses (both postal and residential)
  const addresses = await QAddresses.getAddressesForPrefill(userId);

  // Get employment details
  const employmentRow = await QEmploymentDetails.getEmploymentDetailsByUserId(Number(userId));
  const employment = employmentRow ? [employmentRow] : [];

  // Get agent details if this application was created by an agent
  let agentNumber = null;
  if (agentId) {
    const agentRows = await QUsers.getAgentNumber(agentId);
    if (agentRows.length && agentRows[0].agent_number) {
      agentNumber = agentRows[0].agent_number;
    }
  }

  // Build source map from normalized data
  const srcMap: Record<string, unknown> = {};

  // Identity fields
  if (ident.length > 0) {
    const id = ident[0];
    srcMap['identities.title'] = id.title ?? null;
    srcMap['identities.first_name'] = id.first_name ?? null;
    srcMap['identities.middle_name'] = id.middle_name ?? null;
    srcMap['identities.last_name'] = id.last_name ?? null;
    srcMap['identities.date_of_birth'] = id.date_of_birth ?? null;
    srcMap['identities.dob'] = id.date_of_birth ?? null; // Alias for backwards compat
    srcMap['identities.sex'] = id.sex ?? null;
    srcMap['identities.nationality'] = id.nationality ?? null;
    srcMap['identities.place_of_birth'] = id.place_of_birth ?? null;
    srcMap['identities.country_of_birth'] = id.country_of_birth ?? null;
    srcMap['identities.residence_status'] = id.residence_status ?? null;
    srcMap['identities.id_type'] = id.id_type ?? null;
    srcMap['identities.id_number'] = id.id_number ?? null;
    srcMap['identities.passport_issue_date'] = id.passport_issue_date ?? null;
    srcMap['identities.passport_expiry_date'] = id.passport_expiry_date ?? null;
    srcMap['identities.passport_issue_place'] = id.passport_issue_place ?? null;
    srcMap['identities.passport_issue_country'] = id.passport_issue_country ?? null;

    // Legacy field mappings for old forms
    srcMap['identities.surname'] = id.last_name ?? null;
    srcMap['identities.first_names'] = id.first_name ? 
      (id.middle_name ? `${id.first_name} ${id.middle_name}` : id.first_name) : null;
  }

  // Contact fields
  if (contact.length > 0) {
    const c = contact[0];
    srcMap['contact_details.mobile_country_code'] = c.mobile_country_code ?? null;
    srcMap['contact_details.mobile_number'] = c.mobile_number ?? null;
    srcMap['contact_details.email'] = c.email ?? null;
    srcMap['contact_details.allow_email'] = c.allow_email ?? false;
    srcMap['contact_details.allow_sms'] = c.allow_sms ?? false;
    srcMap['contact_details.allow_phone'] = c.allow_phone ?? false;
    srcMap['contact_details.allow_direct_mail'] = c.allow_direct_mail ?? false;
  }

  // Address fields (separate postal and residential)
  const postalAddr = (addresses as any[]).find((a: any) => a.address_type === 'POSTAL');
  const residentialAddr = (addresses as any[]).find((a: any) => a.address_type === 'RESIDENTIAL');

  if (postalAddr) {
    srcMap['addresses.postal.address_line_1'] = postalAddr.address_line_1 ?? null;
    srcMap['addresses.postal.address_line_2'] = postalAddr.address_line_2 ?? null;
    srcMap['addresses.postal.suburb'] = postalAddr.suburb ?? null;
    srcMap['addresses.postal.city'] = postalAddr.city ?? null;
    srcMap['addresses.postal.region'] = postalAddr.region ?? null;
    srcMap['addresses.postal.postal_code'] = postalAddr.postal_code ?? null;
    srcMap['addresses.postal.country'] = postalAddr.country ?? null;
  }

  if (residentialAddr) {
    srcMap['addresses.residential.unit_number'] = residentialAddr.unit_number ?? null;
    srcMap['addresses.residential.building_name'] = residentialAddr.building_name ?? null;
    srcMap['addresses.residential.street_number'] = residentialAddr.street_number ?? null;
    srcMap['addresses.residential.street_name'] = residentialAddr.street_name ?? null;
    srcMap['addresses.residential.suburb'] = residentialAddr.suburb ?? null;
    srcMap['addresses.residential.city'] = residentialAddr.city ?? null;
    srcMap['addresses.residential.region'] = residentialAddr.region ?? null;
    srcMap['addresses.residential.postal_code'] = residentialAddr.postal_code ?? null;
    srcMap['addresses.residential.country'] = residentialAddr.country ?? null;
  }

  // Employment fields
  if (employment.length > 0) {
    const emp = employment[0]!;
    srcMap['employment.employment_status'] = emp.employment_status ?? null;
    srcMap['employment.occupation'] = emp.occupation ?? null;
    srcMap['employment.employer_name'] = emp.employer_name ?? null;
    srcMap['employment.income_frequency'] = emp.income_frequency ?? null;
    srcMap['employment.total_monthly_income'] = emp.total_monthly_income ?? null;
    srcMap['employment.married_in_community_of_property'] = emp.married_in_community_of_property ?? false;
    srcMap['employment.srcfunds_salary'] = emp.srcfunds_salary ?? false;
    srcMap['employment.srcfunds_business'] = emp.srcfunds_business ?? false;
    srcMap['employment.srcfunds_investment'] = emp.srcfunds_investment ?? false;
    srcMap['employment.srcfunds_pension'] = emp.srcfunds_pension ?? false;
    srcMap['employment.srcfunds_other'] = emp.srcfunds_other ?? false;
    srcMap['employment.srcfunds_other_description'] = emp.srcfunds_other_description ?? null;
    
    // Build source of funds comma-separated list
    const sources: string[] = [];
    if (emp.srcfunds_salary) sources.push('Salary');
    if (emp.srcfunds_business) sources.push('Business');
    if (emp.srcfunds_investment) sources.push('Investment');
    if (emp.srcfunds_pension) sources.push('Pension');
    if (emp.srcfunds_other) sources.push(emp.srcfunds_other_description || 'Other');
    srcMap['employment.source_of_funds'] = sources.length > 0 ? sources.join(', ') : null;
  }

  // Agent number (if application was created by an agent)
  if (agentNumber) {
    srcMap['users.agent_number'] = agentNumber;
  }

  const targets = flattenPrefillTargets(form);
  const updates: Array<{ key: string; value: unknown }> = [];
  for (const t of targets) {
    if (Object.prototype.hasOwnProperty.call(srcMap, t.sourceKey)) {
      let val = (srcMap as any)[t.sourceKey];
      if (t.fieldType === 'date' && val instanceof Date) {
        val = val.toISOString().slice(0, 10);
      } else if (t.fieldType === 'date' && typeof val === 'string' && val.includes('T')) {
        val = val.slice(0, 10);
      }
      updates.push({ key: t.path, value: val });
    }
  }
  if (!updates.length) return { updated: [] as string[] };

  await QApplicationAnswers.bulkUpsertApplicationAnswers(
    applicationId,
    updates.map((u) => ({ key: u.key, value: JSON.stringify(u.value) }))
  );

  return { updated: updates.map((u) => u.key) };
}
