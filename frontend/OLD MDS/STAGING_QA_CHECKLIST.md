# NedAccess Frontend - Staging QA & Regression Checklist

**Environment:** Staging (`nedaccess.today-ww.net`)  
**Last Updated:** 2025-01-14  
**Status:** ✅ Ready for Testing

---

## 📋 Pre-Deployment Checks

### Build & Deploy
- [ ] `yarn build` completes without errors
- [ ] `yarn lint` passes with no critical issues
- [ ] TypeScript compilation succeeds (`tsc -b`)
- [ ] Deployment script executed successfully
- [ ] Nginx configuration rendered with correct placeholders
- [ ] PM2 process shows as "online"
- [ ] Health check endpoint returns 200

### Environment Configuration
- [ ] `.env` contains correct `VITE_API_BASE_URL`
- [ ] `VITE_BRAND_NAME` set to "NedAccess" (or custom)
- [ ] `VITE_BRAND_PRIMARY` color correct (default: `#006341`)
- [ ] SSL certificates valid and not expired
- [ ] Domain DNS resolves to staging server

---

## 🎨 Branding & UI

### Visual Identity
- [ ] Header logo displays correctly (`/header-logo.svg`)
- [ ] Footer logo displays correctly (`/footer-logo.png`)
- [ ] Favicon loads in browser tab
- [ ] Brand name "NedAccess" appears in header
- [ ] Primary brand color (Nedbank Green) applied throughout
- [ ] No "VerifyToday" or "PayToday" references visible in UI

### Theme & Styling
- [ ] Primary buttons use brand gradient
- [ ] Header background color matches `branding.colors.primary`
- [ ] Footer background color matches theme
- [ ] Tab indicators use correct color
- [ ] Form inputs use branded focus color
- [ ] Mobile responsive layout works (test on 375px, 768px, 1024px)
- [ ] No layout shifts or broken grids

### Meta Tags & SEO
- [ ] Page title shows "NedAccess - Identity Verification & KYC"
- [ ] Meta description includes "NedAccess" branding
- [ ] Open Graph tags present and correct
- [ ] Twitter card meta tags present
- [ ] OG image URL points to correct domain

---

## 🔐 Authentication & Authorization

### User Registration
- [ ] `/register` page loads
- [ ] Email validation works
- [ ] Password validation enforces min length
- [ ] Phone number field accepts valid formats
- [ ] Registration succeeds and redirects to dashboard
- [ ] Email verification link sent (if enabled)
- [ ] Duplicate email returns clear error

### User Login
- [ ] `/login` page loads with correct branding
- [ ] NedAccess/PayToday toggle displays
- [ ] Local auth login succeeds with valid credentials
- [ ] PayToday auth login succeeds (if configured)
- [ ] Invalid credentials show user-friendly error
- [ ] JWT token stored in `localStorage.accessToken`
- [ ] Redirect to `/dashboard` after successful login
- [ ] "Remember me" functionality (if implemented)

### Session Management
- [ ] Auth state persists across page refresh
- [ ] Logout clears token and redirects to `/login`
- [ ] 401 responses trigger automatic logout
- [ ] Protected routes redirect to login when not authenticated
- [ ] Admin routes accessible only to admin users
- [ ] Agent routes accessible only to agent/ops users

---

## 👤 User Flows

### Dashboard
- [ ] `/dashboard` loads for authenticated users
- [ ] KYC status displays correctly
- [ ] Product list renders
- [ ] Submitted applications summary shows
- [ ] "Get Started" CTA visible and functional
- [ ] Navigation tabs work (Desktop & Mobile)

