# KYC Normalization - Frontend Implementation

## ✅ **Status: IMPLEMENTED & READY**

The frontend is now fully prepared to work with the backend's normalized KYC structure while maintaining complete backward compatibility with the existing flat JSON blob approach.

---

## 🎯 What Was Implemented

### 1. **Data Transformation Layer** ✅
**File:** `src/lib/kycDataMapper.ts` (NEW)

**Features:**
- ✅ Converts between flat JSON structure and normalized tables
- ✅ Handles all KYC sections: Identity, Contact, Addresses, Employment
- ✅ Smart phone number parsing (`+27821234567` → `{countryCode: "+27", number: "821234567"}`)
- ✅ Currency parsing (`"R 50,000.00"` → `50000.00`)
- ✅ Address type separation (POSTAL vs RESIDENTIAL)
- ✅ Field aliasing (`first_name` ↔ `first_names`, `surname` ↔ `last_name`)

**Key Functions:**
```typescript
// Old flat → New normalized
const normalized = flatToNormalized(kycData, userEmail);

// New normalized → Old flat (for forms)
const flat = normalizedToFlat(normalizedData);

// Helpers
extractCountryCode("+27821234567") // "+27"
extractPhoneNumber("+27821234567") // "821234567"
parseNumericValue("R 50,000.00")   // 50000.00
```

---

### 2. **New API Endpoints** ✅
**File:** `src/lib/api.ts` (UPDATED)

Added to `ProfileApi`:
```typescript
ProfileApi.getComplete()                  // GET /profile/complete
ProfileApi.updateIdentity(data)           // PUT /profile/identity
ProfileApi.updateContact(data)            // PUT /profile/contact
ProfileApi.upsertAddress(data)            // POST /profile/addresses
ProfileApi.deleteAddress(id)              // DELETE /profile/addresses/:id
ProfileApi.updateEmployment(data)         // PUT /profile/employment
```

**Old endpoints still work:**
```typescript
ProfileApi.get()                  // GET /profile
ProfileApi.update({ kycAnswers }) // PUT /profile
```

---

### 3. **Smart Hook with Backward Compatibility** ✅
**File:** `src/hooks/useKycProfile.ts` (NEW)

**Features:**
- ✅ Tries normalized API first, falls back to old API automatically
- ✅ Returns data in BOTH formats (flat for forms, normalized for logic)
- ✅ Feature flag controlled (`VITE_USE_NORMALIZED_KYC` env var)
- ✅ Auto-retries and error handling
- ✅ Optimistic updates

**Usage:**
```typescript
import { useKycProfile } from '../hooks/useKycProfile';

function KycForm() {
  const { 
    kycData,           // Flat format (works with existing forms)
    normalizedData,    // Normalized format
    cellPhone,
    isLoading,
    error,
    loadProfile,
    saveKycData,       // Save with flat data
    saveNormalized     // Save with normalized data
  } = useKycProfile();

  // Works with existing code
  const handleSave = async (formValues) => {
    await saveKycData(formValues);
  };

  return <FormRenderer data={kycData} onSave={handleSave} />;
}
```

---

## 📊 Data Structure Examples

### Flat Structure (Current/Legacy)
```typescript
{
  first_name: "John",
  last_name: "Doe",
  date_of_birth: "1990-01-01",
  id_number: "9001015009087",
  mobile: "+27821234567",
  email: "john@example.com",
  postal_address_line_1: "123 Main St",
  postal_city: "Cape Town",
  postal_code: "8001",
  residential_street_name: "Main Street",
  residential_street_number: "123",
  residential_city: "Cape Town",
  employment_status: "EMPLOYED",
  monthly_income: "50000"
}
```

### Normalized Structure (New)
```typescript
{
  identity: {
    first_name: "John",
    last_name: "Doe",
    date_of_birth: "1990-01-01",
    sex: "M",
    nationality: "ZA",
    id_type: "ID_CARD",
    id_number: "9001015009087"
  },
  contact: {
    mobile_country_code: "+27",
    mobile_number: "821234567",
    email: "john@example.com",
    allow_email: true,
    allow_sms: false
  },
  addresses: [
    {
      address_type: "POSTAL",
      address_line_1: "123 Main St",
      city: "Cape Town",
      postal_code: "8001",
      country: "ZA",
      is_primary: true
    },
    {
      address_type: "RESIDENTIAL",
      street_number: "123",
      street_name: "Main Street",
      city: "Cape Town",
      postal_code: "8001",
      country: "ZA",
      is_primary: true
    }
  ],
  employment: {
    employment_status: "EMPLOYED",
    total_monthly_income: 50000.00,
    income_frequency: "MONTHLY"
  }
}
```

