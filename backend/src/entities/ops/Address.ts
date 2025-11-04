import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'addresses' })
export class Address {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_addresses_user_id')
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Index('idx_addresses_type')
  @Column({ name: 'address_type', type: 'nvarchar', length: 20 })
  addressType!: 'POSTAL' | 'RESIDENTIAL';

  @Column({ name: 'unit_number', type: 'nvarchar', length: 50, nullable: true })
  unitNumber!: string | null;

  @Column({ name: 'building_name', type: 'nvarchar', length: 100, nullable: true })
  buildingName!: string | null;

  @Column({ name: 'street_number', type: 'nvarchar', length: 50, nullable: true })
  streetNumber!: string | null;

  @Column({ name: 'street_name', type: 'nvarchar', length: 200, nullable: true })
  streetName!: string | null;

  @Column({ name: 'address_line_1', type: 'nvarchar', length: 200, nullable: true })
  addressLine1!: string | null;

  @Column({ name: 'address_line_2', type: 'nvarchar', length: 200, nullable: true })
  addressLine2!: string | null;

  @Column({ name: 'suburb', type: 'nvarchar', length: 100, nullable: true })
  suburb!: string | null;

  @Column({ name: 'city', type: 'nvarchar', length: 100 })
  city!: string;

  @Column({ name: 'region', type: 'nvarchar', length: 100 })
  region!: string;

  @Column({ name: 'postal_code', type: 'nvarchar', length: 20, nullable: true })
  postalCode!: string | null;

  @Column({ name: 'country', type: 'nvarchar', length: 100 })
  country!: string;

  @Column({ name: 'is_primary', type: 'bit', default: false })
  isPrimary!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

