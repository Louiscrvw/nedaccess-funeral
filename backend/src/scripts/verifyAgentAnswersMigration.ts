import { AppDataSource } from '../config/typeorm.ops';

async function verifyMigration() {
	try {
		await AppDataSource.initialize();
		console.log('✅ Connected to database\n');
		
		// Check if old table exists
		const tableExists = await AppDataSource.query(`
			SELECT COUNT(*) as count 
			FROM INFORMATION_SCHEMA.TABLES 
			WHERE TABLE_NAME = 'agent_application_answers'
		`);
		
		if (!tableExists || !tableExists[0] || tableExists[0].count === 0) {
			console.log('✅ agent_application_answers table does not exist (already migrated/dropped)');
			return;
		}
		
		console.log('📊 Verifying data migration...\n');
		
		// Count records in old table
		const oldCount = await AppDataSource.query(`
			SELECT COUNT(*) as count FROM agent_application_answers
		`);
		console.log(`Old table (agent_application_answers): ${oldCount[0].count} records`);
		
		// Count records that exist in new table
		const migratedCount = await AppDataSource.query(`
			SELECT COUNT(*) as count 
			FROM application_answers aa
			WHERE EXISTS (
				SELECT 1 FROM agent_application_answers aaa
				WHERE aaa.application_id = aa.application_id 
					AND aaa.field_key = aa.field_key
			)
		`);
		console.log(`Migrated to new table: ${migratedCount[0].count} records`);
		
		// Find any records that haven't been migrated (but exclude orphaned ones)
		const notMigrated = await AppDataSource.query(`
			SELECT COUNT(*) as count
			FROM agent_application_answers aaa
			WHERE NOT EXISTS (
				SELECT 1 FROM application_answers aa
				WHERE aa.application_id = aaa.application_id 
					AND aa.field_key = aaa.field_key
			)
			AND EXISTS (
				SELECT 1 FROM applications a
				WHERE a.id = aaa.application_id
			)
		`);
		console.log(`Not yet migrated (valid apps only): ${notMigrated[0].count} records`);
		
		// Count orphaned records (application doesn't exist)
		const orphaned = await AppDataSource.query(`
			SELECT COUNT(*) as count
			FROM agent_application_answers aaa
			WHERE NOT EXISTS (
				SELECT 1 FROM applications a
				WHERE a.id = aaa.application_id
			)
		`);
		console.log(`Orphaned (app doesn't exist): ${orphaned[0].count} records`);
		
		// Sample of recent data from old table
		const recentData = await AppDataSource.query(`
			SELECT TOP 5 application_id, field_key, updated_at
			FROM agent_application_answers
			ORDER BY updated_at DESC
		`);
		
		console.log('\n📝 Most recent records in old table:');
		recentData.forEach((row: any) => {
			console.log(`  - App ${row.application_id}: ${row.field_key} (updated: ${row.updated_at})`);
		});
		
		// Check for duplicates (shouldn't exist, but good to verify)
		const duplicates = await AppDataSource.query(`
			SELECT application_id, field_key, COUNT(*) as count
			FROM agent_application_answers
			GROUP BY application_id, field_key
			HAVING COUNT(*) > 1
		`);
		
		if (duplicates.length > 0) {
			console.log('\n⚠️ Found duplicates in old table:');
			duplicates.forEach((dup: any) => {
				console.log(`  - App ${dup.application_id}: ${dup.field_key} (${dup.count} copies)`);
			});
		} else {
			console.log('\n✅ No duplicates found in old table');
		}
		
		// Summary
		console.log('\n' + '='.repeat(60));
		console.log('📊 MIGRATION STATUS:\n');
		console.log(`✅ Valid records migrated: ${migratedCount[0].count}`);
		console.log(`⚠️ Orphaned records (app doesn't exist): ${orphaned[0].count}`);
		console.log(`⚠️ Valid records not migrated: ${notMigrated[0].count}\n`);
		
		if (notMigrated[0].count === 0) {
			console.log('✅ All VALID records have been migrated successfully!');
			if (orphaned[0].count > 0) {
				console.log(`ℹ️  ${orphaned[0].count} orphaned records were archived (applications don't exist)`);
			}
			console.log('✅ Safe to drop the agent_application_answers table\n');
			console.log('To drop the old table, run:');
			console.log('  DROP TABLE agent_application_answers;');
		} else {
			console.log(`⚠️ ${notMigrated[0].count} VALID records still need to be migrated`);
			console.log('⚠️ Run the migration again or investigate these records');
		}
		
	} catch (error) {
		console.error('❌ Error:', error);
		throw error;
	} finally {
		await AppDataSource.destroy();
	}
}

verifyMigration()
	.then(() => {
		console.log('\n✅ Verification complete');
		process.exit(0);
	})
	.catch((err) => {
		console.error('❌ Verification failed:', err);
		process.exit(1);
	});
