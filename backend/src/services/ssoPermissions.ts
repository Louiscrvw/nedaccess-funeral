import { agentGroups as QAgentGroups, adminCapabilities as QAdminCapabilities } from '../queries';
import type { SessionClaims } from './jwt';

/**
 * Resolves permission-related JWT claims for a user by their roles.
 * Shared between the normal login flow and the Keycloak SSO callback.
 */
export async function buildPermissionClaimsForSSO(
  userId: string,
  roles: string[],
): Promise<Pick<SessionClaims, 'allowedProductSlugs' | 'agentGroupId' | 'agentGroupActive' | 'adminCapabilities'>> {
  const extra: Pick<SessionClaims, 'allowedProductSlugs' | 'agentGroupId' | 'agentGroupActive' | 'adminCapabilities'> = {};

  if (roles.includes('agent')) {
    const groupRows = await QAgentGroups.getGroupClaimsForUser(userId);
    if (groupRows.length > 0 && groupRows[0]) {
      extra.agentGroupId = String(groupRows[0].group_id);
      extra.agentGroupActive = Boolean(groupRows[0].is_active);
      extra.allowedProductSlugs = [...new Set(groupRows.map((r: any) => r.key_slug))];
    } else {
      extra.agentGroupActive = false;
      extra.allowedProductSlugs = [];
    }
  }

  if (roles.includes('admin') && !roles.includes('super_admin')) {
    extra.adminCapabilities = await QAdminCapabilities.getCapabilitiesForUser(userId);
  }

  return extra;
}
