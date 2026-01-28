import { QueryRunner } from 'typeorm';
import { runQuery } from './base';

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

