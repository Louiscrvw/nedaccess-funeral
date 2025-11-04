import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';

@Entity({ name: 'application_ocr_reviews' })
export class ApplicationOcrReview {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_ocr_reviews_application')
  @Column({ type: 'bigint' })
  application_id!: string;

  @Column({ type: 'bigint' })
  document_ocr_id!: string;

  @Index('idx_ocr_reviews_status')
  @Column({ type: 'nvarchar', length: 20, default: 'PENDING' })
  review_status!: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CORRECTED';

  @Column({ type: 'decimal', precision: 5, scale: 2, nullable: true })
  confidence_score!: number | null;

  @Index('idx_ocr_reviews_reviewer')
  @Column({ type: 'nvarchar', length: 255, nullable: true })
  reviewer_id!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  review_notes!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  original_data!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  corrected_data!: string | null;

  @Column({ type: 'datetime2', nullable: true })
  reviewed_at!: Date | null;

  @Index('idx_ocr_reviews_created')
  @CreateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  updated_at!: Date;
}

