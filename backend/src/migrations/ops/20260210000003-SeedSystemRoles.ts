import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedSystemRoles20260210000003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create system roles
    await queryRunner.query(`
      INSERT INTO roles ([key], [name], [description], is_system_role) VALUES
      ('admin', 'Administrator', 'Full system access with all permissions', 1),
      ('ops', 'Operations', 'Operations team with approval and review permissions', 1),
      ('agent', 'Agent', 'Agent with client and application management', 1),
      ('user', 'User', 'Standard user with self-service access', 1);
    `);

    // 2. Get role IDs for permission assignment
    const roles = await queryRunner.query(`SELECT id, [key] FROM roles WHERE is_system_role = 1;`);
    const roleMap = new Map<string, number>();
    for (const role of roles) {
      roleMap.set(role.key, role.id);
    }

    // 3. Get all permission IDs
    const permissions = await queryRunner.query(`SELECT id, [key] FROM permissions;`);
    const permMap = new Map<string, number>();
    for (const perm of permissions) {
      permMap.set(perm.key, perm.id);
    }

    // 4. Assign permissions to ADMIN role (all permissions)
    const adminId = roleMap.get('admin');
    if (adminId) {
      const allPermIds = Array.from(permMap.values());
      for (const permId of allPermIds) {
        await queryRunner.query(
          `INSERT INTO role_permissions (role_id, permission_id) VALUES (@0, @1)`,
          [adminId, permId]
        );
      }
    }

    // 5. Assign permissions to OPS role
    const opsId = roleMap.get('ops');
    if (opsId) {
      const opsPermissions = [
        'applications.view',
        'applications.update',
        'applications.approve',
        'applications.reject',
        'applications.view_all',
        'applications.export',
        'products.view',
        'products.settings',
        'reports.view',
        'reports.export',
        'kyc.view',
        'kyc.review',
        'kyc.approve',
        'kyc.reject',
        'workflows.view',
        'workflows.history',
        'documents.view',
        'documents.ocr_review',
      ];
      
      for (const permKey of opsPermissions) {
        const permId = permMap.get(permKey);
        if (permId) {
          await queryRunner.query(
            `INSERT INTO role_permissions (role_id, permission_id) VALUES (@0, @1)`,
            [opsId, permId]
          );
        }
      }
    }

    // 6. Assign permissions to AGENT role
    const agentId = roleMap.get('agent');
    if (agentId) {
      const agentPermissions = [
        'applications.view',
        'applications.create',
        'applications.update',
        'applications.cancel',
        'users.view',
        'users.create',
        'kyc.view',
        'kyc.documents',
        'documents.view',
        'documents.upload',
      ];
      
      for (const permKey of agentPermissions) {
        const permId = permMap.get(permKey);
        if (permId) {
          await queryRunner.query(
            `INSERT INTO role_permissions (role_id, permission_id) VALUES (@0, @1)`,
            [agentId, permId]
          );
        }
      }
    }

    // 7. Assign permissions to USER role
    const userId = roleMap.get('user');
    if (userId) {
      const userPermissions = [
        'applications.view',
        'applications.create',
        'applications.cancel',
        'documents.view',
        'documents.upload',
        'kyc.view',
      ];
      
      for (const permKey of userPermissions) {
        const permId = permMap.get(permKey);
        if (permId) {
          await queryRunner.query(
            `INSERT INTO role_permissions (role_id, permission_id) VALUES (@0, @1)`,
            [userId, permId]
          );
        }
      }
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Cascade delete will handle role_permissions
    await queryRunner.query(`DELETE FROM roles WHERE is_system_role = 1;`);
  }
}
