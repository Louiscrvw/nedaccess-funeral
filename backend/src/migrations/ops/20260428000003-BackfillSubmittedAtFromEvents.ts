import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Backfill `applications.submitted_at` from the workflow event log.
 *
 * History: several transition paths used to UPDATE `workflow_instances.current_state`
 * directly without stamping `applications.submitted_at`, leaving the denormalized
 * column NULL even for rows that had clearly moved past `APPLICATION` (e.g. submitted
 * funeral_cover_tcs applications #102, #335, #338, #369). The SFTP batch exporter -
 * which historically gated on `submitted_at IS NOT NULL` - then silently produced
 * empty CSVs.
 *
 * This migration is a one-time, idempotent two-pass repair:
 *  1) Authoritative pass: use the earliest `workflow_events.created_at` whose
 *     `to_state = 'SUBMITTED'` for each application. This is the cleanest
 *     "first time the workflow recorded a submission" timestamp.
 *  2) Fallback pass: for rows that are past APPLICATION but have NO SUBMITTED
 *     event in their history (the PUT-loophole victims), fall back to
 *     `workflow_instances.updated_at`, then to `applications.updated_at`.
 *
 * Both passes use COALESCE so an existing non-NULL `submitted_at` is never
 * overwritten. Safe to re-run.
 */
export class BackfillSubmittedAtFromEvents20260428000003 implements MigrationInterface {
  name = 'BackfillSubmittedAtFromEvents20260428000003';

  async up(qr: QueryRunner): Promise<void> {
    // Pass 1 - authoritative: earliest SUBMITTED event for each application.
    await qr.query(`
      UPDATE a
      SET a.submitted_at = COALESCE(a.submitted_at, x.first_submitted_at),
          a.updated_at   = GETUTCDATE()
      FROM applications a
      OUTER APPLY (
        SELECT MIN(we.created_at) AS first_submitted_at
        FROM workflow_events we
        INNER JOIN workflow_instances wi ON wi.id = we.workflow_instance_id
        WHERE wi.application_id = a.id
          AND we.to_state = 'SUBMITTED'
      ) x
      WHERE a.submitted_at IS NULL
        AND x.first_submitted_at IS NOT NULL
    `);

    // Pass 2 - fallback: applications past APPLICATION with no SUBMITTED event.
    // Best-known proxy is the workflow_instance updated_at, then applications
    // updated_at. Better than leaving NULL (which causes the exporter to skip
    // the row).
    await qr.query(`
      UPDATE a
      SET a.submitted_at = COALESCE(a.submitted_at, wi.updated_at, a.updated_at),
          a.updated_at   = GETUTCDATE()
      FROM applications a
      INNER JOIN workflow_instances wi ON wi.application_id = a.id
      WHERE a.submitted_at IS NULL
        AND wi.current_state IS NOT NULL
        AND wi.current_state <> 'APPLICATION'
    `);
  }

  async down(_qr: QueryRunner): Promise<void> {
    // Intentionally empty. We will not blank stamps that were filled in from
    // an authoritative source, and we cannot reliably tell which rows were
    // touched by this backfill versus normal traffic.
  }
}
