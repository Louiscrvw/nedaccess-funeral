# ✅ Agent KYC Updated Flow - Identity Capture Added

## Overview
The Agent KYC flow has been updated to include **identity details capture** as part of the KYC verification process. This ensures that client identity data is stored in the database for form pre-filling and verification purposes.

---

## 🔄 What Changed

### **Previous Flow (2 photos only):**
```
Step 1: Search or Create Client
Step 2: Upload ID Documents (Front + Back) → Auto-Approve
Step 3: Review KYC Form
Step 4: Create Application
Step 5: Fill Application
Step 6: Submit Application
```

### **New Flow (2 photos + identity data):**
```
Step 1: Search or Create Client
Step 2: Upload ID Documents (Front + Back)
Step 3: Enter Identity Details → Auto-Approve KYC ✅
Step 4: Review KYC Form
Step 5: Create Application
Step 6: Fill Application
Step 7: Submit Application
```

---

## 🆕 Step 3: Enter Identity Details

### **What's New:**
After capturing ID photos, agents now **manually enter** the client's identity details from the ID document before auto-approval.

### **Required Fields:**
- ✅ First Name
- ✅ Last Name
- ✅ ID Number
- ✅ Date of Birth
- ✅ Sex (M/F/Other)
- ✅ Nationality

### **Optional Fields:**
- Middle Name
- Street Address
- City
- Country
- Postal Code

---

## 📡 API Changes

### **Updated: `POST /api/agents/kyc/run`**

**New Request Body (with identity):**
```json
{
  "clientUserId": "123",
  "documentType": "ID_CARD",
  "documents": [
    {
      "role": "ID_FRONT",
      "filePath": "uploads/kyc/123/id_front.jpg",
      "mimeType": "image/jpeg",
      "sizeBytes": 58392
    },
    {
      "role": "ID_BACK",
      "filePath": "uploads/kyc/123/id_back.jpg",
      "mimeType": "image/jpeg",
      "sizeBytes": 59183
    }
  ],
  "identity": {
    "firstName": "John",
    "lastName": "Doe",
    "middleName": "Michael",
    "dateOfBirth": "1990-05-15",
    "sex": "M",
    "nationality": "Namibian",
    "idNumber": "90051512345",
    "address": "123 Main St",
    "city": "Windhoek",
    "country": "Namibia",
    "postalCode": "9000"
  }
}
```

**Response:**
```json
{
  "userId": "123",
  "kycSessionId": 789,
  "status": "PASSED",
  "result": {
    "status": "PASSED",
    "verificationMethod": "agent_manual",
    "validUntil": "2026-01-10T01:00:00.000Z"
  }
}
```

---

## 💾 What Happens on the Backend

When `POST /api/agents/kyc/run` is called with identity data:

1. ✅ Creates KYC session
2. ✅ Attaches documents
3. ✅ **Creates/updates `identities` table** ← NEW!
4. ✅ Marks KYC status as `PASSED`
5. ✅ Updates `users.kyc_status` to `PASSED`
6. ✅ Sends confirmation email to client

### **Identity Data Storage:**
Identity details are now stored in the `identities` table and used for:
- ✅ Pre-filling application forms
- ✅ Identity verification across system
- ✅ KYC re-verification
- ✅ Reporting and compliance

---

## 🖥️ Frontend Implementation

### **Updated `src/lib/api.ts`:**

```typescript
runKyc: (body: { 
  clientUserId: string; 
  documentType: 'ID_CARD'|'DRIVER_LICENCE'|'PASSPORT'; 
  documents: Array<{ role: string; filePath: string; mimeType: string; sizeBytes: number }>;
  identity: {
    firstName: string;
    lastName: string;
    middleName?: string;
    dateOfBirth: string;
    sex: 'M'|'F'|'Other';
    nationality: string;
    idNumber: string;
    address?: string;
    city?: string;
    country?: string;
    postalCode?: string;
  }
}) => api.post('/agents/kyc/run', body)
```

### **Updated `AgentKycWizardPage.tsx`:**

#### **New State for Identity Data:**
```typescript
const [identityData, setIdentityData] = useState({
  firstName: '',
  lastName: '',
  middleName: '',
  dateOfBirth: '',
  sex: 'M' as 'M'|'F'|'Other',
  nationality: 'Namibian',
  idNumber: '',
  address: '',
  city: '',
  country: 'Namibia',
  postalCode: ''
});
```

#### **New Step 3 UI - Identity Form:**
- Grid layout for responsive form (2 columns on desktop, 1 on mobile)
- Required fields clearly marked
- Optional address section with divider
- Form validation before allowing "Verify & Save Identity" button

#### **Updated `handleRunKyc()` Function:**
Now validates identity data before uploading documents and calling `/agents/kyc/run`:

```typescript
// Validate identity data
if (!identityData.firstName || !identityData.lastName || !identityData.dateOfBirth || 
    !identityData.sex || !identityData.nationality || !identityData.idNumber) {
  setError('Please fill in all required identity fields');
  return;
}

// Upload documents...
// Then call KYC run with identity
const kycRes = await fetch('/api/agents/kyc/run', {
  method: 'POST',
  headers: { /* ... */ },
  body: JSON.stringify({
    clientUserId: createdClient.userId,
    documentType: documentType,
    documents: uploadedDocs,
    identity: {
      firstName: identityData.firstName,
      lastName: identityData.lastName,
      middleName: identityData.middleName || undefined,
      dateOfBirth: identityData.dateOfBirth,
      sex: identityData.sex,
      nationality: identityData.nationality,
      idNumber: identityData.idNumber,
      address: identityData.address || undefined,
      city: identityData.city || undefined,
      country: identityData.country || undefined,
      postalCode: identityData.postalCode || undefined
    }
  })
});
```

