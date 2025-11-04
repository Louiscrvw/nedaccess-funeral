import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'liveness_verifications' })
export class LivenessVerification {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_liveness_kyc_session', { unique: true })
  @Column({ name: 'kyc_session_id', type: 'bigint' })
  kycSessionId!: string;

  @Column({ name: 'aws_session_id', type: 'nvarchar', length: 240, nullable: true })
  awsSessionId!: string | null;

  @Column({ name: 'status', type: 'nvarchar', length: 40, default: 'IN_PROGRESS' })
  status!: 'SUCCEEDED' | 'FAILED' | 'IN_PROGRESS' | 'EXPIRED';

  @Column({ name: 'confidence_score', type: 'decimal', precision: 5, scale: 2, nullable: true })
  confidenceScore!: number | null;

  @Column({ name: 'confidence_threshold', type: 'decimal', precision: 5, scale: 2, nullable: true })
  confidenceThreshold!: number | null;

  @Column({ name: 'reference_image_s3_key', type: 'nvarchar', length: 500, nullable: true })
  referenceImageS3Key!: string | null;

  @Column({ name: 'selfie_similarity', type: 'decimal', precision: 5, scale: 2, nullable: true })
  selfieSimilarity!: number | null;

  @Column({ name: 'id_front_similarity', type: 'decimal', precision: 5, scale: 2, nullable: true })
  idFrontSimilarity!: number | null;

  @Column({ name: 'liveness_metadata', type: 'nvarchar', length: 'MAX', nullable: true })
  livenessMetadata!: string | null;

  @Column({ name: 'verified_at', type: 'datetime2', nullable: true })
  verifiedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

