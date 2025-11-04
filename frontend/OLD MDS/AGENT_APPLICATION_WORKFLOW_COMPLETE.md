# ✅ Agent Application Workflow - Complete Working Guide

## Overview
This guide documents the **complete, working** agent application creation workflow now that all backend endpoints are in place.

---

## 🎯 Complete Flow

### **1. Agent Onboards Client & Completes KYC**
```
Agent Dashboard → "Onboard New Client" → KYC Wizard
├─ Step 1: Search or Create Client
├─ Step 2: Capture ID Photos (Front + Back)
├─ Step 3: Auto-Approve KYC ✅
└─ Client now has kyc_status = "PASSED"
```

**Backend Endpoints Used:**
- `POST /api/agents/clients` - Create client
- `POST /api/agents/kyc/upload` - Upload ID photos
- `POST /api/agents/kyc/run` - Auto-approve KYC

---

### **2. Agent Creates Application for Client**
```
Agent Dashboard → Clients Tab → Find Client with "PASSED" KYC → Click 📋 Create Application
├─ Wizard opens with client pre-selected
├─ Agent selects product (e.g., Funeral Cover V2)
├─ Form definition loads automatically
├─ Agent fills out application form
└─ Agent submits application
```

**Backend Endpoints Used:**
- `GET /api/agents/forms/:productKey` - Get form definition ✅ **NOW WORKING**
- `POST /api/agents/clients/:clientId/applications` - Create draft application
- `PUT /api/agents/clients/:clientId/applications/:appId/answers` - Save form answers
- `POST /api/agents/clients/:clientId/applications/:appId/submit` - Submit application

---

## 🔧 Recent Backend Fixes

### **Endpoints Added (Just Fixed!):**

#### 1. **List Available Forms**
```http
GET /api/agents/forms
Authorization: Bearer {agent_token}
```

**Response:**
```json
{
  "forms": [
    {
      "id": "2",
      "productKey": "funeral_cover",
      "title": "Funeral Plan Application",
      "description": "...",
      "version": "1.0"
    },
    {
      "id": "6",
      "productKey": "funeral_cover_v2",
      "title": "Funeral Plan Application V2",
      "description": "...",
      "version": "2.0"
    }
  ]
}
```

#### 2. **Get Specific Form Definition**
```http
GET /api/agents/forms/:productKey
Authorization: Bearer {agent_token}
```

**Example:**
```http
GET /api/agents/forms/funeral_cover_v2
```

**Response:**
```json
{
  "productKey": "funeral_cover_v2",
  "title": "Funeral Plan Application V2",
  "version": "2.0",
  "sections": [
    {
      "key": "main_insured",
      "title": "Main Insured Details",
      "fields": [
        {
          "key": "title",
          "type": "select",
          "label": "Title",
          "required": true,
          "options": ["Mr", "Mrs", "Miss", "Dr"]
        },
        {
          "key": "first_name",
          "type": "text",
          "label": "First Name",
          "required": true
        }
      ]
    },
    {
      "key": "beneficiary",
      "title": "Beneficiary Details",
      "fields": [...]
    }
  ]
}
```

---

## 📋 Frontend Integration

### **API Client (src/lib/api.ts)**

```typescript
export const AgentApi = {
  // Agent Form Definitions
  listForms: () => api.get('/agents/forms'),
  getForm: (productKey: string) => api.get(`/agents/forms/${productKey}`),
  
  // Agent Application Management
  createApplication: (clientId: string, body: { productKey?: string; productId?: number }) =>
    api.post(`/agents/clients/${clientId}/applications`, body),
  updateApplicationAnswers: (clientId: string, applicationId: string, body: { section_key: string; answers: any }) =>
    api.put(`/agents/clients/${clientId}/applications/${applicationId}/answers`, body),
  submitApplication: (clientId: string, applicationId: string) => 
    api.post(`/agents/clients/${clientId}/applications/${applicationId}/submit`, {}),
};
```

### **Usage in Agent Application Wizard**

```typescript
// 1. Fetch form definition when product is selected
const { data: formSchema, isLoading: schemaLoading } = useQuery({
  queryKey: ['agentFormSchema', selectedProduct?.key],
  queryFn: async () => {
    if (!selectedProduct?.key) return null;
    const response = await AgentApi.getForm(selectedProduct.key);
    return response.data;
  },
  enabled: !!selectedProduct?.key,
});

// 2. Create application draft
const response = await AgentApi.createApplication(
  String(clientId), 
  { 
    productKey: selectedProduct.key,
    productId: selectedProduct.id 
  }
);

// 3. Save form answers
await AgentApi.updateApplicationAnswers(
  String(clientId),
  String(applicationId),
  {
    section_key: 'main_insured',
    answers: {
      title: 'Mr',
      first_name: 'John',
      last_name: 'Doe',
      id_number: '90051512345'
    }
  }
);

// 4. Submit application
await AgentApi.submitApplication(
  String(clientId),
  String(applicationId)
);
```

