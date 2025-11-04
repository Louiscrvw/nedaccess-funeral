# 🧪 API Keys Testing Guide

**Quick guide to test the API Keys Management implementation**

---

## 🚀 **Quick Start (5 minutes)**

### **1. Start Your Development Server**
```bash
yarn dev
```

### **2. Log In as Admin**
```
Navigate to: http://localhost:5173/login
Use admin credentials (ops or admin role)
```

### **3. Navigate to API Keys Page**
```
Click: Admin → API Keys
Or go to: http://localhost:5173/admin/api-keys
```

---

## ✅ **Test Scenarios**

### **Test 1: View API Keys List** (1 min)

**Steps:**
1. Navigate to `/admin/api-keys`
2. Verify page loads
3. Check table displays

**Expected:**
- ✅ Page title: "API Keys"
- ✅ "Generate New Key" button visible
- ✅ Search input and status filter visible
- ✅ Table shows keys or empty state

---

### **Test 2: Generate New API Key** (2 min)

**Steps:**
1. Click "Generate New Key" button
2. Enter partner name: "Test Partner ABC"
3. Check scopes:
   - ☑️ applications:read
   - ☑️ applications:write
4. Select expiration: "90 days"
5. Click "Generate Key"

**Expected:**
- ✅ Modal opens with form
- ✅ Generate button disabled until valid
- ✅ After clicking, one-time display modal appears
- ✅ Full API key shown (starts with "sk_")
- ✅ Warning banner visible
- ✅ Key details displayed (name, scopes, expiration)

**Critical Test:**
6. Click "Copy to Clipboard" button
7. Paste in notepad (Ctrl+V / Cmd+V)
8. Verify key copied correctly
9. Click "I've saved the key"

**Expected:**
- ✅ Toast: "API key copied to clipboard"
- ✅ Modal closes
- ✅ Key appears in table
- ✅ Status shows "🟢 Active"

---

### **Test 3: Search and Filter** (1 min)

**Steps:**
1. In search box, type partner name
2. Verify table filters
3. Clear search
4. Click status dropdown
5. Select "Active"
6. Verify only active keys shown

**Expected:**
- ✅ Search filters in real-time
- ✅ Status filter works correctly
- ✅ "No keys match your filters" shows if no results

---

### **Test 4: View Key Details** (1 min)

**Steps:**
1. Click eye icon (👁️) on any key
2. Verify details page loads

**Expected:**
- ✅ URL changes to `/admin/api-keys/:id`
- ✅ "Back to List" button visible
- ✅ Key Information card shows:
  - Name
  - Key Prefix (first 12 chars)
  - Status badge
  - Scopes
  - Created By
  - Created Date
  - Expires
  - Last Used
- ✅ Actions section shows buttons

---

### **Test 5: Deactivate API Key** (1 min)

**Steps:**
1. On active key, click pause icon (⏸️) or "Deactivate" button
2. Verify confirmation modal opens
3. Read message
4. Click "Deactivate"

**Expected:**
- ✅ Modal shows partner name and key prefix
- ✅ "Temporarily disable" message displayed
- ✅ After confirm, toast appears: "API key deactivated"
- ✅ Status changes to "⚪ Inactive"
- ✅ Deactivate button becomes Activate button

---

### **Test 6: Activate API Key** (1 min)

**Steps:**
1. On inactive key, click play icon (▶️) or "Activate" button
2. Verify confirmation modal opens
3. Click "Activate"

**Expected:**
- ✅ Modal shows partner name and key prefix
- ✅ After confirm, toast appears: "API key activated"
- ✅ Status changes to "🟢 Active"
- ✅ Activate button becomes Deactivate button

---

### **Test 7: Revoke API Key** (2 min)

**Steps:**
1. On active key, click trash icon (🗑️) or "Revoke" button
2. Verify confirmation modal opens
3. Read warning message
4. Enter reason: "Testing revocation"
5. Click "Revoke Key"

