# KYC Profile Form - Frontend Implementation Guide

This guide provides a complete implementation for the KYC profile form based on the normalized database entities.

## Overview

The KYC profile data is stored in four normalized tables:
1. **identities** - Personal identification information
2. **contact_details** - Contact information and communication preferences
3. **addresses** - Residential and postal addresses
4. **employment_details** - Employment and income information

## API Endpoints

### Get Complete Profile
```http
GET /api/profile/complete
Authorization: Bearer {token}
```

**Response:**
```typescript
{
  user: {
    id: string;
    email: string;
    cellPhone: string | null;
    roles: string[];
    kycStatus: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED';
    kycPassedAt: string | null;
    kycValidUntil: string | null;
    emailVerifiedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  identity: Identity | null;
  contact: ContactDetail | null;
  addresses: Address[];
  employment: EmploymentDetail | null;
}
```

### Update Endpoints
- `PUT /api/profile/identity` - Update identity
- `PUT /api/profile/contact` - Update contact details
- `PUT /api/profile/address` - Update address
- `PUT /api/profile/employment` - Update employment

---

## TypeScript Types

Create `src/types/profile.ts`:

```typescript
/**
 * Type definitions based on database entities
 */

export interface User {
  id: string;
  email: string;
  cellPhone: string | null;
  roles: string[];
  kycStatus: 'NONE' | 'PENDING' | 'PASSED' | 'FAILED';
  kycPassedAt: string | null;
  kycValidUntil: string | null;
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Identity {
  id: string;
  title?: string | null;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  dateOfBirth?: string | null; // ISO date string
  sex?: 'M' | 'F' | 'Other' | null;
  nationality?: string | null;
  placeOfBirth?: string | null;
  countryOfBirth?: string | null;
  residenceStatus?: string | null;
  idType?: string | null; // 'NATIONAL_ID' | 'PASSPORT' | 'DRIVERS_LICENSE'
  idNumber?: string | null;
  // Passport fields
  passportIssueDate?: string | null;
  passportExpiryDate?: string | null;
  passportIssuePlace?: string | null;
  passportIssueCountry?: string | null;
  // Verification metadata
  verificationSource?: 'AWS' | 'AGENT' | null;
  verifiedAt?: string | null;
  confidenceScore?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContactDetail {
  id: string;
  mobileCountryCode?: string | null;
  mobileNumber?: string | null;
  email?: string | null;
  allowEmail: boolean;
  allowSms: boolean;
  allowPhone: boolean;
  allowDirectMail: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Address {
  id: string;
  addressType: 'POSTAL' | 'RESIDENTIAL';
  unitNumber?: string | null;
  buildingName?: string | null;
  streetNumber?: string | null;
  streetName?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  suburb?: string | null;
  city: string;
  region: string;
  postalCode?: string | null;
  country: string;
  isPrimary: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EmploymentDetail {
  id: string;
  employmentStatus?: string | null; // 'EMPLOYED' | 'SELF_EMPLOYED' | 'UNEMPLOYED' | 'RETIRED' | 'STUDENT'
  occupation?: string | null;
  employerName?: string | null;
  incomeFrequency?: string | null; // 'MONTHLY' | 'WEEKLY' | 'ANNUALLY'
  totalMonthlyIncome?: number | null;
  marriedInCommunityOfProperty: boolean;
  srcfundsSalary: boolean;
  srcfundsBusiness: boolean;
  srcfundsInvestment: boolean;
  srcfundsPension: boolean;
  srcfundsOther: boolean;
  srcfundsOtherDescription?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CompleteProfile {
  user: User;
  identity: Identity | null;
  contact: ContactDetail | null;
  addresses: Address[];
  employment: EmploymentDetail | null;
}

// Form data types (for submission)
export type IdentityFormData = Omit<Identity, 'id' | 'createdAt' | 'updatedAt' | 'verificationSource' | 'verifiedAt' | 'confidenceScore'>;
export type ContactFormData = Omit<ContactDetail, 'id' | 'createdAt' | 'updatedAt'>;
export type AddressFormData = Omit<Address, 'id' | 'createdAt' | 'updatedAt'>;
export type EmploymentFormData = Omit<EmploymentDetail, 'id' | 'createdAt' | 'updatedAt'>;
```

---

## API Service

Create `src/services/profileApi.ts`:

```typescript
import { CompleteProfile, IdentityFormData, ContactFormData, AddressFormData, EmploymentFormData } from '../types/profile';

const API_BASE = '/api';

async function fetchWithAuth(url: string, options: RequestInit = {}) {
  const token = localStorage.getItem('authToken'); // Or get from your auth context
  
  const response = await fetch(`${API_BASE}${url}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...options.headers,
    },
  });
  
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Unknown error' }));
    throw new Error(error.error || `HTTP ${response.status}`);
  }
  
  return response.json();
}

