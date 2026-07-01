import { QueryRunner } from 'typeorm';
import { validatePhoneNumber } from '../utils/phoneValidation';
import { contactDetails as QContactDetails } from '../queries';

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
  if (contactData.mobileCountryCode && contactData.mobileNumber) {
    const countryCode = contactData.mobileCountryCode;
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

  const existing = await QContactDetails.checkContactDetailsExists(userId, queryRunner);

  if (existing && existing.length > 0) {
    await QContactDetails.updateContactDetails(userId, contactData, queryRunner);
  } else {
    await QContactDetails.insertContactDetails(userId, contactData, queryRunner);
  }
}

/**
 * Get contact details by user ID
 */
export async function getContactsByUserId(userId: string): Promise<any | null> {
  const result = await QContactDetails.getContactDetailsForIntegration(userId);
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
  await QContactDetails.updateCommunicationPreferences(userId, preferences, queryRunner);
}
