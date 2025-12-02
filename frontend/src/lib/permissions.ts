/**
 * Centralized permission helpers for role-based access control
 */

type User = {
  id: string;
  email: string;
  roles?: string[];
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
 * Check if user is an agent (includes ops users)
 */
export function isAgent(user: User): boolean {
  return hasRole(user, 'agent') || hasRole(user, 'ops');
}

/**
 * Check if user can access the agent portal
 * Allowed: agent, admin, ops
 */
export function canAccessAgentPortal(user: User): boolean {
  return hasRole(user, 'agent') || hasRole(user, 'admin') || hasRole(user, 'ops');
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
