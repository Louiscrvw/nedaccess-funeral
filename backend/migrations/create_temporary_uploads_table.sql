-- Migration: Create temporary_uploads table
-- Purpose: Store temporary file uploads before they are registered as documents
-- Date: 2025-11-04

-- Create temporary_uploads table
IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'temporary_uploads')
BEGIN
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
    
    -- Index for cleanup queries
    CREATE INDEX IDX_temporary_uploads_expires ON temporary_uploads(expires_at);
    CREATE INDEX IDX_temporary_uploads_user ON temporary_uploads(user_id);
    
    PRINT 'Created temporary_uploads table';
END
ELSE
BEGIN
    PRINT 'Table temporary_uploads already exists';
END
GO

