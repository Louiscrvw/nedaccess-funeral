import { QueryRunner } from 'typeorm';
import { runQuery, SqlParams } from './base';

/**
 * Get active agent form definition by product ID
 * @param productId - Product ID
 * @returns Form definition row with id
 */
export async function getActiveAgentFormDefinitionByProductId(productId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM agent_form_definitions WHERE product_id = @0 AND is_active = 1 ORDER BY version DESC',
    [productId]
  );
}

/**
 * Get active form definition by product ID (fallback to regular form_definitions)
 * @param productId - Product ID
 * @returns Form definition row with id
 */
export async function getActiveFormDefinitionByProductId(productId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 id FROM form_definitions WHERE product_id = @0 AND is_active = 1 ORDER BY version DESC',
    [productId]
  );
}

/**
 * Get agent form definition JSON schema by ID
 * @param formDefinitionId - Form definition ID
 * @returns Form definition row with json_schema
 */
export async function getAgentFormDefinitionSchema(formDefinitionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 json_schema FROM agent_form_definitions WHERE id = @0',
    [formDefinitionId]
  );
}

/**
 * Get form definition JSON schema by ID (fallback to regular form_definitions)
 * @param formDefinitionId - Form definition ID
 * @returns Form definition row with json_schema
 */
export async function getFormDefinitionSchema(formDefinitionId: number | string) {
  return runQuery<any>(
    'SELECT TOP 1 json_schema FROM form_definitions WHERE id = @0',
    [formDefinitionId]
  );
}

/**
 * Get form definition by product ID and version
 * @param productId - Product ID
 * @param version - Form version
 * @returns Form definition row with id
 */
export async function getFormDefinitionByProductIdAndVersion(
	productId: number | string,
	version: number | string
) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1',
		[productId, version]
	);
}

/**
 * Deactivate all form definitions for a product
 * @param productId - Product ID
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function deactivateAllFormDefinitionsByProductId(
	productId: number | string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		'UPDATE form_definitions SET is_active=0 WHERE product_id=@0',
		[productId],
		runner
	);
}

/**
 * Activate form definition by ID
 * @param formDefinitionId - Form definition ID
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function activateFormDefinitionById(
	formDefinitionId: number | string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		'UPDATE form_definitions SET is_active=1, updated_at=GETUTCDATE() WHERE id=@0',
		[formDefinitionId],
		runner
	);
}

/**
 * Get form definition schema by agent application ID
 * @param applicationId - Agent application ID
 * @returns Form definition row with json_schema
 */
export async function getFormDefinitionSchemaByAgentApplicationId(applicationId: number | string) {
  return runQuery<any>(
    'SELECT json_schema FROM form_definitions WHERE id = (SELECT form_definition_id FROM agent_applications WHERE id = @0)',
    [applicationId]
  );
}

/**
 * Get next form version for a product
 * @param productId - Product ID
 * @returns Next version number
 */
export async function getNextFormVersion(productId: number) {
	const result = await runQuery<any>(
		'SELECT COALESCE(MAX(version),0)+1 AS v FROM form_definitions WHERE product_id=@0',
		[productId]
	);
	return result[0]?.v ?? 1;
}

/**
 * Check if form definition exists for product and version
 * @param productId - Product ID
 * @param version - Version number
 * @returns Form definition row if exists
 */
export async function checkFormDefinitionExists(productId: number, version: number) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM form_definitions WHERE product_id=@0 AND version=@1',
		[productId, version]
	);
}

/**
 * Get form definition by ID
 */
