import { MigrationInterface, QueryRunner } from 'typeorm';

export class CoreTables20250101000000 implements MigrationInterface {
  name = 'CoreTables20250101000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create users table (with IF NOT EXISTS check)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='users' AND xtype='U')
      CREATE TABLE users (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        email NVARCHAR(255) NOT NULL,
        password_hash NVARCHAR(255) NOT NULL,
        first_name NVARCHAR(100) NULL,
        last_name NVARCHAR(100) NULL,
        cell_phone NVARCHAR(20) NULL,
        id_number NVARCHAR(20) NULL,
        roles NVARCHAR(MAX) NULL,
        email_verified_at DATETIME2 NULL,
        verification_token NVARCHAR(255) NULL,
        paytoday_user_id NVARCHAR(100) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_users_email UNIQUE (email),
        CONSTRAINT uq_users_paytoday_user_id UNIQUE (paytoday_user_id)
      )
    `);

    // Create products table (with IF NOT EXISTS check)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='products' AND xtype='U')
      CREATE TABLE products (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        key_slug NVARCHAR(100) NOT NULL,
        name NVARCHAR(160) NOT NULL,
        description NVARCHAR(MAX) NULL,
        is_active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_products_key_slug UNIQUE (key_slug)
      )
    `);

    // Create form_definitions table (with IF NOT EXISTS check)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='form_definitions' AND xtype='U')
      CREATE TABLE form_definitions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        product_id BIGINT NOT NULL,
        version NVARCHAR(20) NOT NULL,
        title NVARCHAR(255) NOT NULL,
        description NVARCHAR(MAX) NULL,
        json_schema NVARCHAR(MAX) NOT NULL,
        is_active BIT NOT NULL DEFAULT 1,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_form_definitions_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
        CONSTRAINT uq_form_definitions_product_version UNIQUE (product_id, version)
      )
    `);

    // Create applications table (with IF NOT EXISTS check)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='applications' AND xtype='U')
      CREATE TABLE applications (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        product_id BIGINT NOT NULL,
        form_definition_id BIGINT NOT NULL,
        status NVARCHAR(20) NOT NULL DEFAULT 'DRAFT',
        submitted_at DATETIME2 NULL,
        rejection_reason NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_applications_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        -- Avoid multiple cascade paths: keep cascade via form_definitions, disable direct cascade from products
        CONSTRAINT fk_applications_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE NO ACTION,
        CONSTRAINT fk_applications_form_definition FOREIGN KEY (form_definition_id) REFERENCES form_definitions(id) ON DELETE CASCADE
      )
    `);

    // Create kyc_sessions table (with IF NOT EXISTS check)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='kyc_sessions' AND xtype='U')
      CREATE TABLE kyc_sessions (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        session_id NVARCHAR(255) NOT NULL,
        kind NVARCHAR(20) NOT NULL,
        status NVARCHAR(20) NOT NULL DEFAULT 'CREATED',
        document_type NVARCHAR(50) NULL,
        file_path NVARCHAR(500) NULL,
        mime_type NVARCHAR(100) NULL,
        size_bytes BIGINT NULL,
        expires_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_kyc_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT ck_kyc_sessions_status CHECK (status IN ('CREATED', 'PENDING', 'PROCESSING', 'PASSED', 'FAILED'))
      )
    `);

    // Create indexes (with IF NOT EXISTS check)
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_users_email') CREATE INDEX idx_users_email ON users (email)`);
    // Note: Can't index NVARCHAR(MAX) columns like 'roles' in SQL Server
    // Removed: idx_users_roles index (roles is NVARCHAR(MAX))
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_products_key_slug') CREATE INDEX idx_products_key_slug ON products (key_slug)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_applications_user_id') CREATE INDEX idx_applications_user_id ON applications (user_id)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_applications_status') CREATE INDEX idx_applications_status ON applications (status)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_kyc_sessions_user_id') CREATE INDEX idx_kyc_sessions_user_id ON kyc_sessions (user_id)`);
    await queryRunner.query(`IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_kyc_sessions_status') CREATE INDEX idx_kyc_sessions_status ON kyc_sessions (status)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop tables in reverse order
    await queryRunner.query(`DROP TABLE IF EXISTS kyc_sessions`);
    await queryRunner.query(`DROP TABLE IF EXISTS applications`);
    await queryRunner.query(`DROP TABLE IF EXISTS form_definitions`);
    await queryRunner.query(`DROP TABLE IF EXISTS products`);
    await queryRunner.query(`DROP TABLE IF EXISTS users`);
  }
}
