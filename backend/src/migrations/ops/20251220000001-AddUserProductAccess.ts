import { MigrationInterface, QueryRunner, Table, TableForeignKey, TableIndex } from 'typeorm';

export class AddUserProductAccess20251220000001 implements MigrationInterface {
  name = 'AddUserProductAccess20251220000001';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create user_product_access table
    await queryRunner.createTable(
      new Table({
        name: 'user_product_access',
        columns: [
          {
            name: 'id',
            type: 'bigint',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'identity',
          },
          {
            name: 'user_id',
            type: 'bigint',
            isNullable: false,
          },
          {
            name: 'product_id',
            type: 'bigint',
            isNullable: false,
          },
          {
            name: 'granted_by',
            type: 'bigint',
            isNullable: true,
          },
          {
            name: 'granted_at',
            type: 'datetime2',
            default: 'GETDATE()',
          },
        ],
      }),
      true
    );

    // Add unique constraint on user_id + product_id
    await queryRunner.createIndex(
      'user_product_access',
      new TableIndex({
        name: 'UQ_user_product_access_user_product',
        columnNames: ['user_id', 'product_id'],
        isUnique: true,
      })
    );

    // Add index on user_id for fast lookups
    await queryRunner.createIndex(
      'user_product_access',
      new TableIndex({
        name: 'idx_user_product_access_user',
        columnNames: ['user_id'],
      })
    );

    // Add index on product_id for reverse lookups
    await queryRunner.createIndex(
      'user_product_access',
      new TableIndex({
        name: 'idx_user_product_access_product',
        columnNames: ['product_id'],
      })
    );

    // Add foreign key to users table
    await queryRunner.createForeignKey(
      'user_product_access',
      new TableForeignKey({
        name: 'FK_user_product_access_user',
        columnNames: ['user_id'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      })
    );

    // Add foreign key to products table
    await queryRunner.createForeignKey(
      'user_product_access',
      new TableForeignKey({
        name: 'FK_user_product_access_product',
        columnNames: ['product_id'],
        referencedTableName: 'products',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      })
    );

    // Add foreign key to users table for granted_by
    // Using NO ACTION to avoid cascade path conflicts with user_id FK
    await queryRunner.createForeignKey(
      'user_product_access',
      new TableForeignKey({
        name: 'FK_user_product_access_granted_by',
        columnNames: ['granted_by'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'NO ACTION',
      })
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop foreign keys
    await queryRunner.dropForeignKey('user_product_access', 'FK_user_product_access_granted_by');
    await queryRunner.dropForeignKey('user_product_access', 'FK_user_product_access_product');
    await queryRunner.dropForeignKey('user_product_access', 'FK_user_product_access_user');

    // Drop indexes
    await queryRunner.dropIndex('user_product_access', 'idx_user_product_access_product');
    await queryRunner.dropIndex('user_product_access', 'idx_user_product_access_user');
    await queryRunner.dropIndex('user_product_access', 'UQ_user_product_access_user_product');

    // Drop table
    await queryRunner.dropTable('user_product_access');
  }
}
