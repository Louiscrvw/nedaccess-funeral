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