export async function getFormDefinitionById(id: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, product_id, version, json_schema, is_active FROM form_definitions WHERE id=@0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get form definition by ID for validation (just json_schema)
 */
export async function getFormDefinitionSchemaById(id: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 json_schema FROM form_definitions WHERE id=@0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get form definition by ID for activation (id and product_id)
 */
export async function getFormDefinitionForActivation(id: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, product_id FROM form_definitions WHERE id=@0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get form definition by ID for update (id and is_active)
 */
export async function getFormDefinitionForUpdate(id: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, is_active FROM form_definitions WHERE id=@0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Get latest form by product key (any form, ordered by created_at)
 */
export async function getLatestFormByProductKey(productKey: string): Promise<any[]> {
	const sql = `
		SELECT TOP 1 fd.id, fd.product_id, fd.version, fd.json_schema, fd.is_active
		FROM form_definitions fd
		JOIN products p ON p.id = fd.product_id
		WHERE p.key_slug=@0
		ORDER BY fd.created_at DESC
	`;
	return runQuery<any[]>(sql, [productKey]);
}

/**
 * Get active form by product key
 */
export async function getActiveFormByProductKey(productKey: string): Promise<any[]> {
	const sql = `
		SELECT TOP 1 fd.id, fd.product_id, fd.version, fd.json_schema, fd.is_active
		FROM form_definitions fd
		JOIN products p ON p.id = fd.product_id
		WHERE p.key_slug=@0 AND fd.is_active=1
		ORDER BY fd.updated_at DESC
	`;
	return runQuery<any[]>(sql, [productKey]);
}

/**
 * Get active form by product ID (for cloning)
 */
export async function getActiveFormByProductId(productId: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, json_schema FROM form_definitions WHERE product_id=@0 AND is_active=1 ORDER BY updated_at DESC';
	return runQuery<any[]>(sql, [productId]);
}

/**
 * Get form definition by ID for export (id, version, json_schema)
 */
export async function getFormDefinitionForExport(id: number): Promise<any[]> {
	const sql = 'SELECT TOP 1 id, version, json_schema FROM form_definitions WHERE id=@0';
	return runQuery<any[]>(sql, [id]);
}

/**
 * Update form definition
 * @param productId - Product ID
 * @param version - Version number
 * @param jsonSchema - JSON schema string
 * @returns Update result
 */
export async function updateFormDefinition(productId: number, version: number, jsonSchema: string) {
	return runQuery<any>(
		'UPDATE form_definitions SET json_schema=@0, updated_at=GETUTCDATE() WHERE product_id=@1 AND version=@2',
		[jsonSchema, productId, version]
	);
}

/**
 * Update form definition by ID
 */
export async function updateFormDefinitionById(id: number, jsonSchema: string): Promise<void> {
	const sql = 'UPDATE form_definitions SET json_schema=@1, updated_at=GETUTCDATE() WHERE id=@0';
	const queryParams: SqlParams = [id, jsonSchema];
	return runQuery<void>(sql, queryParams);
}

/**
 * Insert form definition
 * @param productId - Product ID
 * @param version - Version number
 * @param jsonSchema - JSON schema string
 * @param isActive - Whether form is active (1 or 0)
 * @returns Insert result with id
 */
export async function insertFormDefinition(productId: number, version: number, jsonSchema: string, isActive: number): Promise<{ id: number }[]> {
	return runQuery<{ id: number }[]>(
		'INSERT INTO form_definitions (product_id, version, json_schema, is_active) OUTPUT INSERTED.id VALUES (@0, @1, @2, @3)',
		[productId, version, jsonSchema, isActive]
	);
}

/**
 * List agent form definitions
 */
export async function listAgentFormDefinitions(): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT 
			afd.id,
			afd.product_id,
			afd.version,
			afd.title,
			afd.description,
			afd.is_active,
			afd.created_at,
			p.name as product_name,
			p.key_slug as product_key
		FROM agent_form_definitions afd
		JOIN products p ON p.id = afd.product_id
		WHERE afd.is_active = 1
		ORDER BY p.name, afd.version DESC`
	);
}

/**
 * Get agent form definition by ID (with product info)
 */
export async function getAgentFormDefinitionById(formId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT 
			afd.id,
			afd.product_id,
			afd.version,
			afd.json_schema,
			afd.title,
			afd.description,
			afd.is_active,
			afd.created_at,
			p.name as product_name,
			p.key_slug as product_key
		FROM agent_form_definitions afd
		JOIN products p ON p.id = afd.product_id
		WHERE afd.id = @0 AND afd.is_active = 1`,
		[formId]
	);
}

/**
 * Check if agent form definition version exists
 */
export async function checkAgentFormDefinitionVersionExists(productId: number, version: number): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP 1 id FROM agent_form_definitions WHERE product_id = @0 AND version = @1`,
		[productId, version]
	);
}

/**
 * Insert agent form definition
 */
export async function insertAgentFormDefinition(params: {
	productId: number;
	version: number;
	jsonSchema: string;
	title: string;
	description: string | null;
}): Promise<{ id: number }[]> {
	return runQuery<{ id: number }[]>(
		`INSERT INTO agent_form_definitions (product_id, version, json_schema, title, description)
		OUTPUT INSERTED.id
		VALUES (@0, @1, @2, @3, @4)`,
		[params.productId, params.version, params.jsonSchema, params.title, params.description]
	);
}

/**
 * Update agent form definition
 */
export async function updateAgentFormDefinition(formId: number | string, fields: {
	title?: string;
	description?: string | null;
	jsonSchema?: string;
	isActive?: number;
}): Promise<void> {
	const updates: string[] = [];
	const params: any[] = [];
	let paramIndex = 0;

	if (fields.title !== undefined) {
		updates.push(`title = @${paramIndex}`);
		params.push(fields.title);
		paramIndex++;
	}
	if (fields.description !== undefined) {
		updates.push(`description = @${paramIndex}`);
		params.push(fields.description);
		paramIndex++;
	}
	if (fields.jsonSchema !== undefined) {
		updates.push(`json_schema = @${paramIndex}`);
		params.push(fields.jsonSchema);
		paramIndex++;
	}
	if (fields.isActive !== undefined) {
		updates.push(`is_active = @${paramIndex}`);
		params.push(fields.isActive);
		paramIndex++;
	}

	if (updates.length === 0) return;

	updates.push(`updated_at = GETUTCDATE()`);
	params.push(formId);

	await runQuery<void>(
		`UPDATE agent_form_definitions SET ${updates.join(', ')} WHERE id = @${paramIndex}`,
		params
	);
}

/**
 * Check if agent form definition exists
 */
export async function checkAgentFormDefinitionExists(formId: number | string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT TOP 1 id FROM agent_form_definitions WHERE id = @0`,
		[formId]
	);
}

