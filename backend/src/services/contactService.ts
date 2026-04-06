import { AppDataSource } from '../config/typeorm.ops';
import { QueryRunner } from 'typeorm';
import { validatePhoneNumber } from '../utils/phoneValidation';

export interface ContactData {
  mobileCountryCode?: string;
  mobileNumber?: string;
  email?: string;
  allowEmail?: boolean;
  allowSms?: boolean;
  allowPhone?: boolean;
  allowDirectMail?: boolean;
}

/**
 * Create or update contact details for a user
 */
export async function upsertContactDetails(
  userId: string,
  contactData: ContactData,
  queryRunner?: QueryRunner
): Promise<void> {
  // Validate phone number if provided
  if (contactData.mobileCountryCode && contactData.mobileNumber) {
    const countryCode = contactData.mobileCountryCode;
    // Namibian local format uses a leading 0 (e.g. "0812345678") but the validator
    // expects the 9-digit local part without it (e.g. "812345678").
    let localNumber = contactData.mobileNumber;
    if (countryCode === '+264' && localNumber.startsWith('0')) {
      localNumber = localNumber.slice(1);
      contactData = { ...contactData, mobileNumber: localNumber };
    }
    const validation = validatePhoneNumber(countryCode, localNumber);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
  }

  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const now = new Date();

    // Check if contact details exist
    const existing = await qr.query(
      'SELECT TOP 1 id FROM contact_details WHERE user_id=@0',
      [userId]
    );

    if (existing && existing.length > 0) {
      // Update existing contact details
      await qr.query(
        `UPDATE contact_details 
         SET mobile_country_code = @1,
             mobile_number = @2,
             email = @3,
             allow_email = @4,
             allow_sms = @5,
             allow_phone = @6,
             allow_direct_mail = @7,
             updated_at = @8
         WHERE user_id = @0`,
        [
          userId,
          contactData.mobileCountryCode || null,
          contactData.mobileNumber || null,
          contactData.email || null,
          contactData.allowEmail ? 1 : 0,
          contactData.allowSms ? 1 : 0,
          contactData.allowPhone ? 1 : 0,
          contactData.allowDirectMail ? 1 : 0,
          now
        ]
      );
    } else {
      // Insert new contact details
      await qr.query(
        `INSERT INTO contact_details (
          user_id, mobile_country_code, mobile_number, email,
          allow_email, allow_sms, allow_phone, allow_direct_mail,
          created_at, updated_at
        ) VALUES (
          @0, @1, @2, @3, @4, @5, @6, @7, @8, @9
        )`,
        [
          userId,
          contactData.mobileCountryCode || null,
          contactData.mobileNumber || null,
          contactData.email || null,
          contactData.allowEmail ? 1 : 0,
          contactData.allowSms ? 1 : 0,
          contactData.allowPhone ? 1 : 0,
          contactData.allowDirectMail ? 1 : 0,
          now,
          now
        ]
      );
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

/**
 * Get contact details by user ID
 */
export async function getContactsByUserId(userId: string): Promise<any | null> {
  if (!AppDataSource.isInitialized) await AppDataSource.initialize();
  
  const result = await AppDataSource.query(
    'SELECT TOP 1 * FROM contact_details WHERE user_id=@0',
    [userId]
  );

  return result && result.length > 0 ? result[0] : null;
}

/**
 * Update communication preferences only
 */
export async function updateCommunicationPreferences(
  userId: string,
  preferences: {
    allowEmail?: boolean;
    allowSms?: boolean;
    allowPhone?: boolean;
    allowDirectMail?: boolean;
  },
  queryRunner?: QueryRunner
): Promise<void> {
  const qr = queryRunner || AppDataSource.createQueryRunner();
  const shouldRelease = !queryRunner;

  try {
    if (!queryRunner) {
      await qr.connect();
    }

    const updates: string[] = [];
    const params: any[] = [userId];
    let paramIdx = 1;

    if (preferences.allowEmail !== undefined) {
      updates.push(`allow_email = @${paramIdx++}`);
      params.push(preferences.allowEmail ? 1 : 0);
    }
    if (preferences.allowSms !== undefined) {
      updates.push(`allow_sms = @${paramIdx++}`);
      params.push(preferences.allowSms ? 1 : 0);
    }
    if (preferences.allowPhone !== undefined) {
      updates.push(`allow_phone = @${paramIdx++}`);
      params.push(preferences.allowPhone ? 1 : 0);
    }
    if (preferences.allowDirectMail !== undefined) {
      updates.push(`allow_direct_mail = @${paramIdx++}`);
      params.push(preferences.allowDirectMail ? 1 : 0);
    }

    if (updates.length > 0) {
      updates.push(`updated_at = @${paramIdx}`);
      params.push(new Date());

      await qr.query(
        `UPDATE contact_details SET ${updates.join(', ')} WHERE user_id = @0`,
        params
      );
    }
  } finally {
    if (shouldRelease) {
      await qr.release();
    }
  }
}

