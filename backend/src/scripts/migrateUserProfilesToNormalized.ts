/**
 * @deprecated This migration script is no longer needed
 * 
 * Migration Script: user_profiles.kyc_data → Normalized Tables
 * 
 * This script migrates data from the legacy user_profiles.kyc_data JSON column
 * to the proper normalized tables: identities, contact_details, addresses, employment_details.
 * 
 * DEPRECATION NOTICE:
 * - The kyc_data column has been removed (migration 20251104000001-RemoveKycDataColumn)
 * - KYC extraction now saves directly to normalized tables (see src/services/kyc.ts)
 * - For a clean start, use: yarn cleanup:users
 * 
 * This script is kept for historical reference only.
 * 
 * Run with: yarn ts-node src/scripts/migrateUserProfilesToNormalized.ts
 */

import 'dotenv/config';
import { AppDataSource } from '../config/typeorm.ops';
import { createOrUpdateIdentity } from '../services/identityService';
import { upsertContactDetails } from '../services/contactService';
import { upsertAddress } from '../services/addressService';

interface KycDataLegacy {
  // Identity fields (various naming conventions used in legacy data)
  title?: string;
  firstName?: string;
  first_name?: string;
  first_names?: string;
  middleName?: string;
  middle_name?: string;
  lastName?: string;
  last_name?: string;
  surname?: string;
  dateOfBirth?: string;
  date_of_birth?: string;
  dob?: string;
  sex?: string;
  gender?: string;
  nationality?: string;
  country?: string;
  idType?: string;
  id_type?: string;
  idNumber?: string;
  id_number?: string;
  
  // Contact fields
  mobileCountryCode?: string;
  mobile_country_code?: string;
  mobileNumber?: string;
  mobile_number?: string;
  cellphone_number?: string;
  phone?: string;
  email?: string;
  
  // Address fields
  address?: string;
  addressLine1?: string;
  address_line_1?: string;
  addressLine2?: string;
  address_line_2?: string;
  street?: string;
  suburb?: string;
  city?: string;
  region?: string;
  postalCode?: string;
  postal_code?: string;
  
  // Employment fields
  employmentStatus?: string;
  employment_status?: string;
  occupation?: string;
  employerName?: string;
  employer_name?: string;
  monthlyIncome?: number;
  monthly_income?: number;
  totalMonthlyIncome?: number;
  
  // Other fields that might exist
  [key: string]: any;
}

