import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'users' })
export class User {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_users_email')
  @Column({ type: 'varchar', length: 255, unique: true })
  email!: string;

  @Index('idx_users_username')
  @Column({ type: 'varchar', length: 80, nullable: true })
  username!: string | null;

  @Column({ name: 'password_hash', type: 'varchar', length: 255 })
  passwordHash!: string;

  @Column({ type: 'varchar', length: 500 })
  roles!: string;

  @Column({ name: 'paytoday_user_id', type: 'varchar', length: 255, nullable: true })
  paytodayUserId!: string | null;

  @Column({ name: 'paytoday_realm', type: 'varchar', length: 100, nullable: true })
  paytodayRealm!: string | null;

  @Column({ name: 'email_verified_at', type: 'datetime2', nullable: true })
  emailVerifiedAt!: Date | null;

  @Column({ name: 'cell_phone', type: 'varchar', length: 20, nullable: true })
  cellPhone!: string | null;

  @Column({ name: 'kyc_status', type: 'varchar', length: 20, default: 'NONE' })
  kycStatus!: string; // NONE, PENDING, PASSED, FAILED

  @Column({ name: 'kyc_passed_at', type: 'datetime2', nullable: true })
  kycPassedAt!: Date | null;

  @Column({ name: 'kyc_valid_until', type: 'datetime2', nullable: true })
  kycValidUntil!: Date | null;

  @Column({ name: 'last_kyc_session_id', type: 'bigint', nullable: true })
  lastKycSessionId!: string | null;

  @Column({ name: 'created_by_agent', type: 'bit', default: false })
  createdByAgent!: boolean;

  @Column({ name: 'onboarded_by_agent_id', type: 'bigint', nullable: true })
  onboardedByAgentId!: string | null;

  @Index('idx_users_agent_number', { unique: true })
  @Column({ name: 'agent_number', type: 'varchar', length: 50, nullable: true })
  agentNumber!: string | null;

  @Column({ name: 'first_name', type: 'nvarchar', length: 320, nullable: true })
  firstName!: string | null;

  @Column({ name: 'last_name', type: 'nvarchar', length: 320, nullable: true })
  lastName!: string | null;

  // Denormalized copy of identities.id_number — set at insert time by insertUserForAgent.
  // The authoritative source is identities.id_number; this column exists for fast lookups
  // and reports without joining to identities.
  @Column({ name: 'id_number', type: 'varchar', length: 100, nullable: true })
  idNumber!: string | null;

  @Column({ name: 'disabled_at', type: 'datetime2', nullable: true })
  disabledAt!: Date | null;

  @Column({ name: 'group_id', type: 'bigint', nullable: true })
  groupId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}
