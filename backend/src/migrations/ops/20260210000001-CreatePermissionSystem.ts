import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreatePermissionSystem20260210000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // 1. Create permissions table
    await queryRunner.query(`
      CREATE TABLE permissions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        [key] NVARCHAR(100) NOT NULL UNIQUE,
        [name] NVARCHAR(200) NOT NULL,
        [description] NVARCHAR(500) NULL,
        resource_type NVARCHAR(50) NULL,
        [action] NVARCHAR(50) NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      );
      
      CREATE INDEX idx_permissions_key ON permissions([key]);
      CREATE INDEX idx_permissions_resource_action ON permissions(resource_type, [action]);
    `);

    // 2. Create roles table
    await queryRunner.query(`
      CREATE TABLE roles (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        [key] NVARCHAR(50) NOT NULL UNIQUE,
        [name] NVARCHAR(100) NOT NULL,
        [description] NVARCHAR(500) NULL,
        is_system_role BIT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      );
      
      CREATE INDEX idx_roles_key ON roles([key]);
      CREATE INDEX idx_roles_system ON roles(is_system_role);
    `);

    // 3. Create role_permissions table
    await queryRunner.query(`
      CREATE TABLE role_permissions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        role_id BIGINT NOT NULL,
        permission_id BIGINT NOT NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT FK_role_permissions_role FOREIGN KEY (role_id) 
          REFERENCES roles(id) ON DELETE CASCADE,
        CONSTRAINT FK_role_permissions_permission FOREIGN KEY (permission_id) 
          REFERENCES permissions(id) ON DELETE CASCADE,
        CONSTRAINT UQ_role_permission UNIQUE (role_id, permission_id)
      );
      
      CREATE INDEX idx_role_permissions_role ON role_permissions(role_id);
      CREATE INDEX idx_role_permissions_permission ON role_permissions(permission_id);
    `);

    // 4. Create user_roles table
    await queryRunner.query(`
      CREATE TABLE user_roles (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        role_id BIGINT NOT NULL,
        granted_by BIGINT NULL,
        granted_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at DATETIME2 NULL,
        CONSTRAINT FK_user_roles_user FOREIGN KEY (user_id) 
          REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT FK_user_roles_role FOREIGN KEY (role_id) 
          REFERENCES roles(id) ON DELETE CASCADE,
        CONSTRAINT FK_user_roles_granted_by FOREIGN KEY (granted_by) 
          REFERENCES users(id) ON DELETE NO ACTION,
        CONSTRAINT UQ_user_role UNIQUE (user_id, role_id)
      );
      
      CREATE INDEX idx_user_roles_user ON user_roles(user_id);
      CREATE INDEX idx_user_roles_expires ON user_roles(user_id, expires_at) 
        WHERE expires_at IS NOT NULL;
    `);

    // 5. Create user_permissions table
    await queryRunner.query(`
      CREATE TABLE user_permissions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        permission_id BIGINT NOT NULL,
        granted_by BIGINT NULL,
        granted_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at DATETIME2 NULL,
        CONSTRAINT FK_user_permissions_user FOREIGN KEY (user_id) 
          REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT FK_user_permissions_permission FOREIGN KEY (permission_id) 
          REFERENCES permissions(id) ON DELETE CASCADE,
        CONSTRAINT FK_user_permissions_granted_by FOREIGN KEY (granted_by) 
          REFERENCES users(id) ON DELETE NO ACTION,
        CONSTRAINT UQ_user_permission UNIQUE (user_id, permission_id)
      );
      
      CREATE INDEX idx_user_permissions_user ON user_permissions(user_id);
      CREATE INDEX idx_user_permissions_expires ON user_permissions(user_id, expires_at) 
        WHERE expires_at IS NOT NULL;
    `);

    // 6. Create resource_permissions table
    await queryRunner.query(`
      CREATE TABLE resource_permissions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        resource_type NVARCHAR(50) NOT NULL,
        resource_id BIGINT NOT NULL,
        permission_id BIGINT NOT NULL,
        granted_by BIGINT NULL,
        granted_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        expires_at DATETIME2 NULL,
        CONSTRAINT FK_resource_permissions_user FOREIGN KEY (user_id) 
          REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT FK_resource_permissions_permission FOREIGN KEY (permission_id) 
          REFERENCES permissions(id) ON DELETE CASCADE,
        CONSTRAINT FK_resource_permissions_granted_by FOREIGN KEY (granted_by) 
          REFERENCES users(id) ON DELETE NO ACTION
      );
      
      CREATE INDEX idx_resource_permissions_user_resource ON resource_permissions(
        user_id, resource_type, resource_id
      );
      CREATE INDEX idx_resource_permissions_resource ON resource_permissions(
        resource_type, resource_id
      );
      CREATE INDEX idx_resource_permissions_expires ON resource_permissions(
        user_id, expires_at
      ) WHERE expires_at IS NOT NULL;
    `);

    // 7. Create permission_audit_log table
    await queryRunner.query(`
      CREATE TABLE permission_audit_log (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        [action] NVARCHAR(50) NOT NULL,
        entity_type NVARCHAR(50) NOT NULL,
        entity_id BIGINT NOT NULL,
        user_id BIGINT NOT NULL,
        performed_by BIGINT NULL,
        performed_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        ip_address NVARCHAR(50) NULL,
        details NVARCHAR(MAX) NULL,
        CONSTRAINT FK_permission_audit_user FOREIGN KEY (user_id) 
          REFERENCES users(id) ON DELETE NO ACTION,
        CONSTRAINT FK_permission_audit_performer FOREIGN KEY (performed_by) 
          REFERENCES users(id) ON DELETE NO ACTION
      );
      
      CREATE INDEX idx_permission_audit_user ON permission_audit_log(user_id);
      CREATE INDEX idx_permission_audit_performed_at ON permission_audit_log(performed_at);
      CREATE INDEX idx_permission_audit_action ON permission_audit_log([action]);
      CREATE INDEX idx_permission_audit_entity ON permission_audit_log(entity_type, entity_id);
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS permission_audit_log;`);
    await queryRunner.query(`DROP TABLE IF EXISTS resource_permissions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS user_permissions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS user_roles;`);
    await queryRunner.query(`DROP TABLE IF EXISTS role_permissions;`);
    await queryRunner.query(`DROP TABLE IF EXISTS roles;`);
    await queryRunner.query(`DROP TABLE IF EXISTS permissions;`);
  }
}
