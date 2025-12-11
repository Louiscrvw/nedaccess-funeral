import { AppDataSource } from '../config/typeorm.ops';
import { formatFieldValue } from './formatters';
import type { FieldFormat, FormatOptions } from './formatters';

/**
 * CSV Export Service
 * Handles exporting applications to CSV format with custom formatting
 */

interface CSVColumn {
  key: string;
  label: string;
  transformer?: (value: any) => string | undefined;
}

interface ApplicationRow {
  id: string | undefined;
  status: string | undefined;
  submitted_at: Date | null | undefined;
  created_at: Date | undefined;
  updated_at: Date | undefined;
  client_email: string | undefined;
  client_phone: string | undefined;
  product_name: string | undefined;
  product_key: string | undefined;
  answers: Record<string, any>;
}

/**
 * Escape CSV value (handle commas, quotes, newlines)
 */
function escapeCsvValue(value: any): string {
  if (value === null || value === undefined) return '';
  
  const str = String(value);
  
  // If contains comma, quote, or newline, wrap in quotes and escape internal quotes
  if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  
  return str;
}

/**
 * Format date to readable string
 */
function formatDate(date: Date | string | null): string {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';
  const parts = d.toISOString().split('T');
  return parts[0] || ''; // YYYY-MM-DD
}

/**
 * Format datetime to readable string
 */
function formatDateTime(date: Date | string | null): string {
  if (!date) return '';
  const d = typeof date === 'string' ? new Date(date) : date;
  if (isNaN(d.getTime())) return '';
  const parts = d.toISOString().replace('T', ' ').split('.');
  return parts[0] || ''; // YYYY-MM-DD HH:mm:ss
}

/**
 * Get file extension from MIME type
 */
export function getExtensionFromMimeType(mimeType: string): string {
  const map: Record<string, string> = {
    'application/pdf': 'pdf',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
    'application/msword': 'doc',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
    'application/vnd.ms-excel': 'xls',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx'
  };
  return map[mimeType] || 'bin';
}

/**
 * Get column definitions for a product form
 */
function getColumnDefinitionsForProduct(productKey: string, jsonSchema: any): CSVColumn[] {
  const baseColumns: CSVColumn[] = [
    { key: 'id', label: 'Application ID' },
    { key: 'status', label: 'Status' },
    { key: 'client_email', label: 'Client Email' },
    { key: 'client_phone', label: 'Client Phone' },
    { key: 'submitted_at', label: 'Submitted At', transformer: formatDateTime },
    { key: 'created_at', label: 'Created At', transformer: formatDateTime },
    { key: 'updated_at', label: 'Updated At', transformer: formatDateTime },
  ];

  // Extract form fields from sections
  const formColumns: CSVColumn[] = [];
  
  if (jsonSchema && Array.isArray(jsonSchema.sections)) {
    for (const section of jsonSchema.sections) {
      const sectionKey = section.key;
      
      if (section.type === 'repeater') {
        // For repeater sections, we'll create a JSON column
        formColumns.push({
          key: `${sectionKey}`,
          label: `${section.title} (JSON)`,
          transformer: (value) => {
            if (!value) return '';
            return JSON.stringify(value);
          }
        });
      } else if (Array.isArray(section.fields)) {
        // Regular fields
        for (const field of section.fields) {
          const fieldKey = `${sectionKey}.${field.key}`;
          const fieldLabel = `${section.title} - ${field.label}`;
          
          let transformer: ((value: any) => string | undefined) | undefined = undefined;
          
          // Check if field has formatting specification
          if ((field as any).format) {
            const format = (field as any).format as FieldFormat;
            const formatOptions = (field as any).formatOptions as FormatOptions | undefined;
            
            // Use formatFieldValue for fields with format specification
            transformer = (value) => formatFieldValue(value, format, formatOptions);
          } else {
            // Apply default transformers based on field type
            if (field.type === 'date') {
              transformer = formatDate;
            } else if (field.type === 'boolean') {
              transformer = (value) => value === true ? 'Yes' : value === false ? 'No' : '';
            } else if (field.type === 'signature') {
              transformer = (value) => value ? 'SIGNED' : 'NOT SIGNED';
            } else if (typeof field.type === 'object' || Array.isArray(field.type)) {
              transformer = (value) => JSON.stringify(value || '');
            }
          }
          
          const column: any = {
            key: fieldKey,
            label: fieldLabel,
          };
          if (transformer !== undefined && transformer !== null) {
            column.transformer = transformer;
          }
          formColumns.push(column);
        }
      }
    }
  }

  // Add document metadata columns
  if (jsonSchema && Array.isArray(jsonSchema.documents)) {
    for (const doc of jsonSchema.documents) {
      formColumns.push(
        {
          key: `doc_${doc.key}_filename`,
          label: `${doc.label} - Filename`
        },
        {
          key: `doc_${doc.key}_size`,
          label: `${doc.label} - Size (KB)`,
          transformer: (value) => value ? Math.round(value / 1024).toString() : ''
        },
        {
          key: `doc_${doc.key}_uploaded`,
          label: `${doc.label} - Upload Date`,
          transformer: formatDateTime
        }
      );
    }
  }

  return [...baseColumns, ...formColumns];
}