export const profileApi = {
  /**
   * Get complete profile data
   */
  getCompleteProfile: async (): Promise<CompleteProfile> => {
    return fetchWithAuth('/profile/complete');
  },
  
  /**
   * Update identity information
   */
  updateIdentity: async (data: IdentityFormData): Promise<{ ok: boolean; message: string }> => {
    return fetchWithAuth('/profile/identity', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  
  /**
   * Update contact details
   */
  updateContact: async (data: ContactFormData): Promise<{ ok: boolean; message: string }> => {
    return fetchWithAuth('/profile/contact', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  
  /**
   * Update or create address
   */
  updateAddress: async (data: AddressFormData): Promise<{ ok: boolean; message: string; addressId: string }> => {
    return fetchWithAuth('/profile/address', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  
  /**
   * Update employment details
   */
  updateEmployment: async (data: EmploymentFormData): Promise<{ ok: boolean; message: string }> => {
    return fetchWithAuth('/profile/employment', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
};
```

---

## Form Components

### 1. Identity Form

Create `src/components/profile/IdentityForm.tsx`:

```tsx
import React, { useState } from 'react';
import { Identity, IdentityFormData } from '../../types/profile';

interface IdentityFormProps {
  identity: Identity | null;
  onSubmit: (data: IdentityFormData) => Promise<void>;
  onCancel?: () => void;
}

export const IdentityForm: React.FC<IdentityFormProps> = ({ identity, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<IdentityFormData>({
    title: identity?.title || '',
    firstName: identity?.firstName || '',
    middleName: identity?.middleName || '',
    lastName: identity?.lastName || '',
    dateOfBirth: identity?.dateOfBirth || '',
    sex: identity?.sex || 'M',
    nationality: identity?.nationality || 'Namibian',
    placeOfBirth: identity?.placeOfBirth || '',
    countryOfBirth: identity?.countryOfBirth || 'Namibia',
    residenceStatus: identity?.residenceStatus || 'CITIZEN',
    idType: identity?.idType || 'NATIONAL_ID',
    idNumber: identity?.idNumber || '',
    passportIssueDate: identity?.passportIssueDate || '',
    passportExpiryDate: identity?.passportExpiryDate || '',
    passportIssuePlace: identity?.passportIssuePlace || '',
    passportIssueCountry: identity?.passportIssueCountry || '',
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value || null }));
  };
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    try {
      await onSubmit(formData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update identity');
    } finally {
      setLoading(false);
    }
  };
  
  const isPassport = formData.idType === 'PASSPORT';
  
  return (
    <form onSubmit={handleSubmit} className="identity-form">
      <h3>Personal Identity Information</h3>
      
      {error && (
        <div className="alert alert-error">
          {error}
        </div>
      )}
      
      {/* Basic Information */}
      <div className="form-section">
        <h4>Basic Information</h4>
        
        <div className="form-group">
          <label htmlFor="title">Title</label>
          <select 
            id="title" 
            name="title" 
            value={formData.title || ''} 
            onChange={handleChange}
          >
            <option value="">Select title</option>
            <option value="Mr">Mr</option>
            <option value="Mrs">Mrs</option>
            <option value="Ms">Ms</option>
            <option value="Miss">Miss</option>
            <option value="Dr">Dr</option>
            <option value="Prof">Prof</option>
          </select>
        </div>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="firstName">First Name *</label>
            <input
              type="text"
              id="firstName"
              name="firstName"
              value={formData.firstName || ''}
              onChange={handleChange}
              required
              maxLength={160}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="middleName">Middle Name</label>
            <input
              type="text"
              id="middleName"
              name="middleName"
              value={formData.middleName || ''}
              onChange={handleChange}
              maxLength={160}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="lastName">Last Name *</label>
            <input
              type="text"
              id="lastName"
              name="lastName"
              value={formData.lastName || ''}
              onChange={handleChange}
              required
              maxLength={160}
            />
          </div>
        </div>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="dateOfBirth">Date of Birth *</label>
            <input
              type="date"
              id="dateOfBirth"
              name="dateOfBirth"
              value={formData.dateOfBirth || ''}
              onChange={handleChange}
              required
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="sex">Sex *</label>
            <select 
              id="sex" 
              name="sex" 
              value={formData.sex || 'M'} 
              onChange={handleChange}
              required
            >
              <option value="M">Male</option>
              <option value="F">Female</option>
              <option value="Other">Other</option>
            </select>
          </div>
        </div>
      </div>
      
      {/* Nationality & Residence */}
      <div className="form-section">
        <h4>Nationality & Residence</h4>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="nationality">Nationality</label>
            <input
              type="text"
              id="nationality"
              name="nationality"
              value={formData.nationality || ''}
              onChange={handleChange}
              maxLength={100}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="residenceStatus">Residence Status</label>
            <select
              id="residenceStatus"
              name="residenceStatus"
              value={formData.residenceStatus || ''}
              onChange={handleChange}
            >
              <option value="">Select status</option>
              <option value="CITIZEN">Citizen</option>
              <option value="PERMANENT_RESIDENT">Permanent Resident</option>
              <option value="TEMPORARY_RESIDENT">Temporary Resident</option>
              <option value="WORK_PERMIT">Work Permit Holder</option>
            </select>
          </div>
        </div>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="placeOfBirth">Place of Birth</label>
            <input
              type="text"
              id="placeOfBirth"
              name="placeOfBirth"
              value={formData.placeOfBirth || ''}
              onChange={handleChange}
              maxLength={200}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="countryOfBirth">Country of Birth</label>
            <input
              type="text"
              id="countryOfBirth"
              name="countryOfBirth"
              value={formData.countryOfBirth || ''}
              onChange={handleChange}
              maxLength={100}
            />
          </div>
        </div>
      </div>
      
      {/* Identification Document */}
      <div className="form-section">
        <h4>Identification Document</h4>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="idType">ID Type *</label>
            <select
              id="idType"
              name="idType"
              value={formData.idType || ''}
              onChange={handleChange}
              required
            >
              <option value="NATIONAL_ID">National ID</option>
              <option value="PASSPORT">Passport</option>
              <option value="DRIVERS_LICENSE">Driver's License</option>
            </select>
          </div>
          
          <div className="form-group">
            <label htmlFor="idNumber">{isPassport ? 'Passport' : 'ID'} Number *</label>
            <input
              type="text"
              id="idNumber"
              name="idNumber"
              value={formData.idNumber || ''}
              onChange={handleChange}
              required
              maxLength={64}
            />
          </div>
        </div>
        
        {/* Passport-specific fields */}
        {isPassport && (
          <div className="form-subsection">
            <h5>Passport Details</h5>
            
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="passportIssueDate">Issue Date</label>
                <input
                  type="date"
                  id="passportIssueDate"
                  name="passportIssueDate"
                  value={formData.passportIssueDate || ''}
                  onChange={handleChange}
                />
              </div>
              
              <div className="form-group">
                <label htmlFor="passportExpiryDate">Expiry Date</label>
                <input
                  type="date"
                  id="passportExpiryDate"
                  name="passportExpiryDate"
                  value={formData.passportExpiryDate || ''}
                  onChange={handleChange}
                />
              </div>
            </div>
            
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="passportIssuePlace">Place of Issue</label>
                <input
                  type="text"
                  id="passportIssuePlace"
                  name="passportIssuePlace"
                  value={formData.passportIssuePlace || ''}
                  onChange={handleChange}
                  maxLength={200}
                />
              </div>
              
              <div className="form-group">
                <label htmlFor="passportIssueCountry">Country of Issue</label>
                <input
                  type="text"
                  id="passportIssueCountry"
                  name="passportIssueCountry"
                  value={formData.passportIssueCountry || ''}
                  onChange={handleChange}
                  maxLength={100}
                />
              </div>
            </div>
          </div>
        )}
      </div>
      
      {/* Form Actions */}
      <div className="form-actions">
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
        )}
        <button type="submit" disabled={loading} className="btn-primary">
          {loading ? 'Saving...' : 'Save Identity Information'}
        </button>
      </div>
    </form>
  );
};
```

### 2. Contact Form

Create `src/components/profile/ContactForm.tsx`:

```tsx
import React, { useState } from 'react';
import { ContactDetail, ContactFormData } from '../../types/profile';

interface ContactFormProps {
  contact: ContactDetail | null;
  onSubmit: (data: ContactFormData) => Promise<void>;
  onCancel?: () => void;
}

export const ContactForm: React.FC<ContactFormProps> = ({ contact, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<ContactFormData>({
    mobileCountryCode: contact?.mobileCountryCode || '+264',
    mobileNumber: contact?.mobileNumber || '',
    email: contact?.email || '',
    allowEmail: contact?.allowEmail ?? true,
    allowSms: contact?.allowSms ?? true,
    allowPhone: contact?.allowPhone ?? false,
    allowDirectMail: contact?.allowDirectMail ?? false,
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value || null
    }));
  };
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    try {
      await onSubmit(formData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update contact details');
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <form onSubmit={handleSubmit} className="contact-form">
      <h3>Contact Details</h3>
      
      {error && (
        <div className="alert alert-error">{error}</div>
      )}
      
      <div className="form-section">
        <h4>Contact Information</h4>
        
        <div className="form-group">
          <label htmlFor="email">Email Address</label>
          <input
            type="email"
            id="email"
            name="email"
            value={formData.email || ''}
            onChange={handleChange}
            maxLength={255}
          />
        </div>
        
        <div className="form-row">
          <div className="form-group" style={{ flex: '0 0 120px' }}>
            <label htmlFor="mobileCountryCode">Code</label>
            <select
              id="mobileCountryCode"
              name="mobileCountryCode"
              value={formData.mobileCountryCode || '+264'}
              onChange={handleChange}
            >
              <option value="+264">+264 (NA)</option>
              <option value="+27">+27 (ZA)</option>
              <option value="+267">+267 (BW)</option>
              <option value="+260">+260 (ZM)</option>
              <option value="+263">+263 (ZW)</option>
              <option value="+1">+1 (US/CA)</option>
              <option value="+44">+44 (UK)</option>
            </select>
          </div>
          
          <div className="form-group" style={{ flex: 1 }}>
            <label htmlFor="mobileNumber">Mobile Number</label>
            <input
              type="tel"
              id="mobileNumber"
              name="mobileNumber"
              value={formData.mobileNumber || ''}
              onChange={handleChange}
              placeholder="81 234 5678"
              maxLength={40}
            />
          </div>
        </div>
      </div>
      
      <div className="form-section">
        <h4>Communication Preferences</h4>
        <p className="form-help-text">Select how you'd like us to contact you</p>
        
        <div className="checkbox-group">
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="allowEmail"
              checked={formData.allowEmail}
              onChange={handleChange}
            />
            <span>Email</span>
          </label>
          
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="allowSms"
              checked={formData.allowSms}
              onChange={handleChange}
            />
            <span>SMS</span>
          </label>
          
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="allowPhone"
              checked={formData.allowPhone}
              onChange={handleChange}
            />
            <span>Phone Call</span>
          </label>
          
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="allowDirectMail"
              checked={formData.allowDirectMail}
              onChange={handleChange}
            />
            <span>Direct Mail</span>
          </label>
        </div>
      </div>
      
      <div className="form-actions">
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
        )}
        <button type="submit" disabled={loading} className="btn-primary">
          {loading ? 'Saving...' : 'Save Contact Details'}
        </button>
      </div>
    </form>
  );
};
```

### 3. Address Form

Create `src/components/profile/AddressForm.tsx`:

```tsx
import React, { useState } from 'react';
import { Address, AddressFormData } from '../../types/profile';

interface AddressFormProps {
  address?: Address | null;
  onSubmit: (data: AddressFormData) => Promise<void>;
  onCancel?: () => void;
}

export const AddressForm: React.FC<AddressFormProps> = ({ address, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<AddressFormData>({
    addressType: address?.addressType || 'RESIDENTIAL',
    unitNumber: address?.unitNumber || '',
    buildingName: address?.buildingName || '',
    streetNumber: address?.streetNumber || '',
    streetName: address?.streetName || '',
    addressLine1: address?.addressLine1 || '',
    addressLine2: address?.addressLine2 || '',
    suburb: address?.suburb || '',
    city: address?.city || '',
    region: address?.region || '',
    postalCode: address?.postalCode || '',
    country: address?.country || 'Namibia',
    isPrimary: address?.isPrimary ?? true,
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value || null
    }));
  };
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    try {
      await onSubmit(formData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update address');
    } finally {
      setLoading(false);
    }
  };
  
  return (
    <form onSubmit={handleSubmit} className="address-form">
      <h3>Address Information</h3>
      
      {error && (
        <div className="alert alert-error">{error}</div>
      )}
      
      <div className="form-section">
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="addressType">Address Type *</label>
            <select
              id="addressType"
              name="addressType"
              value={formData.addressType}
              onChange={handleChange}
              required
            >
              <option value="RESIDENTIAL">Residential</option>
              <option value="POSTAL">Postal</option>
            </select>
          </div>
          
          <div className="form-group">
            <label className="checkbox-label">
              <input
                type="checkbox"
                name="isPrimary"
                checked={formData.isPrimary}
                onChange={handleChange}
              />
              <span>Set as primary address</span>
            </label>
          </div>
        </div>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="unitNumber">Unit Number</label>
            <input
              type="text"
              id="unitNumber"
              name="unitNumber"
              value={formData.unitNumber || ''}
              onChange={handleChange}
              placeholder="Apt 4B"
              maxLength={50}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="buildingName">Building Name</label>
            <input
              type="text"
              id="buildingName"
              name="buildingName"
              value={formData.buildingName || ''}
              onChange={handleChange}
              placeholder="Maerua Mall"
              maxLength={200}
            />
          </div>
        </div>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="streetNumber">Street Number</label>
            <input
              type="text"
              id="streetNumber"
              name="streetNumber"
              value={formData.streetNumber || ''}
              onChange={handleChange}
              placeholder="123"
              maxLength={50}
            />
          </div>
          
          <div className="form-group" style={{ flex: 2 }}>
            <label htmlFor="streetName">Street Name</label>
            <input
              type="text"
              id="streetName"
              name="streetName"
              value={formData.streetName || ''}
              onChange={handleChange}
              placeholder="Independence Avenue"
              maxLength={200}
            />
          </div>
        </div>
        
        <div className="form-group">
          <label htmlFor="addressLine1">Address Line 1</label>
          <input
            type="text"
            id="addressLine1"
            name="addressLine1"
            value={formData.addressLine1 || ''}
            onChange={handleChange}
            maxLength={500}
          />
        </div>
        
        <div className="form-group">
          <label htmlFor="addressLine2">Address Line 2</label>
          <input
            type="text"
            id="addressLine2"
            name="addressLine2"
            value={formData.addressLine2 || ''}
            onChange={handleChange}
            maxLength={500}
          />
        </div>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="suburb">Suburb</label>
            <input
              type="text"
              id="suburb"
              name="suburb"
              value={formData.suburb || ''}
              onChange={handleChange}
              placeholder="Ludwigsdorf"
              maxLength={200}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="city">City *</label>
            <input
              type="text"
              id="city"
              name="city"
              value={formData.city || ''}
              onChange={handleChange}
              placeholder="Windhoek"
              required
              maxLength={200}
            />
          </div>
        </div>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="region">Region *</label>
            <input
              type="text"
              id="region"
              name="region"
              value={formData.region || ''}
              onChange={handleChange}
              placeholder="Khomas"
              required
              maxLength={200}
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="postalCode">Postal Code</label>
            <input
              type="text"
              id="postalCode"
              name="postalCode"
              value={formData.postalCode || ''}
              onChange={handleChange}
              placeholder="9000"
              maxLength={20}
            />
          </div>
        </div>
        
        <div className="form-group">
          <label htmlFor="country">Country *</label>
          <input
            type="text"
            id="country"
            name="country"
            value={formData.country || ''}
            onChange={handleChange}
            required
            maxLength={100}
          />
        </div>
      </div>
      
      <div className="form-actions">
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
        )}
        <button type="submit" disabled={loading} className="btn-primary">
          {loading ? 'Saving...' : 'Save Address'}
        </button>
      </div>
    </form>
  );
};
```

### 4. Employment Form

Create `src/components/profile/EmploymentForm.tsx`:

```tsx
import React, { useState } from 'react';
import { EmploymentDetail, EmploymentFormData } from '../../types/profile';

