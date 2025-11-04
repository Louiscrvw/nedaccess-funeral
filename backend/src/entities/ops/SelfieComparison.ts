import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';

@Entity({ name: 'selfie_comparisons' })
export class SelfieComparison {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_selfie_session_comp')
  @Column({ type: 'bigint' })
  kyc_session_id!: string;

  @Column({ type: 'varchar', length: 20 })
  compared_to!: 'id_front' | 'id_back' | 'id_hold';

  @Column({ type: 'decimal', precision: 5, scale: 2 }) similarity!: string;
  @Column({ type: 'decimal', precision: 5, scale: 2 }) threshold!: string;
  @Column({ type: 'bit' }) passed!: boolean;
  @Column({ type: 'simple-json', nullable: true }) quality!: Record<string, unknown> | null;
}


