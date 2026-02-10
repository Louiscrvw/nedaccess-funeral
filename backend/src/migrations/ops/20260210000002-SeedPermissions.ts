import { MigrationInterface, QueryRunner } from 'typeorm';

export class SeedPermissions20260210000002 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Applications permissions (10)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('applications.view', 'View Applications', 'View own applications', 'application', 'view'),
      ('applications.create', 'Create Applications', 'Create new applications', 'application', 'create'),
      ('applications.update', 'Update Applications', 'Update applications', 'application', 'update'),
      ('applications.delete', 'Delete Applications', 'Delete applications', 'application', 'delete'),
      ('applications.approve', 'Approve Applications', 'Approve applications for processing', 'application', 'approve'),
      ('applications.reject', 'Reject Applications', 'Reject applications', 'application', 'reject'),
      ('applications.reassign', 'Reassign Applications', 'Reassign applications to other users', 'application', 'reassign'),
      ('applications.view_all', 'View All Applications', 'View all applications in system', 'application', 'view'),
      ('applications.export', 'Export Applications', 'Export application data', 'application', 'export'),
      ('applications.cancel', 'Cancel Applications', 'Cancel submitted applications', 'application', 'cancel');
    `);

    // Products permissions (6)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('products.view', 'View Products', 'View product catalog', 'product', 'view'),
      ('products.create', 'Create Products', 'Create new products', 'product', 'create'),
      ('products.update', 'Update Products', 'Update product details', 'product', 'update'),
      ('products.delete', 'Delete Products', 'Delete products', 'product', 'delete'),
      ('products.manage', 'Manage Products', 'Full product management access', 'product', 'manage'),
      ('products.settings', 'Product Settings', 'Configure product settings', 'product', 'manage');
    `);

    // Users permissions (8)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('users.view', 'View Users', 'View user list and details', 'user', 'view'),
      ('users.create', 'Create Users', 'Create new user accounts', 'user', 'create'),
      ('users.update', 'Update Users', 'Update user details', 'user', 'update'),
      ('users.delete', 'Delete Users', 'Delete user accounts', 'user', 'delete'),
      ('users.impersonate', 'Impersonate Users', 'Login as another user', 'user', 'manage'),
      ('users.reset_password', 'Reset User Passwords', 'Reset passwords for users', 'user', 'manage'),
      ('users.manage_roles', 'Manage User Roles', 'Assign/revoke roles', 'user', 'manage'),
      ('users.manage_permissions', 'Manage User Permissions', 'Grant/revoke direct permissions', 'user', 'manage');
    `);

    // Reports permissions (4)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('reports.view', 'View Reports', 'View report dashboards', 'report', 'view'),
      ('reports.export', 'Export Reports', 'Export report data', 'report', 'export'),
      ('reports.create', 'Create Reports', 'Create custom reports', 'report', 'create'),
      ('reports.manage', 'Manage Reports', 'Full report management', 'report', 'manage');
    `);

    // KYC permissions (6)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('kyc.view', 'View KYC', 'View KYC sessions and data', 'kyc', 'view'),
      ('kyc.review', 'Review KYC', 'Review KYC submissions', 'kyc', 'review'),
      ('kyc.approve', 'Approve KYC', 'Approve KYC verifications', 'kyc', 'approve'),
      ('kyc.reject', 'Reject KYC', 'Reject KYC verifications', 'kyc', 'reject'),
      ('kyc.override', 'Override KYC', 'Override KYC checks and requirements', 'kyc', 'manage'),
      ('kyc.documents', 'Manage KYC Documents', 'Upload and manage KYC documents', 'kyc', 'manage');
    `);

    // System permissions (8)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('system.settings', 'System Settings', 'Manage system settings and configuration', 'system', 'manage'),
      ('system.audit_logs', 'View Audit Logs', 'View system audit logs', 'system', 'view'),
      ('system.api_keys', 'Manage API Keys', 'Create and manage API keys', 'system', 'manage'),
      ('system.email_config', 'Email Configuration', 'Configure email settings', 'system', 'manage'),
      ('system.aws_config', 'AWS Configuration', 'Configure AWS services', 'system', 'manage'),
      ('system.notifications', 'Manage Notifications', 'Manage system notifications', 'system', 'manage'),
      ('system.integrations', 'Manage Integrations', 'Configure external integrations', 'system', 'manage'),
      ('system.maintenance', 'System Maintenance', 'Perform system maintenance tasks', 'system', 'manage');
    `);

    // Workflows permissions (4)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('workflows.view', 'View Workflows', 'View workflow configurations', 'workflow', 'view'),
      ('workflows.manage', 'Manage Workflows', 'Create and edit workflows', 'workflow', 'manage'),
      ('workflows.override', 'Override Workflows', 'Override workflow rules', 'workflow', 'manage'),
      ('workflows.history', 'View Workflow History', 'View workflow execution history', 'workflow', 'view');
    `);

    // Documents permissions (4)
    await queryRunner.query(`
      INSERT INTO permissions ([key], [name], [description], resource_type, [action]) VALUES
      ('documents.view', 'View Documents', 'View documents', 'document', 'view'),
      ('documents.upload', 'Upload Documents', 'Upload new documents', 'document', 'create'),
      ('documents.delete', 'Delete Documents', 'Delete documents', 'document', 'delete'),
      ('documents.ocr_review', 'Review OCR', 'Review and approve OCR results', 'document', 'review');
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
