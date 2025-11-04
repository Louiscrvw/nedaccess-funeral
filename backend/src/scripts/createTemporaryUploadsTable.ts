import { AppDataSource } from '../config/typeorm.ops';

async function createTemporaryUploadsTable() {
  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    
    console.log('Checking if temporary_uploads table exists...');
    
    const tableCheck = await AppDataSource.query(`
      SELECT * FROM sys.tables WHERE name = 'temporary_uploads'
    `);
    
    if (tableCheck.length === 0) {
      console.log('Creating temporary_uploads table...');
      
      await AppDataSource.query(`
        CREATE TABLE temporary_uploads (
          id INT PRIMARY KEY IDENTITY(1,1),
          user_id INT NOT NULL,
          file_content VARBINARY(MAX) NOT NULL,
          mime_type VARCHAR(100) NOT NULL,
          size_bytes INT NOT NULL,
          original_name VARCHAR(500),
          created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
          expires_at DATETIME2 NOT NULL,
          CONSTRAINT FK_temporary_uploads_user FOREIGN KEY (user_id) REFERENCES users(id)
        );
      `);
      
      console.log('Creating indexes...');
      
      await AppDataSource.query(`
        CREATE INDEX IDX_temporary_uploads_expires ON temporary_uploads(expires_at);
      `);
      
      await AppDataSource.query(`
        CREATE INDEX IDX_temporary_uploads_user ON temporary_uploads(user_id);
      `);
      
      console.log('✅ temporary_uploads table created successfully!');
    } else {
      console.log('✅ temporary_uploads table already exists');
    }
    
    await AppDataSource.destroy();
    process.exit(0);
  } catch (error) {
    console.error('❌ Error creating temporary_uploads table:', error);
    process.exit(1);
  }
}

createTemporaryUploadsTable();

