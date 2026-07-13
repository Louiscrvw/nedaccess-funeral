/**
 * Re-exports from capabilities.ts for backwards compatibility.
 * All new code should import from capabilities.ts directly.
 */
export {
  CAPABILITIES,
  CAPABILITIES as ADMIN_CAPABILITIES,
  CAPABILITY_ALLOWED_ROLES,
  ALL_CAPABILITIES,
  ALL_CAPABILITIES as ALL_ADMIN_CAPABILITIES,
} from './capabilities';
export type { Capability, Capability as AdminCapability } from './capabilities';
