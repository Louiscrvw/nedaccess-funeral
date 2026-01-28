import { AppDataSource } from '../config/typeorm.ops';
import 'dotenv/config';

async function fixUserProductAccessIdentity() {
  try {
    await AppDataSource.initialize();
    console.log('✅ Database connected');

    // Check if table exists and has IDENTITY
    const checkQuery = `
      SELECT 
        c.name AS column_name,
        c.is_identity,
        IDENT_CURRENT('user_product_access') AS current_identity_value,
        IDENT_SEED('user_product_access') AS identity_seed,
        IDENT_INCR('user_product_access') AS identity_increment
      FROM sys.columns c
      INNER JOIN sys.tables t ON c.object_id = t.object_id
      WHERE t.name = 'user_product_access' AND c.name = 'id'
    `;

    const result = await AppDataSource.query(checkQuery);
    console.log('Current table structure:', result);

    if (result.length === 0) {
      console.log('❌ Table or column not found!');
      return;
    }

    if (result[0].is_identity === false) {
      console.log('⚠️  Column is NOT an identity column. Fixing...');

      // Drop and recreate table with proper identity
      await AppDataSource.query(`
        -- Drop existing foreign keys first
        IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_granted_by')
          ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_granted_by;
        
        IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_product')
          ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_product;
        
        IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_user')
          ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_user;

        -- Backup existing data
        IF OBJECT_ID('tempdb..#user_product_access_backup') IS NOT NULL
          DROP TABLE #user_product_access_backup;
        
        SELECT * 
        INTO #user_product_access_backup 
        FROM user_product_access;

        -- Drop table
        DROP TABLE user_product_access;

        -- Recreate with IDENTITY
        CREATE TABLE user_product_access (
          id BIGINT IDENTITY(1,1) PRIMARY KEY,
          user_id BIGINT NOT NULL,
          product_id BIGINT NOT NULL,
          granted_by BIGINT NULL,
          granted_at DATETIME2 NOT NULL DEFAULT GETDATE(),
          CONSTRAINT UQ_user_product_access_user_product UNIQUE (user_id, product_id)
        );

        -- Restore data (excluding id column to let IDENTITY generate new ones)
        SET IDENTITY_INSERT user_product_access ON;
        INSERT INTO user_product_access (id, user_id, product_id, granted_by, granted_at)
        SELECT id, user_id, product_id, granted_by, granted_at
        FROM #user_product_access_backup;
        SET IDENTITY_INSERT user_product_access OFF;

        -- Recreate indexes
        CREATE INDEX idx_user_product_access_user ON user_product_access(user_id);
        CREATE INDEX idx_user_product_access_product ON user_product_access(product_id);

        -- Recreate foreign keys
        ALTER TABLE user_product_access 
          ADD CONSTRAINT FK_user_product_access_user 
          FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE;

        ALTER TABLE user_product_access 
          ADD CONSTRAINT FK_user_product_access_product 
          FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE;

        ALTER TABLE user_product_access 
          ADD CONSTRAINT FK_user_product_access_granted_by 
          FOREIGN KEY (granted_by) REFERENCES users(id) ON DELETE NO ACTION;

        -- Clean up temp table
        DROP TABLE #user_product_access_backup;
      `);

      console.log('✅ Table recreated with IDENTITY column');
    } else {
      console.log('✅ Column is already an identity column');
    }

    // Verify fix
    const verifyResult = await AppDataSource.query(checkQuery);
    console.log('Verified table structure:', verifyResult);

    await AppDataSource.destroy();
    console.log('✅ Script completed');
  } catch (error) {
    console.error('❌ Error:', error);
    process.exit(1);
  }
}

fixUserProductAccessIdentity();
