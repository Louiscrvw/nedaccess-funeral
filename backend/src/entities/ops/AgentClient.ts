import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { User } from './User';

/**
 * @deprecated This entity is deprecated. Client relationships are now tracked via users.onboarded_by_agent_id.
 * This entity is kept for backwards compatibility with existing data but should not be used for new code.
 */
@Entity('agent_clients')
@Index(['agentId', 'clientEmail'], { unique: true })
export class AgentClient {
  @PrimaryGeneratedColumn('increment')
  id!: number;

  @Column('bigint')
  agentId!: number;

  @Column('nvarchar', { length: 200 })
  clientName!: string;

  @Column('nvarchar', { length: 255 })
  clientEmail!: string;

  @Column('nvarchar', { length: 20, nullable: true })
  clientPhone?: string;

  @Column('nvarchar', { length: 100, nullable: true })
  clientIdNumber?: string;

  @Column('nvarchar', { length: 500, nullable: true })
  notes?: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  // Relationships
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agentId' })
  agent!: User;
}
