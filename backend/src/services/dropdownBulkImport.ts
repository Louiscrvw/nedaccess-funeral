import { dropdownValues as QDropdownValues } from '../queries';
import type { BulkUpsertRow } from '../queries/dropdownValues';

export interface ParsedBulkImportRow {
	rowNumber: number; // 1-based, counting data rows only (header excluded)
	value: string | null;
	label: string | null;
	isActive: boolean;
	sortOrder: number | null;
	parentValue: string | null;
}

export interface BulkImportRowResult {
	rowNumber: number;
	value: string | null;
	label: string | null;
	isActive: boolean;
	sortOrder: number | null;
	parentValue: string | null;
	status: 'new' | 'updated' | 'unchanged' | 'error';
	error?: string;
}

export interface BulkImportSummary {
	totalRows: number;
	newCount: number;
	updatedCount: number;
	unchangedCount: number;
	errorCount: number;
	rows: BulkImportRowResult[];
}

const HEADER_ALIASES: Record<string, keyof ParsedBulkImportRow> = {
	value: 'value',
	code: 'value',
	label: 'label',
	isactive: 'isActive',
	active: 'isActive',
	sortorder: 'sortOrder',
	order: 'sortOrder',
	parentvalue: 'parentValue',
	parent: 'parentValue',
};

function normalizeHeaderCell(cell: string): string {
	return cell.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function parseBoolean(raw: unknown, fallback = true): boolean {
	if (raw === undefined || raw === null || raw === '') return fallback;
	const s = String(raw).trim().toLowerCase();
	if (['1', 'true', 'yes', 'y', 'active'].includes(s)) return true;
	if (['0', 'false', 'no', 'n', 'inactive'].includes(s)) return false;
	return fallback;
}

function parseIntOrNull(raw: unknown): number | null {
	if (raw === undefined || raw === null || raw === '') return null;
	const n = Number(raw);
	return Number.isFinite(n) ? Math.trunc(n) : null;
}

/**
 * Parse an uploaded CSV or JSON file (from a multer memory buffer) into raw rows.
 * CSV parsing is intentionally simple (comma-split, header-driven column mapping),
 * mirroring the existing hand-rolled parser in scripts/loadBankBranches.ts — this repo
 * has no CSV parsing library dependency, and dropdown value files aren't expected to
 * contain embedded commas/quotes.
 */
export function parseBulkImportFile(buffer: Buffer, filename: string, mimetype?: string): ParsedBulkImportRow[] {
	const isJson = /\.json$/i.test(filename) || (mimetype || '').includes('json');
	if (isJson) {
		return parseJsonRows(buffer.toString('utf-8'));
	}
	return parseCsvRows(buffer.toString('utf-8'));
}

function parseJsonRows(content: string): ParsedBulkImportRow[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(content);
	} catch (err) {
		throw new Error('invalid_json');
	}
	if (!Array.isArray(parsed)) throw new Error('json_must_be_array');

	return parsed.map((raw, idx) => {
		const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
		const get = (...keys: string[]) => {
			for (const k of keys) {
				if (obj[k] !== undefined) return obj[k];
			}
			return undefined;
		};
		return {
			rowNumber: idx + 1,
			value: normalizeCell(get('value', 'code')),
			label: normalizeCell(get('label')),
			isActive: parseBoolean(get('isActive', 'is_active', 'active')),
			sortOrder: parseIntOrNull(get('sortOrder', 'sort_order', 'order')),
			parentValue: normalizeCell(get('parentValue', 'parent_value', 'parent')),
		};
	});
}

function normalizeCell(raw: unknown): string | null {
	if (raw === undefined || raw === null) return null;
	const s = String(raw).trim();
	return s.length ? s : null;
}

