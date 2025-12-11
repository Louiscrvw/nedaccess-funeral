import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'document_ocr' })
export class DocumentOcr {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_dococr_doc')
  @Column({ type: 'bigint' })
  application_document_id!: string;

  @Column({ type: 'varchar', length: 50, nullable: true })
  doc_key!: string | null;

  @Column({ type: 'bigint', nullable: true })
  application_id!: string | null;

  @Column({ type: 'varchar', length: 20 })
  textract_mode!: 'DETECT_TEXT' | 'ANALYZE_DOCUMENT' | 'ANALYZE_ID' | 'QUERIES';

  @Index('idx_document_ocr_status')
  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status!: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

  @Column({ type: 'varchar', length: 100, nullable: true })
  job_id!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  queries!: Array<{ alias: string; text: string }> | null;

  @Column({ type: 'simple-json', nullable: true })
  query_results!: Record<string, { text: string; confidence?: number }> | null;

  @Column({ type: 'int', nullable: true }) 
  page_count!: number | null;

  @Column({ type: 'text', nullable: true }) 
  text!: string | null;

  @Column({ type: 'simple-json', nullable: true }) 
  kv_pairs!: Record<string, unknown> | null;

  @Column({ type: 'simple-json', nullable: true }) 
  features!: Record<string, unknown> | null;

  @Column({ type: 'text', nullable: true })
  error_message!: string | null;

  @Column({ type: 'datetime2', nullable: true })
  processed_at!: Date | null;

  @CreateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  updated_at!: Date;
}


