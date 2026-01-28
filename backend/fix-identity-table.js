const { AppDataSource } = require('./dist/config/typeorm.ops');

(async () => {
  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected');

    const check = await AppDataSource.query(`
      SELECT c.is_identity
      FROM sys.columns c
      INNER JOIN sys.tables t ON c.object_id = t.object_id
      WHERE t.name = 'user_product_access' AND c.name = 'id'
    `);

    console.log('Current is_identity:', check[0]?.is_identity);

    if (check[0]?.is_identity === false) {
      console.log('⚠️  Fixing table - id column is not IDENTITY');

      // Backup data
      await AppDataSource.query('SELECT * INTO user_product_access_backup FROM user_product_access');
      console.log('✅ Backed up data');

      // Drop FK constraints
      await AppDataSource.query('IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = \'FK_user_product_access_granted_by\') ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_granted_by');
      await AppDataSource.query('IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = \'FK_user_product_access_product\') ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_product');
      await AppDataSource.query('IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = \'FK_user_product_access_user\') ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_user');
      console.log('✅ Dropped foreign keys');

      // Drop table
      await AppDataSource.query('DROP TABLE user_product_access');
      console.log('✅ Dropped old table');

      // Recreate with IDENTITY
      await AppDataSource.query(`
        CREATE TABLE user_product_access (
          id BIGINT IDENTITY(1,1) PRIMARY KEY,
          user_id BIGINT NOT NULL,
          product_id BIGINT NOT NULL,
          granted_by BIGINT NULL,
          granted_at DATETIME2 NOT NULL DEFAULT GETDATE(),
          CONSTRAINT UQ_user_product_access_user_product UNIQUE (user_id, product_id)
        )
      `);
      console.log('✅ Created new table with IDENTITY');

      // Restore data
      const hasData = await AppDataSource.query('SELECT COUNT(*) as count FROM user_product_access_backup');
      if (hasData[0].count > 0) {
        await AppDataSource.query('SET IDENTITY_INSERT user_product_access ON');
        await AppDataSource.query('INSERT INTO user_product_access (id, user_id, product_id, granted_by, granted_at) SELECT id, user_id, product_id, granted_by, granted_at FROM user_product_access_backup');
        await AppDataSource.query('SET IDENTITY_INSERT user_product_access OFF');
        console.log(`✅ Restored ${hasData[0].count} rows`);
      }

      // Create indexes
      await AppDataSource.query('CREATE INDEX idx_user_product_access_user ON user_product_access(user_id)');
      await AppDataSource.query('CREATE INDEX idx_user_product_access_product ON user_product_access(product_id)');
      console.log('✅ Created indexes');

      // Recreate foreign keys
      await AppDataSource.query('ALTER TABLE user_product_access ADD CONSTRAINT FK_user_product_access_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE');
      await AppDataSource.query('ALTER TABLE user_product_access ADD CONSTRAINT FK_user_product_access_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE');
      await AppDataSource.query('ALTER TABLE user_product_access ADD CONSTRAINT FK_user_product_access_granted_by FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE NO ACTION');
      console.log('✅ Recreated foreign keys');

      // Clean up
      await AppDataSource.query('DROP TABLE user_product_access_backup');
      console.log('✅ Cleaned up backup table');

      console.log('🎉 Table fixed successfully!');
    } else {
      console.log('✅ Table already has IDENTITY column');
    }

    await AppDataSource.destroy();
    process.exit(0);
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
})();
