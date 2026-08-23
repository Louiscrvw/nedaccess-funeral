import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Corrects the ops-facing description of the unpaid-debit-order threshold.
 *
 * The original text (20260720100000) said the flag "sends the application to
 * PENDING_CORRECTION". Since the bounce/continue split, unpaid debit orders are
 * continue-class: the flag is recorded and travels to RPA and credit, and the
 * application keeps flowing. The description is shown to ops on the System
 * Settings screen, so leaving it would misstate the behaviour.
 */
export class FixUnpaidDebitOrderThresholdDescription20260823220000 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE system_settings
      SET description = 'Minimum count of unpaid/dishonored debit orders (>=) that flags the verification. Continue-class: the flag is recorded against the verification and shown to the credit team, but does NOT send the application to Pending Corrections.'
      WHERE setting_key = 'income_verification_unpaid_debit_order_threshold'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE system_settings
      SET description = 'Minimum count of unpaid/dishonored debit orders (>=) that flags the verification and sends the application to PENDING_CORRECTION'
      WHERE setting_key = 'income_verification_unpaid_debit_order_threshold'
    `);
  }
}
