import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixKycReviewsTableStructure20251014213500 implements MigrationInterface {
  name = 'FixKycReviewsTableStructure20251014213500'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop the existing kyc_reviews table and recreate it with the correct structure
    await queryRunner.query(`
      IF OBJECT_ID('kyc_reviews','U') IS NOT NULL
      BEGIN
        DROP TABLE kyc_reviews;
      END
    `);

    // Create kyc_reviews table with the correct structure from old database
    await queryRunner.query(`
      CREATE TABLE kyc_reviews (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        reviewer_id NVARCHAR(128) NOT NULL,
        created_at DATETIME2 NOT NULL,
        updated_at DATETIME2 NOT NULL,
        user_id NVARCHAR(128) NOT NULL,
        review_status NVARCHAR(40) NOT NULL DEFAULT 'PENDING',
        review_type NVARCHAR(100) NOT NULL,
        review_notes NVARCHAR(MAX) NULL,
        risk_level NVARCHAR(40) NULL,
        decision_reason NVARCHAR(MAX) NULL,
        reviewed_at DATETIME2 NULL
      )
    `);

    // Create indexes
    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_kyc_session_id ON kyc_reviews (kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_reviewer_id ON kyc_reviews (reviewer_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_user_id ON kyc_reviews (user_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_status ON kyc_reviews (review_status)`);

    console.log('✅ Recreated kyc_reviews table with correct structure');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop the table
    await queryRunner.query(`
      IF OBJECT_ID('kyc_reviews','U') IS NOT NULL
      BEGIN
        DROP TABLE kyc_reviews;
      END
    `);

    // Recreate with the old structure (from CreateCoreDataTables)
    await queryRunner.query(`
      CREATE TABLE kyc_reviews (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        reviewer_id BIGINT NOT NULL,
        review_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        review_notes NVARCHAR(MAX) NULL,
        risk_level NVARCHAR(20) NULL,
        decision_reason NVARCHAR(MAX) NULL,
        reviewed_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_kyc_reviews_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE,
        CONSTRAINT fk_kyc_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id) ON DELETE CASCADE
      )
    `);

    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_session ON kyc_reviews (kyc_session_id)`);
    await queryRunner.query(`CREATE INDEX idx_kyc_reviews_reviewer ON kyc_reviews (reviewer_id)`);

    console.log('✅ Reverted kyc_reviews table to old structure');
  }
}
