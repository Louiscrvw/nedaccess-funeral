import { AppDataSource } from '../config/typeorm.ops.minimal';
import { transitionWorkflow, getWorkflowInstance } from '../services/workflow';

async function main() {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();

  // Pick latest personal_loan application as test subject
  const app = await AppDataSource.query(`
    SELECT TOP 1 a.id FROM applications a
    JOIN products p ON p.id=a.product_id
    WHERE p.key_slug=@0
    ORDER BY a.created_at DESC
  `, ['personal_loan']);

  if (!app.length) {
    console.log('No personal_loan application found to smoke test. Create one first.');
    process.exit(0);
  }
  const applicationId = Number(app[0].id);

  // Ensure instance exists
  const inst = await getWorkflowInstance('personal_loan', applicationId);
  console.log('Current state:', inst?.current_state);

  // Submit application (APPLICATION -> SUBMITTED)
  try {
    const r1 = await transitionWorkflow({
      productKey: 'personal_loan',
      applicationId,
      actorId: 'admin-smoke',
      actorRoles: ['user','agent','admin'],
      action: 'submit',
    });
    console.log('Transition 1:', r1);
  } catch (e) { console.log('Transition 1 error:', e); }

  // Move to review then offered
  try {
    const r2 = await transitionWorkflow({
      productKey: 'personal_loan',
      applicationId,
      actorId: 'ops-smoke',
      actorRoles: ['ops'],
      action: 'start_review',
    });
    console.log('Transition 2:', r2);
  } catch (e) { console.log('Transition 2 error:', e); }

  // Directly to OFFERED using 'to' for smoke (bypassing condition)
  try {
    const r3 = await transitionWorkflow({
      productKey: 'personal_loan',
      applicationId,
      actorId: 'ops-smoke',
      actorRoles: ['ops'],
      to: 'OFFERED',
    });
    console.log('Transition 3:', r3);
  } catch (e) { console.log('Transition 3 error:', e); }

  // Accept offer
  try {
    const r4 = await transitionWorkflow({
      productKey: 'personal_loan',
      applicationId,
      actorId: 'user-smoke',
      actorRoles: ['user'],
      to: 'ACCEPTED',
    });
    console.log('Transition 4:', r4);
  } catch (e) { console.log('Transition 4 error:', e); }

  console.log('Done.');
  await AppDataSource.destroy();
}

main().catch((e) => { console.error(e); process.exit(1); });