async function migrateUserProfilesToNormalized() {
  try {
    console.log('🔄 Starting migration from user_profiles to normalized tables...\n');

    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }

    // Get all user profiles with kyc_data
    const profiles = await AppDataSource.query(
      'SELECT user_id, kyc_data, created_at FROM user_profiles WHERE kyc_data IS NOT NULL'
    );

    console.log(`📊 Found ${profiles.length} user profiles with KYC data\n`);

    let migratedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;

    for (const profile of profiles) {
      try {
        const userId = String(profile.user_id);
        let kycData: KycDataLegacy = {};

        // Parse JSON data
        try {
          kycData = JSON.parse(profile.kyc_data);
        } catch (parseErr) {
          console.error(`❌ Failed to parse kyc_data for user ${userId}:`, parseErr);
          errorCount++;
          continue;
        }

        console.log(`\n👤 Migrating user ${userId}...`);

        // Check if user already has data in normalized tables
        const [existingIdentity] = await AppDataSource.query(
          'SELECT TOP 1 id FROM identities WHERE user_id=@0',
          [userId]
        );

        if (existingIdentity) {
          console.log(`   ⏭️  User ${userId} already has normalized data, skipping`);
          skippedCount++;
          continue;
        }

        let hasData = false;

        // ===== MIGRATE IDENTITY DATA =====
        const firstName = kycData.firstName || kycData.first_name || kycData.first_names || null;
        const lastName = kycData.lastName || kycData.last_name || kycData.surname || null;
        const dateOfBirth = kycData.dateOfBirth || kycData.date_of_birth || kycData.dob || null;
        const sex = kycData.sex || kycData.gender || null;
        const nationality = kycData.nationality || kycData.country || null;
        const idType = kycData.idType || kycData.id_type || null;
        const idNumber = kycData.idNumber || kycData.id_number || null;

        if (firstName || lastName || idNumber) {
          const identityData: any = {};
          if (kycData.title && kycData.title !== undefined) identityData.title = kycData.title;
          if (firstName && firstName !== undefined) identityData.firstName = firstName;
          const middleName = kycData.middleName || kycData.middle_name;
          if (middleName && middleName !== undefined) identityData.middleName = middleName;
          if (lastName && lastName !== undefined) identityData.lastName = lastName;
          if (dateOfBirth && dateOfBirth !== undefined) identityData.dateOfBirth = dateOfBirth;
          if (sex && sex !== undefined) identityData.sex = sex;
          if (nationality && nationality !== undefined) identityData.nationality = nationality;
          if (idType && idType !== undefined) identityData.idType = idType;
          if (idNumber && idNumber !== undefined) identityData.idNumber = idNumber;
          
          await createOrUpdateIdentity(
            userId,
            identityData,
            null,
            {
              verificationSource: 'AGENT', // Migrated data
              verifiedAt: profile.created_at || new Date(),
            }
          );
          console.log(`   ✅ Migrated identity data`);
          hasData = true;
        }

        // ===== MIGRATE CONTACT DATA =====
        const mobileNumber = kycData.mobileNumber || kycData.mobile_number || kycData.cellphone_number || kycData.phone || null;
        const email = kycData.email || null;

        if (mobileNumber || email) {
          const contactData: any = {
            mobileCountryCode: kycData.mobileCountryCode || kycData.mobile_country_code || '+264',
            allowEmail: kycData.allowEmail !== false,
            allowSms: kycData.allowSms !== false,
            allowPhone: kycData.allowPhone !== false,
          };
          if (mobileNumber && mobileNumber !== undefined) contactData.mobileNumber = mobileNumber;
          if (email && email !== undefined) contactData.email = email;
          await upsertContactDetails(userId, contactData);
          console.log(`   ✅ Migrated contact data`);
          hasData = true;
        }

        // ===== MIGRATE ADDRESS DATA =====
        const addressLine1 = kycData.addressLine1 || kycData.address_line_1 || kycData.address || kycData.street || null;
        const city = kycData.city || null;

        if (addressLine1 || city) {
          const addressData: any = {
            addressType: 'RESIDENTIAL',
            city: city || '',
            region: kycData.region || '',
            country: nationality || 'Namibia',
            isPrimary: true,
          };
          if (addressLine1 && addressLine1 !== undefined) addressData.addressLine1 = addressLine1;
          const addressLine2 = kycData.addressLine2 || kycData.address_line_2;
          if (addressLine2 && addressLine2 !== undefined) addressData.addressLine2 = addressLine2;
          if (kycData.suburb && kycData.suburb !== undefined) addressData.suburb = kycData.suburb;
          const postalCode = kycData.postalCode || kycData.postal_code;
          if (postalCode && postalCode !== undefined) addressData.postalCode = postalCode;
          await upsertAddress(userId, addressData);
          console.log(`   ✅ Migrated address data`);
          hasData = true;
        }

        // ===== MIGRATE EMPLOYMENT DATA =====
        const employmentStatus = kycData.employmentStatus || kycData.employment_status || null;
        const occupation = kycData.occupation || null;
        const employerName = kycData.employerName || kycData.employer_name || null;
        const monthlyIncome = kycData.totalMonthlyIncome || kycData.monthlyIncome || kycData.monthly_income || null;

        if (employmentStatus || occupation || employerName) {
          const now = new Date();
          await AppDataSource.query(
            `INSERT INTO employment_details (
              user_id, employment_status, occupation, employer_name, 
              total_monthly_income, created_at, updated_at
            ) VALUES (@0, @1, @2, @3, @4, @5, @6)`,
            [
              userId,
              employmentStatus,
              occupation,
              employerName,
              monthlyIncome,
              now,
              now
            ]
          );
          console.log(`   ✅ Migrated employment data`);
          hasData = true;
        }

        if (hasData) {
          migratedCount++;
          console.log(`   ✅ User ${userId} migration completed`);
        } else {
          console.log(`   ⚠️  User ${userId} had no migratable data`);
          skippedCount++;
        }

      } catch (userErr) {
        console.error(`❌ Error migrating user ${profile.user_id}:`, userErr);
        errorCount++;
      }
    }

    console.log('\n' + '='.repeat(60));
    console.log('📊 MIGRATION SUMMARY');
    console.log('='.repeat(60));
    console.log(`✅ Successfully migrated: ${migratedCount}`);
    console.log(`⏭️  Skipped (already migrated): ${skippedCount}`);
    console.log(`❌ Errors: ${errorCount}`);
    console.log(`📦 Total processed: ${profiles.length}`);
    console.log('='.repeat(60));

    console.log('\n✅ Migration completed!');
    console.log('\n💡 Next steps:');
    console.log('   1. Verify migrated data in database');
    console.log('   2. Update frontend to use new /profile/complete endpoint');
    console.log('   3. Test thoroughly before deprecating /profile endpoint');
    console.log('   4. Consider archiving user_profiles table after successful migration\n');

  } catch (err) {
    console.error('❌ Migration failed:', err);
    throw err;
  } finally {
    if (AppDataSource.isInitialized) {
      await AppDataSource.destroy();
    }
  }
}

// Run migration
if (require.main === module) {
  migrateUserProfilesToNormalized()
    .then(() => {
      console.log('✅ Script completed successfully');
      process.exit(0);
    })
    .catch((err) => {
      console.error('❌ Script failed:', err);
      process.exit(1);
    });
}

export { migrateUserProfilesToNormalized };

