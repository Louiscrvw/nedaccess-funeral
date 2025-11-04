import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { WorkflowEvent } from './WorkflowEvent';

@Entity({ name: 'workflow_instances' })
export class WorkflowInstance {
  @PrimaryGeneratedColumn({ type: 'int' })
  id!: number;

  @Column({ name: 'product_key', type: 'nvarchar', length: 100 })
  productKey!: string;

  @Column({ name: 'application_id', type: 'int', nullable: true })
  applicationId!: number | null;

  @Column({ name: 'user_id', type: 'nvarchar', length: 255, nullable: true })
  userId!: string | null;

  @Column({ name: 'current_state', type: 'nvarchar', length: 50 })
  currentState!: string;

  @Column({ name: 'context_json', type: 'text', nullable: true })
  contextJson!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  @OneToMany(() => WorkflowEvent, (e) => e.instance)
  events!: WorkflowEvent[];
}


