import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, OneToMany } from 'typeorm';

export type ApplicationStatus = 'DRAFT' | 'SUBMITTED' | 'UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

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

  @Index('idx_app_status')
  @Column({ 
    type: 'varchar', 
    length: 20, 
    default: 'DRAFT',
    enum: ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'CANCELLED']
  })
  status!: ApplicationStatus;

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
