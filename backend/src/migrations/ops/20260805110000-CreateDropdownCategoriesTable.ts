import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Adds `dropdown_categories`, the category-level counterpart to `dropdown_values`.
 *
 * Backfills one row per distinct `dropdown_values.category` currently in use, so the
 * FK added at the end of this migration (`dropdown_values.category` -> new table's
 * `category_key`) never breaks an existing lookup category on rollout.
 *
 * `dropdown_categories.parent_category` declares that a whole category is a cascading
 * child of another category (e.g. bank_branch cascades from bank_name). It is distinct
 * from `dropdown_values.parent_category`/`parent_value`, which link one specific value
 * row to a specific parent value row — those columns are left untouched here.
 *
 * Backfill runs in two passes because `parent_category` self-references this same table:
 * pass 1 inserts every distinct category with parent_category left NULL (order of
 * distinct categories returned by SQL Server is not guaranteed, so a child could
 * otherwise be inserted before its parent exists); pass 2 infers and fills in each
 * category's parent_category once every row exists. A category's parent is inferred by
 * checking whether its rows in dropdown_values share a non-null parent_category — if a
 * category's rows disagree, a warning is logged and the most common value is used
 * (legacy-data edge case only). If the inferred parent isn't itself a known category,
 * it's logged and left NULL rather than violating the self-referencing FK.
 */
export class CreateDropdownCategoriesTable20260805110000 implements MigrationInterface {
  name = 'CreateDropdownCategoriesTable20260805110000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM sysobjects WHERE name='dropdown_categories' AND xtype='U')
      CREATE TABLE dropdown_categories (
          category_key    NVARCHAR(120) NOT NULL PRIMARY KEY,
          label           NVARCHAR(200) NOT NULL,
          description     NVARCHAR(500) NULL,
          parent_category NVARCHAR(120) NULL,
          created_at      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
          updated_at      DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
          created_by      NVARCHAR(100) NULL,
          updated_by      NVARCHAR(100) NULL,
          CONSTRAINT FK_dropdown_categories_parent FOREIGN KEY (parent_category) REFERENCES dropdown_categories(category_key)
      )
    `);

    console.log('[Migration] CreateDropdownCategoriesTable: table ready, starting backfill');

    const distinctCategories: Array<{ category: string }> = await queryRunner.query(`
      SELECT DISTINCT category FROM dropdown_values WHERE category IS NOT NULL
    `);
    const categoryKeys = new Set(distinctCategories.map((r) => r.category).filter(Boolean));

    // Pass 1: insert every category with parent_category NULL (avoids FK ordering issues).
    let inserted = 0;
    let skipped = 0;
    for (const categoryKey of categoryKeys) {
      const existing = await queryRunner.query(
        `SELECT 1 FROM dropdown_categories WHERE category_key = @0`,
        [categoryKey]
      );
      if (existing && existing.length > 0) {
        skipped++;
        continue;
      }
      const label = humanizeCategoryKey(categoryKey);
      await queryRunner.query(
        `INSERT INTO dropdown_categories (category_key, label, parent_category, created_by, updated_by)
         VALUES (@0, @1, NULL, @2, @3)`,
        [categoryKey, label, 'migration', 'migration']
      );
      inserted++;
    }
    console.log(`[Migration] CreateDropdownCategoriesTable: backfilled ${inserted} categories (${skipped} already present)`);

    // Pass 2: infer and fill in each category's parent_category now that all rows exist.
    let parentsLinked = 0;
    for (const categoryKey of categoryKeys) {
      const parentCandidates: Array<{ parent_category: string; cnt: number }> = await queryRunner.query(
        `SELECT parent_category, COUNT(*) as cnt
         FROM dropdown_values
         WHERE category = @0 AND parent_category IS NOT NULL
         GROUP BY parent_category
         ORDER BY cnt DESC`,
        [categoryKey]
      );
      if (!parentCandidates.length) continue;

      // Console output disappears once the migration finishes, which makes the
      // "safety-critical" backfill hard to audit after the fact — persist a note in the
      // category's own description (queryable via the admin UI/GET /admin/dropdown-categories)
      // for every case an operator should double-check, instead of only logging it.
      if (parentCandidates.length > 1) {
        const breakdown = parentCandidates.map((c) => `${c.parent_category}=${c.cnt}`).join(', ');
        const note = `[Migration warning] parent_category was inconsistent across this category's rows (${breakdown}). Used the most common value: '${parentCandidates[0]?.parent_category}'. Please verify.`;
        console.warn(`[Migration] CreateDropdownCategoriesTable: category '${categoryKey}' ${note}`);
        await queryRunner.query(`UPDATE dropdown_categories SET description = @0 WHERE category_key = @1`, [note, categoryKey]);
      }

      const inferredParent = parentCandidates[0]?.parent_category ?? null;
      if (!inferredParent) continue;

      if (!categoryKeys.has(inferredParent)) {
        const note = `[Migration warning] rows referenced unknown parent category '${inferredParent}' (no dropdown_values rows use it as a category) — left parent_category NULL. Please verify.`;
        console.warn(`[Migration] CreateDropdownCategoriesTable: '${categoryKey}' ${note}`);
        await queryRunner.query(`UPDATE dropdown_categories SET description = @0 WHERE category_key = @1`, [note, categoryKey]);
        continue;
      }

      await queryRunner.query(
        `UPDATE dropdown_categories SET parent_category = @0 WHERE category_key = @1`,
        [inferredParent, categoryKey]
      );
      parentsLinked++;
    }
    console.log(`[Migration] CreateDropdownCategoriesTable: linked ${parentsLinked} cascading categories`);

    await queryRunner.query(`
      IF NOT EXISTS (
        SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_dropdown_values_category'
      )
      ALTER TABLE dropdown_values WITH CHECK
      ADD CONSTRAINT FK_dropdown_values_category FOREIGN KEY (category) REFERENCES dropdown_categories(category_key)
    `);

    console.log('[Migration] CreateDropdownCategoriesTable: complete');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (SELECT 1 FROM sys.foreign_keys WHERE name = 'FK_dropdown_values_category')
      ALTER TABLE dropdown_values DROP CONSTRAINT FK_dropdown_values_category
    `);
    await queryRunner.query(`DROP TABLE IF EXISTS dropdown_categories`);
    console.log('[Migration] CreateDropdownCategoriesTable: dropped dropdown_categories and its FK');
  }
}

function humanizeCategoryKey(key: string): string {
  return key
    .replace(/[_-]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}
