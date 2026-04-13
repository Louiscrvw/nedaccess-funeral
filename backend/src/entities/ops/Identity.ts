import { Entity, PrimaryGeneratedColumn, Column, Index, CreateDateColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'identities' })
export class Identity {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id!: string;

  @Index('idx_identities_user_id', { unique: true })
  @Column({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @Index('idx_identities_kyc_session')
  @Column({ name: 'kyc_session_id', type: 'bigint', nullable: true })
  kycSessionId!: string | null;

  @Column({ name: 'title', type: 'nvarchar', length: 20, nullable: true })
  title!: string | null;

  @Column({ name: 'first_name', type: 'nvarchar', length: 160, nullable: true })
  firstName!: string | null;

  @Column({ name: 'middle_name', type: 'nvarchar', length: 160, nullable: true })
  middleName!: string | null;

  @Column({ name: 'last_name', type: 'nvarchar', length: 160, nullable: true })
  lastName!: string | null;

  @Column({ name: 'date_of_birth', type: 'date', nullable: true })
  dateOfBirth!: string | null;

  @Column({ name: 'sex', type: 'nvarchar', length: 20, nullable: true })
  sex!: string | null;

  @Column({ name: 'nationality', type: 'nvarchar', length: 100, nullable: true })
  nationality!: string | null;

  @Column({ name: 'place_of_birth', type: 'nvarchar', length: 200, nullable: true })
  placeOfBirth!: string | null;

  @Column({ name: 'country_of_birth', type: 'nvarchar', length: 100, nullable: true })
  countryOfBirth!: string | null;

  @Column({ name: 'residence_status', type: 'nvarchar', length: 50, nullable: true })
  residenceStatus!: string | null;

  @Column({ name: 'marital_status', type: 'nvarchar', length: 50, nullable: true })
  maritalStatus!: string | null;

  // Spouse details (for married in community of property)
  @Column({ name: 'married_in_community_of_property', type: 'bit', nullable: true })
  marriedInCommunityOfProperty!: boolean | null;

  @Column({ name: 'spouse_first_name', type: 'nvarchar', length: 160, nullable: true })
  spouseFirstName!: string | null;

  @Column({ name: 'spouse_last_name', type: 'nvarchar', length: 160, nullable: true })
  spouseLastName!: string | null;

  @Column({ name: 'spouse_id_number', type: 'nvarchar', length: 64, nullable: true })
  spouseIdNumber!: string | null;

  @Column({ name: 'spouse_date_of_birth', type: 'date', nullable: true })
  spouseDateOfBirth!: string | null;

  // Qualification Level
  @Column({ name: 'qualification_level', type: 'nvarchar', length: 50, nullable: true })
  qualificationLevel!: string | null;

  // Compliance fields
  @Column({ name: 'has_multiple_citizenships', type: 'bit', nullable: true })
  hasMultipleCitizenships!: boolean | null;

  @Column({ name: 'is_us_citizen', type: 'bit', nullable: true })
  isUsCitizen!: boolean | null;

  @Column({ name: 'has_foreign_tax_obligations', type: 'bit', nullable: true })
  hasForeignTaxObligations!: boolean | null;

  @Column({ name: 'compliance_details', type: 'nvarchar', length: 1000, nullable: true })
  complianceDetails!: string | null;

  @Column({ name: 'id_type', type: 'nvarchar', length: 50, nullable: true })
  idType!: string | null;

  @Index('idx_identities_id_number', { unique: true, where: 'id_number IS NOT NULL' })
  @Column({ name: 'id_number', type: 'nvarchar', length: 64, nullable: true })
  idNumber!: string | null;

  @Index('IX_identities_cis_number', { where: 'cis_number IS NOT NULL' })
  @Column({ name: 'cis_number', type: 'nvarchar', length: 50, nullable: true })
  cisNumber!: string | null;

  // Passport specific fields
  @Column({ name: 'passport_issue_date', type: 'date', nullable: true })
  passportIssueDate!: string | null;

  @Column({ name: 'passport_expiry_date', type: 'date', nullable: true })
  passportExpiryDate!: string | null;

  @Column({ name: 'passport_issue_place', type: 'nvarchar', length: 200, nullable: true })
  passportIssuePlace!: string | null;

  @Column({ name: 'passport_issue_country', type: 'nvarchar', length: 100, nullable: true })
  passportIssueCountry!: string | null;

  // Verification tracking
  @Column({ name: 'verification_source', type: 'nvarchar', length: 20, nullable: true })
  verificationSource!: 'AWS' | 'AGENT' | null;

  @Column({ name: 'verified_at', type: 'datetime2', nullable: true })
  verifiedAt!: Date | null;

  @Column({ name: 'verified_by_agent_id', type: 'bigint', nullable: true })
  verifiedByAgentId!: string | null;

  @Column({ name: 'confidence_score', type: 'decimal', precision: 5, scale: 2, nullable: true })
  confidenceScore!: number | null;

  @Column({ name: 'extracted_data_json', type: 'text', nullable: true })
  extractedDataJson!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}
