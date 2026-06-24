import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn, OneToMany } from 'typeorm';
import { FormDefinition } from './FormDefinition';
import { Application } from './Application';

@Entity({ name: 'products' })
export class Product {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_products_key_slug')
  @Column({ name: 'key_slug', type: 'varchar', length: 120, unique: true })
  keySlug!: string;

  @Column({ type: 'varchar', length: 160 })
  name!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ name: 'short_description', type: 'varchar', length: 500, nullable: true })
  shortDescription!: string | null;

  @Column({ name: 'show_in_listing', type: 'bit', default: true })
  showInListing!: boolean;

  @Column({ name: 'category', type: 'varchar', length: 40, nullable: true })
  category!: string | null;

  @Column({ name: 'target_audience', type: 'varchar', length: 20, default: 'both' })
  targetAudience!: string;

  @Column({ name: 'is_active', type: 'bit', default: true })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  // Relations
  @OneToMany(() => FormDefinition, form => form.product)
  formDefinitions!: FormDefinition[];

  @OneToMany(() => Application, application => application.product)
  applications!: Application[];
}
