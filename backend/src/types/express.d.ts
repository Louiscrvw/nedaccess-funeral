import 'express';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        roles: string[];
        email?: string;
        permissions?: string[];
        /** Agent-only: product key slugs the agent is allowed to sell (from their group). */
        allowedProductSlugs?: string[];
        /** Agent-only: the agent's group ID. */
        agentGroupId?: string;
        /** Agent-only: whether the agent's group is currently active. */
        agentGroupActive?: boolean;
        /** Admin-only (non-super_admin): capability slugs granted to this admin. */
        adminCapabilities?: string[];
      };
      authorizedProductIds?: string[];
    }
  }
}
