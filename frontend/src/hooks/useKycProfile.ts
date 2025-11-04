/**
 * KYC Profile Hook with Backward Compatibility
 * 
 * Handles loading and saving KYC data with support for both:
 * - Old API (GET/PUT /profile with flat JSON blob)
 * - New API (GET /profile/complete with normalized structure)
 */

import { useState, useEffect, useCallback } from 'react';
import { ProfileApi } from '../lib/api';
import { flatToNormalized, normalizedToFlat, parseKycDataFromLegacy, type NormalizedProfileData, type FlatKycData } from '../lib/kycDataMapper';
import logger from '../lib/logger';

// Feature flag to enable new normalized API
const USE_NORMALIZED_API = import.meta.env.VITE_USE_NORMALIZED_KYC === 'true';

export interface UseKycProfileOptions {
  useNormalizedApi?: boolean; // Override feature flag
  autoLoad?: boolean; // Automatically load on mount
}

export interface UseKycProfileReturn {
  // Data
  kycData: FlatKycData; // Always returns flat format for form compatibility
  normalizedData: NormalizedProfileData | null; // Normalized format (if using new API)
  cellPhone: string;
  isLoading: boolean;
  error: Error | null;
  
  // Actions
  loadProfile: () => Promise<void>;
  saveKycData: (updates: Partial<FlatKycData>, isProgressSave?: boolean) => Promise<void>;
  saveNormalized: (normalized: Partial<NormalizedProfileData>) => Promise<void>;
  
  // Helpers
  isUsingNormalizedApi: boolean;
}

