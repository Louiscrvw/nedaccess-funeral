import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity({ name: 'dropdown_values' })
@Index('idx_dropdown_values_cat', ['category', 'sortOrder'])
@Index('uq_dropdown_category_value', ['category', 'value'], { unique: true })
@Index('idx_dropdown_parent', ['parentCategory', 'parentValue'])
export class DropdownValue {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'varchar', length: 120 })
  category!: string;

  @Column({ type: 'varchar', length: 120 })
  value!: string;

  @Column({ type: 'varchar', length: 160 })
  label!: string;

  @Column({ name: 'is_active', type: 'bit', default: () => '1' })
  isActive!: boolean;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder!: number;

  @Column({ name: 'parent_category', type: 'varchar', length: 120, nullable: true })
  parentCategory?: string | null;

  @Column({ name: 'parent_value', type: 'varchar', length: 120, nullable: true })
  parentValue?: string | null;
}
