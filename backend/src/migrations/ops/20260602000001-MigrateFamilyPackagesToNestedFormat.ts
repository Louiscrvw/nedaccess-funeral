import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Migrates existing family_package_members section data to the new family_packages format.
 *
 * Old format (application_section_answers, section_key = 'family_package_members'):
 *   section_data = JSON array of flat member objects
 *   + application_answers rows for setup_plan.use_family_package and setup_plan.family_package_cover_amount
 *
 * New format (application_section_answers, section_key = 'family_packages'):
 *   section_data = JSON array of package objects: [{ cover_amount, members: [...] }]
 *
 * All old family_package_members are wrapped into a single Package 1 using the
 * existing setup_plan.family_package_cover_amount as the shared cover amount.
 */
export class MigrateFamilyPackagesToNestedFormat20260602000001 implements MigrationInterface {
  name = 'MigrateFamilyPackagesToNestedFormat20260602000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    // Identify all applications that have the old family_package_members section
    const affectedApps = await queryRunner.query(`
      SELECT DISTINCT application_id
      FROM application_section_answers
      WHERE section_key = 'family_package_members'
    `);

    for (const row of affectedApps) {
      const appId = row.application_id;

      // Read the flat member array
      const memberRows = await queryRunner.query(`
        SELECT TOP 1 section_data
        FROM application_section_answers
        WHERE application_id = @0 AND section_key = 'family_package_members'
      `, [appId]);

      if (!memberRows || memberRows.length === 0) continue;

      let members: any[] = [];
      try {
        members = JSON.parse(memberRows[0].section_data);
        if (!Array.isArray(members)) members = [];
      } catch {
        members = [];
      }

      // Read the old shared cover amount
      const coverAmountRows = await queryRunner.query(`
        SELECT TOP 1 field_value
        FROM application_answers
        WHERE application_id = @0 AND field_key = 'setup_plan.family_package_cover_amount'
      `, [appId]);

      const rawCoverAmount = coverAmountRows?.[0]?.field_value;
      let coverAmount = 0;
      try {
        coverAmount = rawCoverAmount ? Number(JSON.parse(rawCoverAmount)) : 0;
      } catch {
        coverAmount = 0;
      }

      if (members.length === 0 && coverAmount === 0) {
        // Nothing meaningful to migrate — just clean up the old row
        await queryRunner.query(`
          DELETE FROM application_section_answers
          WHERE application_id = @0 AND section_key = 'family_package_members'
        `, [appId]);
        continue;
      }

      // Build the new nested packages array — all members go into Package 1
      const newPackages = [{ cover_amount: coverAmount, members }];
      const newSectionData = JSON.stringify(newPackages);

      // Upsert the new family_packages row
      const existingNew = await queryRunner.query(`
        SELECT TOP 1 1
        FROM application_section_answers
        WHERE application_id = @0 AND section_key = 'family_packages'
      `, [appId]);

      if (existingNew && existingNew.length > 0) {
        await queryRunner.query(`
          UPDATE application_section_answers
          SET section_data = @0, updated_at = GETUTCDATE()
          WHERE application_id = @1 AND section_key = 'family_packages'
        `, [newSectionData, appId]);
      } else {
        await queryRunner.query(`
          INSERT INTO application_section_answers (application_id, section_key, section_data)
          VALUES (@0, 'family_packages', @1)
        `, [appId, newSectionData]);
      }

      // Remove the old flat section row
      await queryRunner.query(`
        DELETE FROM application_section_answers
        WHERE application_id = @0 AND section_key = 'family_package_members'
      `, [appId]);

      // Remove the old scalar answer fields that no longer exist in the schema
      await queryRunner.query(`
        DELETE FROM application_answers
        WHERE application_id = @0
          AND field_key IN ('setup_plan.use_family_package', 'setup_plan.family_package_cover_amount')
      `, [appId]);
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Identify all applications that have the new family_packages section
    const affectedApps = await queryRunner.query(`
      SELECT DISTINCT application_id
      FROM application_section_answers
      WHERE section_key = 'family_packages'
    `);

    for (const row of affectedApps) {
      const appId = row.application_id;

      const pkgRows = await queryRunner.query(`
        SELECT TOP 1 section_data
        FROM application_section_answers
        WHERE application_id = @0 AND section_key = 'family_packages'
      `, [appId]);

      if (!pkgRows || pkgRows.length === 0) continue;

      let packages: Array<{ cover_amount: number; members: any[] }> = [];
      try {
        packages = JSON.parse(pkgRows[0].section_data);
        if (!Array.isArray(packages)) packages = [];
      } catch {
        packages = [];
      }

      // Flatten all members from all packages back to a single array
      const allMembers = packages.flatMap((p) => p.members ?? []);
      // Use the first package's cover amount as the shared amount
      const coverAmount = packages[0]?.cover_amount ?? 0;

      if (allMembers.length > 0) {
        const flatData = JSON.stringify(allMembers);

        const existingFlat = await queryRunner.query(`
          SELECT TOP 1 1
          FROM application_section_answers
          WHERE application_id = @0 AND section_key = 'family_package_members'
        `, [appId]);

        if (existingFlat && existingFlat.length > 0) {
          await queryRunner.query(`
            UPDATE application_section_answers
            SET section_data = @0, updated_at = GETUTCDATE()
            WHERE application_id = @1 AND section_key = 'family_package_members'
          `, [flatData, appId]);
        } else {
          await queryRunner.query(`
            INSERT INTO application_section_answers (application_id, section_key, section_data)
            VALUES (@0, 'family_package_members', @1)
          `, [appId, flatData]);
        }

        // Restore the old scalar answers
        await queryRunner.query(`
          DELETE FROM application_answers
          WHERE application_id = @0
            AND field_key IN ('setup_plan.use_family_package', 'setup_plan.family_package_cover_amount')
        `, [appId]);

        await queryRunner.query(`
          INSERT INTO application_answers (application_id, field_key, field_value)
          VALUES
            (@0, 'setup_plan.use_family_package', 'true'),
            (@0, 'setup_plan.family_package_cover_amount', @1)
        `, [appId, String(coverAmount)]);
      }

      // Remove the new nested row
      await queryRunner.query(`
        DELETE FROM application_section_answers
        WHERE application_id = @0 AND section_key = 'family_packages'
      `, [appId]);
    }
  }
}
