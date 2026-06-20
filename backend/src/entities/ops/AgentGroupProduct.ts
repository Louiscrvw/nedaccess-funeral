import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { AgentGroup } from './AgentGroup';
import { Product } from './Product';

@Entity({ name: 'agent_group_products' })
@Index(['groupId', 'productId'], { unique: true })
export class AgentGroupProduct {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'group_id', type: 'bigint' })
  groupId!: string;

  @Column({ name: 'product_id', type: 'bigint' })
  productId!: string;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @ManyToOne(() => AgentGroup, (group) => group.groupProducts, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'group_id' })
  group!: AgentGroup;

  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product!: Product;
}
