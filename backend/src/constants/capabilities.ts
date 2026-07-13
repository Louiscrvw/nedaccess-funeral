/**
 * Unified capability slugs for the user_capabilities table.
 * Capabilities apply to both admin and ops role users, scoped by
 * CAPABILITY_ALLOWED_ROLES.
 *
 * super_admin role bypasses all capability checks entirely.
 */
export const CAPABILITIES = {
  // Admin-only capabilities
  USER_MANAGEMENT: 'user_management',
  SYSTEM_SETTINGS: 'system_settings',
  FORM_MANAGEMENT: 'form_management',
  REPORTS: 'reports',
  AGENT_GROUP_MANAGEMENT: 'agent_group_management',
  CLIENT_MAINTENANCE: 'client_maintenance',
  // OPS-only capabilities
  CREDIT_MANAGER: 'credit_manager',
} as const;

export type Capability = (typeof CAPABILITIES)[keyof typeof CAPABILITIES];

export const ALL_CAPABILITIES: Capability[] = Object.values(CAPABILITIES);

/**
 * Which roles are allowed to hold a given capability.
 * Used at grant-time to reject mismatched assignments.
 * super_admin is exempt from this check.
 */
export const CAPABILITY_ALLOWED_ROLES: Record<Capability, string[]> = {
  user_management: ['admin'],
  system_settings: ['admin'],
  form_management: ['admin'],
  reports: ['admin'],
  agent_group_management: ['admin'],
  client_maintenance: ['admin'],
  credit_manager: ['ops'],
};

// ─── Backwards-compat re-exports (existing code imports from adminCapabilities.ts) ─
// Keep ADMIN_CAPABILITIES pointing at CAPABILITIES so callers don't break.
export const ADMIN_CAPABILITIES = CAPABILITIES;
export type AdminCapability = Capability;
export const ALL_ADMIN_CAPABILITIES = ALL_CAPABILITIES;
