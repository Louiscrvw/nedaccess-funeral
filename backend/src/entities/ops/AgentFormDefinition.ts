import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn, Index } from 'typeorm';
import { Product } from './Product';

@Entity('agent_form_definitions')
@Index(['productId', 'version'], { unique: true })
@Index(['isActive'])
export class AgentFormDefinition {
  @PrimaryGeneratedColumn('increment')
  id!: number;

  @Column('bigint')
  productId!: number;

  @Column('int', { default: 1 })
  version!: number;

  @Column('nvarchar', { length: 'MAX' })
  jsonSchema!: string;

  @Column('bit', { default: true })
  isActive!: boolean;

  @Column('nvarchar', { length: 200, nullable: true })
  title?: string;

  @Column('nvarchar', { length: 1000, nullable: true })
  description?: string;

  @CreateDateColumn()
  createdAt!: Date;

  @UpdateDateColumn()
  updatedAt!: Date;

  // Relationships
  @ManyToOne(() => Product, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'productId' })
  product!: Product;
}
