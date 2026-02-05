import { AppDataSource } from '../config/typeorm.ops';

async function diagnoseOrphans() {
	try {
		await AppDataSource.initialize();
		console.log('✅ Connected to database\n');
		
		console.log('🔍 Checking for orphaned application IDs...\n');
		
		// Check which application IDs from agent_application_answers don't exist in applications
		const orphanedInApplications = await AppDataSource.query(`
			SELECT DISTINCT aaa.application_id
			FROM agent_application_answers aaa
			WHERE NOT EXISTS (
				SELECT 1 FROM applications a
				WHERE a.id = aaa.application_id
			)
			ORDER BY aaa.application_id
		`);
		
		console.log(`❌ Application IDs in agent_application_answers NOT in applications table: ${orphanedInApplications.length}`);
		if (orphanedInApplications.length > 0) {
			console.log('   IDs:', orphanedInApplications.map((r: any) => r.application_id).join(', '));
		}
		
		// Check if they exist in agent_applications instead
		const existInAgentApplications = await AppDataSource.query(`
			SELECT DISTINCT aaa.application_id
			FROM agent_application_answers aaa
			WHERE EXISTS (
				SELECT 1 FROM agent_applications aa
				WHERE aa.id = aaa.application_id
			)
			ORDER BY aaa.application_id
		`);
		
		console.log(`\n✅ Application IDs that exist in agent_applications table: ${existInAgentApplications.length}`);
		if (existInAgentApplications.length > 0) {
			console.log('   IDs:', existInAgentApplications.map((r: any) => r.application_id).join(', '));
		}
		
		// Check if they exist in applications (unified)
		const existInApplications = await AppDataSource.query(`
			SELECT DISTINCT aaa.application_id
			FROM agent_application_answers aaa
			WHERE EXISTS (
				SELECT 1 FROM applications a
				WHERE a.id = aaa.application_id
			)
			ORDER BY aaa.application_id
		`);
		
		console.log(`\n✅ Application IDs that exist in applications (unified) table: ${existInApplications.length}`);
		if (existInApplications.length > 0) {
			console.log('   IDs:', existInApplications.map((r: any) => r.application_id).join(', '));
		}
		
		// Check the status of agent_applications vs applications consolidation
		console.log('\n' + '='.repeat(60));
		console.log('📊 Table Status:\n');
		
		const agentAppsCount = await AppDataSource.query(`SELECT COUNT(*) as count FROM agent_applications`);
		console.log(`agent_applications table: ${agentAppsCount[0].count} records`);
		
		const appsCount = await AppDataSource.query(`SELECT COUNT(*) as count FROM applications`);
		console.log(`applications table: ${appsCount[0].count} records`);
		
		// Check if is_agent_application column exists
		const columnExists = await AppDataSource.query(`
			SELECT COUNT(*) as count
			FROM INFORMATION_SCHEMA.COLUMNS
			WHERE TABLE_NAME = 'applications' AND COLUMN_NAME = 'is_agent_application'
		`);
		
		if (columnExists[0].count > 0) {
			const appsIsAgent = await AppDataSource.query(`
				SELECT COUNT(*) as count 
				FROM applications 
				WHERE is_agent_application = 1
			`);
			console.log(`applications (is_agent_application=1): ${appsIsAgent[0].count} records`);
		} else {
			console.log(`applications (is_agent_application column): NOT PRESENT (unified schema)`);
		}
		
		// Recommendation
		console.log('💡 DIAGNOSIS:\n');
		
		if (orphanedInApplications.length > 0) {
			console.log(`⚠️ ${orphanedInApplications.length} application IDs are ORPHANED (applications deleted/don't exist)`);
			console.log(`✅ ${existInApplications.length} application IDs are VALID (can be migrated)\n`);
			console.log('🔧 RECOMMENDATION:\n');
			console.log(`   ✅ Migration will migrate ${existInApplications.length} valid records`);
			console.log(`   ⚠️ Migration will archive ${orphanedInApplications.length} orphaned records separately`);
			console.log(`   ✅ Safe to proceed with migration\n`);
		} else {
			console.log('✅ All application IDs exist in the unified applications table');
			console.log('✅ Safe to proceed with migration\n');
		}
		
	} catch (error) {
		console.error('❌ Error:', error);
		throw error;
	} finally {
		await AppDataSource.destroy();
	}
}

diagnoseOrphans()
	.then(() => {
		console.log('\n✅ Diagnosis complete');
		process.exit(0);
	})
	.catch((err) => {
		console.error('❌ Diagnosis failed:', err);
		process.exit(1);
	});
