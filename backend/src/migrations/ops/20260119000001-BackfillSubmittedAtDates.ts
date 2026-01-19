import { MigrationInterface, QueryRunner } from 'typeorm';

export class BackfillSubmittedAtDates20260119000001 implements MigrationInterface {
    public async up(queryRunner: QueryRunner): Promise<void> {
        // Set submitted_at to created_at for applications that are SUBMITTED but have NULL submitted_at
        await queryRunner.query(`
            UPDATE applications 
            SET submitted_at = created_at
            WHERE status IN ('SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'PENDING_DOCUMENTS', 'PENDING_INFORMATION')
              AND submitted_at IS NULL
              AND created_at IS NOT NULL
        `);
        
        console.log('[Migration] Backfilled submitted_at dates for applications with NULL values');
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        // Cannot reliably reverse this migration
        console.log('[Migration] Rollback not supported for BackfillSubmittedAtDates');
    }
}
