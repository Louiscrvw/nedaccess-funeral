/**
 * Centralized permission helpers for role-based access control.
 *
 * Capability slugs mirror backend/src/constants/adminCapabilities.ts.
 * super_admin role bypasses all capability checks.
 */

/** All capability slugs. Mirrors backend/src/constants/capabilities.ts. */
export const CAPABILITIES = [
  'user_management',
  'system_settings',
  'form_management',
  'reports',
  'agent_group_management',
  'client_maintenance',
  'credit_manager',
] as const;

export type Capability = (typeof CAPABILITIES)[number];

/** Capabilities available to admin role users (excludes OPS-only caps). */
export const ADMIN_CAPABILITIES = CAPABILITIES.filter(
  (c) => c !== 'credit_manager',
) as readonly Exclude<Capability, 'credit_manager'>[];

export type AdminCapability = (typeof ADMIN_CAPABILITIES)[number];

/** Capabilities available to ops role users. */
export const OPS_CAPABILITIES = ['credit_manager'] as const satisfies readonly Capability[];

/** Which role(s) can hold a given capability (mirrors CAPABILITY_ALLOWED_ROLES on the backend). */
export const CAPABILITY_ALLOWED_ROLES: Record<Capability, string[]> = {
  user_management: ['admin'],
  system_settings: ['admin'],
  form_management: ['admin'],
  reports: ['admin'],
  agent_group_management: ['admin'],
  client_maintenance: ['admin'],
  credit_manager: ['ops'],
};

/** Human-readable labels for capability slugs. */
export const CAPABILITY_LABELS: Record<Capability, string> = {
  user_management: 'User Management',
  system_settings: 'System Settings',
  form_management: 'Form Management',
  reports: 'Reports',
  agent_group_management: 'Agent Group Management',
  client_maintenance: 'Client Maintenance',
  credit_manager: 'Credit Manager (can approve/decline/refer loans)',
};

/**
 * Product key slugs that use income verification.
 *
 * Mirror of the backend constant in
 * `backend/src/constants/incomeVerificationProducts.ts`. OPS users must have
 * at least one of these products granted in `user_product_access` to view
 * the Income Verification tab.
 */
export const INCOME_VERIFICATION_PRODUCT_KEYS = [
  'personal_loan',
  'vehicle_finance',
  'overdraft',
] as const;

type User = {
  id: string;
  email: string;
  roles?: string[];
  /** Product key slugs the user is authorized for. OPS only; admins get undefined (= all). */
  authorizedProductKeys?: string[];
  /** Admin-only (non-super_admin): capability slugs granted to this admin. */
  adminCapabilities?: string[] | null;
  /** Agent-only: whether the agent's group is currently active. */
  agentGroupActive?: boolean | null;
  /** Agent-only: product key slugs the agent is allowed to sell. */
  allowedProductSlugs?: string[] | null;
} | null;

// ─── Role helpers ─────────────────────────────────────────────────────────────

/** Check if user has a specific role. */
export function hasRole(user: User, role: string): boolean {
  const roles = user?.roles || [];
  return roles.includes(role);
}

export function isOps(user: User): boolean {
  return hasRole(user, 'ops');
}

export function isAdmin(user: User): boolean {
  return hasRole(user, 'admin') || hasRole(user, 'super_admin');
}

export function isSuperAdmin(user: User): boolean {
  return hasRole(user, 'super_admin');
}

/**
 * Check if user is an agent.
 * OPS users are NOT agents — they're backoffice only and cannot create or
 * onboard clients.
 */
export function isAgent(user: User): boolean {
  return hasRole(user, 'agent');
}

// ─── Capability helpers ───────────────────────────────────────────────────────

/**
 * Check if a user has a specific capability.
 * super_admin always returns true.
 */
export function hasCapability(user: User, cap: Capability): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return (user.adminCapabilities ?? []).includes(cap);
}

/** Check if an OPS user has been granted credit manager authority. */
export function isCreditManager(user: User): boolean {
  if (!user) return false;
  if (isSuperAdmin(user) || isAdmin(user)) return true;
  return hasCapability(user, 'credit_manager');
}

// ─── Portal access ────────────────────────────────────────────────────────────

export function canAccessAgentPortal(user: User): boolean {
  return hasRole(user, 'agent') || isAdmin(user);
}

export function canAccessAdminPanel(user: User): boolean {
  return isAdmin(user) || hasRole(user, 'ops');
}

// ─── Admin panel sections ─────────────────────────────────────────────────────

export function canManageAWS(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'system_settings');
}

export function canManageAPIKeys(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'system_settings');
}

export function canManageForms(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'form_management');
}

export function canViewApplications(user: User): boolean {
  return isAdmin(user) || hasRole(user, 'ops');
}

export function canManageUsers(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'user_management');
}

export function canViewReports(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'reports') || hasRole(user, 'ops');
}

export function canViewSftpExports(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'system_settings');
}

export function canViewOcr(user: User): boolean {
  return isAdmin(user) || hasRole(user, 'ops') || hasRole(user, 'agent');
}

/**
 * Check if user can view the Income Verification tab.
 *
 * - super_admin / admin: always.
 * - OPS: only when at least one of their granted products is in
 *   INCOME_VERIFICATION_PRODUCT_KEYS.
 * - Anyone else: never.
 */
export function canViewIncomeVerifications(user: User): boolean {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (!hasRole(user, 'ops')) return false;
  const keys = user.authorizedProductKeys ?? [];
  return INCOME_VERIFICATION_PRODUCT_KEYS.some((k) => keys.includes(k));
}

export function canManageAgentGroups(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'agent_group_management');
}

export function canViewClientMaintenance(user: User): boolean {
  return isSuperAdmin(user) || hasCapability(user, 'client_maintenance');
}
