import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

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
		'UPDATE form_definitions SET is_active=1 WHERE id=@0',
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

