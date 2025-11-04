import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { WorkflowInstance } from './WorkflowInstance';

@Entity({ name: 'workflow_events' })
export class WorkflowEvent {
  @PrimaryGeneratedColumn({ type: 'int' })
  id!: number;

  @Column({ name: 'workflow_instance_id', type: 'int' })
  workflowInstanceId!: number;

  @ManyToOne(() => WorkflowInstance, (i) => i.events, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workflow_instance_id' })
  instance!: WorkflowInstance;

  @Column({ name: 'from_state', type: 'nvarchar', length: 50 })
  fromState!: string;

  @Column({ name: 'to_state', type: 'nvarchar', length: 50 })
  toState!: string;

  @Column({ name: 'action', type: 'nvarchar', length: 50, nullable: true })
  action!: string | null;

  @Column({ name: 'actor_id', type: 'nvarchar', length: 255, nullable: true })
  actorId!: string | null;

  @Column({ name: 'actor_roles_json', type: 'text', nullable: true })
  actorRolesJson!: string | null;

  @Column({ name: 'snapshot_json', type: 'text', nullable: true })
  snapshotJson!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;
}


