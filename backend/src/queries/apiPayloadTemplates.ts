import { runQuery, withTransaction } from './base';

export interface ApiPayloadTemplateRow {
  id: number;
  service_key: string;
  environment: string;
  operation: string;
  template_json: string;
  description: string | null;
  updated_by: string;
  updated_at: string;
}

export async function listPayloadTemplates(serviceKey: string, environment: string): Promise<ApiPayloadTemplateRow[]> {
  return runQuery<ApiPayloadTemplateRow[]>(
    `SELECT id, service_key, environment, operation, template_json, description, updated_by, updated_at
       FROM api_payload_templates
      WHERE service_key=@0 AND environment=@1
      ORDER BY operation`,
    [serviceKey, environment]
  );
}

export async function getPayloadTemplate(serviceKey: string, environment: string, operation: string): Promise<ApiPayloadTemplateRow | null> {
  const rows = await runQuery<ApiPayloadTemplateRow[]>(
    `SELECT TOP 1 id, service_key, environment, operation, template_json, description, updated_by, updated_at
       FROM api_payload_templates
      WHERE service_key=@0 AND environment=@1 AND operation=@2`,
    [serviceKey, environment, operation]
  );
  return rows[0] ?? null;
}

export async function upsertPayloadTemplate(params: {
  serviceKey: string;
  environment: string;
  operation: string;
  templateJson: string;
  description?: string | null;
  changedBy: string;
}): Promise<void> {
  const { serviceKey, environment, operation, templateJson, description, changedBy } = params;
  await withTransaction(async (qr) => {
    await runQuery(
      `MERGE api_payload_templates AS target
       USING (SELECT @0 AS service_key, @1 AS environment, @2 AS operation) AS source
       ON target.service_key = source.service_key
          AND target.environment = source.environment
          AND target.operation = source.operation
       WHEN MATCHED THEN
         UPDATE SET template_json=@3, description=ISNULL(@4, target.description), updated_by=@5, updated_at=GETUTCDATE()
       WHEN NOT MATCHED THEN
         INSERT (service_key, environment, operation, template_json, description, updated_by)
         VALUES (@0, @1, @2, @3, @4, @5);`,
      [serviceKey, environment, operation, templateJson, description ?? null, changedBy],
      qr
    );
  });
}

