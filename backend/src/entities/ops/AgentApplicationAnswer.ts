import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { AgentApplication } from './AgentApplication';

@Entity('agent_application_answers')
@Index(['applicationId', 'fieldKey'], { unique: true })
export class AgentApplicationAnswer {
  @PrimaryGeneratedColumn('increment')
  id!: number;

  @Column('bigint')
  applicationId!: number;

  @Column('nvarchar', { length: 100 })
  fieldKey!: string;

  @Column('nvarchar', { length: 'MAX' })
  fieldValue!: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  // Relationships
  @ManyToOne(() => AgentApplication, application => application.answers, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'applicationId' })
  application!: AgentApplication;
}
