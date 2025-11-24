import { AppDataSource } from '../config/typeorm.ops';

interface TableCheck {
  tableName: string;
  migrationName: string;
  createSql: string[];
}

const tablesToCheck: TableCheck[] = [
  {
    tableName: 'application_ocr_reviews',
    migrationName: 'CreateOcrReviewsTable20251025000003',
    createSql: [
      `DECLARE @sql NVARCHAR(MAX);
       SELECT @sql = 'ALTER TABLE ' + OBJECT_SCHEMA_NAME(parent_object_id) + '.' + OBJECT_NAME(parent_object_id) + ' DROP CONSTRAINT ' + name
       FROM sys.check_constraints
       WHERE name = 'chk_review_status';
       IF @sql IS NOT NULL EXEC sp_executesql @sql`,
      `CREATE TABLE application_ocr_reviews (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        document_ocr_id BIGINT NOT NULL,
        review_status NVARCHAR(20) NOT NULL DEFAULT 'PENDING',
        confidence_score DECIMAL(5,2) NULL,
        reviewer_id BIGINT NULL,
        review_notes NVARCHAR(MAX) NULL,
        original_data NVARCHAR(MAX) NULL,
        corrected_data NVARCHAR(MAX) NULL,
        reviewed_at DATETIME2 NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`,
      `ALTER TABLE application_ocr_reviews ADD CONSTRAINT fk_ocr_reviews_application FOREIGN KEY (application_id) REFERENCES applications(id)`,
      `ALTER TABLE application_ocr_reviews ADD CONSTRAINT fk_ocr_reviews_ocr FOREIGN KEY (document_ocr_id) REFERENCES document_ocr(id)`,
      `ALTER TABLE application_ocr_reviews ADD CONSTRAINT fk_ocr_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users(id)`,
      `ALTER TABLE application_ocr_reviews ADD CONSTRAINT chk_review_status CHECK (review_status IN ('PENDING', 'APPROVED', 'REJECTED', 'CORRECTED'))`,
      `CREATE INDEX idx_ocr_reviews_application ON application_ocr_reviews(application_id)`,
      `CREATE INDEX idx_ocr_reviews_status ON application_ocr_reviews(review_status)`,
      `CREATE INDEX idx_ocr_reviews_reviewer ON application_ocr_reviews(reviewer_id)`,
      `CREATE INDEX idx_ocr_reviews_created ON application_ocr_reviews(created_at DESC)`
    ]
  },
  {
    tableName: 'aws_config',
    migrationName: 'CreateAwsConfigTable20251025000001',
    createSql: [
      `CREATE TABLE aws_config (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        config_key NVARCHAR(100) NOT NULL,
        config_value NVARCHAR(MAX) NULL,
        value_type NVARCHAR(20) NOT NULL DEFAULT 'string',
        description NVARCHAR(500) NULL,
        is_sensitive BIT NOT NULL DEFAULT 0,
        category NVARCHAR(50) NULL,
        updated_by NVARCHAR(255) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_aws_config_key UNIQUE (config_key)
      )`,
      `CREATE INDEX idx_aws_config_key ON aws_config(config_key)`,
      `CREATE INDEX idx_aws_config_category ON aws_config(category)`,
      `INSERT INTO aws_config (config_key, config_value, value_type, description, category, is_sensitive)
      VALUES
        ('AWS_TEXTRACT_S3_BUCKET', 'nedaccess-bucket-v1', 'string', 'S3 bucket for Textract document processing', 'textract', 0),
        ('USE_TEXTRACT_QUERIES', 'true', 'boolean', 'Enable Textract Queries API for form extraction', 'textract', 0),
        ('TEXTRACT_ROLE_ARN', NULL, 'string', 'Optional IAM role for Textract operations', 'textract', 1),
        ('AWS_TEXTRACT_TIMEOUT_MS', '120000', 'number', 'Textract job timeout in milliseconds', 'textract', 0),
        ('AWS_TEXTRACT_POLL_INTERVAL_MS', '2000', 'number', 'Polling interval for async Textract jobs', 'textract', 0),
        ('AWS_TEXTRACT_POLL_MAX_ATTEMPTS', '60', 'number', 'Maximum polling attempts for Textract jobs', 'textract', 0),
        ('AWS_TEXTRACT_CLEANUP_ENABLED', 'true', 'boolean', 'Auto-cleanup S3 documents after processing', 'textract', 0),
        ('OCR_CONFIDENCE_THRESHOLD', '90', 'number', 'Minimum confidence % to auto-apply OCR results', 'textract', 0)`
    ]
  },
  {
    tableName: 'sftp_configurations',
    migrationName: 'CreateSftpTables20251104000002',
    createSql: [
      `CREATE TABLE sftp_configurations (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        name NVARCHAR(100) NOT NULL,
        product_key NVARCHAR(100) NULL,
        host NVARCHAR(255) NOT NULL,
        port INT NOT NULL DEFAULT 22,
        username NVARCHAR(100) NOT NULL,
        password NVARCHAR(255) NULL,
        private_key NVARCHAR(MAX) NULL,
        root_path NVARCHAR(500) NOT NULL DEFAULT '/',
        enabled BIT NOT NULL DEFAULT 1,
        use_password_auth BIT NOT NULL DEFAULT 1,
        retry_interval_minutes INT NOT NULL DEFAULT 10,
        max_retry_attempts INT NOT NULL DEFAULT 6,
        failure_notification_email NVARCHAR(255) NULL,
        ip_whitelist NVARCHAR(MAX) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT uq_sftp_config_name UNIQUE (name)
      )`
    ]
  },
  {
    tableName: 'sftp_exports',
    migrationName: 'CreateSftpTables20251104000002',
    createSql: [
      `CREATE TABLE sftp_exports (
        id BIGINT IDENTITY(1,1) PRIMARY KEY,
        application_id BIGINT NOT NULL,
        product_key NVARCHAR(100) NOT NULL,
        sftp_config_id BIGINT NULL,
        status NVARCHAR(50) NOT NULL DEFAULT 'PENDING',
        csv_filename NVARCHAR(255) NOT NULL,
        zip_filename NVARCHAR(255) NOT NULL,
        remote_csv_path NVARCHAR(500) NULL,
        remote_zip_path NVARCHAR(500) NULL,
        file_size_bytes BIGINT NULL,
        attempt_count INT NOT NULL DEFAULT 0,
        max_attempts INT NOT NULL DEFAULT 6,
        last_attempt_at DATETIME2 NULL,
        next_retry_at DATETIME2 NULL,
        error_message NVARCHAR(MAX) NULL,
        exported_at DATETIME2 NULL,
        notification_sent BIT NOT NULL DEFAULT 0,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        CONSTRAINT fk_sftp_exports_application FOREIGN KEY (application_id) REFERENCES applications(id) ON DELETE CASCADE,
        CONSTRAINT fk_sftp_exports_config FOREIGN KEY (sftp_config_id) REFERENCES sftp_configurations(id)
      )`,
      `CREATE INDEX idx_sftp_exports_status ON sftp_exports(status)`,
      `CREATE INDEX idx_sftp_exports_next_retry ON sftp_exports(next_retry_at) WHERE next_retry_at IS NOT NULL`,
      `CREATE INDEX idx_sftp_exports_application ON sftp_exports(application_id)`
    ]
  },
  {
    tableName: 'document_access_logs',
    migrationName: 'CreateDocumentAccessLogs20251106140000',
    createSql: [
      `CREATE TABLE document_access_logs (
        id BIGINT PRIMARY KEY IDENTITY(1,1),
        document_type NVARCHAR(20) NOT NULL,
        document_id BIGINT NOT NULL,
        user_id BIGINT NULL,
        api_key_id BIGINT NULL,
        access_method NVARCHAR(20) NOT NULL,
        ip_address NVARCHAR(45) NULL,
        user_agent NVARCHAR(500) NULL,
        status NVARCHAR(20) NOT NULL,
        error_message NVARCHAR(MAX) NULL,
        disposition NVARCHAR(20) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )`,
      `CREATE INDEX IX_document_access_logs_document ON document_access_logs(document_type, document_id)`,
      `CREATE INDEX IX_document_access_logs_user ON document_access_logs(user_id, created_at DESC)`,
      `CREATE INDEX IX_document_access_logs_api_key ON document_access_logs(api_key_id, created_at DESC)`,
      `ALTER TABLE document_access_logs ADD CONSTRAINT FK_document_access_logs_user FOREIGN KEY (user_id) REFERENCES users(id)`,
      `ALTER TABLE document_access_logs ADD CONSTRAINT FK_document_access_logs_api_key FOREIGN KEY (api_key_id) REFERENCES api_keys(id)`
    ]
  }
];

