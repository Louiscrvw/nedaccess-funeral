import { QueryRunner } from 'typeorm';
import { runQuery, withTransaction, SqlParams } from './base';

export interface DropdownValueFullRow {
	id: number | string;
	category: string;
	value: string;
	label: string;
	is_active: boolean;
	sort_order: number;
	parent_category: string | null;
	parent_value: string | null;
}

// The mssql driver's BIT columns can surface as JS boolean or 0/1 depending on the
// query path; normalize once here so every caller (routes, bulk-import diffing,
// frontend) can treat is_active as a real boolean instead of re-coercing it themselves.
function normalizeIsActive<T extends { is_active: unknown }>(row: T): T & { is_active: boolean } {
	return { ...row, is_active: row.is_active === true || row.is_active === 1 };
}

export interface BulkUpsertRow {
	value: string;
	label: string;
	isActive: boolean;
	sortOrder: number;
	parentValue: string | null;
}

/**
 * Get dropdown value by category and value
 * @param category - Dropdown category
 * @param value - Dropdown value
 * @returns Dropdown value row with id
 */
export async function getDropdownValueByCategoryAndValue(
	category: string,
	value: string
) {
	return runQuery<any>(
		'SELECT TOP 1 id FROM dropdown_values WHERE category=@0 AND value=@1',
		[category, value]
	);
}

/**
 * Update dropdown value
 * @param id - Dropdown value ID
 * @param label - Label
 * @param sortOrder - Sort order
 * @param isActive - Is active flag
 * @param runner - Optional query runner for transactions
 * @returns Update result
 */
export async function updateDropdownValue(
	id: number | string,
	label: string,
	sortOrder: number,
	isActive: number,
	runner?: QueryRunner
) {
	return runQuery<any>(
		'UPDATE dropdown_values SET label=@0, sort_order=@1, is_active=@2 WHERE id=@3',
		[label, sortOrder, isActive, id],
		runner
	);
}

/**
 * Insert dropdown value
 * @param params - Dropdown value parameters
 * @param runner - Optional query runner for transactions
 * @returns Insert result
 */
export async function insertDropdownValue(params: {
	category: string;
	value: string;
	label: string;
	sortOrder: number;
	isActive: number;
}, runner?: QueryRunner) {
	return runQuery<any>(
		'INSERT INTO dropdown_values (category, value, label, sort_order, is_active) VALUES (@0, @1, @2, @3, @4)',
		[params.category, params.value, params.label, params.sortOrder, params.isActive],
		runner
	);
}

/**
 * Get dropdown values by category, optionally filtered by parent value
 * Used for dependent/cascading dropdowns (e.g., bank branches filtered by bank)
 * @param category - Dropdown category
 * @param parentValue - Optional parent value to filter by
 * @returns Array of dropdown values with value and label
 */
export async function getDropdownValuesByCategory(
	category: string,
	parentValue?: string | null
) {
	if (parentValue) {
		return runQuery<{ value: string; label: string }[]>(
			`SELECT value, label FROM dropdown_values 
			 WHERE category = @0 AND is_active = 1 AND parent_value = @1
			 ORDER BY sort_order ASC`,
			[category, parentValue]
		);
	}
	return runQuery<{ value: string; label: string }[]>(
		`SELECT value, label FROM dropdown_values 
		 WHERE category = @0 AND is_active = 1
		 ORDER BY sort_order ASC`,
		[category]
	);
}

/**
 * Get dropdown values filtered by parent category and parent value
 * @param category - Dropdown category to fetch
 * @param parentCategory - Parent category name (e.g., 'bank_name')
 * @param parentValue - Parent value to filter by (e.g., 'Nedbank')
 * @returns Array of dropdown values with value and label
 */
export async function getDropdownValuesByParent(
	category: string,
	parentCategory: string,
	parentValue: string
) {
	return runQuery<{ value: string; label: string }[]>(
		`SELECT value, label FROM dropdown_values 
		 WHERE category = @0 AND is_active = 1 
		   AND parent_category = @1 AND parent_value = @2
		 ORDER BY sort_order ASC`,
		[category, parentCategory, parentValue]
	);
}

/**
 * Get dropdown values as a map from value to label
 * Useful for quick lookups when transforming data
 * @param category - Dropdown category
 * @returns Map of value -> label
 */
export async function getDropdownValueMapByCategory(
	category: string
): Promise<Map<string, string>> {
	const rows = await getDropdownValuesByCategory(category);
	const map = new Map<string, string>();
	for (const row of rows) {
		map.set(row.value, row.label);
	}
	return map;
}

// ============================================================================
// Admin maintenance (Dropdown Values Maintenance screen)
// ============================================================================

/**
 * Get every value (active and inactive) for a category, for the admin maintenance
 * screen. Ordered by sort_order so the admin sees the same order end users would.
 */
export async function getAllDropdownValuesForCategory(category: string): Promise<DropdownValueFullRow[]> {
	const rows = await runQuery<DropdownValueFullRow[]>(
		`SELECT id, category, value, label, is_active, sort_order, parent_category, parent_value
		 FROM dropdown_values
		 WHERE category = @0
		 ORDER BY sort_order ASC, label ASC`,
		[category]
	);
	return rows.map(normalizeIsActive);
}

