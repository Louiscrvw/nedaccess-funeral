import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateUserRolesToNewSystem20260210000004 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Get all users with their current roles
    const users = await queryRunner.query(`
      SELECT id, roles 
      FROM users 
      WHERE roles IS NOT NULL AND deleted_at IS NULL
    `);

    // 2. Get role mappings
    const roles = await queryRunner.query(`SELECT id, [key] FROM roles WHERE is_system_role = 1`);
    const roleMap = new Map<string, number>();
    for (const role of roles) {
      roleMap.set(role.key, role.id);
    }

    // 3. Migrate each user's roles
    let migratedCount = 0;
    let errorCount = 0;

    for (const user of users) {
      try {
        // Parse roles JSON (it's stored as JSON array)
        let userRoles: string[] = [];
        
        if (typeof user.roles === 'string') {
          try {
            userRoles = JSON.parse(user.roles);
          } catch (err) {
            // If parsing fails, might be a single role string
            userRoles = [user.roles];
          }
        } else if (Array.isArray(user.roles)) {
          userRoles = user.roles;
        }

        // Insert into user_roles table
        for (const roleKey of userRoles) {
          const roleId = roleMap.get(roleKey);
          if (roleId) {
            // Check if already exists (in case migration is re-run)
            const existing = await queryRunner.query(
              `SELECT id FROM user_roles WHERE user_id = @0 AND role_id = @1`,
              [user.id, roleId]
            );

            if (existing.length === 0) {
              await queryRunner.query(
                `INSERT INTO user_roles (user_id, role_id, granted_by, granted_at) 
                 VALUES (@0, @1, NULL, GETUTCDATE())`,
                [user.id, roleId]
              );
            }
          } else {
            console.warn(`Unknown role '${roleKey}' for user ${user.id}`);
          }
        }

        migratedCount++;
      } catch (err) {
        console.error(`Failed to migrate roles for user ${user.id}:`, err);
        errorCount++;
      }
    }

    console.log(`Migration complete: ${migratedCount} users migrated, ${errorCount} errors`);

    // 4. Verify migration
    const userCount = await queryRunner.query(`SELECT COUNT(*) as count FROM users WHERE deleted_at IS NULL`);
    const userRolesCount = await queryRunner.query(`SELECT COUNT(DISTINCT user_id) as count FROM user_roles`);
    
    console.log(`Total active users: ${userCount[0].count}, Users with roles in new system: ${userRolesCount[0].count}`);
    
    // NOTE: We do NOT drop the users.roles column yet for backward compatibility
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Delete all user role assignments created by this migration (granted_by IS NULL)
    await queryRunner.query(`DELETE FROM user_roles WHERE granted_by IS NULL`);
  }
}
