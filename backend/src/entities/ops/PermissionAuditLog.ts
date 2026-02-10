import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { User } from './User';

@Entity('permission_audit_log')
export class PermissionAuditLog {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'nvarchar', length: 50 })
  action!: string;

  @Column({ type: 'nvarchar', length: 50, name: 'entity_type' })
  entityType!: string;

  @Column({ type: 'bigint', name: 'entity_id' })
  entityId!: string;

  @Column({ type: 'bigint', name: 'user_id' })
  userId!: string;

  @Column({ type: 'bigint', name: 'performed_by', nullable: true })
  performedBy!: string | null;

  @CreateDateColumn({ type: 'datetime2', name: 'performed_at' })
  performedAt!: Date;

  @Column({ type: 'nvarchar', length: 50, name: 'ip_address', nullable: true })
  ipAddress!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  details!: string | null;

  // Relations
  @ManyToOne(() => User, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => User, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'performed_by' })
  performer!: User | null;
}
