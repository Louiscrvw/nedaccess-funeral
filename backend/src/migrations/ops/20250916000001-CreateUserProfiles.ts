import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateUserProfiles20250916000001 implements MigrationInterface {
  name = 'CreateUserProfiles20250916000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF NOT EXISTS (SELECT * FROM sysobjects WHERE name='user_profiles' AND xtype='U')
      CREATE TABLE user_profiles (
        user_id BIGINT NOT NULL PRIMARY KEY,
        marital_status NVARCHAR(30) NULL,
        residential_line1 NVARCHAR(200) NULL,
        residential_line2 NVARCHAR(200) NULL,
        residential_city NVARCHAR(100) NULL,
        residential_postal_code NVARCHAR(20) NULL,
        residential_country NVARCHAR(80) NULL,
        postal_line1 NVARCHAR(200) NULL,
        postal_line2 NVARCHAR(200) NULL,
        postal_city NVARCHAR(100) NULL,
        postal_postal_code NVARCHAR(20) NULL,
        postal_country NVARCHAR(80) NULL,
        created_at DATETIME2 NOT NULL DEFAULT GETUTCDATE(),
        updated_at DATETIME2 NOT NULL DEFAULT GETUTCDATE()
      )
    `);

    // Optional: add FK if desired (commented out if live DB lacks FK permissions)
    // await queryRunner.query(`
    //   IF NOT EXISTS (
    //     SELECT * FROM sys.foreign_keys WHERE name = 'fk_user_profiles_user_id'
    //   )
    //   ALTER TABLE user_profiles ADD CONSTRAINT fk_user_profiles_user_id FOREIGN KEY (user_id) REFERENCES users(id)
    // `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      IF EXISTS (SELECT * FROM sysobjects WHERE name='user_profiles' AND xtype='U')
      DROP TABLE user_profiles
    `);
  }
}


