import { MigrationInterface, QueryRunner } from "typeorm";

export class CleanupEmploymentTypeValues20251218120000 implements MigrationInterface {
    name = 'CleanupEmploymentTypeValues20251218120000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Delete old employment_type values that are no longer needed
        await queryRunner.query(`
            DELETE FROM dropdown_values 
            WHERE category = 'employment_type' 
            AND value IN ('FixedTerm', 'Contractor', 'CasualTemporary')
        `);
        
        console.log('✅ Deleted old employment_type values: FixedTerm, Contractor, CasualTemporary');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Restore the deleted values if needed
        await queryRunner.query(`
            INSERT INTO dropdown_values (category, value, label, is_active, sort_order) VALUES
            ('employment_type', 'FixedTerm', 'Fixed Term', 1, 2),
            ('employment_type', 'Contractor', 'Contractor', 1, 3),
            ('employment_type', 'CasualTemporary', 'Casual / Temporary', 1, 5)
        `);
        
        console.log('✅ Restored old employment_type values');
    }
}

