import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { AgentGroupProduct } from './AgentGroupProduct';

@Entity({ name: 'agent_groups' })
export class AgentGroup {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'nvarchar', length: 160, unique: true })
  name!: string;

  @Column({ type: 'nvarchar', length: 1000, nullable: true })
  description!: string | null;

  @Column({ name: 'is_active', type: 'bit', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  @OneToMany(() => AgentGroupProduct, (agp) => agp.group)
  groupProducts!: AgentGroupProduct[];
}
