/**
 * Hardcoded admin capability slugs. These are the only valid values for
 * user_admin_capabilities.capability_slug. Adding a new capability requires
 * a code change here (and corresponding enforcement in the relevant routes).
 *
 * super_admin role bypasses all capability checks entirely.
 */
export const ADMIN_CAPABILITIES = {
  USER_MANAGEMENT: 'user_management',
  SYSTEM_SETTINGS: 'system_settings',
  FORM_MANAGEMENT: 'form_management',
  REPORTS: 'reports',
  AGENT_GROUP_MANAGEMENT: 'agent_group_management',
  CLIENT_MAINTENANCE: 'client_maintenance',
} as const;

export type AdminCapability = (typeof ADMIN_CAPABILITIES)[keyof typeof ADMIN_CAPABILITIES];

export const ALL_ADMIN_CAPABILITIES: AdminCapability[] = Object.values(ADMIN_CAPABILITIES);
