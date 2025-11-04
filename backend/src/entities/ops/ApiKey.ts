import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'api_keys' })
export class ApiKey {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ name: 'name', type: 'nvarchar', length: 255 })
  name!: string;

  @Index('idx_api_keys_key_hash', { unique: true })
  @Column({ name: 'key_hash', type: 'nvarchar', length: 255 })
  keyHash!: string;

  @Column({ name: 'key_prefix', type: 'nvarchar', length: 20 })
  keyPrefix!: string;

  @Column({ name: 'scopes', type: 'nvarchar', length: 'MAX' })
  scopes!: string;

  @Index('idx_api_keys_is_active')
  @Column({ name: 'is_active', type: 'bit', default: true })
  isActive!: boolean;

  @Column({ name: 'last_used_at', type: 'datetime2', nullable: true })
  lastUsedAt!: Date | null;

  @Column({ name: 'expires_at', type: 'datetime2', nullable: true })
  expiresAt!: Date | null;

  @Index('idx_api_keys_created_by')
  @Column({ name: 'created_by', type: 'nvarchar', length: 64, nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;

  @Column({ name: 'revoked_at', type: 'datetime2', nullable: true })
  revokedAt!: Date | null;

  @Column({ name: 'revoked_by', type: 'nvarchar', length: 64, nullable: true })
  revokedBy!: string | null;

  @Column({ name: 'revoked_reason', type: 'nvarchar', length: 'MAX', nullable: true })
  revokedReason!: string | null;

  // Helper methods
  getScopesArray(): string[] {
    try {
      return JSON.parse(this.scopes);
    } catch {
      return [];
    }
  }

  setScopesArray(scopes: string[]): void {
    this.scopes = JSON.stringify(scopes);
  }

  isExpired(): boolean {
    if (!this.expiresAt) return false;
    return new Date() > this.expiresAt;
  }

  isValid(): boolean {
    return this.isActive && !this.revokedAt && !this.isExpired();
  }
}

