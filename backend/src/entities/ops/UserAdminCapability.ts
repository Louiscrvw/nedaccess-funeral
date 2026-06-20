import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { User } from './User';
import type { AdminCapability } from '../../constants/adminCapabilities';

@Entity({ name: 'user_admin_capabilities' })
@Index(['userId', 'capabilitySlug'], { unique: true })
export class UserAdminCapability {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'capability_slug', type: 'nvarchar', length: 80 })
  capabilitySlug!: AdminCapability;

  @Column({ name: 'granted_by', type: 'bigint', nullable: true })
  grantedBy!: string | null;

  @CreateDateColumn({ name: 'granted_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  grantedAt!: Date;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user!: User;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'granted_by' })
  grantedByUser!: User | null;
}
