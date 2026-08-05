import { runQuery } from './base';

export interface DropdownCategoryRow {
	category_key: string;
	label: string;
	description: string | null;
	parent_category: string | null;
	created_at: string;
	updated_at: string;
	created_by: string | null;
	updated_by: string | null;
}

const SELECT_COLUMNS = `category_key, label, description, parent_category, created_at, updated_at, created_by, updated_by`;

/**
 * List all dropdown categories, alphabetically by label.
 */
export async function listCategories(): Promise<DropdownCategoryRow[]> {
	return runQuery<DropdownCategoryRow[]>(
		`SELECT ${SELECT_COLUMNS} FROM dropdown_categories ORDER BY label ASC`
	);
}

/**
 * Get a single category by its key.
 */
export async function getCategoryByKey(categoryKey: string): Promise<DropdownCategoryRow | undefined> {
	const rows = await runQuery<DropdownCategoryRow[]>(
		`SELECT ${SELECT_COLUMNS} FROM dropdown_categories WHERE category_key = @0`,
		[categoryKey]
	);
	return rows[0];
}

/**
 * Create a new dropdown category. Categories cannot be renamed or deleted once created
 * (see admin.dropdowns route layer) so no corresponding update/delete query exists.
 */
export async function createCategory(params: {
	category_key: string;
	label: string;
	description?: string | null;
	parent_category?: string | null;
	created_by: string;
}): Promise<void> {
	await runQuery(
		`INSERT INTO dropdown_categories (category_key, label, description, parent_category, created_by, updated_by)
		 VALUES (@0, @1, @2, @3, @4, @5)`,
		[
			params.category_key,
			params.label,
			params.description ?? null,
			params.parent_category ?? null,
			params.created_by,
			params.created_by,
		]
	);
}
