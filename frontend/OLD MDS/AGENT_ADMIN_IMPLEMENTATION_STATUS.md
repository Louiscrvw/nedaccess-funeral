# Agent & Admin Portal Implementation Status

**Last Updated:** 2025-10-11 23:01 UTC

## 📊 Overview

This document tracks the implementation status of the Agent and Admin portals according to the comprehensive guide provided in `FRONTEND_AGENT_ADMIN_GUIDE.md`.

---

## ✅ Completed

### 1. API Layer (100% Complete)

All API endpoints from the guide have been added to `src/lib/api.ts`:

**AgentApi:**
- ✅ `listClients()` - GET /agent-clients
- ✅ `createClient()` - POST /agents/clients
- ✅ `updateClient()` - PUT /agent-clients/:id
- ✅ `deleteClient()` - DELETE /agent-clients/:id
- ✅ `listApplications()` - GET /agent-applications
- ✅ `createApplication()` - POST /agent-applications
- ✅ `getApplication()` - GET /agent-applications/:id
- ✅ `updateApplication()` - PUT /agent-applications/:id
- ✅ `submitApplication()` - POST /agent-applications/:id/submit

**AdminApi:**
- ✅ `listApplications()` - GET /admin/applications (with filters)
- ✅ `getApplicationDetails()` - GET /integrations/applications/:id/details
- ✅ `approveApplication()` - POST /admin/applications/:id/approve
- ✅ `rejectApplication()` - POST /admin/applications/:id/reject
- ✅ `listKycReviews()` - GET /admin/kyc-reviews
- ✅ `approveKyc()` - POST /admin/kyc-reviews/:id/approve
- ✅ `rejectKyc()` - POST /admin/kyc-reviews/:id/reject
- ✅ `listUsers()` - GET /admin/users (with filters)
- ✅ `updateUser()` - PUT /admin/users/:id
- ✅ `deleteUser()` - DELETE /admin/users/:id
- ✅ `getApplicationStats()` - GET /admin/reports/applications
- ✅ `getKycStats()` - GET /admin/reports/kyc

### 2. Existing Pages

**Agent Pages:**
- ✅ `AgentDashboardPage.tsx` - Client list with basic CRUD
- ✅ `AgentApplicationPage.tsx` - Application management
- ✅ `CreateClientDialog.tsx` - Client creation form

**Admin Pages:**
- ✅ `SubmittedApplicationsPage.tsx` - Lists submitted applications
- ✅ `ApplicationFullPage.tsx` - Basic application view (needs enhancement)
- ✅ `UsersPage.tsx` - User management (basic)
- ✅ `ReportsPage.tsx` - Basic reports
- ✅ `NotificationsPage.tsx` - Notifications
- ✅ `ApiKeysPage.tsx` - API key management
- ✅ `AwsCredentialsPage.tsx` - AWS credentials

---

## 🚧 Needs Implementation/Enhancement

### Agent Portal

#### 1. Client Management (70% Complete)
**Status:** Mostly working but needs enhancement

**What Works:**
- List clients (basic)
- Create client
- Update client
- Delete client

**What Needs Enhancement:**
- Add client search/filter functionality
- Show number of applications per client
- Add "View Applications" quick action per client
- Better error handling for duplicate clients (409)
- Show KYC status per client

**Implementation:**
```typescript
// Enhance AgentClientTable.tsx to show:
// - Application count
// - KYC status badge
// - Quick actions (Edit, View Apps, Delete)
```

#### 2. Application Management (60% Complete)
**Status:** Basic workflow exists but needs full implementation

**What Works:**
- List applications
- Create application draft
- Basic form editing

**What Needs Implementation:**
- **Application Creation Wizard** (Step-by-step flow):
  1. Select Client (dropdown/search)
  2. Select Product
  3. Fill Form (render all fields, not just `userside=true`)
  4. Review & Submit
  - Save as Draft at any step
  
- **Application List Enhancements:**
  - Filter by status (DRAFT, SUBMITTED, APPROVED, REJECTED)
  - Filter by product
  - Date range filter
  - Search functionality
  
- **Submit Application Flow:**
  - Use `AgentApi.submitApplication(id)`
  - Show confirmation dialog
  - Handle success/error
  - Redirect to applications list

**Key Code Change Needed:**
```typescript
// In form rendering, agents see ALL fields:
const renderForm = (formSchema, isAgent) => {
  return formSchema.sections.map(section => {
    const fields = isAgent 
      ? section.fields // ✅ Show all fields for agents
      : section.fields.filter(f => f.userside !== false); // Users see only userside
    
    return (
      <Section title={section.title}>
        {fields.map(field => <Field key={field.key} {...field} />)}
      </Section>
    );
  });
};
```

#### 3. Help Client with KYC (Not Implemented)
**Status:** 0% Complete

**What Needs Implementation:**
- Button to "Help with KYC" for each client
- Upload documents on behalf of client using `X-User-Id` header
- Create KYC session for client
- Attach documents to client's session
- Run verification
- Show result

