import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'kyc_reviews' })
export class KycReview {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_kyc_reviews_session', { unique: true })
  @Column({ name: 'kyc_session_id', type: 'bigint' })
  kycSessionId!: string;

  @Index('idx_kyc_reviews_reviewer')
  @Column({ name: 'reviewer_id', type: 'bigint', nullable: true })
  reviewerId!: string | null;

  @Index('idx_kyc_reviews_status')
  @Column({ name: 'review_status', type: 'nvarchar', length: 40, default: 'PENDING' })
  reviewStatus!: 'PENDING' | 'APPROVED' | 'REJECTED' | 'ESCALATED';

  @Column({ name: 'review_type', type: 'nvarchar', length: 100 })
  reviewType!: string;

  @Column({ name: 'risk_level', type: 'nvarchar', length: 40, nullable: true })
  riskLevel!: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | null;

  @Column({ name: 'review_notes', type: 'text', nullable: true })
  reviewNotes!: string | null;

  @Column({ name: 'decision_reason', type: 'text', nullable: true })
  decisionReason!: string | null;

  @Column({ name: 'reviewed_at', type: 'datetime2', nullable: true })
  reviewedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}
