import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, Index } from 'typeorm';

@Entity({ name: 'sso_codes' })
@Index('idx_sso_codes_expires_at', ['expiresAt'])
export class SSOCode {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_sso_codes_code', { unique: true })
  @Column({ name: 'code', type: 'nvarchar', length: 36 })
  code!: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'expires_at', type: 'datetime2' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;
}
