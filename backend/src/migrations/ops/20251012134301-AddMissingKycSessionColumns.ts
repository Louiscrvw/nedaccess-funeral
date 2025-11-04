import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMissingKycSessionColumns20251012134301 implements MigrationInterface {
  name = 'AddMissingKycSessionColumns20251012134301';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check which columns exist
    const columnCheck = await queryRunner.query(`
      SELECT COLUMN_NAME 
      FROM INFORMATION_SCHEMA.COLUMNS 
      WHERE TABLE_NAME = 'kyc_sessions'
    `);
    
    const existingColumns = new Set(columnCheck.map((row: any) => row.COLUMN_NAME.toLowerCase()));
    
    // Add columns one by one, checking if they exist first
    const columnsToAdd = [];
    if (!existingColumns.has('kind')) columnsToAdd.push('kind NVARCHAR(20) NULL');
    if (!existingColumns.has('document_type')) columnsToAdd.push('document_type NVARCHAR(20) NULL');
    if (!existingColumns.has('agent_verified')) columnsToAdd.push('agent_verified BIT NULL DEFAULT 0');
    if (!existingColumns.has('verification_method')) columnsToAdd.push('verification_method NVARCHAR(50) NULL');
    if (!existingColumns.has('created_at')) columnsToAdd.push('created_at DATETIME2 NULL DEFAULT GETUTCDATE()');
    if (!existingColumns.has('updated_at')) columnsToAdd.push('updated_at DATETIME2 NULL DEFAULT GETUTCDATE()');
    if (!existingColumns.has('processed_at')) columnsToAdd.push('processed_at DATETIME2 NULL');
    
    if (columnsToAdd.length > 0) {
      console.log(`Adding columns: ${columnsToAdd.join(', ')}`);
      await queryRunner.query(`
        ALTER TABLE kyc_sessions
        ADD ${columnsToAdd.join(', ')}
      `);
    } else {
      console.log('All columns already exist, skipping ALTER TABLE');
    }

    // Backfill existing rows with default values
    const updates = [];
    if (!existingColumns.has('kind')) updates.push("kind = 'KYC'");
    if (!existingColumns.has('created_at')) updates.push("created_at = ISNULL(created_at, GETUTCDATE())");
    if (!existingColumns.has('updated_at')) updates.push("updated_at = ISNULL(updated_at, GETUTCDATE())");
    if (!existingColumns.has('agent_verified')) updates.push("agent_verified = ISNULL(agent_verified, 0)");
    
    if (updates.length > 0) {
      await queryRunner.query(`
        UPDATE kyc_sessions
        SET ${updates.join(', ')}
      `);
    }

    // Make created_at and updated_at NOT NULL after backfill (if they were just added)
    if (!existingColumns.has('created_at')) {
      await queryRunner.query(`
        ALTER TABLE kyc_sessions
        ALTER COLUMN created_at DATETIME2 NOT NULL
      `);
    }

    if (!existingColumns.has('updated_at')) {
      await queryRunner.query(`
        ALTER TABLE kyc_sessions
        ALTER COLUMN updated_at DATETIME2 NOT NULL
      `);
    }

    console.log('✅ Added missing columns to kyc_sessions table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the added columns
    await queryRunner.query(`
      ALTER TABLE kyc_sessions
      DROP COLUMN kind,
           document_type,
           agent_verified,
           verification_method,
           created_at,
           updated_at,
           processed_at
    `);

    console.log('❌ Reverted kyc_sessions table columns');
  }
}