export function useKycProfile(options: UseKycProfileOptions = {}): UseKycProfileReturn {
  const {
    useNormalizedApi = USE_NORMALIZED_API,
    autoLoad = true
  } = options;

  const [kycData, setKycData] = useState<FlatKycData>({});
  const [normalizedData, setNormalizedData] = useState<NormalizedProfileData | null>(null);
  const [cellPhone, setCellPhone] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  /**
   * Load profile data using appropriate API
   */
  const loadProfile = useCallback(async () => {
    setIsLoading(true);
    setError(null);

    try {
      if (useNormalizedApi) {
        // Try new normalized API first
        logger.debug('KYC_PROFILE', 'Loading profile via /profile/complete (normalized)');
        try {
          const { data } = await ProfileApi.getComplete();
          setNormalizedData(data as NormalizedProfileData);
          
          // Convert to flat format for form compatibility
          const flat = normalizedToFlat(data as NormalizedProfileData);
          setKycData(flat);
          
          // Extract phone from contact or user
          const phone = data.contact 
            ? `${data.contact.mobile_country_code}${data.contact.mobile_number}`
            : data.user?.cellPhone || '';
          setCellPhone(phone);
          
          logger.debug('KYC_PROFILE', 'Profile loaded successfully (normalized)', { 
            hasIdentity: !!data.identity,
            hasContact: !!data.contact,
            hasAddresses: !!data.addresses?.length,
            hasEmployment: !!data.employment
          });
          
          return;
        } catch (err: any) {
          // If normalized API fails (404, 500, etc), fall back to old API
          logger.warn('KYC_PROFILE', 'Normalized API failed, falling back to old API', { 
            status: err?.response?.status,
            error: err?.message
          });
        }
      }

      // Fall back to old API if normalized API is not available
      logger.debug('KYC_PROFILE', 'Loading profile via /profile (legacy)');
      const { data } = await ProfileApi.get();
      
      const kycData = parseKycDataFromLegacy(data);
      logger.debug('KYC_PROFILE', 'Parsed kyc_data from legacy format', { 
        fields: Object.keys(kycData).length 
      });
      
      setKycData(kycData);
      setCellPhone(data.cellPhone || '');
      
      // Also convert to normalized format for consistency
      if (Object.keys(kycData).length > 0) {
        const normalized = flatToNormalized(kycData, data.email);
        normalized.user = {
          id: data.id,
          email: data.email,
          cellPhone: data.cellPhone || null
        };
        setNormalizedData(normalized);
      }
      
      logger.debug('KYC_PROFILE', 'Profile loaded successfully (legacy)', {
        hasKyc: Object.keys(kycData).length > 0,
        kycFields: Object.keys(kycData).length
      });

    } catch (err: any) {
      logger.error('KYC_PROFILE', 'Failed to load profile', { error: err });
      setError(err);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [useNormalizedApi]);

  /**
   * Save KYC data using appropriate API
   */
  const saveKycData = useCallback(async (updates: Partial<FlatKycData>, _isProgressSave = false) => {
    setIsLoading(true);
    setError(null);

    try {
      if (useNormalizedApi) {
        // Try saving via normalized API
        logger.debug('KYC_PROFILE', 'Saving via normalized API', { updateKeys: Object.keys(updates) });
        
        try {
          // Convert flat updates to normalized structure
          const normalized = flatToNormalized(updates);
          
          // Save each section separately
          const promises: Promise<any>[] = [];
          
          if (normalized.identity) {
            promises.push(ProfileApi.updateIdentity(normalized.identity));
          }
          
          if (normalized.contact) {
            promises.push(ProfileApi.updateContact(normalized.contact));
          }
          
          if (normalized.employment) {
            promises.push(ProfileApi.updateEmployment(normalized.employment));
          }
          
          if (normalized.addresses) {
            normalized.addresses.forEach(address => {
              // Ensure addressType is set (required field)
              if (address.address_type) {
                promises.push(ProfileApi.updateAddress({
                  addressType: address.address_type,
                  unitNumber: address.unit_number,
                  buildingName: address.building_name,
                  streetNumber: address.street_number,
                  streetName: address.street_name,
                  addressLine1: address.address_line_1,
                  addressLine2: address.address_line_2,
                  suburb: address.suburb,
                  city: address.city,
                  region: address.region,
                  postalCode: address.postal_code,
                  country: address.country,
                  isPrimary: address.is_primary
                }));
              }
            });
          }
          
          await Promise.all(promises);
          
          // Reload profile to get updated data
          await loadProfile();
          
          logger.debug('KYC_PROFILE', 'Profile saved successfully (normalized)');
          return;
        } catch (err: any) {
          logger.warn('KYC_PROFILE', 'Normalized API save failed, falling back to old API', {
            status: err?.response?.status,
            error: err?.message
          });
        }
      }

      // Fall back to old API
      logger.debug('KYC_PROFILE', 'Saving via legacy API', { updateKeys: Object.keys(updates) });
      await ProfileApi.update({ 
        cellphone_number: cellPhone, 
        kycAnswers: updates 
      });
      
      // Reload profile
      await loadProfile();
      
      logger.debug('KYC_PROFILE', 'Profile saved successfully (legacy)');

    } catch (err: any) {
      logger.error('KYC_PROFILE', 'Failed to save profile', { error: err });
      setError(err);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [useNormalizedApi, cellPhone, loadProfile]);

  /**
   * Save using normalized structure directly
   * (useful when you already have normalized data)
   */
  const saveNormalized = useCallback(async (normalized: Partial<NormalizedProfileData>) => {
    setIsLoading(true);
    setError(null);

    try {
      const promises: Promise<any>[] = [];
      
      if (normalized.identity) {
        promises.push(ProfileApi.updateIdentity(normalized.identity));
      }
      
      if (normalized.contact) {
        promises.push(ProfileApi.updateContact(normalized.contact));
      }
      
      if (normalized.employment) {
        promises.push(ProfileApi.updateEmployment(normalized.employment));
      }
      
      if (normalized.addresses) {
        normalized.addresses.forEach(address => {
          // Ensure addressType is set (required field)
          if (address.address_type) {
            promises.push(ProfileApi.updateAddress({
              addressType: address.address_type,
              unitNumber: address.unit_number,
              buildingName: address.building_name,
              streetNumber: address.street_number,
              streetName: address.street_name,
              addressLine1: address.address_line_1,
              addressLine2: address.address_line_2,
              suburb: address.suburb,
              city: address.city,
              region: address.region,
              postalCode: address.postal_code,
              country: address.country,
              isPrimary: address.is_primary
            }));
          }
        });
      }
      
      await Promise.all(promises);
      
      // Reload profile
      await loadProfile();
      
      logger.debug('KYC_PROFILE', 'Normalized profile saved successfully');

    } catch (err: any) {
      logger.error('KYC_PROFILE', 'Failed to save normalized profile', { error: err });
      setError(err);
      throw err;
    } finally {
      setIsLoading(false);
    }
  }, [loadProfile]);

  // Auto-load on mount if enabled
  useEffect(() => {
    if (autoLoad) {
      loadProfile();
    }
  }, [autoLoad, loadProfile]);

  return {
    // Data
    kycData,
    normalizedData,
    cellPhone,
    isLoading,
    error,
    
    // Actions
    loadProfile,
    saveKycData,
    saveNormalized,
    
    // Helpers
    isUsingNormalizedApi: useNormalizedApi
  };
}

