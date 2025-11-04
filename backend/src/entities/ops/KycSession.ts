import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'kyc_sessions' })
export class KycSession {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_kyc_sessions_user_id')
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Index('idx_kyc_sessions_session_id', { unique: true, where: 'session_id IS NOT NULL' })
  @Column({ name: 'session_id', type: 'nvarchar', length: 240, nullable: true })
  sessionId!: string | null;

  @Column({ name: 'kind', type: 'nvarchar', length: 20, default: 'KYC' })
  kind!: 'KYC' | 'LIVENESS';

  @Column({ name: 'document_type', type: 'nvarchar', length: 50, nullable: true, default: 'ID_CARD' })
  documentType!: 'ID_CARD' | 'PASSPORT' | 'DRIVER_LICENCE' | null;

  @Index('idx_kyc_sessions_status')
  @Column({ name: 'status', type: 'nvarchar', length: 40, default: 'CREATED' })
  status!: 'CREATED' | 'PROCESSING' | 'PASSED' | 'FAILED' | 'PENDING_REVIEW' | 'EXPIRED';

  @Column({ name: 'selfie_doc_id', type: 'bigint', nullable: true })
  selfieDocId!: string | null;

  @Column({ name: 'id_front_doc_id', type: 'bigint', nullable: true })
  idFrontDocId!: string | null;

  @Column({ name: 'id_back_doc_id', type: 'bigint', nullable: true })
  idBackDocId!: string | null;

  @Column({ name: 'id_hold_doc_id', type: 'bigint', nullable: true })
  idHoldDocId!: string | null;

  @Column({ name: 'verification_method', type: 'nvarchar', length: 50, nullable: true })
  verificationMethod!: 'AWS_AUTOMATED' | 'AGENT_MANUAL' | null;

  @Column({ name: 'agent_verified_by', type: 'bigint', nullable: true })
  agentVerifiedBy!: string | null;

  @Column({ name: 'expires_at', type: 'datetime2', nullable: true })
  expiresAt!: Date | null;

  @Column({ name: 'processed_at', type: 'datetime2', nullable: true })
  processedAt!: Date | null;

  @Column({ name: 'notes', type: 'nvarchar', length: 2000, nullable: true })
  notes!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}
