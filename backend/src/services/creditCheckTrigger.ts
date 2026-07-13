import { getCreditCheckQueue, isCreditCheckQueueAvailable } from '../config/queue';
import type { CreditCheckJobData } from './creditCheckJobProcessor';
import { audit } from './audit';
import { isCreditCheckEnabled } from './featureFlags';

interface CreditCheckFormBlock {
	enabled: boolean;
	triggerState?: string;
	inquiryReason?: string;
}

interface FormDefinition {
	creditCheck?: CreditCheckFormBlock;
}

/**
 * Gating + enqueue for the credit-check worker. Called from the SUBMITTED
 * transition alongside the OCR trigger. See docs/credit info/02-trigger-and-gating.md.
 *
 * Fail closed: enqueues only when the product's form definition has a
 * `creditCheck.enabled` block AND credit_bureau_consent is granted on this
 * application. Never falls back to synchronous processing when the queue is
 * unavailable — bureau calls are paid and compliance-sensitive
 * (docs/credit info/03-queue-and-idempotency.md).
 */
export async function triggerCreditCheck(applicationId: number, newState: string): Promise<void> {
	try {
		// Gate 0: global on/off switch (Admin > System Settings > credit_check_enabled).
		// Checked before any DB/product lookups so a disabled worker never
		// touches the application's credit_check_status at all.
		const creditCheckEnabled = await isCreditCheckEnabled();
		if (!creditCheckEnabled) {
			console.log(`[CREDIT_CHECK_TRIGGER] Credit check disabled via system settings - skipping application ${applicationId}`);
			return;
		}

		const { applications: QApps, products: QProducts } = await import('../queries');

		const productId = await QApps.getApplicationProductIdOnly(applicationId);
		if (!productId) {
			console.log(`[CREDIT_CHECK_TRIGGER] Application ${applicationId} not found`);
			return;
		}

		const productRows = await QProducts.getProductWithActiveFormDefinition(productId);
		if (!productRows || productRows.length === 0) {
			console.log(`[CREDIT_CHECK_TRIGGER] Product/form definition not found for application ${applicationId}`);
			return;
		}

		let formDef: FormDefinition;
		try {
			formDef = JSON.parse(productRows[0].form_definition || '{}');
		} catch (err) {
			console.error(`[CREDIT_CHECK_TRIGGER] Failed to parse form definition for application ${applicationId}:`, err);
			return;
		}

		// Gate 1: product definition must declare a creditCheck block, enabled,
		// matching this transition's target state.
		const creditCheckDef = formDef.creditCheck;
		if (!creditCheckDef?.enabled) {
			console.log(`[CREDIT_CHECK_TRIGGER] creditCheck not enabled for application ${applicationId}`);
			return;
		}
		if (creditCheckDef.triggerState && creditCheckDef.triggerState !== newState) {
			console.log(`[CREDIT_CHECK_TRIGGER] creditCheck triggerState=${creditCheckDef.triggerState} does not match ${newState} for application ${applicationId}`);
			return;
		}

		// Gate 2: consent must be granted on THIS application (user or agent-verbal).
		const { collectCurrentAnswers } = await import('./validation');
		const data = await collectCurrentAnswers(applicationId);
		const consentGranted = data.scalars['consent.credit_bureau_consent'] === true;
		if (!consentGranted) {
			console.log(`[CREDIT_CHECK_TRIGGER] credit_bureau_consent not granted for application ${applicationId}, skipping`);
			return;
		}

		const [statusRows, basicInfoRows] = await Promise.all([
			QApps.getApplicationCreditCheckStatus(applicationId),
			QApps.getApplicationBasicInfo(applicationId),
		]);
		const userId = statusRows[0]?.user_id;
		if (!userId) {
			console.log(`[CREDIT_CHECK_TRIGGER] No user_id found for application ${applicationId}`);
			return;
		}
		const isAgentApplication = basicInfoRows[0]?.application_type === 'AGENT';

		const payload: CreditCheckJobData = {
			applicationId,
			userId,
			productKey: productRows[0].key_slug,
			inquiryReason: creditCheckDef.inquiryReason || 'CustomerInquiry',
			consentGranted: true,
			consentSource: isAgentApplication ? 'agent_verbal' : 'user',
		};

		const queue = getCreditCheckQueue();
		if (queue && isCreditCheckQueueAvailable()) {
			await queue.add(payload, { jobId: `credit-check:${userId}` });
			await QApps.updateApplicationCreditCheckStatus(applicationId, 'Pending');
			console.log(`[CREDIT_CHECK_TRIGGER] Enqueued credit check for application ${applicationId} (user ${userId})`);
		} else {
			// No synchronous fallback for this queue — mark Pending and let the
			// reclaim/retry path (or the next enqueue attempt) pick it up.
			await QApps.updateApplicationCreditCheckStatus(applicationId, 'Pending');
			console.warn(`[CREDIT_CHECK_TRIGGER] Queue unavailable, application ${applicationId} left Pending (no inline processing)`);
		}

		await audit({
			actorId: 'system',
			action: 'workflow.credit_check.triggered',
			resourceType: 'application',
			resourceId: String(applicationId),
			applicationId: String(applicationId),
			meta: { state: newState, queued: !!(queue && isCreditCheckQueueAvailable()) },
		});
	} catch (error) {
		console.error(`[CREDIT_CHECK_TRIGGER] Error triggering credit check for application ${applicationId}:`, error);
		// Don't throw — never block workflow transitions if the credit-check trigger fails.
	}
}
