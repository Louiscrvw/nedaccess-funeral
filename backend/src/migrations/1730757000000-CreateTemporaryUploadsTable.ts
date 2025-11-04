import { MigrationInterface, QueryRunner } from "typeorm";

export class CreateTemporaryUploadsTable1730757000000 implements MigrationInterface {
    name = 'CreateTemporaryUploadsTable1730757000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        // Check if table exists
        const table = await queryRunner.query(`
            SELECT * FROM sys.tables WHERE name = 'temporary_uploads'
        `);
        
        if (table.length === 0) {
            await queryRunner.query(`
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
            
            await queryRunner.query(`
                CREATE INDEX IDX_temporary_uploads_expires ON temporary_uploads(expires_at);
            `);
            
            await queryRunner.query(`
                CREATE INDEX IDX_temporary_uploads_user ON temporary_uploads(user_id);
            `);
        }
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TABLE IF EXISTS temporary_uploads;`);
    }
}