interface EmploymentFormProps {
  employment: EmploymentDetail | null;
  onSubmit: (data: EmploymentFormData) => Promise<void>;
  onCancel?: () => void;
}

export const EmploymentForm: React.FC<EmploymentFormProps> = ({ employment, onSubmit, onCancel }) => {
  const [formData, setFormData] = useState<EmploymentFormData>({
    employmentStatus: employment?.employmentStatus || 'EMPLOYED',
    occupation: employment?.occupation || '',
    employerName: employment?.employerName || '',
    incomeFrequency: employment?.incomeFrequency || 'MONTHLY',
    totalMonthlyIncome: employment?.totalMonthlyIncome || null,
    marriedInCommunityOfProperty: employment?.marriedInCommunityOfProperty ?? false,
    srcfundsSalary: employment?.srcfundsSalary ?? true,
    srcfundsBusiness: employment?.srcfundsBusiness ?? false,
    srcfundsInvestment: employment?.srcfundsInvestment ?? false,
    srcfundsPension: employment?.srcfundsPension ?? false,
    srcfundsOther: employment?.srcfundsOther ?? false,
    srcfundsOtherDescription: employment?.srcfundsOtherDescription || '',
  });
  
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    const checked = (e.target as HTMLInputElement).checked;
    
    if (type === 'checkbox') {
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else if (name === 'totalMonthlyIncome') {
      setFormData(prev => ({ ...prev, [name]: value ? parseFloat(value) : null }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value || null }));
    }
  };
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    
    try {
      await onSubmit(formData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update employment details');
    } finally {
      setLoading(false);
    }
  };
  
  const showEmploymentDetails = formData.employmentStatus === 'EMPLOYED' || 
                                 formData.employmentStatus === 'SELF_EMPLOYED';
  
  return (
    <form onSubmit={handleSubmit} className="employment-form">
      <h3>Employment & Income Details</h3>
      
      {error && (
        <div className="alert alert-error">{error}</div>
      )}
      
      <div className="form-section">
        <h4>Employment Status</h4>
        
        <div className="form-group">
          <label htmlFor="employmentStatus">Employment Status *</label>
          <select
            id="employmentStatus"
            name="employmentStatus"
            value={formData.employmentStatus || ''}
            onChange={handleChange}
            required
          >
            <option value="EMPLOYED">Employed</option>
            <option value="SELF_EMPLOYED">Self-Employed</option>
            <option value="UNEMPLOYED">Unemployed</option>
            <option value="RETIRED">Retired</option>
            <option value="STUDENT">Student</option>
          </select>
        </div>
        
        {showEmploymentDetails && (
          <>
            <div className="form-row">
              <div className="form-group">
                <label htmlFor="occupation">Occupation</label>
                <input
                  type="text"
                  id="occupation"
                  name="occupation"
                  value={formData.occupation || ''}
                  onChange={handleChange}
                  placeholder="Software Engineer"
                  maxLength={200}
                />
              </div>
              
              <div className="form-group">
                <label htmlFor="employerName">Employer Name</label>
                <input
                  type="text"
                  id="employerName"
                  name="employerName"
                  value={formData.employerName || ''}
                  onChange={handleChange}
                  placeholder="Acme Corporation"
                  maxLength={200}
                />
              </div>
            </div>
          </>
        )}
      </div>
      
      <div className="form-section">
        <h4>Income Information</h4>
        
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="totalMonthlyIncome">Total Monthly Income (N$)</label>
            <input
              type="number"
              id="totalMonthlyIncome"
              name="totalMonthlyIncome"
              value={formData.totalMonthlyIncome || ''}
              onChange={handleChange}
              placeholder="15000"
              step="0.01"
              min="0"
            />
          </div>
          
          <div className="form-group">
            <label htmlFor="incomeFrequency">Income Frequency</label>
            <select
              id="incomeFrequency"
              name="incomeFrequency"
              value={formData.incomeFrequency || ''}
              onChange={handleChange}
            >
              <option value="MONTHLY">Monthly</option>
              <option value="WEEKLY">Weekly</option>
              <option value="ANNUALLY">Annually</option>
            </select>
          </div>
        </div>
        
        <div className="form-group">
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="marriedInCommunityOfProperty"
              checked={formData.marriedInCommunityOfProperty}
              onChange={handleChange}
            />
            <span>Married in Community of Property</span>
          </label>
        </div>
      </div>
      
      <div className="form-section">
        <h4>Source of Funds</h4>
        <p className="form-help-text">Select all that apply</p>
        
        <div className="checkbox-group-vertical">
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="srcfundsSalary"
              checked={formData.srcfundsSalary}
              onChange={handleChange}
            />
            <span>Salary/Wages</span>
          </label>
          
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="srcfundsBusiness"
              checked={formData.srcfundsBusiness}
              onChange={handleChange}
            />
            <span>Business Income</span>
          </label>
          
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="srcfundsInvestment"
              checked={formData.srcfundsInvestment}
              onChange={handleChange}
            />
            <span>Investments</span>
          </label>
          
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="srcfundsPension"
              checked={formData.srcfundsPension}
              onChange={handleChange}
            />
            <span>Pension/Retirement</span>
          </label>
          
          <label className="checkbox-label">
            <input
              type="checkbox"
              name="srcfundsOther"
              checked={formData.srcfundsOther}
              onChange={handleChange}
            />
            <span>Other</span>
          </label>
        </div>
        
        {formData.srcfundsOther && (
          <div className="form-group">
            <label htmlFor="srcfundsOtherDescription">Please specify other source</label>
            <textarea
              id="srcfundsOtherDescription"
              name="srcfundsOtherDescription"
              value={formData.srcfundsOtherDescription || ''}
              onChange={handleChange}
              rows={3}
              maxLength={500}
            />
          </div>
        )}
      </div>
      
      <div className="form-actions">
        {onCancel && (
          <button type="button" onClick={onCancel} className="btn-secondary">
            Cancel
          </button>
        )}
        <button type="submit" disabled={loading} className="btn-primary">
          {loading ? 'Saving...' : 'Save Employment Details'}
        </button>
      </div>
    </form>
  );
};
```

---

## Main Profile Page

Create `src/pages/ProfilePage.tsx`:

```typescript
import React, { useState, useEffect } from 'react';
import { profileApi } from '../services/profileApi';
import { CompleteProfile } from '../types/profile';
import { IdentityForm } from '../components/profile/IdentityForm';
import { ContactForm } from '../components/profile/ContactForm';
import { AddressForm } from '../components/profile/AddressForm';
import { EmploymentForm } from '../components/profile/EmploymentForm';

