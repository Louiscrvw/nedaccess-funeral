import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'income_verifications' })
export class IncomeVerification {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('IX_income_verifications_application_id')
  @Column({ type: 'bigint', nullable: true })
  application_id!: string | null;

  @Index('idx_income_verifications_agent_app_id')
  @Column({ type: 'bigint', nullable: true })
  agent_application_id!: string | null;

  @Column({ type: 'bigint', nullable: true })
  document_ocr_id!: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  income_type!: string | null;

  @Column({ type: 'decimal', precision: 18, scale: 2, nullable: true })
  declared_income!: number | null;

  @Column({ type: 'decimal', precision: 18, scale: 2, nullable: true })
  extracted_average!: number | null;

  @Column({ type: 'decimal', precision: 5, scale: 2, nullable: true })
  variance_percent!: number | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  monthly_credits!: string | null;

  @Column({ type: 'nvarchar', length: 50, nullable: true })
  detected_bank!: string | null;

  @Column({ type: 'nvarchar', length: 20, nullable: true })
  name_match_status!: string | null;

  @Column({ type: 'nvarchar', length: 200, nullable: true })
  declared_name!: string | null;

  @Column({ type: 'nvarchar', length: 200, nullable: true })
  extracted_name!: string | null;

  @Index('IX_income_verifications_status')
  @Column({ type: 'nvarchar', length: 20, default: 'PENDING' })
  status!: string;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  flags!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  raw_table_data!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  all_transactions!: string | null;

  @Column({ type: 'int', nullable: true, default: 0 })
  unpaid_debit_order_count!: number | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  unpaid_debit_orders!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  calculation_metadata!: string | null;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  review_notes!: string | null;

  @Column({ type: 'bigint', nullable: true })
  reviewed_by!: string | null;

  @Column({ type: 'datetime2', nullable: true })
  reviewed_at!: Date | null;

  @CreateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'datetime2', default: () => 'GETUTCDATE()' })
  updated_at!: Date;
}
