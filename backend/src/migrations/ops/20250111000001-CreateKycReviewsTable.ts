import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateKycReviewsTable20250111000001 implements MigrationInterface {
  name = 'CreateKycReviewsTable20250111000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE kyc_reviews (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        kyc_session_id BIGINT NOT NULL,
        user_id NVARCHAR(64) NOT NULL,
        reviewer_id NVARCHAR(64) NULL,
        review_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        review_type NVARCHAR(50) NOT NULL,
        review_notes NVARCHAR(MAX) NULL,
        risk_level NVARCHAR(20) NULL,
        decision_reason NVARCHAR(MAX) NULL,
        reviewed_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT FK_kyc_reviews_session FOREIGN KEY (kyc_session_id) REFERENCES kyc_sessions(id) ON DELETE CASCADE
      )
    `);

    // Create indexes for performance
    await queryRunner.query(`
      CREATE INDEX idx_kyc_review_session ON kyc_reviews(kyc_session_id)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_kyc_review_user ON kyc_reviews(user_id)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_kyc_review_status ON kyc_reviews(review_status)
    `);

    await queryRunner.query(`
      CREATE INDEX idx_kyc_review_type ON kyc_reviews(review_type)
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX idx_kyc_review_type ON kyc_reviews`);
    await queryRunner.query(`DROP INDEX idx_kyc_review_status ON kyc_reviews`);
    await queryRunner.query(`DROP INDEX idx_kyc_review_user ON kyc_reviews`);
    await queryRunner.query(`DROP INDEX idx_kyc_review_session ON kyc_reviews`);
    await queryRunner.query(`DROP TABLE kyc_reviews`);
  }
}

