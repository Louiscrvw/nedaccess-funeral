import { MigrationInterface, QueryRunner } from 'typeorm';

export class DropVerificationCertificates20251011220001 implements MigrationInterface {
  name = 'DropVerificationCertificates20251011220001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop unused verification_certificates table
    // Certificates are stored in kyc_documents with doc_key='kyc_certificate'
    await queryRunner.query(`
      DROP TABLE IF EXISTS verification_certificates
    `);
    console.log('✅ Dropped unused verification_certificates table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Recreate table structure if rollback needed
    await queryRunner.query(`
      CREATE TABLE verification_certificates (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        certificate_path NVARCHAR(500) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        pdf_content VARBINARY(MAX) NULL
      )
    `);
    console.log('❌ Recreated verification_certificates table (rollback)');
  }
}

