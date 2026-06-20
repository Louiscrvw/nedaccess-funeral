import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, OneToMany } from 'typeorm';

/**
 * @deprecated ApplicationStatus enum is no longer used
 * Application state is now managed via workflow_instances.current_state
 * Each product defines its own workflow states in workflow JSON files (e.g., PersonalLoan.json)
 * States are product-specific and dynamic (not a fixed enum)
 */
export type ApplicationStatus = 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'CREDIT_DECLINED' | 'CANCELLED';

@Entity({ name: 'applications' })
export class Application {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_app_user')
  @Column({ name: 'user_id', type: 'varchar', length: 64 })
  userId!: string;

  @Index('idx_app_product')
  @Column({ name: 'product_id', type: 'bigint' })
  productId!: string;

  // NOTE: status column has been removed - use workflow_instances.current_state instead
  // Application state is now managed exclusively through the workflow system
  // Each product can define its own states in workflow JSON files

  @Column({ name: 'computed_snapshot', type: 'text', nullable: true })
  computedSnapshot!: string | null;

  @Column({ name: 'api_metadata', type: 'text', nullable: true })
  apiMetadata!: string | null;

  @Index('idx_app_created_by_agent')
  @Column({ name: 'created_by_agent_id', type: 'bigint', nullable: true })
  createdByAgentId!: string | null;

  @Index('idx_app_type')
  @Column({ 
    name: 'application_type', 
    type: 'varchar', 
    length: 10, 
    default: 'USER'
  })
  applicationType!: 'USER' | 'AGENT';

  /** Snapshot of the agent's group at submission time for historical reporting. */
  @Column({ name: 'group_id', type: 'bigint', nullable: true })
  groupId!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @ManyToOne('Product', 'applications')
  @JoinColumn({ name: 'product_id' })
  product!: any;

  @ManyToOne('User', 'agentApplications', { nullable: true })
  @JoinColumn({ name: 'created_by_agent_id' })
  creatingAgent!: any;

  @OneToMany('ApplicationAnswer', 'application')
  answers!: any[];

  @OneToMany('ApplicationSectionAnswer', 'application')
  sectionAnswers!: any[];

  @OneToMany('ApplicationDocument', 'application')
  documents!: any[];
}
