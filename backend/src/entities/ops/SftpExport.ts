import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Application } from './Application';
import { SftpConfiguration } from './SftpConfiguration';

@Entity({ name: 'sftp_exports' })
export class SftpExport {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'application_id', type: 'bigint' })
  applicationId!: string;

  @Column({ name: 'product_key', type: 'nvarchar', length: 100 })
  productKey!: string;

  @Column({ name: 'sftp_config_id', type: 'bigint', nullable: true })
  sftpConfigId!: string | null;

  @Column({ type: 'nvarchar', length: 50 })
  status!: 'PENDING' | 'UPLOADING' | 'SUCCESS' | 'FAILED' | 'RETRYING';

  @Column({ name: 'csv_filename', type: 'nvarchar', length: 255 })
  csvFilename!: string;

  @Column({ name: 'zip_filename', type: 'nvarchar', length: 255 })
  zipFilename!: string;

  @Column({ name: 'remote_csv_path', type: 'nvarchar', length: 500, nullable: true })
  remoteCsvPath!: string | null;

  @Column({ name: 'remote_zip_path', type: 'nvarchar', length: 500, nullable: true })
  remoteZipPath!: string | null;

  @Column({ name: 'file_size_bytes', type: 'bigint', nullable: true })
  fileSizeBytes!: number | null;

  @Column({ name: 'attempt_count', type: 'int', default: 0 })
  attemptCount!: number;

  @Column({ name: 'max_attempts', type: 'int', default: 6 })
  maxAttempts!: number;

  @Column({ name: 'last_attempt_at', type: 'datetime2', nullable: true })
  lastAttemptAt!: Date | null;

  @Column({ name: 'next_retry_at', type: 'datetime2', nullable: true })
  nextRetryAt!: Date | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @Column({ name: 'exported_at', type: 'datetime2', nullable: true })
  exportedAt!: Date | null;

  @Column({ name: 'notification_sent', type: 'bit', default: false })
  notificationSent!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @ManyToOne(() => Application, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'application_id' })
  application!: Application;

  @ManyToOne(() => SftpConfiguration, { nullable: true })
  @JoinColumn({ name: 'sftp_config_id' })
  sftpConfiguration!: SftpConfiguration | null;
}