/**
 * Get nested value from object using dot notation
 */
function getNestedValue(obj: any, path: string): any {
  const keys = path.split('.');
  let current = obj;
  
  for (const key of keys) {
    if (current === null || current === undefined) return null;
    current = current[key];
  }
  
  return current;
}

/**
 * Validate that all form fields are included in CSV columns
 * Logs warnings for any missing fields
 */
function validateFieldCoverage(jsonSchema: any, columns: CSVColumn[]): void {
  if (!jsonSchema || !Array.isArray(jsonSchema.sections)) return;
  
  const columnKeys = new Set(columns.map(col => col.key));
  const missingFields: string[] = [];
  
  for (const section of jsonSchema.sections) {
    if (section.type === 'repeater') {
      if (!columnKeys.has(section.key)) {
        missingFields.push(`${section.key} (repeater)`);
      }
    } else if (Array.isArray(section.fields)) {
      for (const field of section.fields) {
        const fieldKey = `${section.key}.${field.key}`;
        if (!columnKeys.has(fieldKey)) {
          missingFields.push(fieldKey);
        }
      }
    }
  }
  
  if (missingFields.length > 0) {
    console.warn('[CSV_EXPORT] Missing fields in CSV columns:', missingFields);
  } else {
    console.log('[CSV_EXPORT] ✓ All form fields present in CSV columns');
  }
}

/**
 * Convert applications to CSV string
 */
export function applicationsToCSV(
  applications: ApplicationRow[],
  columns: CSVColumn[]
): string {
  // Add UTF-8 BOM for proper encoding in Excel
  const BOM = '\ufeff';
  
  if (applications.length === 0) {
    return BOM + columns.map(col => escapeCsvValue(col.label)).join(',') + '\n';
  }

  // Header row
  const header = columns.map(col => escapeCsvValue(col.label)).join(',');
  
  // Data rows
  const rows = applications.map(app => {
    return columns.map(col => {
      // Get value from application or answers
      let value: any;
      
      // Check if it's a base column (id, status, etc.)
      if (['id', 'status', 'client_email', 'client_phone', 'submitted_at', 'created_at', 'updated_at', 'product_name', 'product_key'].includes(col.key)) {
        value = app[col.key as keyof ApplicationRow];
      } else {
        // It's a form field, get from answers
        // Note: Answers are stored with flat keys like 'employment.employment_type', not nested
        value = app.answers[col.key];
      }
      
      // Apply transformer if exists
      if (col.transformer) {
        value = col.transformer(value);
      }
      
      return escapeCsvValue(value);
    }).join(',');
  });
  
  return BOM + [header, ...rows].join('\n');
}

/**
 * Fetch all applications for admin/integrations export, with full answers
 */
