import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

/**
 * Get signature templates by product key
 * @param productKey - Product key
 * @returns Array of signature template rows
 */
export async function getSignatureTemplatesByProductKey(productKey: string) {
	return runQuery<any>(
		'SELECT id, product_key, template_key, doc_key, template_html, required_fields, is_active, created_at, updated_at FROM signature_templates WHERE product_key=@0 ORDER BY created_at DESC',
		[productKey]
	);
}

/**
 * Get signature template by product key and template key
 * @param productKey - Product key
 * @param templateKey - Template key
 * @returns Signature template row
 */
export async function getSignatureTemplateByProductKeyAndTemplateKey(
	productKey: string,
	templateKey: string
) {
	return runQuery<any>(
		'SELECT TOP 1 id, product_key, template_key, doc_key, template_html, required_fields, is_active, created_at, updated_at FROM signature_templates WHERE product_key=@0 AND template_key=@1',
		[productKey, templateKey]
	);
}

/**
 * Get signature template by ID
 * @param id - Template ID
 * @returns Signature template row
 */
export async function getSignatureTemplateById(id: number | string) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM signature_templates WHERE product_key=@0 AND template_key=@1',
		[id]
	);
}

/**
 * Update signature template
 * @param params - Template parameters
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateSignatureTemplate(params: {
	productKey: string;
	templateKey: string;
	docKey: string;
	templateHtml: string;
	requiredFields: string | null;
	isActive: number;
}, runner?: QueryRunner) {
	return runQuery<any>(
		'UPDATE signature_templates SET doc_key=@0, template_html=@1, required_fields=@2, is_active=@3, updated_at=GETUTCDATE() WHERE product_key=@4 AND template_key=@5',
		[
			params.docKey,
			params.templateHtml,
			params.requiredFields,
			params.isActive,
			params.productKey,
			params.templateKey,
		],
		runner
	);
}

/**
 * Insert signature template
 * @param params - Template parameters
 * @param runner - Optional query runner for transactions
 * @returns Insert result
 */
export async function insertSignatureTemplate(params: {
	productKey: string;
	templateKey: string;
	docKey: string;
	templateHtml: string;
	requiredFields: string | null;
	isActive: number;
}, runner?: QueryRunner) {
	return runQuery<any>(
		'INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active) VALUES (@0, @1, @2, @3, @4, @5)',
		[
			params.productKey,
			params.templateKey,
			params.docKey,
			params.templateHtml,
			params.requiredFields,
			params.isActive,
		],
		runner
	);
}

/**
 * Delete signature template
 * @param productKey - Product key
 * @param templateKey - Template key
 * @param runner - Optional query runner for transactions
 * @returns Delete result
 */
export async function deleteSignatureTemplate(
	productKey: string,
	templateKey: string,
	runner?: QueryRunner
) {
	return runQuery<any>(
		'DELETE FROM signature_templates WHERE product_key=@0 AND template_key=@1',
		[productKey, templateKey],
		runner
	);
}