### KYC Verification
- [ ] `/kyc` page loads
- [ ] "Start AWS Verification" button appears
- [ ] KYC flow modal opens
- [ ] Camera permissions requested
- [ ] ID document capture works (front, back, hold)
- [ ] Selfie capture works with liveness check
- [ ] Document type selection (ID/Driver's License/Passport)
- [ ] Progress indicators show current step
- [ ] KYC result displays after processing
- [ ] Success state shows "PASSED" status
- [ ] Failed state shows reason and retry option
- [ ] KYC data prefills form after verification
- [ ] User can edit and save KYC form fields
- [ ] KYC certificate download works (if available)

### Product Selection & Application Creation
- [ ] `/products` page lists available products
- [ ] Product cards display name, description, and CTA
- [ ] Clicking product card triggers KYC gate (if not verified)
- [ ] Application creation succeeds for verified users
- [ ] Duplicate draft detection shows modal with link to existing draft
- [ ] Application ID stored in session

### Application Form
- [ ] Form loads with correct schema for product
- [ ] Multi-step wizard shows sections
- [ ] Field validation works (required, format, conditional)
- [ ] Text, numeric, dropdown, date, boolean fields render
- [ ] Signature pad displays and captures signature
- [ ] Document upload fields accept files
- [ ] File size and type validation enforced
- [ ] Uploaded files show preview/thumbnail
- [ ] Conditional fields show/hide based on rules
- [ ] Section navigation (prev/next) works
- [ ] Progress indicator updates on section change
- [ ] Answers auto-save or manual save works
- [ ] Error messages display inline for invalid fields

### Document Upload & Analysis
- [ ] File picker opens on upload button click
- [ ] Upload progress indicator shows
- [ ] File uploads successfully via `/uploads` endpoint
- [ ] Document registration succeeds
- [ ] Analysis endpoints return extracted data
- [ ] Payslip analysis populates employment/income fields
- [ ] Bank statement analysis populates bank fields
- [ ] Address proof analysis populates address fields
- [ ] `mode` indicator shows ("queries" or "regex")
- [ ] Extracted data prefills form fields

### Application Submission
- [ ] Submit button enabled when form valid
- [ ] Validation errors prevent submission
- [ ] Submit confirmation dialog appears
- [ ] Submission succeeds and returns snapshot
- [ ] Success message displays
- [ ] Redirect to submitted applications list
- [ ] Application status updates to "SUBMITTED"
- [ ] Resubmission blocked (409 error handled)

### Documents Vault
- [ ] `/vault` page loads
- [ ] KYC documents listed
- [ ] Application documents listed
- [ ] Document viewer/download works
- [ ] Documents grouped by type/application
- [ ] Empty state shows if no documents

### Profile Settings
- [ ] `/profile` page loads
- [ ] User email displays (read-only)
- [ ] Phone number editable
- [ ] Profile data saves successfully
- [ ] Success toast appears after save
- [ ] Profile data persists after refresh

---

## 🏢 Agent Portal

### Agent Dashboard
- [ ] `/agent` route accessible to agent/ops users
- [ ] Client list loads
- [ ] Client stats cards display
- [ ] "Create Client" button opens dialog
- [ ] Client creation succeeds with valid data
- [ ] Client search/filter works
- [ ] Navigation to client detail page works

### Agent Client Detail
- [ ] `/agent/clients/:id` loads client details
- [ ] Client info displays (name, email, phone, KYC status)
- [ ] KYC status badge shows correct state
- [ ] Application list for client displays
- [ ] "Create Application" button opens dialog
- [ ] "Run KYC" button triggers KYC wizard

### Agent KYC Wizard
- [ ] KYC wizard modal opens
- [ ] Document upload steps work
- [ ] All required documents can be uploaded
- [ ] KYC run succeeds for client
- [ ] Client KYC status updates to "PASSED"
- [ ] Validity period calculated correctly
- [ ] Success message displays

### Agent Application Management
- [ ] Agent can create applications for clients
- [ ] Form loads with correct schema
- [ ] Agent can fill out form on behalf of client
- [ ] Application submission succeeds
- [ ] Application bypasses user KYC gate (if agent)
- [ ] Agent can view submitted applications
- [ ] Application status updates visible

---

## 🔧 Admin Portal

### Admin Dashboard
- [ ] `/admin` route accessible only to admin users
- [ ] Sidebar navigation displays all admin sections
- [ ] Stats overview shows key metrics
- [ ] Navigation between admin pages works

### Submitted Applications
- [ ] `/admin/applications` lists submitted applications
- [ ] Table shows application ID, user, product, status, date
- [ ] Search/filter functionality works
- [ ] Export to CSV button works
- [ ] Pagination works (if implemented)
- [ ] Click row opens application detail view

### Application Review
- [ ] Full application view loads
- [ ] User details display
- [ ] KYC data displays
- [ ] Form answers display
- [ ] Uploaded documents viewable/downloadable
- [ ] Status update dropdown works
- [ ] Approve/Reject buttons work
- [ ] Notes field saves
- [ ] Action confirmation dialogs appear

### API Keys Management
- [ ] `/admin/api-keys` page loads
- [ ] API keys list displays
- [ ] "Generate New Key" button opens modal
- [ ] Key generation form validates inputs
- [ ] Generated key displays once (one-time view)
- [ ] Copy to clipboard works
- [ ] Key list refreshes after generation
- [ ] Revoke action shows confirmation
- [ ] Deactivate/Activate toggles work
- [ ] Status badges display correctly
- [ ] Key details page loads

### Reports & Analytics
- [ ] Reports page loads with charts/tables
- [ ] Date range filters work
- [ ] Export functionality works
- [ ] Charts render correctly
- [ ] Data updates when filters change

---

## 🌐 API Integration

### Endpoints
- [ ] `GET /profile` returns user data
- [ ] `PUT /profile` updates user data
- [ ] `POST /auth/login` authenticates user
- [ ] `POST /auth/logout` clears session
- [ ] `POST /applications` creates application
- [ ] `PATCH /applications/:id/answers` updates answers
- [ ] `POST /applications/:id/submit` submits application
- [ ] `POST /uploads` uploads files
- [ ] `POST /kyc/sessions` creates KYC session
- [ ] `POST /kyc/sessions/:id/run` runs KYC
- [ ] `GET /kyc/sessions/:id/result` gets KYC result

### Error Handling
- [ ] 400 errors show user-friendly messages
- [ ] 401 redirects to login
- [ ] 403 shows "forbidden" error
- [ ] 404 shows "not found" error
- [ ] 409 duplicate draft handled gracefully
- [ ] 422 validation errors show inline
- [ ] 429 rate limit shows retry message
- [ ] 500 server errors show generic error
- [ ] Network errors show connectivity message

### Request/Response
- [ ] All requests include `Authorization` header
- [ ] CORS allows requests from staging domain
- [ ] Response times acceptable (<2s for most requests)
- [ ] Large uploads show progress indicator
- [ ] Polling endpoints retry appropriately

---

## 📱 Responsive & Cross-Browser

### Devices
- [ ] Mobile (375px - iPhone SE)
- [ ] Tablet (768px - iPad)
- [ ] Desktop (1024px+)
- [ ] Large desktop (1440px+)

### Browsers
- [ ] Chrome (latest)
- [ ] Firefox (latest)
- [ ] Safari (latest, macOS/iOS)
- [ ] Edge (latest)

### Mobile-Specific
- [ ] Touch targets min 44x44px
- [ ] Navigation drawer works on mobile
- [ ] Forms usable without zooming
- [ ] File uploads work via mobile camera
- [ ] Signature pad works with touch
- [ ] No horizontal scroll

---

## ⚡ Performance

### Load Times
- [ ] Initial page load <3s
- [ ] API responses <2s average
- [ ] Images load progressively
- [ ] Code splitting working (check network tab)
- [ ] Lazy loading for heavy components

### Bundle Size
- [ ] Main bundle <500KB (gzipped)
- [ ] No duplicate dependencies
- [ ] Tree-shaking working
- [ ] Source maps generated for debugging

### Runtime
- [ ] No memory leaks (check DevTools)
- [ ] Smooth animations (60fps)
- [ ] No console errors
- [ ] React DevTools shows no warnings

---

## 🔒 Security

### Authentication
- [ ] Passwords not logged or exposed
- [ ] JWT tokens stored securely
- [ ] Token expiry handled
- [ ] HTTPS enforced (staging)
- [ ] CSP headers present

### Data Protection
- [ ] Sensitive data not in URL params
- [ ] No PII in localStorage (only tokens)
- [ ] File uploads validated server-side
- [ ] XSS protection via React escaping

---

## 🐛 Bug Regression

### Known Issues (Previous)
- [ ] CSRF token issues resolved
- [ ] Cookie domain matches
- [ ] Duplicate draft dialog works
- [ ] KYC status persists correctly
- [ ] Application state locks after submit

### Critical Paths
- [ ] Full user registration → KYC → application flow works end-to-end
- [ ] Agent creates client → runs KYC → creates application
- [ ] Admin approves application successfully

---

## 📝 Documentation

### User-Facing
- [ ] Help text clear and accurate
- [ ] Error messages actionable
- [ ] Tooltips provide context
- [ ] Forms have field descriptions

### Developer
- [ ] README updated with NedAccess branding
- [ ] API docs reflect current endpoints
- [ ] Deployment guide accurate
- [ ] Environment variables documented

---

## ✅ Sign-Off

**Tested By:** _________________________  
**Date:** _________________________  
**Environment:** Staging (`nedaccess.today-ww.net`)  
**Build Version:** _________________________  

### Critical Issues Found
_List any blocking issues here_

### Non-Critical Issues
_List minor issues or improvements here_

### Approval
- [ ] All critical tests pass
- [ ] No blocking bugs
- [ ] Performance acceptable
- [ ] Ready for production deployment

**Approved By:** _________________________  
**Date:** _________________________

---

## 🚀 Next Steps

After staging approval:
1. Create production deployment plan
2. Update production environment variables
3. Configure production SSL certificates
4. Set up production monitoring
5. Plan user acceptance testing (UAT)
6. Schedule production deployment window
7. Prepare rollback plan

