import { AppDataSource } from '../config/typeorm.ops';

async function fixApp305() {
  try {
    await AppDataSource.initialize();
    
    // Check current state
    const current = await AppDataSource.query(
      'SELECT a.status, wi.current_state FROM applications a JOIN workflow_instances wi ON wi.application_id = a.id WHERE a.id = 305'
    );
    
    console.log('Current state:', current[0]);
    
    // Fix workflow state to APPLICATION (valid state for personal_loan)
    await AppDataSource.query(
      `UPDATE workflow_instances 
       SET current_state = 'APPLICATION', updated_at = GETUTCDATE() 
       WHERE application_id = 305`
    );
    
    console.log('✓ Updated workflow state to APPLICATION for app 305');
    
    // Verify fix
    const fixed = await AppDataSource.query(
      'SELECT a.status, wi.current_state FROM applications a JOIN workflow_instances wi ON wi.application_id = a.id WHERE a.id = 305'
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

fixApp305();