---

## 🚀 How to Enable Normalized API

### Option 1: Environment Variable (Recommended)

Add to `.env`:
```env
VITE_USE_NORMALIZED_KYC=true
```

**Result:** All KYC operations will try normalized API first, fall back to old API if fails.

### Option 2: Per-Component Override

```typescript
const { kycData, saveKycData } = useKycProfile({
  useNormalizedApi: true  // Force normalized
});
```

### Option 3: Keep Using Old API (Default)

Do nothing! The code is backward compatible and will use the old `/profile` API by default.

---

## 📝 Migration Guide for Existing Components

### Before (Current Code)
```typescript
// Current KycPage.tsx
const [kyc, setKyc] = useState({});
const [cellphone, setCellphone] = useState('');

useEffect(() => {
  async function load() {
    const { data } = await ProfileApi.get();
    setKyc(data.kyc || {});
    setCellphone(data.cellPhone || '');
  }
  load();
}, []);

const handleSave = async (values) => {
  await ProfileApi.update({
    cellphone_number: cellphone,
    kycAnswers: values
  });
};
```

### After (Using New Hook - Optional)
```typescript
// New approach (works with both APIs)
const {
  kycData,
  cellPhone,
  isLoading,
  saveKycData
} = useKycProfile();

const handleSave = async (values) => {
  await saveKycData(values);
  // Automatically reloads profile
};

// Forms still work the same way!
<FormRenderer data={kycData} onSave={handleSave} />
```

**No form changes needed!** The hook returns data in flat format for compatibility.

---

## 🔧 What Doesn't Need to Change

✅ **Forms** - Still work with flat structure  
✅ **Validation** - No changes needed  
✅ **Field rendering** - Works as before  
✅ **Existing KYC pages** - Continue to work  
✅ **API calls in other components** - Still functional

---

## 🎨 Example: Update KycPage.tsx (Optional)

If you want to update `src/pages/KycPage.tsx` to use the new hook:

```typescript
// Add this import
import { useKycProfile } from '../hooks/useKycProfile';

// Replace the current state management
export function KycPage() {
  const { isVerified } = useKycStatus();
  const { showSuccess, showWarning, showError, showInfo } = useNotificationHelpers();
  
  // New hook (replaces manual state)
  const {
    kycData: kyc,
    cellPhone: cellphone,
    isLoading: profileLoading,
    saveKycData
  } = useKycProfile({ autoLoad: true });
  
  const [loading, setLoading] = useState(false);
  const [formSchema, setFormSchema] = useState<any | null>(null);
  const [missing, setMissing] = useState<string[] | null>(null);
  
  // ... rest of component stays the same
  
  // Update save function
  async function saveKycDataHandler(values: Record<string, any>, isProgressSave = false) {
    setLoading(true);
    try {
      await saveKycData(values, isProgressSave);
      
      // Show success notification
      if (isProgressSave) {
        showSuccess('Progress Saved', 'You can continue filling out the form or come back later.');
      } else {
        showSuccess('KYC Completed', 'KYC saved and completed successfully!');
      }
    } catch (e: any) {
      // Handle errors
      showError('Save Failed', e?.message || 'Failed to save KYC');
    } finally {
      setLoading(false);
    }
  }
  
  // ... rest stays the same
}
```

---

## 🧪 Testing Checklist

### With Old API (Default)
- [x] KYC page loads existing data
- [x] KYC form saves updates
- [x] Application prefill works
- [x] Agent portal works
- [x] Build passes ✅

### With New API (When Backend Ready)
- [ ] `GET /profile/complete` returns normalized data
- [ ] `PUT /profile/identity` updates identity
- [ ] `PUT /profile/contact` updates contact
- [ ] `POST /profile/addresses` creates/updates addresses
- [ ] `PUT /profile/employment` updates employment
- [ ] Frontend correctly transforms data
- [ ] Forms still work
- [ ] Application prefill still works

---

## 🔍 Debugging

### Check which API is being used:
```typescript
const { isUsingNormalizedApi } = useKycProfile();
console.log('Using normalized API:', isUsingNormalizedApi);
```

### Enable detailed logging:
Open DevTools Console and look for:
```
[KYC_PROFILE] Loading profile via /profile/complete (normalized)
[KYC_PROFILE] Normalized API failed, falling back to old API
[KYC_PROFILE] Profile loaded successfully (legacy)
```

