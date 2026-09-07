import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Ensures Nedbank branch dropdown values exist.
 * Some environments were seeded from dropdown_values.json which only had bank names,
 * not the bank_branch rows linked via parent_value = 'Nedbank'.
 */
export class EnsureNedbankBankBranches1752566400000 implements MigrationInterface {
  name = 'EnsureNedbankBankBranches1752566400000';

  private readonly nedbankBranches: Array<{ code: string; name: string }> = [
    { code: '461706', name: 'Centralised Services' },
    { code: '461617', name: 'Corporate' },
    { code: '461031', name: 'Dunes Mall' },
    { code: '461075', name: 'Eenhana' },
    { code: '461572', name: 'Finance in Education' },
    { code: '461032', name: 'Gobabis' },
    { code: '461077', name: 'Grootfontein' },
    { code: '461600', name: 'Group Risk' },
    { code: '461030', name: 'Grove Mall' },
    { code: '461614', name: 'H/O Accounting' },
    { code: '461696', name: 'AM Weinberg' },
    { code: '461038', name: 'Independence Ave' },
    { code: '461678', name: 'Internal Audit' },
    { code: '461616', name: 'International Division' },
    { code: '461076', name: 'Katima Mulilo' },
    { code: '461001', name: 'Katutura' },
    { code: '461611', name: 'Keetmanshoop' },
    { code: '461073', name: 'Kuisebmond' },
    { code: '461610', name: 'Luderitz' },
    { code: '461041', name: 'Maerua Mall' },
    { code: '461654', name: 'Managing Directorate' },
    { code: '461002', name: 'Northern Industrial' },
    { code: '461035', name: 'Okahandja' },
    { code: '461125', name: 'Ondangwa' },
    { code: '461694', name: 'Oshakati' },
    { code: '461034', name: 'Oshana/Ongwediva' },
    { code: '461126', name: 'Oshikango' },
    { code: '461071', name: 'Otjiwarongo' },
    { code: '461089', name: 'Private Banking' },
    { code: '461090', name: 'Private Wealth' },
    { code: '461613', name: 'Processing' },
    { code: '461036', name: 'Prosperita' },
    { code: '461027', name: 'Rehoboth' },
    { code: '461078', name: 'Rundu' },
    { code: '461052', name: 'Swakopmund' },
    { code: '461615', name: 'Treasury' },
    { code: '461028', name: 'Tsumeb' },
    { code: '461079', name: 'Uutapi' },
    { code: '461072', name: 'Walvis Bay' },
    { code: '461054', name: 'Wernhill' },
    { code: '461029', name: 'Westlane' },
    { code: '461609', name: 'Windhoek Main' },
    { code: '461629', name: 'Windhoek South' },
  ];

  public async up(queryRunner: QueryRunner): Promise<void> {
    const existing = await queryRunner.query(
      `SELECT COUNT(*) as cnt FROM dropdown_values WHERE category = 'bank_branch' AND parent_value = 'Nedbank'`
    );
    if (Number(existing[0]?.cnt || 0) > 0) {
      return;
    }

    const catsTable = await queryRunner.query(`
      SELECT 1 AS ok FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'dropdown_categories'
    `);
    if (catsTable.length) {
      await queryRunner.query(`
        IF NOT EXISTS (SELECT 1 FROM dropdown_categories WHERE category_key = 'bank_name')
        BEGIN
          INSERT INTO dropdown_categories (category_key, label, parent_category, created_by, updated_by)
          VALUES ('bank_name', 'Bank Name', NULL, 'migration', 'migration')
        END
      `);
      await queryRunner.query(`
        IF NOT EXISTS (SELECT 1 FROM dropdown_categories WHERE category_key = 'bank_branch')
        BEGIN
          INSERT INTO dropdown_categories (category_key, label, parent_category, created_by, updated_by)
          VALUES ('bank_branch', 'Bank Branch', 'bank_name', 'migration', 'migration')
        END
      `);
    }

    await queryRunner.query(`
      IF NOT EXISTS (SELECT 1 FROM dropdown_values WHERE category = 'bank_name' AND value = 'Nedbank')
      BEGIN
        INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value)
        VALUES ('bank_name', 'Nedbank', 'Nedbank Namibia', 1, 3, NULL, NULL)
      END
    `);

    for (let i = 0; i < this.nedbankBranches.length; i++) {
      const branch = this.nedbankBranches[i]!;
      const label = `${branch.name} (${branch.code})`;
      await queryRunner.query(
        `
        IF NOT EXISTS (
          SELECT 1 FROM dropdown_values
          WHERE category = 'bank_branch' AND value = @0 AND parent_value = 'Nedbank'
        )
        BEGIN
          INSERT INTO dropdown_values (category, value, label, is_active, sort_order, parent_category, parent_value)
          VALUES ('bank_branch', @0, @1, 1, @2, 'bank_name', 'Nedbank')
        END
        `,
        [branch.code, label, i + 1]
      );
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // No-op: branches may have been seeded by an earlier migration
  }
}
