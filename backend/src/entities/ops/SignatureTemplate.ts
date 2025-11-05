import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn, Index } from 'typeorm';

@Entity({ name: 'signature_templates' })
@Index('idx_signature_templates_product', ['productKey', 'isActive'])
@Index('uq_product_template', ['productKey', 'templateKey'], { unique: true })
export class SignatureTemplate {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'product_key', type: 'varchar', length: 50 })
  productKey!: string;

  @Column({ name: 'template_key', type: 'varchar', length: 50 })
  templateKey!: string;

  @Column({ name: 'doc_key', type: 'varchar', length: 50 })
  docKey!: string;

  @Column({ name: 'template_html', type: 'text' })
  templateHtml!: string;

  @Column({ name: 'required_fields', type: 'text', nullable: true })
  requiredFields!: string | null;

  @Column({ name: 'is_active', type: 'bit', default: () => '1' })
  isActive!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