export async function fetchAllApplicationsForExport(
  productKey?: string,
  agentId?: string
): Promise<{ applications: ApplicationRow[]; columns: CSVColumn[]; productName: string }> {
  console.log('[CSV_EXPORT] Starting export with filters:', { productKey, agentId });
  
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Agent applications
  let agentQuery = `
    SELECT 
      aa.id,
      aa.status,
      aa.submitted_at,
      aa.created_at,
      aa.updated_at,
      u.email as client_email,
      u.cell_phone as client_phone,
      p.name as product_name,
      p.key_slug as product_key,
      COALESCE(afd.json_schema, fd.json_schema) as json_schema
    FROM agent_applications aa
    JOIN users u ON u.id = aa.client_id
    JOIN products p ON p.id = aa.product_id
    LEFT JOIN agent_form_definitions afd ON afd.id = aa.form_definition_id
    LEFT JOIN form_definitions fd ON fd.product_id = aa.product_id AND fd.is_active = 1
    WHERE aa.status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION')
  `;
  const agentParams: any[] = [];
  let agentIdx = 0;
  if (productKey) { agentQuery += ` AND p.key_slug = @${agentIdx}`; agentParams.push(productKey); agentIdx++; }
  if (agentId) { agentQuery += ` AND aa.agent_id = @${agentIdx}`; agentParams.push(agentId); agentIdx++; }
  agentQuery += ' ORDER BY aa.created_at DESC';
  const agentApps = await AppDataSource.query(agentQuery, agentParams);

  // Regular applications
  let userQuery = `
    SELECT 
      a.id,
      a.status,
      a.submitted_at,
      a.created_at,
      a.updated_at,
      u.email as client_email,
      u.cell_phone as client_phone,
      p.name as product_name,
      p.key_slug as product_key,
      fd.json_schema
    FROM applications a
    JOIN users u ON u.id = a.user_id
    JOIN products p ON p.id = a.product_id
    LEFT JOIN form_definitions fd ON fd.product_id = a.product_id AND fd.is_active = 1
    WHERE a.status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION')
  `;
  const userParams: any[] = [];
  let userIdx = 0;
  if (productKey) { userQuery += ` AND p.key_slug = @${userIdx}`; userParams.push(productKey); userIdx++; }
  userQuery += ' ORDER BY a.created_at DESC';
  const userApps = await AppDataSource.query(userQuery, userParams);

  const applications = [...agentApps, ...userApps];

  console.log('[CSV_EXPORT] Applications found:', {
    agentAppsCount: agentApps.length,
    userAppsCount: userApps.length,
    totalCount: applications.length,
    productKey,
    agentId,
    sampleStatuses: applications.slice(0, 3).map((a: any) => ({ id: a.id, status: a.status }))
  });

  if (applications.length === 0) {
    console.warn('[CSV_EXPORT] No applications found - returning empty result');
    return { applications: [], columns: [], productName: productKey || 'All Products' };
  }

  // Determine schema and columns (use first app's schema)
  const jsonSchema = applications[0]?.json_schema ? JSON.parse(applications[0].json_schema) : null;
  const productName = applications[0]?.product_name || productKey || 'All Products';
  
  console.log('[CSV_EXPORT] Schema check:', {
    hasSchema: !!jsonSchema,
    schemaKeys: jsonSchema ? Object.keys(jsonSchema) : [],
    hasSections: jsonSchema?.sections ? true : false,
    sectionsCount: jsonSchema?.sections?.length || 0,
    firstApp: {
      id: applications[0]?.id,
      product: applications[0]?.product_key,
      hasSchema: !!applications[0]?.json_schema
    }
  });
  
  const columns = getColumnDefinitionsForProduct(productKey || 'all', jsonSchema);
  
  console.log('[CSV_EXPORT] Columns generated:', {
    columnsCount: columns.length,
    columnKeys: columns.map(c => c.key).slice(0, 10)
  });
  
  // Validate field coverage
  validateFieldCoverage(jsonSchema, columns);

  // Fetch answers from both sources
  const appIds = applications.map((a: any) => a.id);
  const placeholders = appIds.map((_, i) => `@${i}`).join(',');
  const agentAnswersSql = appIds.length ? `
    SELECT application_id, field_key, field_value FROM agent_application_answers WHERE application_id IN (${placeholders})
  ` : '';
  const userAnswersSql = appIds.length ? `
    SELECT application_id, field_key, field_value FROM application_answers WHERE application_id IN (${placeholders})
  ` : '';
  
  // Fetch section answers (repeater sections like debt_obligations, assets)
  const agentSectionAnswersSql = appIds.length ? `
    SELECT application_id, section_key, section_data FROM agent_application_section_answers WHERE application_id IN (${placeholders})
  ` : '';
  const userSectionAnswersSql = appIds.length ? `
    SELECT application_id, section_key, section_data FROM application_section_answers WHERE application_id IN (${placeholders})
  ` : '';

  console.log('[CSV_EXPORT] Fetching answers for app IDs:', appIds);
  
  const [agentAnswers, userAnswers, agentSectionAnswers, userSectionAnswers] = await Promise.all([
    agentAnswersSql ? AppDataSource.query(agentAnswersSql, appIds) : Promise.resolve([]),
    userAnswersSql ? AppDataSource.query(userAnswersSql, appIds) : Promise.resolve([]),
    agentSectionAnswersSql ? AppDataSource.query(agentSectionAnswersSql, appIds) : Promise.resolve([]),
    userSectionAnswersSql ? AppDataSource.query(userSectionAnswersSql, appIds) : Promise.resolve([]),
  ]);

  console.log('[CSV_EXPORT] Answers fetched:', {
    agentAnswersCount: agentAnswers.length,
    userAnswersCount: userAnswers.length,
    agentSectionAnswersCount: agentSectionAnswers.length,
    userSectionAnswersCount: userSectionAnswers.length,
    sampleAgentAnswer: agentAnswers[0],
    sampleUserAnswer: userAnswers[0]
  });

  const answersByAppId: Record<string, Record<string, any>> = {};
  const ingest = (rows: any[]) => {
    for (const r of rows) {
      const appId = r.application_id;
      if (!appId) continue;
      if (!answersByAppId[appId]) answersByAppId[appId] = {};
      try {
        answersByAppId[appId][r.field_key] = JSON.parse(r.field_value);
      } catch {
        answersByAppId[appId][r.field_key] = r.field_value;
      }
    }
  };
  const ingestSections = (rows: any[]) => {
    for (const r of rows) {
      const appId = r.application_id;
      if (!appId) continue;
      if (!answersByAppId[appId]) answersByAppId[appId] = {};
      try {
        // Parse section_data and add it directly under section_key
        answersByAppId[appId][r.section_key] = JSON.parse(r.section_data);
      } catch {
        answersByAppId[appId][r.section_key] = r.section_data;
      }
    }
  };
  ingest(agentAnswers as any);
  ingest(userAnswers as any);
  ingestSections(agentSectionAnswers as any);
  ingestSections(userSectionAnswers as any);

  console.log('[CSV_EXPORT] Answers by app ID:', {
    appIdsWithAnswers: Object.keys(answersByAppId),
    sampleAnswers: answersByAppId[appIds[0]],
    totalAnswerKeys: Object.keys(answersByAppId).length
  });

  console.log('[CSV_EXPORT] Answers ingested:', {
    agentAnswersCount: (agentAnswers as any).length,
    userAnswersCount: (userAnswers as any).length,
    agentSectionAnswersCount: (agentSectionAnswers as any).length,
    userSectionAnswersCount: (userSectionAnswers as any).length,
    appIdsWithAnswers: Object.keys(answersByAppId),
    sampleApp11Answers: answersByAppId['11'] ? Object.keys(answersByAppId['11']).slice(0, 10) : 'no app 11'
  });

  // Fetch documents for all applications
  const docsSql = appIds.length ? `
    SELECT application_id, doc_key, file_path, size_bytes, created_at 
    FROM application_documents 
    WHERE application_id IN (${placeholders})
  ` : '';

  const docs = docsSql ? await AppDataSource.query(docsSql, appIds) : [];

  const documentsByAppId: Record<string, Record<string, any>> = {};
  for (const doc of docs) {
    const appId = doc.application_id;
    if (!appId) continue;
    if (!documentsByAppId[appId]) documentsByAppId[appId] = {};
    documentsByAppId[appId][doc.doc_key] = {
      filename: doc.file_path || doc.doc_key,
      size: doc.size_bytes,
      uploaded: doc.created_at
    };
  }

  const applicationsWithAnswers: ApplicationRow[] = applications.map((app: any) => ({
    id: app.id,
    status: app.status,
    submitted_at: app.submitted_at,
    created_at: app.created_at,
    updated_at: app.updated_at,
    client_email: app.client_email,
    client_phone: app.client_phone,
    product_name: app.product_name,
    product_key: app.product_key,
    answers: {
      ...answersByAppId[app.id] || {},
      // Flatten document metadata into answers with doc_ prefix
      ...Object.entries(documentsByAppId[app.id] || {}).reduce((acc, [key, doc]: [string, any]) => {
        acc[`doc_${key}_filename`] = doc.filename;
        acc[`doc_${key}_size`] = doc.size;
        acc[`doc_${key}_uploaded`] = doc.uploaded;
        return acc;
      }, {} as any)
    }
  }));

  console.log('[CSV_EXPORT] Final result:', {
    applicationsCount: applicationsWithAnswers.length,
    columnsCount: columns.length,
    sampleAnswersKeys: applicationsWithAnswers[0] ? Object.keys(applicationsWithAnswers[0].answers) : [],
    sampleApp: applicationsWithAnswers[0] ? {
      id: applicationsWithAnswers[0].id,
      answerCount: Object.keys(applicationsWithAnswers[0].answers).length,
      sampleAnswers: Object.keys(applicationsWithAnswers[0].answers).slice(0, 10)
    } : null,
    productName
  });

  // Debug: Check if answers are matching columns
  if (applicationsWithAnswers.length > 0 && applicationsWithAnswers[0]) {
    const app = applicationsWithAnswers[0];
    const fieldColumns = columns.filter(c => !c.key.startsWith('id') && !c.key.startsWith('status'));
    const matchedColumns = fieldColumns.filter(c => app.answers[c.key] !== undefined);
    console.log('[CSV_EXPORT] Column matching:', {
      totalColumns: columns.length,
      fieldColumns: fieldColumns.length,
      answersCount: Object.keys(app.answers).length,
      matchedColumns: matchedColumns.length,
      unmatchedSampleColumns: fieldColumns.slice(0, 5).map(c => ({ key: c.key, hasValue: app.answers[c.key] !== undefined })),
      sampleAnswerKeys: Object.keys(app.answers).slice(0, 5)
    });
  }

  return { applications: applicationsWithAnswers, columns, productName };
}

