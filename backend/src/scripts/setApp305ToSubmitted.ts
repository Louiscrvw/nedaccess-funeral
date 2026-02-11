import { AppDataSource } from '../config/typeorm.ops';

async function setApp305ToSubmitted() {
  try {
    await AppDataSource.initialize();
    
    // Check current state
    const current = await AppDataSource.query(
      `SELECT a.id, a.status, a.submitted_at, wi.current_state 
       FROM applications a 
       JOIN workflow_instances wi ON wi.application_id = a.id 
       WHERE a.id = 305`
    );
    
    console.log('Current state:', current[0]);
    
    // Update both application status and workflow state to SUBMITTED
    await AppDataSource.query(
      `UPDATE applications 
       SET status = 'SUBMITTED', 
           submitted_at = COALESCE(submitted_at, GETUTCDATE()),
           updated_at = GETUTCDATE() 
       WHERE id = 305`
    );
    
    await AppDataSource.query(
      `UPDATE workflow_instances 
       SET current_state = 'SUBMITTED', 
           updated_at = GETUTCDATE() 
       WHERE application_id = 305`
    );
    
    // Create workflow event
    const instanceId = await AppDataSource.query(
      'SELECT id FROM workflow_instances WHERE application_id = 305'
    );
    
    await AppDataSource.query(
      `INSERT INTO workflow_events 
       (workflow_instance_id, from_state, to_state, action, actor_id, actor_roles_json, created_at)
       VALUES (@0, 'APPLICATION', 'SUBMITTED', 'manual_correction', 'system', '["system"]', GETUTCDATE())`,
      [instanceId[0].id]
    );
    
    console.log('✓ Updated application 305 to SUBMITTED state');
    
    // Verify fix
    const fixed = await AppDataSource.query(
      `SELECT a.id, a.status, a.submitted_at, wi.current_state 
       FROM applications a 
       JOIN workflow_instances wi ON wi.application_id = a.id 
       WHERE a.id = 305`
    );
    
    console.log('New state:', fixed[0]);
    
    await AppDataSource.destroy();
    process.exit(0);
  } catch (err) {
    console.error('Error:', err);
    await AppDataSource.destroy();
    process.exit(1);
  }
}

setApp305ToSubmitted();