/**
 * Fetch raw json_schema by product key (with optional version filter)
 */
export async function fetchFormJsonByProductKey(productKey: string, version?: number): Promise<any[]> {
	const params: any[] = [productKey];
	let sql = `SELECT TOP 1 fd.json_schema FROM form_definitions fd JOIN products p ON p.id = fd.product_id WHERE p.key_slug = @0`;
	if (typeof version === 'number') {
		sql += ' AND fd.version = @1';
		params.push(version);
	} else {
		sql += ' AND fd.is_active = 1';
	}
	sql += ' ORDER BY fd.version DESC';
	return runQuery<any[]>(sql, params);
}

/**
 * Fetch raw json_schema by product ID (with optional version filter)
 */
export async function fetchFormJsonByProductId(productId: number, version?: number): Promise<any[]> {
	const params: any[] = [productId];
	let sql = `SELECT TOP 1 json_schema FROM form_definitions WHERE product_id = @0`;
	if (typeof version === 'number') {
		sql += ' AND version = @1';
		params.push(version);
	} else {
		sql += ' AND is_active = 1';
	}
	sql += ' ORDER BY version DESC';
	return runQuery<any[]>(sql, params);
}

/**
 * Toggle form definition active status
 * @param productId - Product ID
 * @param version - Version number
 * @param isActive - Whether form should be active
 * @returns Update result
 */
export async function toggleFormDefinitionActive(productId: number, version: number, isActive: boolean) {
	const activeValue = isActive ? 1 : 0;
	return runQuery<any>(
		'UPDATE form_definitions SET is_active=@0 WHERE product_id=@1 AND version=@2',
		[activeValue, productId, version]
	);
}
