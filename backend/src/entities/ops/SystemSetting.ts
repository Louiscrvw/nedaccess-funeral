import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'system_settings' })
export class SystemSetting {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_system_settings_key', { unique: true })
  @Column({ type: 'nvarchar', length: 100, unique: true })
  setting_key!: string;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  setting_value!: string | null;

  @Column({ type: 'nvarchar', length: 20, default: 'string' })
  value_type!: 'string' | 'number' | 'boolean' | 'json';

  @Column({ type: 'nvarchar', length: 500, nullable: true })
  description!: string | null;

  @Column({ type: 'bit', default: false })
  is_sensitive!: boolean;

  @Index('idx_system_settings_category')
  @Column({ type: 'nvarchar', length: 50, nullable: true })
  category!: string | null;

  @Column({ type: 'nvarchar', length: 255, nullable: true })
  updated_by!: string | null;

  @CreateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  updated_at!: Date;
}
