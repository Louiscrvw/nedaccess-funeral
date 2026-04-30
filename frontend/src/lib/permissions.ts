/**
 * Centralized permission helpers for role-based access control
 */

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
} | null;

/**
 * Check if user has a specific role
 */
export function hasRole(user: User, role: string): boolean {
  const roles = user?.roles || [];
  return roles.includes(role);
}

/**
 * Check if user is an ops user
 */
export function isOps(user: User): boolean {
  return hasRole(user, 'ops');
}

/**
 * Check if user is an admin
 */
export function isAdmin(user: User): boolean {
  return hasRole(user, 'admin');
}

/**
 * Check if user is an agent.
 * OPS users are NOT agents - they're backoffice only and cannot create or
 * onboard clients.
 */
export function isAgent(user: User): boolean {
  return hasRole(user, 'agent');
}

/**
 * Check if user can access the agent portal.
 * Allowed: agent, admin (admins can use it for support).
 * OPS is intentionally excluded - they're backoffice only.
 */
export function canAccessAgentPortal(user: User): boolean {
  return hasRole(user, 'agent') || hasRole(user, 'admin');
}

/**
 * Check if user can access the admin panel
 * Allowed: admin, ops
 */
export function canAccessAdminPanel(user: User): boolean {
  return hasRole(user, 'admin') || hasRole(user, 'ops');
}

/**
 * Check if user can manage AWS configuration
 * Allowed: admin only
 */
export function canManageAWS(user: User): boolean {
  return hasRole(user, 'admin');
}

/**
 * Check if user can manage API keys
 * Allowed: admin only
 */
export function canManageAPIKeys(user: User): boolean {
  return hasRole(user, 'admin');
}

/**
 * Check if user can manage forms
 * Allowed: admin only
 */
export function canManageForms(user: User): boolean {
  return hasRole(user, 'admin');
}

/**
 * Check if user can view applications
 * Allowed: admin, ops
 */
export function canViewApplications(user: User): boolean {
  return hasRole(user, 'admin') || hasRole(user, 'ops');
}

/**
 * Check if user can manage users
 * Allowed: admin only
 */
export function canManageUsers(user: User): boolean {
  return hasRole(user, 'admin');
}

/**
 * Check if user can view reports
 * Allowed: admin only
 */
export function canViewReports(user: User): boolean {
  return hasRole(user, 'admin');
}

/**
 * Check if user can view SFTP exports
 * Allowed: admin only
 */
export function canViewSftpExports(user: User): boolean {
  return hasRole(user, 'admin');
}

/**
 * Check if user can view OCR reviews
 * Allowed: admin, ops, agent
 */
export function canViewOcr(user: User): boolean {
  return hasRole(user, 'admin') || hasRole(user, 'ops') || hasRole(user, 'agent');
}

/**
 * Check if user can view the Income Verification tab.
 *
 * - Admin: always.
 * - OPS: only when at least one of their granted products is in
 *   INCOME_VERIFICATION_PRODUCT_KEYS.
 * - Anyone else: never.
 */
export function canViewIncomeVerifications(user: User): boolean {
  if (!user) return false;
  if (hasRole(user, 'admin')) return true;
  if (!hasRole(user, 'ops')) return false;
  const keys = user.authorizedProductKeys ?? [];
  return INCOME_VERIFICATION_PRODUCT_KEYS.some((k) => keys.includes(k));
}
