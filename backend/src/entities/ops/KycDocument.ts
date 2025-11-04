import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';

@Entity({ name: 'kyc_documents' })
export class KycDocument {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_kyc_documents_user_id')
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Index('idx_kyc_documents_session_id')
  @Column({ name: 'kyc_session_id', type: 'bigint', nullable: true })
  kycSessionId!: string | null;

  @Index('idx_kyc_documents_doc_key')
  @Column({ name: 'doc_key', type: 'nvarchar', length: 100 })
  docKey!: string;

  @Column({ name: 'file_content', type: 'varbinary', length: 'MAX', nullable: true })
  fileContent!: Buffer | null;

  @Column({ name: 'file_path', type: 'ntext', nullable: true })
  filePath!: string | null;

  @Column({ name: 'mime_type', type: 'nvarchar', length: 100 })
  mimeType!: string;

  @Column({ name: 'size_bytes', type: 'bigint' })
  sizeBytes!: string;

  @Column({ name: 'capture_metadata', type: 'nvarchar', length: 'MAX', nullable: true })
  captureMetadata!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;
}
