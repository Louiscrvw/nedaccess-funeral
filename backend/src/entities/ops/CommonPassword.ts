import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn } from 'typeorm';

@Entity({ name: 'common_passwords' })
export class CommonPassword {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('IX_common_passwords_password_text')
  @Column({ name: 'password_text', type: 'varchar', length: 255 })
  passwordText!: string;

  @Index('idx_common_passwords_length')
  @Column({ name: 'password_length', type: 'int' })
  passwordLength!: number;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;
}
