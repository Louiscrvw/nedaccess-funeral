import { AppDataSource } from '../config/typeorm.ops';
import { transitionWorkflow, attemptAutoTransition } from '../services/workflow';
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
				AND aa.field_key IN ('offer.approved_amount', 'offer.interest_rate', 
									 'offer.loan_term_months', 'offer.monthly_payment', 
									 'offer.expires_at')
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
			
			// Check if user already made a decision
			const offer = await QApplications.getOfferFromApplication(app.id);
			if (offer?.user_decision) {
				console.log(`  User decision already saved: ${offer.user_decision}, attempting final transition...`);
				
				// Attempt auto-transition to ACCEPTED/DECLINED
				const autoResult = await attemptAutoTransition(
					app.product_key,
					app.id,
					'system_fix',
					['user']
				);
				
				if (autoResult.transitioned) {
					console.log(`  ✅ Auto-transitioned to ${autoResult.to}`);
				} else {
					console.log(`  ⚠️  Auto-transition did not occur (may already be in final state)`);
				}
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