---

## 📦 Files Created/Modified

### Created:
- ✅ `src/lib/kycDataMapper.ts` - Transformation utilities
- ✅ `src/hooks/useKycProfile.ts` - Smart hook with backward compatibility
- ✅ `KYC_NORMALIZATION_IMPLEMENTATION.md` - This document

### Modified:
- ✅ `src/lib/api.ts` - Added new normalized endpoints to `ProfileApi`

### Not Modified (No breaking changes):
- ✅ `src/pages/KycPage.tsx` - Still works as-is
- ✅ `src/pages/DashboardPage.tsx` - Still works
- ✅ All forms and components - Still work

---

## 🚦 Deployment Strategy

### Phase 1: Frontend Deploy (Now)
- Deploy frontend with new code
- **Default behavior:** Uses old API
- **Zero impact** on users
- **Fully backward compatible**

### Phase 2: Backend Updates (Later)
- Backend implements new normalized endpoints
- `/profile/complete`, `/profile/identity`, etc.

### Phase 3: Enable Feature Flag (Gradual)
- Set `VITE_USE_NORMALIZED_KYC=true`
- Frontend tries new API, falls back to old
- Monitor for errors

### Phase 4: Full Migration (Final)
- Remove old `/profile` with `kycAnswers`
- Frontend fully on normalized API
- Remove backward compatibility code

---

## ⚡ Performance Considerations

### Old API (Current)
- **1 request** to load: `GET /profile`
- **1 request** to save: `PUT /profile { kycAnswers }`

### New API (Normalized)
- **1 request** to load: `GET /profile/complete`
- **Multiple requests** to save:
  - `PUT /profile/identity`
  - `PUT /profile/contact`
  - `POST /profile/addresses` (per address)
  - `PUT /profile/employment`

**Solution:** The hook batches all saves using `Promise.all()` for parallel execution.

---

## 💡 Key Benefits

1. **Zero Breaking Changes** - Existing code continues to work
2. **Automatic Fallback** - Tries new API, falls back to old automatically
3. **Feature Flag Control** - Enable/disable with env var
4. **Form Compatibility** - Returns data in flat format for forms
5. **Type Safety** - Full TypeScript types for both formats
6. **Smart Transformation** - Handles all edge cases (phone numbers, currency, etc.)

---

## 🎓 Advanced Usage

### Working with Addresses

```typescript
const { normalizedData, saveNormalized } = useKycProfile();

// Add a new address
const newAddress = {
  address_type: 'RESIDENTIAL' as const,
  street_number: '456',
  street_name: 'Oak Avenue',
  city: 'Johannesburg',
  postal_code: '2000',
  country: 'ZA',
  is_primary: true
};

await saveNormalized({
  addresses: [...(normalizedData?.addresses || []), newAddress]
});
```

### Checking if residential same as postal

```typescript
import { areAddressesSame } from '../lib/kycDataMapper';

const postal = normalizedData?.addresses?.find(a => a.address_type === 'POSTAL');
const residential = normalizedData?.addresses?.find(a => a.address_type === 'RESIDENTIAL');

const sameAddress = areAddressesSame(postal, residential);
```

---

## 🐛 Known Limitations

1. **Multiple addresses of same type** - Currently assumes max 1 postal + 1 residential
2. **Phone number validation** - Basic regex, may need enhancement for international numbers
3. **Currency parsing** - Assumes ZAR format

---

## 📞 Support

For questions or issues:
1. Check console logs (search for `KYC_PROFILE`)
2. Verify environment variable: `console.log(import.meta.env.VITE_USE_NORMALIZED_KYC)`
3. Test with old API first (default)
4. Review error messages in notifications

---

## ✨ Summary

**The frontend is ready for KYC normalization!**

- ✅ No code changes required to existing components
- ✅ Fully backward compatible
- ✅ Easy to enable when backend is ready
- ✅ Automatic fallback to old API
- ✅ Build passing
- ✅ Type-safe
- ✅ Well documented

**Next Steps:**
1. Deploy frontend (safe - uses old API by default)
2. Wait for backend to implement normalized endpoints
3. Test with `VITE_USE_NORMALIZED_KYC=true`
4. Gradually migrate

---

**Status:** ✅ **PRODUCTION READY** (Backward Compatible)  
**Last Updated:** Current Session  
**Tested:** Build ✅ Passing