**API Flow:**
```typescript
// Set X-User-Id header for all KYC operations
const headers = {
  'X-User-Id': clientUserId
};

// 1. Upload documents
const selfie = await UploadsApi.uploadLocal(file);
// 2. Create session
const session = await KycApi.createSession({ documentType: 'ID_CARD' });
// 3. Attach docs
await KycApi.attach(session.id, 'selfie', selfie.tempId);
// 4. Run verification
await KycApi.run(session.id);
```

---

### Admin Portal

#### 1. Application Review (40% Complete)
**Status:** Basic view exists, needs comprehensive review UI

**What Works:**
- List submitted applications
- View raw application data (JSON)
- Basic approve/reject buttons

**What Needs Implementation:**
**Create `ApplicationReviewPage.tsx`** with tabs:

```
┌─────────────────────────────────────────────────┐
│ Application #789 - SUBMITTED                    │
├─────────────────────────────────────────────────┤
│ Client: John Doe (john.doe@example.com)        │
│ Product: Personal Loan                          │
│ Agent: agent@company.com                        │
│ Submitted: 2025-01-10 10:30 AM                  │
├─────────────────────────────────────────────────┤
│ [Client Info] [Answers] [Documents] [KYC] [History] │
├─────────────────────────────────────────────────┤
│ (Tab content - formatted, not raw JSON)        │
├─────────────────────────────────────────────────┤
│ Admin Notes:                                    │
│ [Text area]                                     │
├─────────────────────────────────────────────────┤
│ [Approve Button] [Reject Button]                │
└─────────────────────────────────────────────────┘
```

**Implementation:**
```typescript
// Use proper API endpoints
const approveApplication = async (notes: string) => {
  await AdminApi.approveApplication(applicationId, { notes });
  // Show success, redirect
};

const rejectApplication = async (reason: string, notes: string) => {
  await AdminApi.rejectApplication(applicationId, { reason, notes });
  // Show success, redirect
};

// Use getApplicationDetails for full data
const { data } = await AdminApi.getApplicationDetails(applicationId);
```

**Tab Components Needed:**
- `ClientInfoTab` - Show client details, email, phone, KYC status
- `AnswersTab` - Show form answers in readable format (not JSON)
- `DocumentsTab` - List documents with download links
- `KycTab` - Show identity data, face match scores, verification status
- `HistoryTab` - Show audit trail, status changes

#### 2. Pending Reviews Queue (Not Implemented)
**Status:** 0% Complete

**What Needs Implementation:**
- Dedicated "Pending Reviews" page
- Show count badge in sidebar
- Priority sorting (oldest first)
- Quick filters (Product, Agent, Date)
- One-click "Review" button per application

**Implementation:**
```typescript
// Get pending applications
const { data } = await AdminApi.listApplications({ status: 'SUBMITTED' });

// Show cards with quick actions
{applications.map(app => (
  <ApplicationCard
    key={app.id}
    application={app}
    onReview={() => navigate(`/admin/applications/${app.id}/review`)}
  />
))}
```

#### 3. KYC Review (10% Complete)
**Status:** Basic API exists, no UI

**What Needs Implementation:**
- List KYC sessions flagged for review (`status=PENDING`)
- Show:
  - User info
  - Flagged reason (e.g., "FACE_MATCH_LOW")
  - Document previews
  - Face comparison scores
- Actions:
  - Approve with notes
  - Reject with notes

**Implementation:**
```typescript
// List pending KYC reviews
const { data } = await AdminApi.listKycReviews({ status: 'PENDING' });

// Approve KYC
const approveKyc = async (reviewId: string, notes: string) => {
  await AdminApi.approveKyc(reviewId, { notes });
  // Updates user's kyc_status to PASSED
};

// Reject KYC
const rejectKyc = async (reviewId: string, notes: string) => {
  await AdminApi.rejectKyc(reviewId, { notes });
  // User must restart KYC
};
```

#### 4. User Management (40% Complete)
**Status:** Basic page exists, needs enhancement

**What Works:**
- List users (basic)

**What Needs Implementation:**
- **Filters:**
  - Role (admin, ops, applicant, agent)
  - KYC Status (NONE, PROCESSING, PASSED, FAILED)
  - Onboarded by Agent (dropdown)
  - Email search
- **Pagination** (page, limit)
- **Actions:**
  - Edit user roles
  - Update KYC status manually
  - Add notes
  - Disable/Delete user
- **User Detail View:**
  - Show all applications
  - Show KYC history
  - Show audit trail

**Implementation:**
```typescript
// Enhanced filters
const [filters, setFilters] = useState({
  role: '',
  kyc_status: '',
  onboarded_by_agent_id: null,
  email_search: '',
  page: 1,
  limit: 50
});

const { data } = useQuery({
  queryKey: ['adminUsers', filters],
  queryFn: () => AdminApi.listUsers(filters)
});

// Update user
const updateUser = async (userId: string, updates: any) => {
  await AdminApi.updateUser(userId, updates);
};
```

