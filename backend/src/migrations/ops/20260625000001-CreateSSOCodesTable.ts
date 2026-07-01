import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSSOCodesTable20260625000001 implements MigrationInterface {
  name = 'CreateSSOCodesTable20260625000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'sso_codes')
      BEGIN
        CREATE TABLE [sso_codes] (
          [id]         bigint        NOT NULL IDENTITY(1,1),
          [code]       nvarchar(36)  NOT NULL,
          [user_id]    bigint        NOT NULL,
          [expires_at] datetime2     NOT NULL,
          [created_at] datetime2     NOT NULL DEFAULT GETUTCDATE(),
          CONSTRAINT [PK_sso_codes] PRIMARY KEY ([id]),
          CONSTRAINT [UQ_sso_codes_code] UNIQUE ([code])
        )
      END
    `);

    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_sso_codes_expires_at' AND object_id = OBJECT_ID('sso_codes'))
      BEGIN
        CREATE INDEX [idx_sso_codes_expires_at] ON [sso_codes] ([expires_at])
      END
    `);

    console.log('✅ Created sso_codes table');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.indexes WHERE name = 'idx_sso_codes_expires_at' AND object_id = OBJECT_ID('sso_codes'))
      BEGIN
        DROP INDEX [idx_sso_codes_expires_at] ON [sso_codes]
      END
    `);

    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sys.tables WHERE name = 'sso_codes')
      BEGIN
        DROP TABLE [sso_codes]
      END
    `);

    console.log('✅ Dropped sso_codes table');
  }
}
