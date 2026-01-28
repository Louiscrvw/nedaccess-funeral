-- Check if id column is IDENTITY
SELECT 
  c.name AS column_name,
  c.is_identity,
  t.name AS table_name
FROM sys.columns c
INNER JOIN sys.tables t ON c.object_id = t.object_id
WHERE t.name = 'user_product_access' AND c.name = 'id';

-- If is_identity = 0, then we need to fix it
-- Backup data
SELECT * 
INTO user_product_access_backup 
FROM user_product_access;

-- Drop foreign keys
IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_granted_by')
  ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_granted_by;

IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_product')
  ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_product;

IF EXISTS (SELECT * FROM sys.foreign_keys WHERE name = 'FK_user_product_access_user')
  ALTER TABLE user_product_access DROP CONSTRAINT FK_user_product_access_user;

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

-- Restore data
SET IDENTITY_INSERT user_product_access ON;
INSERT INTO user_product_access (id, user_id, product_id, granted_by, granted_at)
SELECT id, user_id, product_id, granted_by, granted_at
FROM user_product_access_backup;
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

-- Clean up backup
DROP TABLE user_product_access_backup;

-- Verify
SELECT 
  c.name AS column_name,
  c.is_identity,
  IDENT_CURRENT('user_product_access') AS current_identity_value
FROM sys.columns c
INNER JOIN sys.tables t ON c.object_id = t.object_id
WHERE t.name = 'user_product_access' AND c.name = 'id';
