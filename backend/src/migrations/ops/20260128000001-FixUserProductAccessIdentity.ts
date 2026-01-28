import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixUserProductAccessIdentity20260128000001 implements MigrationInterface {
  name = 'FixUserProductAccessIdentity20260128000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Check if id column is already an identity column
    const checkResult = await queryRunner.query(`
      SELECT c.is_identity
      FROM sys.columns c
      INNER JOIN sys.tables t ON c.object_id = t.object_id
      WHERE t.name = 'user_product_access' AND c.name = 'id'
    `);

    if (checkResult.length === 0) {
      console.log('Table user_product_access does not exist, skipping fix');
      return;
    }

    if (checkResult[0].is_identity === true) {
      console.log('Column id is already an IDENTITY column, skipping fix');
      return;
    }

    console.log('Fixing user_product_access table - id column is not IDENTITY');

    // Backup existing data
    await queryRunner.query(`
      SELECT * 
      INTO user_product_access_backup 
      FROM user_product_access
    `);

    // Drop foreign keys
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_granted_by')
        ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_granted_by
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_product')
        ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_product
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_user')
        ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_user
    `);

    // Drop table
    await queryRunner.query('DROP TABLE user_product_access');

    // Recreate with IDENTITY
    await queryRunner.query(`
      CREATE TABLE user_product_access (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        user_id BIGINT NOT NULL,
        product_id BIGINT NOT NULL,
        granted_by BIGINT NULL,
        granted_at DATETIME2 NOT NULL DEFAULT GETDATE(),
        CONSTRAINT UQ_user_product_access_user_product UNIQUE (user_id, product_id)
      )
    `);

    // Restore data
    const hasData = await queryRunner.query(
      'SELECT COUNT(*) as count FROM user_product_access_backup'
    );

    if (hasData[0].count > 0) {
      await queryRunner.query('SET IDENTITY_INSERT user_product_access ON');
      await queryRunner.query(`
        INSERT INTO user_product_access (id, user_id, product_id, granted_by, granted_at)
        SELECT id, user_id, product_id, granted_by, granted_at
        FROM user_product_access_backup
      `);
      await queryRunner.query('SET IDENTITY_INSERT user_product_access OFF');
    }

    // Recreate indexes
    await queryRunner.query(
      'CREATE INDEX idx_user_product_access_user ON user_product_access(user_id)'
    );
    await queryRunner.query(
      'CREATE INDEX idx_user_product_access_product ON user_product_access(product_id)'
    );

    // Recreate foreign keys
    await queryRunner.query(`
      ALTER TABLE user_product_access 
        ADD CONSTRAINT FK_user_product_access_user 
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    `);

    await queryRunner.query(`
      ALTER TABLE user_product_access 
        ADD CONSTRAINT FK_user_product_access_product 
        FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    `);

    await queryRunner.query(`
      ALTER TABLE user_product_access 
        ADD CONSTRAINT FK_user_product_access_granted_by 
        FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE NO ACTION
    `);

    // Clean up backup
    await queryRunner.query('DROP TABLE user_product_access_backup');

    console.log('✅ Fixed user_product_access table - id column is now IDENTITY');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Cannot easily revert IDENTITY column, skip
    console.log('Revert not supported for identity column fix');
  }
}
