import { AppDataSource } from '../config/typeorm.ops';
import { transitionWorkflow } from '../services/workflow';
import { applications as QApplications } from '../queries';

async function main() {
	if (!AppDataSource.isInitialized) await AppDataSource.initialize();
	
	// Find all applications in APPROVED status with complete offer data
	const stuckApps = await AppDataSource.query(`
		SELECT DISTINCT a.id, a.user_id, p.key_slug as product_key
		FROM applications a
		JOIN products p ON p.id = a.product_id
		WHERE a.status = 'APPROVED'
		  AND EXISTS (
			  SELECT 1 FROM application_answers aa
			  WHERE aa.application_id = a.id
				AND aa.field_key IN ('offer_details.approved_amount', 'offer_details.interest_rate', 
									 'offer_details.loan_term_months', 'offer_details.monthly_payment', 
									 'offer_details.expires_at')
			  GROUP BY aa.application_id
			  HAVING COUNT(DISTINCT aa.field_key) = 5
		  )
		ORDER BY a.id
	`);
	
	console.log(`Found ${stuckApps.length} applications stuck in APPROVED with complete offer data`);
	
	for (const app of stuckApps) {
		try {
			console.log(`\nProcessing application ${app.id}...`);
			
			// Transition APPROVED → OFFERED
			const result = await transitionWorkflow({
				productKey: app.product_key,
				applicationId: app.id,
				actorId: 'system_fix',
				actorRoles: ['admin'],
				action: 'make_offer'
			});
			
			console.log(`✅ Transitioned app ${app.id}: ${result.from} → ${result.to}`);
			
			// Check if app is already in a decided state after transitioning to OFFERED
			const updatedApp = await QApplications.getApplicationById(app.id);
			const updatedStatus = updatedApp?.[0]?.status;
			if (updatedStatus && ['ACCEPTED', 'DECLINED'].includes(updatedStatus)) {
				console.log(`  App ${app.id} is already in ${updatedStatus} state — no further action needed.`);
			}
		} catch (err) {
			console.error(`❌ Failed to process app ${app.id}:`, err);
		}
	}
	
	console.log(`\n✅ Script completed. Processed ${stuckApps.length} applications.`);
	await AppDataSource.destroy();
}

main().catch((err) => {
	console.error('Script failed:', err);
	process.exit(1);
});
