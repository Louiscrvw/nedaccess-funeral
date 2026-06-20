/**
 * Centralized permission helpers for role-based access control.
 *
 * Capability slugs mirror backend/src/constants/adminCapabilities.ts.
 * super_admin role bypasses all capability checks.
 */

export const ADMIN_CAPABILITIES = [
  'user_management',
  'system_settings',
  'form_management',
  'reports',
  'agent_group_management',
  'client_maintenance',
] as const;

export type AdminCapability = (typeof ADMIN_CAPABILITIES)[number];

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
 * Check if an admin user has a specific capability.
 * super_admin always returns true.
 */
export function hasCapability(user: User, cap: AdminCapability): boolean {
  if (!user) return false;
  if (isSuperAdmin(user)) return true;
  return (user.adminCapabilities ?? []).includes(cap);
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
