import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Cancels stale funeral_fixed draft applications that:
 *   - are in the initial 'APPLICATION' workflow state (never progressed)
 *   - have no saved answers (the agent only opened the form but never filled it)
 *   - were created more than 30 days ago
 *
 * These records were created before the pre-creation CIS/section eligibility
 * gate was introduced. Clients who failed the eligibility checks had their
 * application records left open indefinitely. This migration cleans them up.
 */
export class CancelStaleFuneralFixedDrafts20260606000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE wi
      SET wi.current_state = 'CANCELLED'
      FROM workflow_instances wi
      JOIN applications a ON a.id = wi.application_id
      JOIN products p ON p.id = a.product_id
      WHERE p.key_slug = 'funeral_fixed'
        AND wi.current_state = 'APPLICATION'
        AND a.created_at < DATEADD(day, -30, GETUTCDATE())
        AND NOT EXISTS (
          SELECT 1 FROM application_answers aa WHERE aa.application_id = a.id
        )
        AND NOT EXISTS (
          SELECT 1 FROM application_section_answers asa WHERE asa.application_id = a.id
        )
    `);
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Intentionally not reversible — cancelled records cannot be safely
    // restored to APPLICATION state without knowing their prior history.
  }
}