/**
 * Get a single dropdown value row by id, for admin edit flows.
 */
export async function getDropdownValueById(id: number | string): Promise<DropdownValueFullRow | undefined> {
	const rows = await runQuery<DropdownValueFullRow[]>(
		`SELECT id, category, value, label, is_active, sort_order, parent_category, parent_value
		 FROM dropdown_values
		 WHERE id = @0`,
		[id]
	);
	const row = rows[0];
	return row ? normalizeIsActive(row) : undefined;
}

/**
 * Edit-by-id update covering every editable column, including the code (`value`)
 * itself — per product decision, value/code immutability is not enforced.
 * Only columns present in `params` are updated.
 */
export async function updateDropdownValueFull(
	id: number | string,
	params: {
		value?: string;
		label?: string;
		isActive?: boolean;
		sortOrder?: number;
		parentValue?: string | null;
		/**
		 * The owning category's own parent_category (e.g. 'bank_name' for the 'bank_branch'
		 * category). Legacy cascading rows (see scripts/loadBankBranches.ts) always carry
		 * parent_category and parent_value together, so whenever parentValue is touched we
		 * keep parent_category in lockstep with it instead of leaving it NULL.
		 */
		categoryParentCategory?: string | null;
	}
): Promise<void> {
	const sets: string[] = [];
	const values: SqlParams = [];
	let i = 0;

	if (params.value !== undefined) {
		sets.push(`value = @${i++}`);
		values.push(params.value);
	}
	if (params.label !== undefined) {
		sets.push(`label = @${i++}`);
		values.push(params.label);
	}
	if (params.isActive !== undefined) {
		sets.push(`is_active = @${i++}`);
		values.push(params.isActive ? 1 : 0);
	}
	if (params.sortOrder !== undefined) {
		sets.push(`sort_order = @${i++}`);
		values.push(params.sortOrder);
	}
	if (params.parentValue !== undefined) {
		sets.push(`parent_value = @${i++}`);
		values.push(params.parentValue);
		sets.push(`parent_category = @${i++}`);
		values.push(params.parentValue ? (params.categoryParentCategory ?? null) : null);
	}

	if (!sets.length) return;

	values.push(id);
	await runQuery(`UPDATE dropdown_values SET ${sets.join(', ')} WHERE id = @${i}`, values);
}

/**
 * Bulk upsert (update existing rows matching by category+value, insert new ones)
 * within a single category. Shared by single-value creation (called with one row,
 * after the route layer has already rejected an existing (category, value) pair)
 * and by bulk import (called with many rows, always upserting).
 */
export async function bulkUpsertDropdownValues(
	category: string,
	rows: BulkUpsertRow[],
	/** The category's own parent_category (see updateDropdownValueFull's jsdoc for why). */
	categoryParentCategory: string | null = null
): Promise<{ inserted: number; updated: number }> {
	return withTransaction(async (runner) => {
		let inserted = 0;
		let updated = 0;
		for (const row of rows) {
			const rowParentCategory = row.parentValue ? categoryParentCategory : null;
			const existing = await runQuery<Array<{ id: number | string }>>(
				'SELECT TOP 1 id FROM dropdown_values WHERE category = @0 AND value = @1',
				[category, row.value],
				runner
			);
			if (existing.length && existing[0]) {
				await runQuery(
					'UPDATE dropdown_values SET label = @0, is_active = @1, sort_order = @2, parent_category = @3, parent_value = @4 WHERE id = @5',
					[row.label, row.isActive ? 1 : 0, row.sortOrder, rowParentCategory, row.parentValue, existing[0].id],
					runner
				);
				updated++;
			} else {
				await runQuery(
					'INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value) VALUES (@0, @1, @2, @3, @4, @5, @6)',
					[category, row.value, row.label, row.isActive ? 1 : 0, row.sortOrder, rowParentCategory, row.parentValue],
					runner
				);
				inserted++;
			}
		}
		return { inserted, updated };
	});
}

/**
 * Persist a new drag-and-drop order for a category's values. `orderedIds` is the
 * full list of value ids in their new display order; sort_order is set to each id's
 * index. Scoped to `category` so an id can't accidentally be reordered cross-category.
 */
export async function reorderDropdownValues(category: string, orderedIds: Array<number | string>): Promise<void> {
	await withTransaction(async (runner) => {
		for (let i = 0; i < orderedIds.length; i++) {
			const id = orderedIds[i];
			if (id === undefined) continue;
			await runQuery(
				'UPDATE dropdown_values SET sort_order = @0 WHERE id = @1 AND category = @2',
				[i, id, category],
				runner
			);
		}
	});
}

/**
 * Highest current sort_order for a category, used to append new values at the end
 * of the list by default.
 */
export async function getMaxSortOrderForCategory(category: string): Promise<number> {
	const rows = await runQuery<Array<{ maxSortOrder: number | null }>>(
		'SELECT MAX(sort_order) as maxSortOrder FROM dropdown_values WHERE category = @0',
		[category]
	);
	return rows[0]?.maxSortOrder ?? -1;
}