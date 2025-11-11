import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Application } from './Application';

@Entity({ name: 'application_documents' })
export class ApplicationDocument {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_doc_app')
  @Column({ name: 'application_id', type: 'bigint' })
  applicationId!: string;

  @Column({ name: 'doc_key', type: 'nvarchar', length: 240 })
  docKey!: string;

  @Column({ name: 'file_path', type: 'ntext', nullable: true })
  filePath!: string | null;

  @Column({ name: 'mime_type', type: 'nvarchar', length: 200 })
  mimeType!: string;

  @Column({ name: 'size_bytes', type: 'bigint' })
  sizeBytes!: number;

  @Column({ name: 'file_content', type: 'varbinary', nullable: true })
  fileContent!: Buffer | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  // Relations
  @ManyToOne(() => Application, application => application.documents)
  @JoinColumn({ name: 'application_id' })
  application!: Application;
}
