import { runQuery } from './base';

/**
 * Get all active signature templates for a product key
 */
export async function getActiveSignatureTemplates(productKey: string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, product_key, template_key, doc_key, template_html, required_fields, is_active
		 FROM signature_templates
		 WHERE product_key=@0 AND is_active=1`,
		[productKey]
	);
}

/**
 * Get all signature templates (including inactive) for a product key
 */
export async function getSignatureTemplatesByProductKey(productKey: string): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, product_key, template_key, doc_key, template_html, required_fields, is_active
		 FROM signature_templates
		 WHERE product_key=@0
		 ORDER BY template_key ASC`,
		[productKey]
	);
}

/**
 * Get a signature template by product key and template key
 */
export async function getSignatureTemplateByProductKeyAndTemplateKey(
	productKey: string,
	templateKey: string
): Promise<any[]> {
	return runQuery<any[]>(
		`SELECT id, product_key, template_key, doc_key, template_html, required_fields, is_active
		 FROM signature_templates
		 WHERE product_key=@0 AND template_key=@1`,
		[productKey, templateKey]
	);
}

/**
 * Update a signature template
 */
export async function updateSignatureTemplate(params: {
	productKey: string;
	templateKey: string;
	docKey: string;
	templateHtml: string;
	requiredFields: string | null;
	isActive: boolean;
}): Promise<void> {
	await runQuery<void>(
		`UPDATE signature_templates
		 SET doc_key=@2, template_html=@3, required_fields=@4, is_active=@5, updated_at=GETUTCDATE()
		 WHERE product_key=@0 AND template_key=@1`,
		[params.productKey, params.templateKey, params.docKey, params.templateHtml, params.requiredFields, params.isActive ? 1 : 0]
	);
}

/**
 * Insert a new signature template
 */
export async function insertSignatureTemplate(params: {
	productKey: string;
	templateKey: string;
	docKey: string;
	templateHtml: string;
	requiredFields: string | null;
	isActive: boolean;
}): Promise<void> {
	await runQuery<void>(
		`INSERT INTO signature_templates (product_key, template_key, doc_key, template_html, required_fields, is_active)
		 VALUES (@0, @1, @2, @3, @4, @5)`,
		[params.productKey, params.templateKey, params.docKey, params.templateHtml, params.requiredFields, params.isActive ? 1 : 0]
	);
}

/**
 * Delete a signature template
 */
export async function deleteSignatureTemplate(productKey: string, templateKey: string): Promise<void> {
	await runQuery<void>(
		`DELETE FROM signature_templates WHERE product_key=@0 AND template_key=@1`,
		[productKey, templateKey]
	);
}