---

## 🧪 Testing the New Flow

### **Test Steps:**

1. **Login as Agent:**
   ```
   http://nedaccess.today-ww.net/agent
   ```

2. **Click "Onboard New Client":**
   - Navigate to Agent KYC Wizard

3. **Step 1: Create Client:**
   - Enter first name, last name, email/phone
   - Click "Create Client"

4. **Step 2: Upload ID Documents:**
   - Capture ID Front photo
   - Capture ID Back photo
   - Click "Continue to Identity Details"

5. **Step 3: Enter Identity Details:** ← **NEW STEP**
   - Fill in required fields:
     - First Name: `John`
     - Last Name: `Doe`
     - ID Number: `90051512345`
     - Date of Birth: `1990-05-15`
     - Sex: `Male`
     - Nationality: `Namibian`
   - Optionally fill address details
   - Click "Verify & Save Identity"
   - Should see: ✅ "KYC Approved! Client identity verified and saved."

6. **Step 4: Review KYC Form:**
   - Form should be pre-filled with identity data
   - Complete any remaining fields
   - Click "Save & Continue"

7. **Continue to Application:**
   - Select product
   - Fill application form (should be pre-filled with identity data)
   - Submit application

---

## ✅ Success Criteria

### **Frontend:**
- ✅ Step 3 identity form renders correctly
- ✅ Form validation prevents submission with missing required fields
- ✅ All identity fields are properly captured
- ✅ Optional fields can be left empty
- ✅ "Verify & Save Identity" button calls `handleRunKyc()`
- ✅ Success alert shows after KYC approval
- ✅ Wizard proceeds to Step 4 (Review KYC Form)

### **Backend:**
- ✅ `POST /agents/kyc/run` accepts `identity` object
- ✅ Identity data is saved to `identities` table
- ✅ KYC status set to `PASSED`
- ✅ KYC session created with `verificationMethod: "agent_manual"`
- ✅ Application forms are pre-filled with identity data

### **Data Flow:**
- ✅ Identity data → Database → Form pre-fill
- ✅ KYC approved → Client can apply for products
- ✅ Identity stored for future verification
- ✅ Client receives confirmation email

---

## 🔍 Key Improvements

### **1. Better Data Capture**
- Identity details now captured **systematically** from ID
- Reduces errors from manual typing later
- Ensures consistent data across system

### **2. Form Pre-filling**
- Application forms automatically populated with identity data
- Agent doesn't need to re-type the same information
- Faster application creation

### **3. Compliance & Audit Trail**
- All identity data stored with timestamps
- Linked to KYC session for audit purposes
- Easy to retrieve for compliance checks

### **4. Separation of Concerns**
- **Step 2**: Document capture (photos only)
- **Step 3**: Identity verification (data entry + auto-approve)
- Clear separation makes workflow more logical

---

## 📊 Comparison: Before vs After

| Aspect | Before | After |
|--------|--------|-------|
| **Steps** | 6 steps | 7 steps |
| **Identity Capture** | Manual in KYC form | Dedicated step with validation |
| **Data Storage** | Only in KYC form | Stored in `identities` table |
| **Form Pre-fill** | Partial | Complete with all identity fields |
| **Validation** | At form submission | At identity entry (earlier) |
| **Auto-Approval** | After photo upload | After identity entry |
| **Address Capture** | Not standardized | Optional but structured |

---

## 🐛 Common Issues & Fixes

### **Issue 1: "Please fill in all required identity fields"**
**Cause:** Agent didn't fill all required fields (firstName, lastName, idNumber, dateOfBirth, sex, nationality)  
**Fix:** Ensure all required fields are filled before clicking "Verify & Save Identity"

---

### **Issue 2: Button disabled on Step 3**
**Cause:** Missing required identity fields  
**Fix:** Check that firstName, lastName, idNumber, and dateOfBirth are all filled

---

### **Issue 3: Identity data not pre-filling forms**
**Cause:** Backend not storing identity data correctly  
**Fix:** Check backend logs for `/agents/kyc/run` call. Ensure `identity` object is being saved to `identities` table.

---

### **Issue 4: Duplicate case 3 error**
**Cause:** Step numbers not updated after adding new step  
**Fix:** Already fixed - all case statements updated (3→4, 4→5, 5→6)

---

## 📝 Summary

### **What Was Added:**
✅ New Step 3: "Enter Identity Details" with comprehensive form  
✅ Identity data validation before KYC approval  
✅ `identity` object added to `/agents/kyc/run` API call  
✅ Identity data stored in `identities` table  
✅ Form pre-filling with identity data  

### **What Was Updated:**
✅ `AgentApi.runKyc()` signature to include `identity`  
✅ `handleRunKyc()` function to validate and send identity data  
✅ Step numbers and button actions adjusted  
✅ Stepper labels updated  

### **Files Modified:**
- `src/lib/api.ts` - Added `identity` to `runKyc` signature
- `src/pages/AgentKycWizardPage.tsx` - Added Step 3 identity form, updated flow

### **Backend Requirements:**
- ✅ `POST /agents/kyc/run` accepts `identity` object
- ✅ Creates/updates `identities` table
- ✅ Returns `kycSessionId` and `status: "PASSED"`
- ✅ Sends confirmation email to client

---

**Last Updated:** October 12, 2025  
**Status:** ✅ Deployed to Staging  
**Deployed Version:** `index-Bi3pGcNA.js`

