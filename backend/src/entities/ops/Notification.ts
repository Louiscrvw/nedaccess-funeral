import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';

@Entity({ name: 'notifications' })
export class Notification {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_notification_user')
  @Column({ name: 'user_id', type: 'varchar', length: 64 })
  userId!: string;

  @Column({ name: 'type', type: 'varchar', length: 50 })
  type!: string;

  @Column({ name: 'title', type: 'varchar', length: 255 })
  title!: string;

  @Column({ name: 'message', type: 'text' })
  message!: string;

  @Column({ name: 'priority', type: 'varchar', length: 20, default: 'NORMAL' })
  priority!: string;

  @Column({ name: 'status', type: 'varchar', length: 20, default: 'PENDING' })
  status!: string;

  @Column({ name: 'scheduled_at', type: 'datetime2', nullable: true })
  scheduledAt!: Date | null;

  @Column({ name: 'sent_at', type: 'datetime2', nullable: true })
  sentAt!: Date | null;

  @Column({ name: 'read_at', type: 'datetime2', nullable: true })
  readAt!: Date | null;

  @Column({ name: 'metadata', type: 'text', nullable: true })
  metadata!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @OneToMany('NotificationDelivery', 'notification')
  deliveries!: any[];
}
