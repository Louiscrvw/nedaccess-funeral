import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { KycSession } from './KycSession';
import { User } from './User';

@Entity({ name: 'risk_events' })
export class RiskEvent {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_risk_events_session')
  @Column({ name: 'kyc_session_id', type: 'bigint' })
  kycSessionId!: string;

  @ManyToOne(() => KycSession, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'kyc_session_id' })
  kycSession?: KycSession;

  @Column({ name: 'event_type', type: 'nvarchar', length: 50 })
  eventType!: string;

  @Index('idx_risk_events_risk_level')
  @Column({ name: 'risk_level', type: 'nvarchar', length: 20 })
  riskLevel!: string;

  @Column({ name: 'risk_score', type: 'decimal', precision: 5, scale: 2, nullable: true })
  riskScore!: number | null;

  @Column({ name: 'description', type: 'nvarchar', length: 'MAX', nullable: true })
  description!: string | null;

  @Column({ name: 'source', type: 'nvarchar', length: 100, nullable: true })
  source!: string | null;

  @Column({ name: 'metadata', type: 'nvarchar', length: 'MAX', nullable: true })
  metadata!: string | null;

  @Index('idx_risk_events_resolved')
  @Column({ name: 'resolved', type: 'bit', default: false })
  resolved!: boolean;

  @Column({ name: 'resolved_at', type: 'datetime2', nullable: true })
  resolvedAt!: Date | null;

  @Column({ name: 'resolved_by', type: 'bigint', nullable: true })
  resolvedBy!: string | null;

  @ManyToOne(() => User, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'resolved_by' })
  resolver?: User;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;
}
