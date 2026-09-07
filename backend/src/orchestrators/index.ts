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
import { NedbankMyCoverLifeOrchestrator } from './nedbankMyCoverLife';
import { registerOrchestrator } from './registry';

/**
 * Initialize and register all orchestrators
 * Call this function during server startup
 */
export function registerAllOrchestrators(): void {
  console.log('🔄 Registering orchestrators...');
  
  registerOrchestrator('nedbank_funeral', new NedbankFuneralCoverOrchestrator());
  registerOrchestrator('nedbank_life', new NedbankMyCoverLifeOrchestrator());
  
  console.log('✅ All orchestrators registered');
}

