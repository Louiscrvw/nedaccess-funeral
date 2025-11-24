import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, OneToMany, Index } from 'typeorm';
import { User } from './User';
import { AgentClient } from './AgentClient';
import { Product } from './Product';
import { AgentFormDefinition } from './AgentFormDefinition';
import { AgentApplicationAnswer } from './AgentApplicationAnswer';

@Entity('agent_applications')
@Index(['agentId', 'createdAt'])
@Index(['clientId', 'status'])
export class AgentApplication {
  @PrimaryGeneratedColumn('increment')
  id!: number;

  @Column('bigint')
  agentId!: number;

  @Column('bigint')
  clientId!: number;

  @Column('bigint')
  productId!: number;

  @Column('bigint')
  formDefinitionId!: number;

  @Column('nvarchar', { length: 20, default: 'DRAFT' })
  status!: string; // DRAFT, SUBMITTED, APPROVED, REJECTED

  @Column('datetime2', { nullable: true })
  submittedAt?: Date;

  @Column('nvarchar', { length: 1000, nullable: true })
  rejectionReason?: string;

  @Column('nvarchar', { length: 500, nullable: true })
  notes?: string;

  @Column('text', { nullable: true })
  apiMetadata?: string | null;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  // Relationships
  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'agentId' })
  agent!: User;

  @ManyToOne(() => AgentClient, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'clientId' })
  client!: AgentClient;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product!: Product;

  @ManyToOne(() => AgentFormDefinition, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'formDefinitionId' })
  formDefinition!: AgentFormDefinition;

  @OneToMany(() => AgentApplicationAnswer, answer => answer.application, { cascade: true })
  answers!: AgentApplicationAnswer[];
}
