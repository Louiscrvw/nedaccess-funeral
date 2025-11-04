import { MigrationInterface, QueryRunner } from 'typeorm';

export class FixUsersPaytodayUserIdUnique20251015070000 implements MigrationInterface {
  name = 'FixUsersPaytodayUserIdUnique20251015070000'

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Drop existing unique constraint or index on users.paytoday_user_id (if any)
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        IF EXISTS (
          SELECT 1 FROM sys.key_constraints 
          WHERE name = 'uq_users_paytoday_user_id' 
            AND parent_object_id = OBJECT_ID('users')
        )
        BEGIN
          ALTER TABLE users DROP CONSTRAINT uq_users_paytoday_user_id;
        END

        IF EXISTS (
          SELECT 1 FROM sys.indexes 
          WHERE name = 'uq_users_paytoday_user_id' 
            AND object_id = OBJECT_ID('users')
        )
        BEGIN
          DROP INDEX uq_users_paytoday_user_id ON users;
        END

        -- Recreate as filtered unique index allowing multiple NULLs
        CREATE UNIQUE INDEX uq_users_paytoday_user_id ON users(paytoday_user_id) WHERE paytoday_user_id IS NOT NULL;
      END
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Revert: drop filtered unique index and recreate a regular unique constraint (original behavior)
    await queryRunner.query(`
      IF OBJECT_ID('users','U') IS NOT NULL
      BEGIN
        IF EXISTS (
          SELECT 1 FROM sys.indexes 
          WHERE name = 'uq_users_paytoday_user_id' 
            AND object_id = OBJECT_ID('users')
        )
        BEGIN
          DROP INDEX uq_users_paytoday_user_id ON users;
        END

        -- Recreate as a strict unique constraint (may block multiple NULLs)
        ALTER TABLE users ADD CONSTRAINT uq_users_paytoday_user_id UNIQUE (paytoday_user_id);
      END
    `);
  }
}


