import { Entity, PrimaryColumn, CreateDateColumn, UpdateDateColumn } from 'typeorm';

/**
 * UserProfile entity
 * 
 * Note: Legacy kyc_data and profile_json columns have been removed.
 * All user data is now stored in normalized tables:
 * - identities: Personal identity information from KYC
 * - addresses: Residential and postal addresses
 * - contact_details: Phone, email, communication preferences
 * - employment_details: Employment and income information
 */
@Entity({ name: 'user_profiles' })
export class UserProfile {
  @PrimaryColumn({ name: 'user_id', type: 'bigint' })
  userId!: string;

  @CreateDateColumn({ name: 'created_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime2', default: () => 'GETUTCDATE()' })
  updatedAt!: Date;
}

