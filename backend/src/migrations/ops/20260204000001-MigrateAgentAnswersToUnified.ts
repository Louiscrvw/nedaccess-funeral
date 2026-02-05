import { MigrationInterface, QueryRunner } from "typeorm";

export class MigrateAgentAnswersToUnified20260204000001 implements MigrationInterface {
	name = 'MigrateAgentAnswersToUnified20260204000001';

	public async up(queryRunner: QueryRunner): Promise<void> {
		console.log('Starting migration of agent_application_answers to application_answers...');
		
		// Check if agent_application_answers table exists
		const tableExists = await queryRunner.query(`
			SELECT COUNT(*) as count 
			FROM INFORMATION_SCHEMA.TABLES 
			WHERE TABLE_NAME = 'agent_application_answers'
		`);
		
		if (!tableExists || !tableExists[0] || tableExists[0].count === 0) {
			console.log('⚠️ agent_application_answers table does not exist, skipping migration');
			return;
		}
		
		// Get count of records to migrate
		const countResult = await queryRunner.query(`
			SELECT COUNT(*) as count FROM agent_application_answers
		`);
		const totalRecords = countResult[0].count;
		console.log(`📊 Found ${totalRecords} records to migrate`);
		
		if (totalRecords === 0) {
			console.log('✅ No records to migrate');
			return;
		}
		
		// First, identify orphaned records (application doesn't exist in applications table)
		const orphanedRecords = await queryRunner.query(`
			SELECT COUNT(*) as count
			FROM agent_application_answers aaa
			WHERE NOT EXISTS (
				SELECT 1 FROM applications a WHERE a.id = aaa.application_id
			)
		`);
		const orphanedCount = orphanedRecords[0].count;
		
		if (orphanedCount > 0) {
			console.log(`⚠️ Found ${orphanedCount} orphaned records (application doesn't exist)`);
			
			// Archive orphaned records separately
			const timestamp = new Date().toISOString().replace(/[:.]/g, '').replace(/[-T]/g, '_').substring(0, 15);
			const archiveTable = `_orphaned_agent_application_answers_${timestamp}`;
			await queryRunner.query(`
				SELECT * 
				INTO ${archiveTable}
				FROM agent_application_answers aaa
				WHERE NOT EXISTS (
					SELECT 1 FROM applications a WHERE a.id = aaa.application_id
				)
			`);
			console.log(`📦 Archived ${orphanedCount} orphaned records to ${archiveTable}`);
		}
		
		// Migrate ONLY valid data (where application exists in applications table)
		// Use MERGE to handle duplicates gracefully
		await queryRunner.query(`
			MERGE INTO application_answers AS target
			USING (
				SELECT aaa.*
				FROM agent_application_answers aaa
				WHERE EXISTS (
					SELECT 1 FROM applications a WHERE a.id = aaa.application_id
				)
			) AS source
			ON target.application_id = source.application_id 
				AND target.field_key = source.field_key
			WHEN NOT MATCHED THEN
				INSERT (application_id, field_key, field_value, created_at, updated_at)
				VALUES (source.application_id, source.field_key, source.field_value, 
						source.created_at, source.updated_at)
			WHEN MATCHED AND source.updated_at > target.updated_at THEN
				UPDATE SET 
					field_value = source.field_value,
					updated_at = source.updated_at;
		`);
		
		// Verify migration (only count valid records)
		const verifyResult = await queryRunner.query(`
			SELECT COUNT(*) as migrated_count 
			FROM application_answers aa
			WHERE EXISTS (
				SELECT 1 FROM agent_application_answers aaa
				WHERE aaa.application_id = aa.application_id 
					AND aaa.field_key = aa.field_key
					AND EXISTS (SELECT 1 FROM applications a WHERE a.id = aaa.application_id)
			)
		`);
		const migratedCount = verifyResult[0].migrated_count;
		console.log(`✅ Migrated/verified ${migratedCount} valid records`);
		
		if (orphanedCount > 0) {
			console.log(`⚠️ Skipped ${orphanedCount} orphaned records (archived separately)`);
		}
		
		// Optional: Archive the old table (don't drop it yet for safety)
		const archiveTimestamp = new Date().toISOString().replace(/[:.]/g, '').replace(/[-T]/g, '_').substring(0, 15);
		const archiveTableName = `_archived_agent_application_answers_${archiveTimestamp}`;
		await queryRunner.query(`
			IF OBJECT_ID('${archiveTableName}', 'U') IS NOT NULL
				DROP TABLE ${archiveTableName};
				
			SELECT * 
			INTO ${archiveTableName}
			FROM agent_application_answers;
		`);
		console.log(`📦 Archived old data to ${archiveTableName}`);
		
		// Don't drop the original table yet - leave it for manual verification
		console.log('⚠️ Original agent_application_answers table kept for verification');
		console.log('⚠️ You can drop it manually after verifying the migration:');
		console.log('   DROP TABLE agent_application_answers;');
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		console.log('⚠️ This migration cannot be automatically reverted.');
		console.log('⚠️ Restore from backup if needed.');
	}
}
