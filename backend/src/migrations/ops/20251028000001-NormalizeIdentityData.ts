import type { MigrationInterface, QueryRunner } from 'typeorm';
import {
  normalizeSex,
  normalizeNationality,
  normalizeNameToTitleCase,
  normalizeIdNumber,
} from '../../services/normalizeIdentity';

/**
 * Migration to normalize existing identity data
 * 
 * Standardizes:
 * - sex: Convert "MALE"/"FEMALE" → "M"/"F"
 * - nationality: Convert country names/adjectives → ISO 3166 codes (NA, ZA, etc.)
 * - names: Convert to Title Case (handling prefixes like "de", "van")
 * - id_number: Remove spaces and special characters
 */
export class NormalizeIdentityData20251028000001 implements MigrationInterface {
  name = 'NormalizeIdentityData20251028000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    console.log('🔄 Normalizing existing identity data...');

    // Get all identities
    const identities = await queryRunner.query(`
      SELECT id, first_name, middle_name, last_name, sex, nationality, id_number
      FROM identities
    `);

    console.log(`Found ${identities.length} identity records to normalize`);

    let normalizedCount = 0;
    let unchangedCount = 0;

    // Process each identity record
    for (const identity of identities) {
      const updates: string[] = [];
      const params: any[] = [];
      let paramIndex = 0;

      let hasChanges = false;

      // Normalize first_name
      if (identity.first_name) {
        const normalized = normalizeNameToTitleCase(identity.first_name);
        if (normalized && normalized !== identity.first_name) {
          updates.push(`first_name = @${paramIndex}`);
          params.push(normalized);
          paramIndex++;
          hasChanges = true;
        }
      }

      // Normalize middle_name
      if (identity.middle_name) {
        const normalized = normalizeNameToTitleCase(identity.middle_name);
        if (normalized && normalized !== identity.middle_name) {
          updates.push(`middle_name = @${paramIndex}`);
          params.push(normalized);
          paramIndex++;
          hasChanges = true;
        }
      }

      // Normalize last_name
      if (identity.last_name) {
        const normalized = normalizeNameToTitleCase(identity.last_name);
        if (normalized && normalized !== identity.last_name) {
          updates.push(`last_name = @${paramIndex}`);
          params.push(normalized);
          paramIndex++;
          hasChanges = true;
        }
      }

      // Normalize sex
      if (identity.sex) {
        const normalized = normalizeSex(identity.sex);
        if (normalized && normalized !== identity.sex) {
          updates.push(`sex = @${paramIndex}`);
          params.push(normalized);
          paramIndex++;
          hasChanges = true;
        }
      }

      // Normalize nationality
      if (identity.nationality) {
        const normalized = normalizeNationality(identity.nationality);
        if (normalized && normalized !== identity.nationality) {
          updates.push(`nationality = @${paramIndex}`);
          params.push(normalized);
          paramIndex++;
          hasChanges = true;
        }
      }

      // Normalize id_number
      if (identity.id_number) {
        const normalized = normalizeIdNumber(identity.id_number);
        if (normalized && normalized !== identity.id_number) {
          updates.push(`id_number = @${paramIndex}`);
          params.push(normalized);
          paramIndex++;
          hasChanges = true;
        }
      }

      // Update if there are changes
      if (hasChanges && updates.length > 0) {
        updates.push(`updated_at = @${paramIndex}`);
        params.push(new Date());
        paramIndex++;

        params.push(identity.id); // Add ID as last parameter

        const sql = `
          UPDATE identities 
          SET ${updates.join(', ')}
          WHERE id = @${paramIndex}
        `;

        try {
          await queryRunner.query(sql, params);
          normalizedCount++;

          if (normalizedCount % 10 === 0) {
            console.log(`  Normalized ${normalizedCount}/${identities.length} records...`);
          }
        } catch (err: any) {
          // Handle unique constraint violations (e.g., duplicate ID numbers after normalization)
          if (err.code === 'EREQUEST' && err.number === 2601) {
            console.warn(`  ⚠️  Skipping identity ${identity.id} due to unique constraint violation (likely duplicate ID number)`);
            unchangedCount++;
          } else {
            throw err;
          }
        }
      } else {
        unchangedCount++;
      }
    }

    console.log(`✅ Identity normalization complete:`);
    console.log(`   - ${normalizedCount} records normalized`);
    console.log(`   - ${unchangedCount} records unchanged`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    console.log('⚠️  Reverting identity normalization is not supported.');
    console.log('   Original data formats were inconsistent and cannot be reliably restored.');
    console.log('   If needed, restore from backup.');
  }
}