function parseCsvRows(content: string): ParsedBulkImportRow[] {
	const lines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
	if (!lines.length) return [];

	const headerCells = (lines[0] || '').split(',').map(normalizeHeaderCell);
	const columnMap = headerCells.map((cell) => HEADER_ALIASES[cell] ?? null);

	const dataLines = lines.slice(1);
	return dataLines.map((line, idx) => {
		const cells = line.split(',').map((c) => c.trim());
		const fields: Record<string, string> = {};
		columnMap.forEach((field, colIdx) => {
			if (field && cells[colIdx] !== undefined) fields[field] = cells[colIdx] as string;
		});
		return {
			rowNumber: idx + 1,
			value: normalizeCell(fields.value),
			label: normalizeCell(fields.label),
			isActive: parseBoolean(fields.isActive),
			sortOrder: parseIntOrNull(fields.sortOrder),
			parentValue: normalizeCell(fields.parentValue),
		};
	});
}

/**
 * Validate parsed rows and, for the ones that are valid, diff them against the
 * category's existing dropdown_values rows to classify each as new/updated/unchanged.
 * Performs no writes — used by both the preview and commit endpoints (commit re-parses
 * and re-diffs the same uploaded file immediately before applying it).
 */
export async function diffBulkImportRows(category: string, parsedRows: ParsedBulkImportRow[]): Promise<BulkImportSummary> {
	const existingRows = await QDropdownValues.getAllDropdownValuesForCategory(category);
	const existingByValue = new Map(existingRows.map((r) => [r.value, r]));

	const seenValues = new Set<string>();
	const rows: BulkImportRowResult[] = [];

	for (const row of parsedRows) {
		if (!row.value) {
			rows.push({ ...row, status: 'error', error: 'missing_value' });
			continue;
		}
		if (!row.label) {
			rows.push({ ...row, status: 'error', error: 'missing_label' });
			continue;
		}
		if (seenValues.has(row.value)) {
			rows.push({ ...row, status: 'error', error: 'duplicate_value_in_file' });
			continue;
		}
		seenValues.add(row.value);

		const existing = existingByValue.get(row.value);
		if (!existing) {
			rows.push({ ...row, status: 'new' });
			continue;
		}

		const effectiveSortOrder = row.sortOrder ?? existing.sort_order;
		const unchanged =
			existing.label === row.label &&
			existing.is_active === row.isActive &&
			existing.sort_order === effectiveSortOrder &&
			(existing.parent_value ?? null) === row.parentValue;

		rows.push({ ...row, status: unchanged ? 'unchanged' : 'updated' });
	}

	return summarize(rows);
}

function summarize(rows: BulkImportRowResult[]): BulkImportSummary {
	const counts = { new: 0, updated: 0, unchanged: 0, error: 0 };
	for (const row of rows) counts[row.status]++;
	return {
		totalRows: rows.length,
		newCount: counts.new,
		updatedCount: counts.updated,
		unchangedCount: counts.unchanged,
		errorCount: counts.error,
		rows,
	};
}

/**
 * Apply valid rows (skipping any that failed validation/dedup) via the shared
 * bulk-upsert query. Rows without an explicit sortOrder are appended after the
 * category's current max sort_order, in file order.
 */
export async function applyBulkImportRows(
	category: string,
	parsedRows: ParsedBulkImportRow[],
	/** The category's own parent_category, so imported rows carry it alongside parentValue
	 * (see dropdownValues.bulkUpsertDropdownValues's jsdoc for why). */
	categoryParentCategory: string | null = null
): Promise<{ inserted: number; updated: number; skipped: number; summary: BulkImportSummary }> {
	const summary = await diffBulkImportRows(category, parsedRows);
	const validRows = summary.rows.filter((r) => r.status !== 'error');

	let nextSortOrder = (await QDropdownValues.getMaxSortOrderForCategory(category)) + 1;
	const upsertRows: BulkUpsertRow[] = validRows.map((r) => {
		const sortOrder = r.sortOrder ?? nextSortOrder++;
		return {
			value: r.value as string,
			label: r.label as string,
			isActive: r.isActive,
			sortOrder,
			parentValue: r.parentValue,
		};
	});

	const { inserted, updated } = await QDropdownValues.bulkUpsertDropdownValues(category, upsertRows, categoryParentCategory);
	return { inserted, updated, skipped: summary.errorCount, summary };
}
