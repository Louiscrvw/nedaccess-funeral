import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserConsentsTable20260202112325 implements MigrationInterface {
  name = 'CreateUserConsentsTable20260202112325'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create user_consents table
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='user_consents' AND xtype='U')
      CREATE TABLE user_consents (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        consent_type NVARCHAR(50) NOT NULL,
        consent_given BIT NOT NULL,
        consent_version NVARCHAR(20) NULL,
        consented_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        withdrawn_at DATETIME2 NULL,
        ip_address NVARCHAR(45) NULL,
        user_agent NVARCHAR(500) NULL,
        notes NVARCHAR(1000) NULL,
        CONSTRAINT fk_user_consents_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);
    
    // Create indexes
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_user_consents_user_id')
      CREATE INDEX idx_user_consents_user_id ON user_consents (user_id)
    `);
    
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_user_consents_type')
      CREATE INDEX idx_user_consents_type ON user_consents (consent_type)
    `);
    
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_user_consents_active')
      CREATE INDEX idx_user_consents_active ON user_consents (user_id, consent_type, withdrawn_at)
    `);

    console.log('✅ Created user_consents table with indexes');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS idx_user_consents_active ON user_consents`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_user_consents_type ON user_consents`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_user_consents_user_id ON user_consents`);
    await queryRunner.query(`DROP TABLE IF EXISTS user_consents`);
    console.log('✅ Dropped user_consents table');
  }
}
