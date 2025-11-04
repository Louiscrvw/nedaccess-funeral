import { MigrationInterface, QueryRunner } from 'typeorm';

export class MakeFormDefinitionsTitleNullable20250115000000 implements MigrationInterface {
  name = 'MakeFormDefinitionsTitleNullable20250115000000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Make title and description columns nullable in form_definitions table
    // since the actual title comes from the json_schema
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
                 WHERE TABLE_NAME = 'form_definitions' 
                 AND COLUMN_NAME = 'title'
                 AND IS_NULLABLE = 'NO')
      BEGIN
        ALTER TABLE form_definitions ALTER COLUMN title NVARCHAR(255) NULL;
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM INFORMATION_SCHEMA.COLUMNS 
                 WHERE TABLE_NAME = 'form_definitions' 
                 AND COLUMN_NAME = 'description'
                 AND IS_NULLABLE = 'NO')
      BEGIN
        ALTER TABLE form_definitions ALTER COLUMN description NVARCHAR(MAX) NULL;
      END
    `);

    console.log('✅ Made form_definitions.title and description nullable');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert title and description columns to NOT NULL (if they have no NULLs)
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM form_definitions WHERE title IS NULL)
      BEGIN
        ALTER TABLE form_definitions ALTER COLUMN title NVARCHAR(255) NOT NULL;
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM form_definitions WHERE description IS NULL)
      BEGIN
        ALTER TABLE form_definitions ALTER COLUMN description NVARCHAR(MAX) NOT NULL;
      END
    `);

    console.log('✅ Reverted form_definitions.title and description to NOT NULL');
  }
}

