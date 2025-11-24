import { BaseOrchestrator } from './base';

/**
 * Global registry of orchestrators
 * Maps orchestrator keys to orchestrator instances
 */
const orchestrators = new Map<string, BaseOrchestrator>();

/**
 * Register an orchestrator instance
 * 
 * @param key - Unique key for this orchestrator (should match productKey)
 * @param orchestrator - Orchestrator instance
 */
export function registerOrchestrator(key: string, orchestrator: BaseOrchestrator): void {
  if (orchestrators.has(key)) {
    console.warn(`Orchestrator '${key}' is already registered. Overwriting...`);
  }
  orchestrators.set(key, orchestrator);
  console.log(`✅ Registered orchestrator: ${key}`);
}

/**
 * Get an orchestrator by key
 * 
 * @param key - Orchestrator key
 * @returns Orchestrator instance or undefined if not found
 */
export function getOrchestrator(key: string): BaseOrchestrator | undefined {
  return orchestrators.get(key);
}

/**
 * Check if an orchestrator is registered
 * 
 * @param key - Orchestrator key
 * @returns True if registered
 */
export function hasOrchestrator(key: string): boolean {
  return orchestrators.has(key);
}

/**
 * Get all registered orchestrator keys
 * 
 * @returns Array of orchestrator keys
 */
export function getRegisteredOrchestrators(): string[] {
  return Array.from(orchestrators.keys());
}

/**
 * Clear all registered orchestrators (useful for testing)
 */
export function clearOrchestrators(): void {
  orchestrators.clear();
}

