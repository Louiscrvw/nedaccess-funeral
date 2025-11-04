import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'contact_details' })
export class ContactDetail {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_contact_details_user_id', { unique: true })
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'mobile_country_code', type: 'nvarchar', length: 10, nullable: true })
  mobileCountryCode!: string | null;

  @Column({ name: 'mobile_number', type: 'nvarchar', length: 40, nullable: true })
  mobileNumber!: string | null;

  @Column({ name: 'email', type: 'nvarchar', length: 255, nullable: true })
  email!: string | null;

  @Column({ name: 'allow_email', type: 'bit', default: false })
  allowEmail!: boolean;

  @Column({ name: 'allow_sms', type: 'bit', default: false })
  allowSms!: boolean;

  @Column({ name: 'allow_phone', type: 'bit', default: false })
  allowPhone!: boolean;

  @Column({ name: 'allow_direct_mail', type: 'bit', default: false })
  allowDirectMail!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