type ActiveSection = 'identity' | 'contact' | 'address' | 'employment' | null;

export const ProfilePage: React.FC = () => {
  const [profile, setProfile] = useState<CompleteProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<ActiveSection>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  
  useEffect(() => {
    loadProfile();
  }, []);
  
  const loadProfile = async () => {
    try {
      setLoading(true);
      const data = await profileApi.getCompleteProfile();
      setProfile(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load profile');
    } finally {
      setLoading(false);
    }
  };
  
  const showSuccess = (message: string) => {
    setSuccessMessage(message);
    setTimeout(() => setSuccessMessage(null), 5000);
  };
  
  const handleIdentitySubmit = async (data: any) => {
    await profileApi.updateIdentity(data);
    await loadProfile();
    setActiveSection(null);
    showSuccess('Identity information updated successfully');
  };
  
  const handleContactSubmit = async (data: any) => {
    await profileApi.updateContact(data);
    await loadProfile();
    setActiveSection(null);
    showSuccess('Contact details updated successfully');
  };
  
  const handleAddressSubmit = async (data: any) => {
    await profileApi.updateAddress(data);
    await loadProfile();
    setActiveSection(null);
    showSuccess('Address updated successfully');
  };
  
  const handleEmploymentSubmit = async (data: any) => {
    await profileApi.updateEmployment(data);
    await loadProfile();
    setActiveSection(null);
    showSuccess('Employment details updated successfully');
  };
  
  if (loading) {
    return <div className="loading">Loading profile...</div>;
  }
  
  if (error) {
    return <div className="error">{error}</div>;
  }
  
  if (!profile) {
    return <div className="error">Profile not found</div>;
  }
  
  return (
    <div className="profile-page">
      <h1>My Profile</h1>
      
      {successMessage && (
        <div className="alert alert-success">{successMessage}</div>
      )}
      
      {/* Identity Section */}
      <div className="profile-section">
        {activeSection === 'identity' ? (
          <IdentityForm
            identity={profile.identity}
            onSubmit={handleIdentitySubmit}
            onCancel={() => setActiveSection(null)}
          />
        ) : (
          <div className="profile-section-display">
            <div className="section-header">
              <h2>Personal Identity</h2>
              <button onClick={() => setActiveSection('identity')} className="btn-edit">
                Edit
              </button>
            </div>
            {profile.identity ? (
              <dl className="profile-data">
                <dt>Name:</dt>
                <dd>{profile.identity.title} {profile.identity.firstName} {profile.identity.middleName} {profile.identity.lastName}</dd>
                <dt>Date of Birth:</dt>
                <dd>{profile.identity.dateOfBirth}</dd>
                <dt>Sex:</dt>
                <dd>{profile.identity.sex}</dd>
                <dt>Nationality:</dt>
                <dd>{profile.identity.nationality}</dd>
                <dt>ID Type:</dt>
                <dd>{profile.identity.idType}</dd>
                <dt>ID Number:</dt>
                <dd>{profile.identity.idNumber}</dd>
              </dl>
            ) : (
              <p className="empty-state">No identity information added yet.</p>
            )}
          </div>
        )}
      </div>
      
      {/* Contact Section */}
      <div className="profile-section">
        {activeSection === 'contact' ? (
          <ContactForm
            contact={profile.contact}
            onSubmit={handleContactSubmit}
            onCancel={() => setActiveSection(null)}
          />
        ) : (
          <div className="profile-section-display">
            <div className="section-header">
              <h2>Contact Details</h2>
              <button onClick={() => setActiveSection('contact')} className="btn-edit">
                Edit
              </button>
            </div>
            {profile.contact ? (
              <dl className="profile-data">
                <dt>Email:</dt>
                <dd>{profile.contact.email}</dd>
                <dt>Mobile:</dt>
                <dd>{profile.contact.mobileCountryCode} {profile.contact.mobileNumber}</dd>
                <dt>Preferences:</dt>
                <dd>
                  {profile.contact.allowEmail && 'Email '}
                  {profile.contact.allowSms && 'SMS '}
                  {profile.contact.allowPhone && 'Phone '}
                  {profile.contact.allowDirectMail && 'Direct Mail'}
                </dd>
              </dl>
            ) : (
              <p className="empty-state">No contact details added yet.</p>
            )}
          </div>
        )}
      </div>
      
      {/* Address Section */}
      <div className="profile-section">
        {activeSection === 'address' ? (
          <AddressForm
            address={profile.addresses[0]}
            onSubmit={handleAddressSubmit}
            onCancel={() => setActiveSection(null)}
          />
        ) : (
          <div className="profile-section-display">
            <div className="section-header">
              <h2>Address</h2>
              <button onClick={() => setActiveSection('address')} className="btn-edit">
                {profile.addresses.length ? 'Edit' : 'Add'}
              </button>
            </div>
            {profile.addresses.length ? (
              profile.addresses.map(addr => (
                <dl key={addr.id} className="profile-data">
                  <dt>Type:</dt>
                  <dd>{addr.addressType}</dd>
                  <dt>Address:</dt>
                  <dd>
                    {addr.addressLine1}<br />
                    {addr.addressLine2 && <>{addr.addressLine2}<br /></>}
                    {addr.suburb && `${addr.suburb}, `}
                    {addr.city}, {addr.region}<br />
                    {addr.postalCode && `${addr.postalCode}, `}
                    {addr.country}
                  </dd>
                </dl>
              ))
            ) : (
              <p className="empty-state">No address added yet.</p>
            )}
          </div>
        )}
      </div>
      
      {/* Employment Section */}
      <div className="profile-section">
        {activeSection === 'employment' ? (
          <EmploymentForm
            employment={profile.employment}
            onSubmit={handleEmploymentSubmit}
            onCancel={() => setActiveSection(null)}
          />
        ) : (
          <div className="profile-section-display">
            <div className="section-header">
              <h2>Employment & Income</h2>
              <button onClick={() => setActiveSection('employment')} className="btn-edit">
                Edit
              </button>
            </div>
            {profile.employment ? (
              <dl className="profile-data">
                <dt>Status:</dt>
                <dd>{profile.employment.employmentStatus}</dd>
                <dt>Occupation:</dt>
                <dd>{profile.employment.occupation}</dd>
                <dt>Employer:</dt>
                <dd>{profile.employment.employerName}</dd>
                <dt>Monthly Income:</dt>
                <dd>N$ {profile.employment.totalMonthlyIncome?.toLocaleString()}</dd>
              </dl>
            ) : (
              <p className="empty-state">No employment details added yet.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
```

---

## CSS Styling

Create `src/styles/profile.css`:

```css
.profile-page {
  max-width: 900px;
  margin: 0 auto;
  padding: 24px;
}

.profile-section {
  background: white;
  border-radius: 8px;
  padding: 24px;
  margin-bottom: 24px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.profile-data {
  display: grid;
  grid-template-columns: 180px 1fr;
  gap: 12px 24px;
}

.profile-data dt {
  font-weight: 600;
  color: #475569;
}

.profile-data dd {
  margin: 0;
  color: #1e293b;
}

.empty-state {
  color: #94a3b8;
  font-style: italic;
}

/* Form Styles */
.form-section {
  margin-bottom: 32px;
}

.form-section h4 {
  margin-bottom: 16px;
  color: #1e293b;
  font-size: 18px;
}

.form-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}

.form-group {
  display: flex;
  flex-direction: column;
}

.form-group label {
  font-weight: 500;
  margin-bottom: 6px;
  color: #475569;
  font-size: 14px;
}

.form-group input,
.form-group select,
.form-group textarea {
  padding: 10px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 6px;
  font-size: 15px;
  transition: border-color 0.2s;
}

.form-group input:focus,
.form-group select:focus,
.form-group textarea:focus {
  outline: none;
  border-color: #10a867;
  box-shadow: 0 0 0 3px rgba(16, 168, 103, 0.1);
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
  padding: 8px 0;
}

.checkbox-label input[type="checkbox"] {
  width: 18px;
  height: 18px;
  cursor: pointer;
}

.checkbox-group {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 8px;
}

.checkbox-group-vertical {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.form-help-text {
  font-size: 14px;
  color: #64748b;
  margin-bottom: 12px;
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 24px;
  padding-top: 24px;
  border-top: 1px solid #e2e8f0;
}

/* Buttons */
.btn-primary,
.btn-secondary,
.btn-edit {
  padding: 10px 20px;
  border-radius: 6px;
  font-weight: 500;
  font-size: 15px;
  cursor: pointer;
  transition: all 0.2s;
  border: none;
}

.btn-primary {
  background: #10a867;
  color: white;
}

.btn-primary:hover:not(:disabled) {
  background: #0d8b56;
}

.btn-primary:disabled {
  background: #94a3b8;
  cursor: not-allowed;
}

.btn-secondary {
  background: #f1f5f9;
  color: #475569;
}

.btn-secondary:hover {
  background: #e2e8f0;
}

.btn-edit {
  background: transparent;
  color: #10a867;
  border: 1px solid #10a867;
}

.btn-edit:hover {
  background: #f0fdf4;
}

/* Alerts */
.alert {
  padding: 12px 16px;
  border-radius: 6px;
  margin-bottom: 16px;
}

.alert-success {
  background: #f0fdf4;
  color: #166534;
  border: 1px solid #86efac;
}

.alert-error {
  background: #fef2f2;
  color: #991b1b;
  border: 1px solid #fca5a5;
}

.loading {
  text-align: center;
  padding: 48px;
  color: #64748b;
}

.error {
  text-align: center;
  padding: 48px;
  color: #dc2626;
}
```

---

## Usage Example

```tsx
import { ProfilePage } from './pages/ProfilePage';

function App() {
  return (
    <div className="app">
      <ProfilePage />
    </div>
  );
}
```

---

## Summary

This implementation provides:

✅ **Complete type safety** - All types match database entities  
✅ **Modular components** - Each section in its own component  
✅ **API integration** - Service layer for all endpoints  
✅ **Form validation** - Required fields and max lengths  
✅ **Error handling** - User-friendly error messages  
✅ **Loading states** - Feedback during async operations  
✅ **Responsive layout** - Works on mobile and desktop  
✅ **Conditional fields** - Shows/hides based on user input  
✅ **Checkbox groups** - Multiple selections for preferences  
✅ **Success feedback** - Confirmation messages after updates  

All fields match the database schema exactly!

