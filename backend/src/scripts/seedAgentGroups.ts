/**
 * Seed script: Run once after the AddAgentGroupsAndCapabilities migration.
 *
 * What it does:
 *  1. Creates an "Internal Staff" agent group with all active products.
 *  2. Assigns all existing agents (users with 'agent' in their roles) to that group,
 *     if they don't already have a group.
 *  3. Adds the 'super_admin' role to all users currently holding the 'admin' role.
 *
 * Usage:
 *   cd backend
 *   yarn ts-node src/scripts/seedAgentGroups.ts
 */

import 'reflect-metadata';
import { AppDataSource } from '../config/typeorm.ops';

async function main(): Promise<void> {
  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  console.log('🌱 Starting agent groups seed...');

  // ─── 1. Create "Internal Staff" group ────────────────────────────────────────
  const existing = await AppDataSource.query<Array<{ id: string }>>(
    `SELECT id FROM agent_groups WHERE name = @0`,
    ['Internal Staff'],
  );

  let groupId: string;
  if (existing.length > 0 && existing[0]) {
    groupId = existing[0].id;
    console.log(`ℹ️  "Internal Staff" group already exists (id=${groupId}), skipping creation.`);
  } else {
    const inserted = await AppDataSource.query<Array<{ id: string }>>(
      `INSERT INTO agent_groups (name, description, is_active)
       OUTPUT INSERTED.id
       VALUES (@0, @1, 1)`,
      ['Internal Staff', 'Default group for all internal agents. Has access to all products.'],
    );
    groupId = inserted[0]!.id;
    console.log(`✅ Created "Internal Staff" group (id=${groupId})`);
  }

  // ─── 2. Assign all active products to the group ──────────────────────────────
  const products = await AppDataSource.query<Array<{ id: string }>>(
    `SELECT id FROM products WHERE is_active = 1`,
  );

  let productsAdded = 0;
  for (const product of products) {
    const alreadyLinked = await AppDataSource.query<Array<{ id: string }>>(
      `SELECT id FROM agent_group_products WHERE group_id = @0 AND product_id = @1`,
      [groupId, product.id],
    );
    if (alreadyLinked.length === 0) {
      await AppDataSource.query(
        `INSERT INTO agent_group_products (group_id, product_id) VALUES (@0, @1)`,
        [groupId, product.id],
      );
      productsAdded++;
    }
  }
  console.log(`✅ Linked ${productsAdded} product(s) to "Internal Staff" group (${products.length - productsAdded} already linked)`);

  // ─── 3. Assign all ungrouped agents to the Internal Staff group ───────────────
  const agentUsers = await AppDataSource.query<Array<{ id: string; roles: string }>>(
    `SELECT id, roles FROM users WHERE group_id IS NULL AND roles LIKE '%agent%'`,
  );

  let agentsAssigned = 0;
  for (const u of agentUsers) {
    let roles: string[] = [];
    try {
      roles = JSON.parse(u.roles) as string[];
    } catch {
      roles = [];
    }
    if (roles.includes('agent')) {
      await AppDataSource.query(
        `UPDATE users SET group_id = @0 WHERE id = @1`,
        [groupId, u.id],
      );
      agentsAssigned++;
    }
  }
  console.log(`✅ Assigned ${agentsAssigned} agent(s) to "Internal Staff" group`);

  // ─── 4. Grant super_admin to all current admin users ─────────────────────────
  const adminUsers = await AppDataSource.query<Array<{ id: string; roles: string }>>(
    `SELECT id, roles FROM users WHERE roles LIKE '%admin%'`,
  );

  let superAdminGranted = 0;
  for (const u of adminUsers) {
    let roles: string[] = [];
    try {
      roles = JSON.parse(u.roles) as string[];
    } catch {
      roles = [];
    }
    if (roles.includes('admin') && !roles.includes('super_admin')) {
      roles.push('super_admin');
      await AppDataSource.query(
        `UPDATE users SET roles = @0 WHERE id = @1`,
        [JSON.stringify(roles), u.id],
      );
      superAdminGranted++;
    }
  }
  console.log(`✅ Granted super_admin to ${superAdminGranted} admin user(s)`);

  console.log('🎉 Seed complete.');
  await AppDataSource.destroy();
}

main().catch((err) => {
  console.error('❌ Seed failed:', err);
  process.exit(1);
});
