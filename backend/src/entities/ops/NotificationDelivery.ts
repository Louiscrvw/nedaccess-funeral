import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Notification } from './Notification';

@Entity({ name: 'notification_deliveries' })
export class NotificationDelivery {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_delivery_notification')
  @Column({ name: 'notification_id', type: 'bigint' })
  notificationId!: string;

  @Column({ name: 'delivery_method', type: 'varchar', length: 50 })
  deliveryMethod!: string;

  @Column({ name: 'delivery_address', type: 'varchar', length: 255 })
  deliveryAddress!: string;

  @Column({ name: 'status', type: 'varchar', length: 20, default: 'PENDING' })
  status!: string;

  @Column({ name: 'attempts', type: 'int', default: 0 })
  attempts!: number;

  @Column({ name: 'max_attempts', type: 'int', default: 3 })
  maxAttempts!: number;

  @Column({ name: 'last_attempt_at', type: 'datetime2', nullable: true })
  lastAttemptAt!: Date | null;

  @Column({ name: 'delivered_at', type: 'datetime2', nullable: true })
  deliveredAt!: Date | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage!: string | null;

  @Column({ name: 'external_id', type: 'varchar', length: 255, nullable: true })
  externalId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @ManyToOne(() => Notification, notification => notification.deliveries)
  @JoinColumn({ name: 'notification_id' })
  notification!: Notification;
}
