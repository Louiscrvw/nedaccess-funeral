import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixPhoneNumberParsing1734355200000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('[MIGRATION] Starting phone number parsing fix...');

    // Get all contact_details with potentially incorrect parsing
    // (country code should be 1-4 characters: + plus 1-3 digits)
    const badRecords = await queryRunner.query(`
      SELECT user_id, mobile_country_code, mobile_number 
      FROM contact_details 
      WHERE LEN(mobile_country_code) > 4
    `);

    console.log(`[MIGRATION] Found ${badRecords.length} phone numbers to fix`);

    let fixed = 0;
    let skipped = 0;

    for (const record of badRecords) {
      try {
        const fullNumber = `${record.mobile_country_code}${record.mobile_number}`;

        // Re-parse with correct regex (1-3 digits for country code)
        const match = fullNumber.match(/^(\+\d{1,3})(.+)$/);
        if (match && match[1] && match[2]) {
          const correctCode = match[1];
          const correctNumber = match[2].replace(/\s+/g, '');

          // Update contact_details
          await queryRunner.query(
            `UPDATE contact_details 
             SET mobile_country_code = @0, mobile_number = @1, updated_at = GETUTCDATE()
             WHERE user_id = @2`,
            [correctCode, correctNumber, record.user_id]
          );

          // Update users.cell_phone to match
          await queryRunner.query(
            `UPDATE users 
             SET cell_phone = @0, updated_at = GETUTCDATE()
             WHERE id = @1`,
            [`${correctCode}${correctNumber}`, record.user_id]
          );

          console.log(
            `[MIGRATION] Fixed user ${record.user_id}: ${fullNumber} → ${correctCode} ${correctNumber}`
          );
          fixed++;
        } else {
          console.warn(
            `[MIGRATION] Could not parse phone number for user ${record.user_id}: ${fullNumber}`
          );
          skipped++;
        }
      } catch (error) {
        console.error(
          `[MIGRATION] Error fixing phone number for user ${record.user_id}:`,
          error
        );
        skipped++;
      }
    }

    console.log(`[MIGRATION] Phone number parsing fix completed.`);
    console.log(`[MIGRATION] Fixed: ${fixed}, Skipped: ${skipped}, Total: ${badRecords.length}`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // No rollback - we're fixing incorrect data
    // Rolling back would restore the incorrect parsing
    console.log('[MIGRATION] No rollback for data fix migration');
  }
}