#### 5. Reports & Analytics (30% Complete)
**Status:** Basic reports exist, needs enhancement

**What Works:**
- Performance report
- Time on task report
- Basic summaries

**What Needs Implementation:**
**Application Statistics:**
```typescript
const { data } = await AdminApi.getApplicationStats({
  date_from: '2025-01-01',
  date_to: '2025-01-31'
});

// Show:
// - Total applications
// - By status (pie chart)
// - By product (bar chart)
// - By agent (table)
```

**KYC Statistics:**
```typescript
const { data } = await AdminApi.getKycStats({
  date_from: '2025-01-01',
  date_to: '2025-01-31'
});

// Show:
// - Total sessions
// - Pass/fail counts
// - Pass rate (%)
// - Avg processing time
```

**Charts Needed:**
- Install chart library: `yarn add recharts`
- Create reusable chart components
- Add date range picker

---

## 🎯 Priority Implementation Order

Based on business value and dependencies:

### Phase 1: Critical (Immediate Priority)
1. **Admin Application Review Page** (Blocks workflow)
   - Full review UI with tabs
   - Approve/reject with notes
   - Proper data formatting

2. **Agent Application Creation Wizard** (Blocks onboarding)
   - Step-by-step flow
   - Show all form fields (not just userside)
   - Submit functionality

### Phase 2: High Priority
3. **Admin Pending Reviews Queue**
   - Dedicated page for SUBMITTED applications
   - Quick review access

4. **Agent Application List Enhancements**
   - Filters and search
   - Status indicators

### Phase 3: Medium Priority
5. **Admin KYC Review**
   - Manual KYC approval workflow

6. **Admin User Management Enhancements**
   - Filters and search
   - Edit capabilities

### Phase 4: Nice to Have
7. **Agent Help Client with KYC**
   - Document upload on behalf of client

8. **Admin Reports & Analytics**
   - Charts and visualizations

---

## 📝 Implementation Guide

### For Each Page, Follow This Pattern:

1. **Create the page component:**
   ```typescript
   // src/pages/admin/NewPage.tsx
   import { useState } from 'react';
   import { useQuery, useMutation } from '@tanstack/react-query';
   import { AdminApi } from '../../lib/api';
   import AdminLayout from '../../components/AdminLayout';
   
   export function NewPage() {
     // State management
     // API queries
     // Render UI
   }
   ```

2. **Add route in router.tsx:**
   ```typescript
   {
     path: '/admin/new-page',
     element: <NewPage />,
     loader: requireAdmin
   }
   ```

3. **Add navigation link in AdminLayout.tsx:**
   ```typescript
   <ListItemButton onClick={() => navigate('/admin/new-page')}>
     <ListItemIcon><Icon /></ListItemIcon>
     <ListItemText primary="New Page" />
   </ListItemButton>
   ```

4. **Use API endpoints from `src/lib/api.ts`:**
   ```typescript
   const { data, isLoading } = useQuery({
     queryKey: ['key'],
     queryFn: () => AdminApi.someMethod()
   });
   ```

---

## 🔧 Technical Notes

### Form Field Visibility (IMPORTANT!)

**Users see only `userside=true` fields:**
```typescript
const fields = section.fields.filter(f => f.userside !== false);
```

**Agents see ALL fields:**
```typescript
const fields = section.fields; // No filtering!
```

### Acting on Behalf of Client (Agent KYC)

When agents upload documents or create KYC sessions for clients, add:
```typescript
headers: {
  'X-User-Id': clientUserId
}
```

### Error Handling

Always handle these common errors:
- `409` - Client already exists, draft exists
- `404` - Resource not found
- `403` - Unauthorized
- `400` - Invalid input

```typescript
try {
  await AgentApi.createClient(data);
} catch (error: any) {
  if (error?.response?.status === 409) {
    setError('Client with this email already exists');
  } else {
    setError('Failed to create client');
  }
}
```

---

## 📚 Related Documentation

- `FRONTEND_AGENT_ADMIN_GUIDE.md` - Complete specification
- `FRONTEND_KYC_DATA_RETRIEVAL_GUIDE.md` - KYC data access
- `FRONTEND_HANDOFF.md` - General API integration
- `FRONTEND_BLOB_UPLOAD_GUIDE.md` - Document uploads

---

## 🚀 Quick Start for Continuing Implementation

1. **Pick a page from Priority Phase 1**
2. **Create the component file**
3. **Use existing pages as reference:**
   - `AgentDashboardPage.tsx` - Agent pattern
   - `SubmittedApplicationsPage.tsx` - Admin list pattern
   - `ApplicationFullPage.tsx` - Admin detail pattern
4. **Add API calls using endpoints from `api.ts`**
5. **Add routing**
6. **Test with backend**

---

**Status:** API Layer Complete ✅ | UI Pages 40% Complete 🚧

**Next Steps:** Implement Admin Application Review Page (Phase 1, Priority #1)

