import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateOcrReviewsTable20251025000003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create application_ocr_reviews table
    await queryRunner.query(`
      CREATE TABLE application_ocr_reviews (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        document_ocr_id BIGINT NOT NULL,
        review_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        confidence_score DECIMAL(5,2) NULL,
        reviewer_id NVARCHAR(255) NULL,
        review_notes NVARCHAR(MAX) NULL,
        original_data NVARCHAR(MAX) NULL,
        corrected_data NVARCHAR(MAX) NULL,
        reviewed_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        
        CONSTRAINT fk_ocr_reviews_application FOREIGN KEY (application_id) REFERENCES applications(id),
        CONSTRAINT fk_ocr_reviews_ocr FOREIGN KEY (document_ocr_id) REFERENCES document_ocr(id),
        CONSTRAINT fk_ocr_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id),
        CONSTRAINT chk_review_status CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED', 'CORRECTED'))
      );
    `);

    // Create indexes
    await queryRunner.query(`
      CREATE INDEX idx_ocr_reviews_application ON application_ocr_reviews(application_id);
    `);

    await queryRunner.query(`
      CREATE INDEX idx_ocr_reviews_status ON application_ocr_reviews(review_status);
    `);

    await queryRunner.query(`
      CREATE INDEX idx_ocr_reviews_reviewer ON application_ocr_reviews(reviewer_id);
    `);

    await queryRunner.query(`
      CREATE INDEX idx_ocr_reviews_created ON application_ocr_reviews(created_at DESC);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS application_ocr_reviews;`);
  }
}

