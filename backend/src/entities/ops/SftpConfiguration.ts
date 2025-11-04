import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'sftp_configurations' })
export class SftpConfiguration {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'nvarchar', length: 100, unique: true })
  name!: string;

  @Column({ name: 'product_key', type: 'nvarchar', length: 100, nullable: true })
  productKey!: string | null;

  @Column({ type: 'nvarchar', length: 255 })
  host!: string;

  @Column({ type: 'int', default: 22 })
  port!: number;

  @Column({ type: 'nvarchar', length: 100 })
  username!: string;

  @Column({ type: 'nvarchar', length: 255, nullable: true })
  password!: string | null;  // Encrypted

  @Column({ name: 'private_key', type: 'text', nullable: true })
  privateKey!: string | null;  // Encrypted

  @Column({ name: 'root_path', type: 'nvarchar', length: 500, default: '/' })
  rootPath!: string;

  @Column({ type: 'bit', default: true })
  enabled!: boolean;

  @Column({ name: 'use_password_auth', type: 'bit', default: true })
  usePasswordAuth!: boolean;

  @Column({ name: 'retry_interval_minutes', type: 'int', default: 10 })
  retryIntervalMinutes!: number;

  @Column({ name: 'max_retry_attempts', type: 'int', default: 6 })
  maxRetryAttempts!: number;

  @Column({ name: 'failure_notification_email', type: 'nvarchar', length: 255, nullable: true })
  failureNotificationEmail!: string | null;

  @Column({ name: 'ip_whitelist', type: 'text', nullable: true })
  ipWhitelist!: string | null;  // JSON array

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

