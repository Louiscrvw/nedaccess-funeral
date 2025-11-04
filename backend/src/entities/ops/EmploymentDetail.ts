import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'employment_details' })
export class EmploymentDetail {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_employment_details_user_id', { unique: true })
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Column({ name: 'employment_status', type: 'nvarchar', length: 50, nullable: true })
  employmentStatus!: string | null;

  @Column({ name: 'occupation', type: 'nvarchar', length: 200, nullable: true })
  occupation!: string | null;

  @Column({ name: 'employer_name', type: 'nvarchar', length: 200, nullable: true })
  employerName!: string | null;

  @Column({ name: 'income_frequency', type: 'nvarchar', length: 20, nullable: true })
  incomeFrequency!: string | null;

  @Column({ name: 'total_monthly_income', type: 'decimal', precision: 18, scale: 2, nullable: true })
  totalMonthlyIncome!: number | null;

  @Column({ name: 'married_in_community_of_property', type: 'bit', default: false })
  marriedInCommunityOfProperty!: boolean;

  @Column({ name: 'srcfunds_salary', type: 'bit', default: false })
  srcfundsSalary!: boolean;

  @Column({ name: 'srcfunds_business', type: 'bit', default: false })
  srcfundsBusiness!: boolean;

  @Column({ name: 'srcfunds_investment', type: 'bit', default: false })
  srcfundsInvestment!: boolean;

  @Column({ name: 'srcfunds_pension', type: 'bit', default: false })
  srcfundsPension!: boolean;

  @Column({ name: 'srcfunds_other', type: 'bit', default: false })
  srcfundsOther!: boolean;

  @Column({ name: 'srcfunds_other_description', type: 'nvarchar', length: 500, nullable: true })
  srcfundsOtherDescription!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

