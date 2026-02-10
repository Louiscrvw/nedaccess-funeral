import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from 'typeorm';

@Entity('permissions')
export class Permission {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Column({ type: 'nvarchar', length: 100, unique: true })
  key!: string;

  @Column({ type: 'nvarchar', length: 200 })
  name!: string;

  @Column({ type: 'nvarchar', length: 500, nullable: true })
  description!: string | null;

  @Column({ type: 'nvarchar', length: 50, nullable: true, name: 'resource_type' })
  resourceType!: string | null;

  @Column({ type: 'nvarchar', length: 50 })
  action!: string;

  @CreateDateColumn({ type: 'datetime2', name: 'created_at' })
  createdAt!: Date;
}
