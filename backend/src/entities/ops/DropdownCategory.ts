import { Entity, PrimaryColumn, Column } from 'typeorm';

/**
 * Declares an entire dropdown category (e.g. "bank_branch") and, optionally, that it
 * cascades from another category (e.g. bank_branch cascades from bank_name).
 *
 * This is distinct from DropdownValue.parentCategory/parentValue, which link one
 * specific value row to a specific parent value row within a cascading pair.
 */
@Entity({ name: 'dropdown_categories' })
export class DropdownCategory {
  @PrimaryColumn({ name: 'category_key', type: 'varchar', length: 120 })
  categoryKey!: string;

  @Column({ type: 'varchar', length: 200 })
  label!: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  description?: string | null;

  @Column({ name: 'parent_category', type: 'varchar', length: 120, nullable: true })
  parentCategory?: string | null;

  @Column({ name: 'created_at', type: 'datetime2', default: () => 'SYSUTCDATETIME()' })
  createdAt!: Date;

  @Column({ name: 'updated_at', type: 'datetime2', default: () => 'SYSUTCDATETIME()' })
  updatedAt!: Date;

  @Column({ name: 'created_by', type: 'varchar', length: 100, nullable: true })
  createdBy?: string | null;

  @Column({ name: 'updated_by', type: 'varchar', length: 100, nullable: true })
  updatedBy?: string | null;
}
