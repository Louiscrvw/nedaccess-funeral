import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'email_credentials' })
export class EmailCredentials {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'name', type: 'varchar', length: 255, unique: true })
  name!: string;

  @Column({ name: 'api_key', type: 'varchar', length: 512 })
  apiKey!: string; // Encrypted with sealSecret()

  @Column({ name: 'from_email', type: 'varchar', length: 255 })
  fromEmail!: string;

  @Column({ name: 'from_name', type: 'varchar', length: 255 })
  fromName!: string;

  @Column({ name: 'provider', type: 'varchar', length: 50, default: 'sendgrid' })
  provider!: string;

  @Column({ name: 'is_active', type: 'bit', default: false })
  isActive!: boolean;

  @Column({ name: 'validated_at', type: 'datetime2', nullable: true })
  validatedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