/**
 * Fetch applications for agent and product, with full answers (kept for backward compatibility)
 */
export async function fetchAgentApplicationsForExport(
  agentId: string,
  productKey?: string
): Promise<{ applications: ApplicationRow[]; columns: CSVColumn[]; productName: string }> {
  return fetchAllApplicationsForExport(productKey, agentId);
}

/**
 * Fetch applications for specific agent, with full answers
 */
export async function fetchAgentApplicationsForExportOld(
  agentId: string,
  productKey?: string
): Promise<{ applications: ApplicationRow[]; columns: CSVColumn[]; productName: string }> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Build query with optional product filter
  let query = `
    SELECT 
      aa.id,
      aa.status,
      aa.submitted_at,
      aa.created_at,
      aa.updated_at,
      u.email as client_email,
      u.cell_phone as client_phone,
      p.name as product_name,
      p.key_slug as product_key,
      afd.json_schema
    FROM agent_applications aa
    JOIN users u ON u.id = aa.client_id
    JOIN products p ON p.id = aa.product_id
    JOIN agent_form_definitions afd ON afd.id = aa.form_definition_id
    WHERE aa.agent_id = @0
  `;
  
  const params: any[] = [agentId];
  
  if (productKey) {
    query += ' AND p.key_slug = @1';
    params.push(productKey);
  }
  
  query += ' ORDER BY aa.created_at DESC';
  
  const applications = await AppDataSource.query(query, params);
  
  if (applications.length === 0) {
    return {
      applications: [],
      columns: [],
      productName: productKey || 'All Products'
    };
  }

  // Get the form schema (use first application's schema)
  const jsonSchema = applications[0]?.json_schema ? JSON.parse(applications[0].json_schema) : null;
  const productName = applications[0]?.product_name || productKey || 'All Products';

  // Get column definitions
  const columns = getColumnDefinitionsForProduct(productKey || 'all', jsonSchema);

  // Fetch answers for all applications
  const applicationIds = applications.map((app: any) => app.id);
  
  const answersQuery = `
    SELECT application_id, field_key, field_value
    FROM agent_application_answers
    WHERE application_id IN (${applicationIds.map((_: any, i: number) => `@${i}`).join(',')})
  `;
  
  const answersRows = await AppDataSource.query(answersQuery, applicationIds);

  // Group answers by application_id
  const answersByAppId: Record<string, Record<string, any>> = {};
  for (const answer of answersRows) {
    const appId = answer.application_id;
    if (!appId) continue;
    if (!answersByAppId[appId]) {
      answersByAppId[appId] = {};
    }
    try {
      answersByAppId[appId][answer.field_key] = JSON.parse(answer.field_value);
    } catch (e) {
      answersByAppId[appId][answer.field_key] = answer.field_value;
    }
  }

  // Merge answers into applications
  const applicationsWithAnswers: ApplicationRow[] = applications.map((app: any) => ({
    id: app.id,
    status: app.status,
    submitted_at: app.submitted_at,
    created_at: app.created_at,
    updated_at: app.updated_at,
    client_email: app.client_email,
    client_phone: app.client_phone,
    product_name: app.product_name,
    product_key: app.product_key,
    answers: answersByAppId[app.id] || {}
  }));

  return {
    applications: applicationsWithAnswers,
    columns,
    productName
  };
}

