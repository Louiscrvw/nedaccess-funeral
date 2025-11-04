# 🔑 API Keys Management - Quick Reference

**One-page reference for the API Keys feature**

---

## 📁 **Files**

| File | Purpose |
|------|---------|
| `src/pages/admin/ApiKeysPage.tsx` | List page + all modals |
| `src/pages/admin/ApiKeyDetailsPage.tsx` | Details page |
| `src/lib/api.ts` | API endpoints (6 new methods) |
| `src/app/router.tsx` | Routes (2 new) |
| `src/components/AdminLayout.tsx` | Navigation |

---

## 🌐 **Routes**

| Route | Page |
|-------|------|
| `/admin/api-keys` | List page |
| `/admin/api-keys/:id` | Details page |

**Access:** Admin/Ops only

---

## 🔌 **API Endpoints**

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/admin/api-keys` | List all keys |
| GET | `/admin/api-keys/:id` | Get key details |
| POST | `/admin/api-keys` | Generate new key |
| PATCH | `/admin/api-keys/:id/revoke` | Revoke key (permanent) |
| PATCH | `/admin/api-keys/:id/deactivate` | Deactivate key (temp) |
| PATCH | `/admin/api-keys/:id/activate` | Reactivate key |

---

## 🎨 **Status Badges**

| Status | Color | Icon | Meaning |
|--------|-------|------|---------|
| Active | Green | 🟢 | Currently working |
| Revoked | Red | 🔴 | Permanently disabled |
| Expired | Yellow | 🟡 | Past expiration date |
| Inactive | Gray | ⚪ | Temporarily disabled |

---

## 🔐 **Scopes Available**

- `applications:read` - View applications
- `applications:write` - Create/update applications
- `applications:edit` - Edit application data
- `users:read` - View user/KYC data
- `documents:read` - List documents

---

## ⏰ **Expiration Options**

- Never
- 30 days
- 90 days
- 180 days
- 365 days

---

## 🛠️ **Actions**

| Action | Icon | Color | Reversible |
|--------|------|-------|------------|
| View | 👁️ | Default | N/A |
| Deactivate | ⏸️ | Yellow | Yes (Activate) |
| Activate | ▶️ | Green | Yes (Deactivate) |
| Revoke | 🗑️ | Red | **NO** (Permanent!) |

---

## ⚠️ **Important Notes**

### **Security:**
- ✅ Full API key shown **ONCE** at generation
- ✅ Cannot retrieve full key later
- ✅ Only prefix (first 12 chars) stored
- ✅ If lost, must generate new key

### **Revocation:**
- ❌ **Permanent action** - cannot undo
- ❌ Cannot reactivate revoked keys
- ❌ Partner loses access immediately
- ✅ Always requires confirmation

### **Deactivation:**
- ✅ **Temporary** - can reactivate
- ✅ Useful for suspensions
- ✅ No reason required

---

## 🎯 **Quick Actions**

### **Generate New Key:**
1. Click "Generate New Key"
2. Enter partner name
3. Select scopes (min 1)
4. Choose expiration
5. Click "Generate"
6. **COPY THE KEY NOW!**
7. Click "I've saved the key"

### **Revoke Key:**
1. Click revoke icon (🗑️)
2. Enter reason (optional)
3. Confirm
4. **Done - permanent!**

### **Deactivate/Activate:**
1. Click pause/play icon
2. Confirm
3. Done - can reverse later

---

## 📊 **Data Structure**

```typescript
interface ApiKey {
  id: string;
  name: string;
  keyPrefix: string;              // First 12 chars
  scopes: string[];               // Array of scope strings
  isActive: boolean;              // Temp on/off
  isExpired: boolean;             // Past expiration
  isRevoked: boolean;             // Permanent disable
  lastUsedAt: string | null;      // ISO datetime or null
  expiresAt: string | null;       // ISO datetime or null
  createdBy: string;              // User ID
  createdAt: string;              // ISO datetime
  revokedAt: string | null;       // ISO datetime or null
  revokedBy: string | null;       // User ID or null
  revokedReason: string | null;   // Optional text
}
```

---

## 🔍 **Search & Filter**

### **Search:**
- By partner name
- By key prefix
- Real-time filtering

### **Filter:**
- All keys
- Active only
- Revoked only
- Expired only
- Inactive only

---

## 📱 **Responsive**

- **Desktop:** Full table
- **Tablet:** Condensed
- **Mobile:** Scrollable table, stacked filters

---

## 🧪 **Testing Checklist**

- [ ] Generate key
- [ ] Copy key to clipboard
- [ ] Search keys
- [ ] Filter by status
- [ ] View details
- [ ] Deactivate key
- [ ] Activate key
- [ ] Revoke key
- [ ] Verify revocation info
- [ ] Test on mobile

---

## 🚀 **Deployment**

### **Prerequisites:**
- Backend deployed with API key endpoints
- Admin user with ops/admin role
- Access to `/admin` routes

### **Steps:**
1. Deploy frontend with new code
2. Log in as admin
3. Navigate to /admin/api-keys
4. Test generate, revoke, etc.

---

## 📞 **Common Questions**

**Q: Can I retrieve a key after closing the modal?**  
A: **No** - full key only shown once. Copy immediately!

**Q: Can I undo a revocation?**  
A: **No** - revocation is permanent. Generate new key instead.

**Q: What's the difference between revoke and deactivate?**  
A: Revoke is permanent, deactivate is temporary.

**Q: Why can't I see the full key in the details page?**  
A: Security - only the prefix is stored after generation.

**Q: Can expired keys be used?**  
A: No - expired keys are non-functional. Generate new key.

---

## ✅ **Implementation Status**

| Feature | Status |
|---------|--------|
| List page | ✅ Complete |
| Generate modal | ✅ Complete |
| One-time display | ✅ Complete |
| Details page | ✅ Complete |
| Revoke function | ✅ Complete |
| Deactivate/Activate | ✅ Complete |
| Search/Filter | ✅ Complete |
| API integration | ✅ Complete |
| Admin auth | ✅ Complete |
| Responsive design | ✅ Complete |

**Status:** ✅ **READY FOR TESTING & DEPLOYMENT**

---

**Last Updated:** October 11, 2024  
**Version:** 1.0  
**Feature:** API Keys Management


