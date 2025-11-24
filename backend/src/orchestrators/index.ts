/**
 * Orchestrators Index
 * 
 * This file exports all orchestrators and provides a registration function
 * to initialize all orchestrators at server startup.
 */

export * from './base';
export * from './registry';

// Import orchestrators here as they are created
import { NedbankFuneralCoverOrchestrator } from './nedbankFuneralCover';
import { registerOrchestrator } from './registry';

/**
 * Initialize and register all orchestrators
 * Call this function during server startup
 */
export function registerAllOrchestrators(): void {
  console.log('🔄 Registering orchestrators...');
  
  // Register orchestrators here
  registerOrchestrator('nedbank_funeral', new NedbankFuneralCoverOrchestrator());
  
  // More orchestrators will be added here in the future
  
  console.log('✅ All orchestrators registered');
}

