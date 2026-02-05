import { MigrationInterface, QueryRunner, Table, TableIndex, TableForeignKey } from 'typeorm';

export class CreateDataAccessSummary20260203165029 implements MigrationInterface {
  name = 'CreateDataAccessSummary20260203165029';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // Create data_access_summary table for compliance reporting
    await queryRunner.createTable(
      new Table({
        name: 'data_access_summary',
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
            name: 'resource_type',
            type: 'nvarchar',
            length: '50',
            isNullable: false,
          },
          {
            name: 'access_date',
            type: 'date',
            isNullable: false,
          },
          {
            name: 'view_count',
            type: 'int',
            default: 1,
          },
          {
            name: 'download_count',
            type: 'int',
            default: 0,
          },
          {
            name: 'last_accessed_at',
            type: 'datetime2',
            isNullable: false,
          },
        ],
      }),
      true
    );

    // Add unique constraint on user_id + resource_type + access_date
    await queryRunner.createIndex(
      'data_access_summary',
      new TableIndex({
        name: 'UQ_data_access_summary',
        columnNames: ['user_id', 'resource_type', 'access_date'],
        isUnique: true,
      })
    );

    // Add index on user_id + access_date for fast lookups
    await queryRunner.createIndex(
      'data_access_summary',
      new TableIndex({
        name: 'idx_data_access_summary_user_date',
        columnNames: ['user_id', 'access_date'],
      })
    );

    // Add index on resource_type + access_date for reporting
    await queryRunner.createIndex(
      'data_access_summary',
      new TableIndex({
        name: 'idx_data_access_summary_resource',
        columnNames: ['resource_type', 'access_date'],
      })
    );

    // Add foreign key to users table
    await queryRunner.createForeignKey(
      'data_access_summary',
      new TableForeignKey({
        name: 'FK_data_access_summary_user',
        columnNames: ['user_id'],
        referencedTableName: 'users',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
      })
    );

    console.log('✅ Created data_access_summary table with indexes and foreign keys');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Drop foreign key
    await queryRunner.dropForeignKey('data_access_summary', 'FK_data_access_summary_user');

    // Drop indexes
    await queryRunner.dropIndex('data_access_summary', 'idx_data_access_summary_resource');
    await queryRunner.dropIndex('data_access_summary', 'idx_data_access_summary_user_date');
    await queryRunner.dropIndex('data_access_summary', 'UQ_data_access_summary');

    // Drop table
    await queryRunner.dropTable('data_access_summary');
  }
}
