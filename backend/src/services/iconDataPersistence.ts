import { AppDataSource } from '../config/typeorm.ops';
import { logger } from '../utils/logger';
import type { ClientLookupResult } from '../types/nedbank/funeral.types';

/**
 * Persist ICON-sourced data into the NedAccess profile tables.
 * Only upserts non-empty fields; never overwrites existing data with blanks.
 * This is a best-effort operation — errors are logged but not thrown.
 */
export async function persistIconData(
  userId: string | number,
  lookupResult: ClientLookupResult,
): Promise<void> {
  if (!lookupResult.isExistingClient || !lookupResult.identity) return;

  const qr = AppDataSource.createQueryRunner();
  try {
    await qr.connect();
    await qr.startTransaction();

    const now = new Date();
    const id = lookupResult.identity;
    const contact = lookupResult.contact;
    const addresses = lookupResult.addresses;
    const employment = lookupResult.employment;

    // ── Upsert identity (only non-empty fields, plus cis_number) ──
    const existingIdentity = await qr.query(
      'SELECT TOP 1 id FROM identities WHERE user_id = @0',
      [userId],
    );

    if (existingIdentity?.length) {
      const sets: string[] = ['updated_at = @1'];
      const params: any[] = [userId, now];
      let idx = 2;

      const addIfPresent = (col: string, val: any) => {
        if (val !== undefined && val !== null && val !== '') {
          sets.push(`${col} = @${idx}`);
          params.push(val);
          idx++;
        }
      };

      addIfPresent('cis_number', id.cisNumber);
      addIfPresent('title', id.title);
      addIfPresent('first_name', id.firstName);
      addIfPresent('middle_name', id.middleName);
      addIfPresent('last_name', id.lastName);
      addIfPresent('date_of_birth', id.dateOfBirth);
      addIfPresent('sex', id.gender);
      addIfPresent('nationality', id.nationality);
      addIfPresent('country_of_birth', id.countryOfBirth);
      addIfPresent('marital_status', id.maritalStatus);
      addIfPresent('id_number', id.idNumber);
      addIfPresent('id_type', id.idType);
      if (id.multipleNationality !== undefined) {
        sets.push(`has_multiple_citizenships = @${idx}`);
        params.push(id.multipleNationality ? 1 : 0);
        idx++;
      }

      if (sets.length > 1) {
        await qr.query(
          `UPDATE identities SET ${sets.join(', ')} WHERE user_id = @0`,
          params,
        );
      }
    }

    // ── Upsert contact_details ──
    if (contact && (contact.mobileNumber || contact.email)) {
      const existingContact = await qr.query(
        'SELECT TOP 1 id FROM contact_details WHERE user_id = @0',
        [userId],
      );

      if (existingContact?.length) {
        const sets: string[] = ['updated_at = @1'];
        const params: any[] = [userId, now];
        let idx = 2;

        if (contact.mobileCountryCode) {
          sets.push(`mobile_country_code = @${idx}`);
          params.push(contact.mobileCountryCode);
          idx++;
        }
        if (contact.mobileNumber) {
          sets.push(`mobile_number = @${idx}`);
          params.push(contact.mobileNumber);
          idx++;
        }
        if (contact.email) {
          sets.push(`email = @${idx}`);
          params.push(contact.email);
          idx++;
        }

        if (sets.length > 1) {
          await qr.query(
            `UPDATE contact_details SET ${sets.join(', ')} WHERE user_id = @0`,
            params,
          );
        }
      }
    }

    // ── Upsert residential address ──
    if (addresses?.residential) {
      await upsertAddress(qr, userId, 'RESIDENTIAL', addresses.residential, now);
    }

    // ── Upsert postal address ──
    if (addresses?.postal) {
      await upsertAddress(qr, userId, 'POSTAL', addresses.postal, now);
    }

    // ── Upsert employment_details ──
    if (employment && (employment.occupation || employment.employerName)) {
      const existingEmp = await qr.query(
        'SELECT TOP 1 id FROM employment_details WHERE user_id = @0',
        [userId],
      );

      if (existingEmp?.length) {
        const sets: string[] = ['updated_at = @1'];
        const params: any[] = [userId, now];
        let idx = 2;

        if (employment.occupation) {
          sets.push(`occupation = @${idx}`);
          params.push(employment.occupation);
          idx++;
        }
        if (employment.employerName) {
          sets.push(`employer_name = @${idx}`);
          params.push(employment.employerName);
          idx++;
        }
        if (employment.sourceOfFunds) {
          const isSalary = employment.sourceOfFunds.toLowerCase().includes('salary');
          sets.push(`srcfunds_salary = @${idx}`);
          params.push(isSalary ? 1 : 0);
          idx++;
        }

        if (sets.length > 1) {
          await qr.query(
            `UPDATE employment_details SET ${sets.join(', ')} WHERE user_id = @0`,
            params,
          );
        }
      }
    }

    await qr.commitTransaction();
    logger.info('[IconPersistence] ICON data persisted', { userId: String(userId) });
  } catch (err) {
    try { await qr.rollbackTransaction(); } catch {}
    logger.warn('[IconPersistence] Failed to persist ICON data (non-blocking)', {
      userId: String(userId),
      error: (err as Error).message,
    });
  } finally {
    await qr.release();
  }
}

async function upsertAddress(
  qr: any,
  userId: string | number,
  addressType: 'RESIDENTIAL' | 'POSTAL',
  addr: NonNullable<ClientLookupResult['addresses']>['residential'],
  now: Date,
): Promise<void> {
  if (!addr) return;

  const existing = await qr.query(
    'SELECT TOP 1 id FROM addresses WHERE user_id = @0 AND address_type = @1',
    [userId, addressType],
  );

  if (existing?.length) {
    const sets: string[] = ['updated_at = @2'];
    const params: any[] = [userId, addressType, now];
    let idx = 3;

    const addIfPresent = (col: string, val: any) => {
      if (val) {
        sets.push(`${col} = @${idx}`);
        params.push(val);
        idx++;
      }
    };

    addIfPresent('address_line_1', addr.addressLine1);
    addIfPresent('address_line_2', addr.addressLine2);
    addIfPresent('city', addr.city);
    addIfPresent('region', addr.region);
    addIfPresent('postal_code', addr.postalCode);
    addIfPresent('country', addr.country);

    if (sets.length > 1) {
      await qr.query(
        `UPDATE addresses SET ${sets.join(', ')} WHERE user_id = @0 AND address_type = @1`,
        params,
      );
    }
  }
}
