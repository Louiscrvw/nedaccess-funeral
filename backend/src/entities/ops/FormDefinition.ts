import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, ManyToOne, JoinColumn } from 'typeorm';
import { Product } from './Product';

@Entity({ name: 'form_definitions' })
export class FormDefinition {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_form_product')
  @Column({ name: 'product_id', type: 'bigint' })
  productId!: string;

  @Column({ type: 'int' })
  version!: number;

  @Column({ type: 'varchar', length: 255, nullable: true })
  title!: string | null;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ name: 'json_schema', type: 'text' })
  jsonSchema!: string;

  @Column({ name: 'is_active', type: 'bit', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @ManyToOne(() => Product, product => product.formDefinitions)
  @JoinColumn({ name: 'product_id' })
  product!: Product;
}