**Expected:**
- ✅ Modal shows ⚠️ warning
- ✅ "This action cannot be undone" message
- ✅ Partner name and key prefix displayed
- ✅ Reason textarea visible (optional)
- ✅ After confirm, toast appears: "API key revoked successfully"
- ✅ Status changes to "🔴 Revoked"
- ✅ All action buttons disappear

**Critical Test:**
6. Click eye icon to view details
7. Verify "Revocation Information" card appears
8. Check "Revoked At", "Revoked By", and "Reason" displayed
9. Verify Activate/Deactivate buttons are hidden

**Expected:**
- ✅ Revocation info card shows with red header
- ✅ All revocation details present
- ✅ No action buttons (revoke is permanent)

---

### **Test 8: Attempt to Reactivate Revoked Key** (1 min)

**Steps:**
1. Try to activate a revoked key

**Expected:**
- ✅ No activate button available (correct behavior)
- ✅ Revoked keys cannot be changed

---

### **Test 9: Generate Key Without Scopes** (1 min)

**Steps:**
1. Click "Generate New Key"
2. Enter name but don't select any scopes
3. Try to click "Generate Key"

**Expected:**
- ✅ Button is disabled
- ✅ Cannot generate without scopes
- ✅ Form validation works

---

### **Test 10: Back Navigation** (30 sec)

**Steps:**
1. From details page, click "Back to List"
2. From any modal, click "Cancel"

**Expected:**
- ✅ "Back to List" navigates to `/admin/api-keys`
- ✅ "Cancel" closes modal without action
- ✅ No errors in console

---

## 🐛 **Error Testing**

### **Test 11: Network Error Handling** (1 min)

**Steps:**
1. Open DevTools → Network tab
2. Set throttling to "Offline"
3. Try to load keys list
4. Try to generate key

**Expected:**
- ✅ Error toast appears: "Failed to load API keys"
- ✅ Error toast appears: "Failed to generate API key"
- ✅ No crashes or blank screens
- ✅ User-friendly error messages

---

### **Test 12: Invalid Key ID** (1 min)

**Steps:**
1. Navigate to `/admin/api-keys/999999`

**Expected:**
- ✅ Error alert: "API key not found"
- ✅ "Back to List" button visible
- ✅ No crash

---

## 📱 **Responsive Testing**

### **Test 13: Mobile View** (2 min)

**Steps:**
1. Open DevTools
2. Toggle device toolbar (Ctrl+Shift+M / Cmd+Shift+M)
3. Select "iPhone 12 Pro" or similar
4. Navigate through all pages

**Expected:**
- ✅ Table scrolls horizontally on mobile
- ✅ Filters stack vertically
- ✅ Buttons are full-width on mobile
- ✅ Modals are responsive
- ✅ Text is readable
- ✅ Touch targets are appropriate size

---

## 🔍 **API Integration Testing**

### **Test 14: Check API Calls** (2 min)

**Steps:**
1. Open DevTools → Network tab
2. Filter by "api-keys"
3. Generate a new key
4. Watch network requests

**Expected API Calls:**
```
POST /api/admin/api-keys
Request Body:
{
  "name": "Test Partner ABC",
  "scopes": ["applications:read", "applications:write"],
  "expiresInDays": 90
}

Response:
{
  "id": "123",
  "name": "Test Partner ABC",
  "key": "sk_a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6...",
  "keyPrefix": "sk_a1b2c3d4",
  "scopes": ["applications:read", "applications:write"],
  "expiresAt": "2026-01-09T...",
  "createdAt": "2024-10-11T..."
}
```

**Verify:**
- ✅ Authorization header present
- ✅ Request body correct
- ✅ Response status 200
- ✅ Full key in response (only this once!)

---

### **Test 15: List API Call** (1 min)

**Steps:**
1. Refresh keys list
2. Check Network tab

