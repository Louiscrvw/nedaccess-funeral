import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Application } from './Application';

@Entity({ name: 'application_section_answers' })
export class ApplicationSectionAnswer {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_section_app')
  @Column({ name: 'application_id', type: 'bigint' })
  applicationId!: string;

  @Column({ name: 'section_key', type: 'varchar', length: 120 })
  sectionKey!: string;

  @Column({ name: 'section_data', type: 'text' })
  sectionData!: string;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @ManyToOne(() => Application, application => application.sectionAnswers)
  @JoinColumn({ name: 'application_id' })
  application!: Application;
}
