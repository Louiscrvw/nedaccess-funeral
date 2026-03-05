import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddDocIdsToSelfieComparisons20260304000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const cols = await queryRunner.query(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_NAME = 'selfie_comparisons' AND COLUMN_NAME IN ('selfie_doc_id', 'target_doc_id')`
    );
    const existing = new Set((cols as any[]).map((r: any) => r.COLUMN_NAME));

    if (!existing.has('selfie_doc_id')) {
      await queryRunner.query(
        `ALTER TABLE selfie_comparisons ADD selfie_doc_id BIGINT NULL`
      );
      console.log('✅ Added selfie_doc_id to selfie_comparisons');
    }

    if (!existing.has('target_doc_id')) {
      await queryRunner.query(
        `ALTER TABLE selfie_comparisons ADD target_doc_id BIGINT NULL`
      );
      console.log('✅ Added target_doc_id to selfie_comparisons');
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE selfie_comparisons DROP COLUMN selfie_doc_id`
    );
    await queryRunner.query(
      `ALTER TABLE selfie_comparisons DROP COLUMN target_doc_id`
    );
    console.log('✅ Removed selfie_doc_id and target_doc_id from selfie_comparisons');
  }
}