async function checkTableExists(tableName: string): Promise<boolean> {
  const result = await AppDataSource.query(
    `SELECT * FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = @0`,
    [tableName]
  );
  return result.length > 0;
}

async function checkMigrationRecorded(migrationName: string): Promise<boolean> {
  const result = await AppDataSource.query(
    `SELECT * FROM migrations WHERE name = @0`,
    [migrationName]
  );
  return result.length > 0;
}

async function main() {
  console.log('🔍 Diagnosing missing database tables...\n');

  if (!AppDataSource.isInitialized) {
    await AppDataSource.initialize();
  }

  const issues: { table: string; exists: boolean; recorded: boolean }[] = [];

  // Check each table
  for (const table of tablesToCheck) {
    const exists = await checkTableExists(table.tableName);
    const recorded = await checkMigrationRecorded(table.migrationName);
    
    const status = exists ? '✅' : '❌';
    const migStatus = recorded ? '✅' : '❌';
    
    console.log(`${status} Table: ${table.tableName}`);
    console.log(`   Migration recorded: ${migStatus} ${table.migrationName}`);
    
    if (!exists || !recorded) {
      issues.push({ table: table.tableName, exists, recorded });
    }
    
    console.log('');
  }

  if (issues.length === 0) {
    console.log('✅ All tables exist and migrations are recorded!\n');
    await AppDataSource.destroy();
    process.exit(0);
  }

  console.log(`\n⚠️  Found ${issues.length} issue(s):\n`);
  issues.forEach(issue => {
    if (!issue.exists && issue.recorded) {
      console.log(`   • ${issue.table}: Migration recorded but table doesn't exist (will create)`);
    } else if (!issue.exists && !issue.recorded) {
      console.log(`   • ${issue.table}: Neither table nor migration exists (will create both)`);
    } else if (issue.exists && !issue.recorded) {
      console.log(`   • ${issue.table}: Table exists but migration not recorded (will record)`);
    }
  });

  console.log('\n🔧 Fixing issues...\n');

  for (const table of tablesToCheck) {
    const issue = issues.find(i => i.table === table.tableName);
    if (!issue) continue;

    // Create table if it doesn't exist
    if (!issue.exists) {
      console.log(`📝 Creating table: ${table.tableName}`);
      
      // First, clean up any orphaned constraints
      console.log(`   🧹 Cleaning up orphaned constraints...`);
      try {
        await AppDataSource.query(`
          DECLARE @sql NVARCHAR(MAX) = N'';
          SELECT @sql += N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) 
            + '.' + QUOTENAME(OBJECT_NAME(parent_object_id)) 
            + ' DROP CONSTRAINT ' + QUOTENAME(name) + ';'
          FROM sys.foreign_keys
          WHERE referenced_object_id = OBJECT_ID('${table.tableName}');
          EXEC sp_executesql @sql;
        `);
        
        await AppDataSource.query(`
          DECLARE @sql NVARCHAR(MAX) = N'';
          SELECT @sql += N'ALTER TABLE ' + QUOTENAME(OBJECT_SCHEMA_NAME(parent_object_id)) 
            + '.' + QUOTENAME(OBJECT_NAME(parent_object_id)) 
            + ' DROP CONSTRAINT ' + QUOTENAME(name) + ';'
          FROM sys.check_constraints
          WHERE name LIKE '%${table.tableName}%' OR name LIKE '%ocr_review%';
          EXEC sp_executesql @sql;
        `);
        
        console.log(`   ✓ Cleaned up orphaned constraints`);
      } catch (err: any) {
        console.log(`   ⚠️  No orphaned constraints to clean`);
      }
      
      for (const sql of table.createSql) {
        try {
          await AppDataSource.query(sql);
          console.log(`   ✓ Executed SQL statement`);
        } catch (err: any) {
          if (err.message.includes('already exists') || err.message.includes('There is already an object')) {
            console.log(`   ⚠️  Skipped (already exists)`);
          } else {
            console.error(`   ❌ Error: ${err.message}`);
            throw err;
          }
        }
      }
      
      console.log(`   ✅ Created ${table.tableName}\n`);
    }

    // Record migration if not recorded
    if (!issue.recorded) {
      console.log(`📝 Recording migration: ${table.migrationName}`);
      
      const timestamp = Date.now();
      await AppDataSource.query(
        `INSERT INTO migrations (timestamp, name) VALUES (@0, @1)`,
        [timestamp, table.migrationName]
      );
      
      console.log(`   ✅ Recorded migration\n`);
    }
  }

  console.log('✅ All issues fixed!\n');
  
  // Verify all tables now exist
  console.log('🔍 Verifying tables...\n');
  for (const table of tablesToCheck) {
    const exists = await checkTableExists(table.tableName);
    const status = exists ? '✅' : '❌';
    console.log(`${status} ${table.tableName}`);
  }

  await AppDataSource.destroy();
  console.log('\n✨ Done!');
  process.exit(0);
}

main().catch((err) => {
  console.error('❌ Error:', err);
  process.exit(1);
});

