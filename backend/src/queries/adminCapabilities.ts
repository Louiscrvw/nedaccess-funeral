import { runQuery } from './base';
import type { AdminCapability } from '../constants/adminCapabilities';

// ─── Row types ───────────────────────────────────────────────────────────────

export interface AdminCapabilityRow {
  id: string;
  user_id: string;
  capability_slug: AdminCapability;
  granted_by: string | null;
  granted_at: Date;
}

// ─── Read queries ─────────────────────────────────────────────────────────────

/** Get all capability slugs granted to a user. */
export async function getCapabilitiesForUser(userId: string | number): Promise<AdminCapability[]> {
  const rows = await runQuery<Array<{ capability_slug: AdminCapability }>>(
    `SELECT capability_slug FROM user_admin_capabilities WHERE user_id = @0`,
    [userId],
  );
  return rows.map((r) => r.capability_slug);
}

/** Check whether a specific capability has been granted to a user. */
export async function hasCapability(
  userId: string | number,
  slug: AdminCapability,
): Promise<boolean> {
  const rows = await runQuery<Array<{ cnt: number }>>(
    `SELECT COUNT(*) AS cnt FROM user_admin_capabilities WHERE user_id = @0 AND capability_slug = @1`,
    [userId, slug],
  );
  return (rows[0]?.cnt ?? 0) > 0;
}

/** Get full capability rows for a user (includes granted_by / granted_at). */
export async function getCapabilityDetails(
  userId: string | number,
): Promise<AdminCapabilityRow[]> {
  return runQuery<AdminCapabilityRow[]>(
    `SELECT id, user_id, capability_slug, granted_by, granted_at
     FROM user_admin_capabilities
     WHERE user_id = @0
     ORDER BY granted_at DESC`,
    [userId],
  );
}

// ─── Write queries ────────────────────────────────────────────────────────────

/** Grant a single capability to a user (idempotent). */
export async function grantCapability(
  userId: string | number,
  slug: AdminCapability,
  grantedBy: string | number,
): Promise<void> {
  const already = await hasCapability(userId, slug);
  if (already) return;

  await runQuery(
    `INSERT INTO user_admin_capabilities (user_id, capability_slug, granted_by)
     VALUES (@0, @1, @2)`,
    [userId, slug, grantedBy],
  );
}

/** Revoke a single capability from a user. */
export async function revokeCapability(
  userId: string | number,
  slug: AdminCapability,
): Promise<void> {
  await runQuery(
    `DELETE FROM user_admin_capabilities WHERE user_id = @0 AND capability_slug = @1`,
    [userId, slug],
  );
}

/**
 * Replace the full capability set for a user.
 * Removes all existing capabilities, then grants the provided slugs.
 */
export async function setCapabilities(
  userId: string | number,
  slugs: AdminCapability[],
  grantedBy: string | number,
): Promise<void> {
  await runQuery(
    `DELETE FROM user_admin_capabilities WHERE user_id = @0`,
    [userId],
  );

  if (slugs.length === 0) return;

  const valueClauses = slugs.map((_, i) => `(@0, @${i + 1}, @${slugs.length + 1})`);
  const params: Array<string | number> = [userId, ...slugs, grantedBy];

  await runQuery(
    `INSERT INTO user_admin_capabilities (user_id, capability_slug, granted_by)
     VALUES ${valueClauses.join(', ')}`,
    params,
  );
}

/** Revoke all capabilities for a user (e.g. when demoting from admin). */
export async function revokeAllCapabilities(userId: string | number): Promise<void> {
  await runQuery(
    `DELETE FROM user_admin_capabilities WHERE user_id = @0`,
    [userId],
  );
}
