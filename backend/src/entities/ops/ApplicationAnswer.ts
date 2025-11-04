import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Application } from './Application';

@Entity({ name: 'application_answers' })
export class ApplicationAnswer {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_answer_app')
  @Column({ name: 'application_id', type: 'bigint' })
  applicationId!: string;

  @Column({ name: 'field_key', type: 'varchar', length: 120 })
  fieldKey!: string;

  @Column({ name: 'field_value', type: 'text', nullable: true })
  fieldValue!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @ManyToOne(() => Application, application => application.answers)
  @JoinColumn({ name: 'application_id' })
  application!: Application;
}