**Expected API Call:**
```
GET /api/admin/api-keys

Response:
{
  "keys": [
    {
      "id": "123",
      "name": "Test Partner ABC",
      "keyPrefix": "sk_a1b2c3d4",
      "scopes": ["applications:read", "applications:write"],
      "isActive": true,
      "isExpired": false,
      "isRevoked": false,
      "lastUsedAt": null,
      "expiresAt": "2026-01-09T...",
      "createdBy": "user_456",
      "createdAt": "2024-10-11T...",
      "revokedAt": null,
      "revokedBy": null,
      "revokedReason": null
    }
  ]
}
```

**Verify:**
- ✅ Full key NOT in response (only prefix)
- ✅ All fields present
- ✅ isActive, isExpired, isRevoked flags correct

---

### **Test 16: Revoke API Call** (1 min)

**Steps:**
1. Revoke a key with reason
2. Check Network tab

**Expected API Call:**
```
PATCH /api/admin/api-keys/123/revoke

Request Body:
{
  "reason": "Testing revocation"
}

Response:
{
  "ok": true,
  "message": "API key \"Test Partner ABC\" has been revoked",
  "revokedBy": "user_456",
  "revokedAt": "2024-10-11T..."
}
```

---

## ✅ **Security Testing**

### **Test 17: One-Time Key Display** (2 min)

**Steps:**
1. Generate a new key
2. Copy the key
3. Close modal
4. Try to view key details
5. Check if full key is visible

**Expected:**
- ✅ Full key shown ONLY in one-time modal
- ✅ After closing, key is NOT retrievable
- ✅ Details page shows only prefix
- ✅ Network response does NOT include full key on subsequent calls

---

### **Test 18: Admin Permission Check** (1 min)

**Steps:**
1. Log out
2. Log in as regular user (not admin)
3. Try to navigate to `/admin/api-keys`

**Expected:**
- ✅ Redirected to login or unauthorized page
- ✅ Cannot access admin routes
- ✅ Admin sidebar not visible

---

## 📊 **Final Checklist**

Before marking complete:

### **Functional Tests:**
- [ ] List page loads
- [ ] Generate key works
- [ ] One-time display shows full key
- [ ] Copy to clipboard works
- [ ] Search filters work
- [ ] Status filter works
- [ ] View details works
- [ ] Deactivate works
- [ ] Activate works
- [ ] Revoke works
- [ ] Revocation info displays
- [ ] Revoked keys cannot be changed

### **UI/UX Tests:**
- [ ] Status badges show correct colors
- [ ] Icons display correctly
- [ ] Modals open and close
- [ ] Toasts appear
- [ ] Loading states work
- [ ] Empty states display
- [ ] Error messages are user-friendly

### **Security Tests:**
- [ ] Full key only shown once
- [ ] Admin-only access enforced
- [ ] Confirmation dialogs required
- [ ] Clipboard copy is secure

### **Responsive Tests:**
- [ ] Desktop layout works
- [ ] Tablet layout works
- [ ] Mobile layout works
- [ ] Touch targets appropriate

### **API Tests:**
- [ ] All 6 endpoints work
- [ ] Request bodies correct
- [ ] Response format correct
- [ ] Authorization headers present
- [ ] Error responses handled

---

## 🎯 **Success Criteria**

All tests should pass with:
- ✅ No console errors
- ✅ No blank screens
- ✅ User-friendly error messages
- ✅ Proper loading states
- ✅ Correct API integration
- ✅ Security features working
- ✅ Responsive design working

---

## 📞 **Report Issues**

If you find any issues during testing:

1. **Check console** for errors
2. **Check Network tab** for API failures
3. **Take screenshot** of issue
4. **Note steps to reproduce**
5. **Report with details**

---

**Testing Date:** October 11, 2024  
**Environment:** Development (localhost:5173)  
**Expected Duration:** ~20 minutes for full test suite  

**Ready to test!** 🧪