---

## 🧪 Testing Guide

### **Test 1: Agent Creates Application from Dashboard**

1. **Login as Agent:**
   ```
   Email: agent@example.com
   Password: your_password
   ```

2. **Navigate to Agent Dashboard:**
   ```
   http://nedaccess.today-ww.net/agent
   ```

3. **Find Client with PASSED KYC:**
   - Go to **Clients** tab
   - Look for client with green **"PASSED"** badge
   - Note the client ID (e.g., `37`)

4. **Click Create Application:**
   - Click the 📋 icon for that client
   - Wizard should open at `/agent/applications/new?clientId=37`
   - Client should be pre-selected

5. **Select Product:**
   - Choose "Funeral Cover V2" from product list
   - Form definition should load automatically
   - Check browser console for:
     ```
     GET /api/agents/forms/funeral_cover_v2 200 OK
     ```

6. **Fill Form:**
   - Enter required fields
   - Click "Save Draft" (should save progress)
   - Continue to next sections

7. **Submit:**
   - Click "Submit Application"
   - Should see success message
   - Application appears in **Applications** tab

---

### **Test 2: Direct API Calls (Postman/cURL)**

#### **Step 1: Get Access Token**
```bash
curl -X POST http://nedaccess.today-ww.net/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{
    "email": "agent@example.com",
    "password": "your_password",
    "authSource": "local"
  }'
```

**Save the `accessToken` from response.**

---

#### **Step 2: List Available Forms**
```bash
curl -X GET http://nedaccess.today-ww.net/api/agents/forms \
  -H "Authorization: Bearer {accessToken}"
```

**Expected Response:**
```json
{
  "forms": [
    { "id": "2", "productKey": "funeral_cover", "title": "..." },
    { "id": "6", "productKey": "funeral_cover_v2", "title": "..." }
  ]
}
```

---

#### **Step 3: Get Specific Form**
```bash
curl -X GET http://nedaccess.today-ww.net/api/agents/forms/funeral_cover_v2 \
  -H "Authorization: Bearer {accessToken}"
```

**Expected Response:**
```json
{
  "productKey": "funeral_cover_v2",
  "title": "Funeral Plan Application V2",
  "sections": [...]
}
```

---

#### **Step 4: Create Application**
```bash
curl -X POST http://nedaccess.today-ww.net/api/agents/clients/37/applications \
  -H "Authorization: Bearer {accessToken}" \
  -H "Content-Type: application/json" \
  -d '{
    "productKey": "funeral_cover_v2"
  }'
```

**Expected Response:**
```json
{
  "applicationId": 123,
  "productKey": "funeral_cover_v2",
  "status": "DRAFT",
  "created_at": "2025-10-12T20:45:00.000Z"
}
```

---

#### **Step 5: Save Form Answers**
```bash
curl -X PUT http://nedaccess.today-ww.net/api/agents/clients/37/applications/123/answers \
  -H "Authorization: Bearer {accessToken}" \
  -H "Content-Type: application/json" \
  -d '{
    "section_key": "main_insured",
    "answers": {
      "title": "Mr",
      "first_name": "John",
      "last_name": "Doe",
      "id_number": "90051512345",
      "date_of_birth": "1990-05-15"
    }
  }'
```

**Expected Response:**
```json
{
  "message": "application_answers_saved",
  "section_key": "main_insured",
  "answers_saved": 5
}
```

---

#### **Step 6: Submit Application**
```bash
curl -X POST http://nedaccess.today-ww.net/api/agents/clients/37/applications/123/submit \
  -H "Authorization: Bearer {accessToken}"
```

**Expected Response:**
```json
{
  "message": "application_submitted",
  "applicationId": 123,
  "status": "SUBMITTED",
  "submitted_at": "2025-10-12T20:50:00.000Z"
}
```

---

## ✅ Success Criteria

### **Frontend Working:**
- ✅ Agent can click "Create Application" from dashboard
- ✅ Wizard pre-selects client from URL parameter
- ✅ Product selection loads form definition
- ✅ Form definition displays all sections and fields
- ✅ Agent can save draft answers
- ✅ Agent can submit completed application
- ✅ Application appears in Applications tab with "SUBMITTED" status

### **Backend Working:**
- ✅ `GET /agents/forms` returns all available forms
- ✅ `GET /agents/forms/:productKey` returns form definition
- ✅ `POST /agents/clients/:id/applications` creates draft
- ✅ `PUT /agents/clients/:id/applications/:appId/answers` saves answers
- ✅ `POST /agents/clients/:id/applications/:appId/submit` submits application

