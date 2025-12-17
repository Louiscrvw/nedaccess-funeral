import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCertificateRegistry20251216130000 implements MigrationInterface {
  name = 'CreateCertificateRegistry20251216130000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Creating certificate_registry table...');

    await queryRunner.query(`
      CREATE TABLE certificate_registry (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        certificate_id NVARCHAR(100) NOT NULL UNIQUE,
        user_id BIGINT NOT NULL,
        kyc_session_id BIGINT NOT NULL,
        signature_hash NVARCHAR(255) NOT NULL,
        issued_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        valid_until DATETIME2 NULL,
        revoked_at DATETIME2 NULL,
        revoked_reason NVARCHAR(500) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        
        CONSTRAINT fk_cert_registry_user FOREIGN KEY (user_id) REFERENCES users(id),
        CONSTRAINT fk_cert_registry_kyc_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id)
      );
    `);

    await queryRunner.query(`
      CREATE INDEX idx_cert_registry_cert_id ON certificate_registry(certificate_id);
    `);

    await queryRunner.query(`
      CREATE INDEX idx_cert_registry_user_kyc ON certificate_registry(user_id, kyc_session_id);
    `);

    await queryRunner.query(`
      CREATE INDEX idx_cert_registry_issued_at ON certificate_registry(issued_at);
    `);

    console.log('[MIGRATION] ✅ Created certificate_registry table with indexes');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Reverting certificate_registry table...');
    
    await queryRunner.query(`DROP INDEX IF EXISTS idx_cert_registry_issued_at ON certificate_registry;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_cert_registry_user_kyc ON certificate_registry;`);
    await queryRunner.query(`DROP INDEX IF EXISTS idx_cert_registry_cert_id ON certificate_registry;`);
    await queryRunner.query(`DROP TABLE IF EXISTS certificate_registry;`);
    
    console.log('[MIGRATION] ✅ Removed certificate_registry table');
  }
}

