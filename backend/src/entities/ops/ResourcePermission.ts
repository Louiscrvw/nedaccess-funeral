import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { User } from './User';
import { Permission } from './Permission';

@Entity('resource_permissions')
export class ResourcePermission {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'bigint', name: 'user_id' })
  userId!: string;

  @Column({ type: 'nvarchar', length: 50, name: 'resource_type' })
  resourceType!: string;

  @Column({ type: 'bigint', name: 'resource_id' })
  resourceId!: string;

  @Column({ type: 'bigint', name: 'permission_id' })
  permissionId!: string;

  @Column({ type: 'bigint', name: 'granted_by', nullable: true })
  grantedBy!: string | null;

  @CreateDateColumn({ type: 'datetime2', name: 'granted_at' })
  grantedAt!: Date;

  @Column({ type: 'datetime2', name: 'expires_at', nullable: true })
  expiresAt!: Date | null;

  // Relations
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => Permission, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'permission_id' })
  permission!: Permission;

  @ManyToOne(() => User, { onDelete: 'NO ACTION' })
  @JoinColumn({ name: 'granted_by' })
  grantedByUser!: User | null;
}