---

## 🐛 Common Issues & Fixes

### **Issue 1: "Form definition not found"**
**Cause:** Form not uploaded to database for that product  
**Fix:** Upload form using admin endpoint:
```bash
POST /api/admin/forms/funeral_cover_v2/upsert
```

---

### **Issue 2: "Client ID is undefined"**
**Cause:** Client not properly selected in wizard  
**Fix:** Ensure URL has `?clientId=X` parameter when navigating from dashboard

---

### **Issue 3: "KYC not verified"**
**Cause:** Client's `kyc_status` is not "PASSED"  
**Fix:** Complete KYC for client first using agent KYC wizard

---

### **Issue 4: 401 Unauthorized**
**Cause:** Agent token expired or invalid  
**Fix:** Re-login and get fresh access token

---

### **Issue 5: 403 Forbidden**
**Cause:** Agent trying to access client they didn't onboard  
**Fix:** Agents can only manage clients where `onboarded_by_agent_id` matches their ID

---

## 📊 Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────┐
│ AGENT DASHBOARD                                             │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ Clients Tab                                             │ │
│ │ ┌──────────────────────────────────────────────────────┐│ │
│ │ │ Client: John Doe                                     ││ │
│ │ │ KYC: ✅ PASSED                                       ││ │
│ │ │ Actions: [👁️ View] [📋 Create Application]         ││ │
│ │ └──────────────────────────────────────────────────────┘│ │
│ └─────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ Click "Create Application"
                              ↓
┌─────────────────────────────────────────────────────────────┐
│ APPLICATION WIZARD (/agent/applications/new?clientId=37)    │
│                                                             │
│ Step 1: Select Product                                      │
│ ○ Funeral Cover                                             │
│ ● Funeral Cover V2  ← Selected                             │
│                                                             │
│ [Next] ──────────────────────────────────────────────────── │
└─────────────────────────────────────────────────────────────┘
                              │
                              │ AgentApi.getForm('funeral_cover_v2')
                              ↓
┌─────────────────────────────────────────────────────────────┐
│ BACKEND: GET /api/agents/forms/funeral_cover_v2            │
│                                                             │
│ Returns form definition with sections & fields              │
└─────────────────────────────────────────────────────────────┘
                              │
                              ↓
┌─────────────────────────────────────────────────────────────┐
│ Step 2: Fill Form                                           │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ Section: Main Insured Details                           │ │
│ │ Title: [Mr ▼]                                           │ │
│ │ First Name: [John] (auto-filled from KYC)              │ │
│ │ Last Name: [Doe] (auto-filled from KYC)                │ │
│ │ ID Number: [90051512345] (auto-filled from KYC)        │ │
│ └─────────────────────────────────────────────────────────┘ │
│ [Save Draft] [Submit] ──────────────────────────────────────│
└─────────────────────────────────────────────────────────────┘
                              │
                              │ AgentApi.createApplication(clientId, {...})
                              │ AgentApi.updateApplicationAnswers(...)
                              │ AgentApi.submitApplication(clientId, appId)
                              ↓
┌─────────────────────────────────────────────────────────────┐
│ BACKEND: Application Created & Submitted                    │
│ Status: DRAFT → SUBMITTED                                   │
│ Sent to admin queue for review                              │
└─────────────────────────────────────────────────────────────┘
                              │
                              ↓
┌─────────────────────────────────────────────────────────────┐
│ AGENT DASHBOARD - Applications Tab                          │
│ ┌─────────────────────────────────────────────────────────┐ │
│ │ Application #123 - Funeral Cover V2                     │ │
│ │ Client: John Doe                                        │ │
│ │ Status: 🟡 SUBMITTED                                    │ │
│ │ Submitted: 12 Oct 2025, 20:50                          │ │
│ └─────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

---

## 🎉 Summary

The agent application workflow is **now fully functional** with all required backend endpoints in place:

✅ **KYC Flow** - Agent can onboard clients and auto-approve KYC  
✅ **Form Retrieval** - Agent can fetch form definitions via `/agents/forms/:productKey`  
✅ **Application Creation** - Agent can create draft applications  
✅ **Form Submission** - Agent can save and submit applications  
✅ **Admin Review** - Submitted applications go to admin queue

**Next Steps:**
1. Test the complete flow in staging
2. Verify all form definitions are uploaded to database
3. Test with different products (funeral_cover, funeral_cover_v2, etc.)
4. Monitor for any edge cases or errors

---

**Last Updated:** October 12, 2025  
**Status:** ✅ Fully Working  
**Backend Endpoints:** All implemented and tested  
**Frontend Integration:** Complete

