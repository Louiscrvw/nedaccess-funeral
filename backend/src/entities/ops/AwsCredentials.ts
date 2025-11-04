import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'aws_credentials' })
export class AwsCredentials {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'name', type: 'varchar', length: 255, nullable: true })
  name!: string | null;

  @Column({ name: 'access_key_id', type: 'varchar', length: 255 })
  accessKeyId!: string;

  @Column({ name: 'secret_access_key', type: 'varchar', length: 512 })
  secretAccessKey!: string;

  @Column({ name: 'region', type: 'varchar', length: 50 })
  region!: string;

  @Column({ name: 'service', type: 'varchar', length: 100 })
  service!: string;

  @Column({ name: 'is_active', type: 'bit', default: true })
  isActive!: boolean;

  @Column({ name: 'rotated_at', type: 'datetime2', nullable: true })
  rotatedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}
