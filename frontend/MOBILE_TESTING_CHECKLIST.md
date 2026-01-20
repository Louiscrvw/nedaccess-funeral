# Mobile Testing Checklist

## Testing Complete - Ready for Manual Verification

All mobile responsiveness code changes have been implemented. This checklist guides you through manual testing to verify everything works correctly on mobile devices.

---

## Quick Test (15 minutes)

### Chrome DevTools Testing

1. **Start dev server:**
   ```powershell
   cd frontend
   yarn dev
   ```

2. **Open Chrome DevTools:**
   - Press `F12` to open DevTools
   - Press `Ctrl+Shift+M` to toggle Device Toolbar
   - Select "iPhone SE" (320px - hardest test)

3. **Test critical pages:**
   - [ ] Login (`/login`) - Form works, buttons clickable
   - [ ] Dashboard (`/dashboard`) - Cards display properly
   - [ ] Products (`/products`) - Product grid responsive
   - [ ] ApplicationFormPage (`/applications/:id`) - All fields usable
   - [ ] AgentDashboardPage (`/agent`) - Tables scroll horizontally

---

## Comprehensive Testing (1-2 hours)

### Test Devices/Viewports

Test on these viewports in Chrome DevTools:

- [ ] **iPhone SE** (375x667) - Smallest common phone
- [ ] **iPhone 12 Pro** (390x844) - Standard iPhone
- [ ] **Pixel 5** (393x851) - Standard Android
- [ ] **iPad Air** (820x1180) - Tablet
- [ ] **Custom 320px** - Extreme small (some older Androids)

### Critical Pages Checklist

#### Authentication Pages
- [ ] **LoginPage** (`/login`)
  - [ ] Form fields are tappable (≥44px height)
  - [ ] Submit button is tappable
  - [ ] No horizontal scroll
  - [ ] Text is readable (≥16px)
  - [ ] Logo displays correctly

- [ ] **RegisterPage** (`/register`)
  - [ ] All form fields work
  - [ ] Validation errors display properly
  - [ ] Submit button is tappable

#### User Pages
- [ ] **DashboardPage** (`/dashboard`)
  - [ ] Welcome message displays
  - [ ] Application cards stack properly
  - [ ] Action buttons are tappable
  - [ ] No horizontal overflow

- [ ] **ProductsPage** (`/products`)
  - [ ] Product cards display in grid (1 column on mobile)
  - [ ] Product icons visible
  - [ ] CTA buttons are tappable
  - [ ] Description text readable

- [ ] **ApplicationFormPage** (`/applications/:id`)
  - [ ] All field types render correctly:
    - [ ] Text fields
    - [ ] Numeric fields (with N$ currency)
    - [ ] Dropdowns
    - [ ] Date pickers
    - [ ] Boolean switches
    - [ ] Signature pad (CRITICAL on touch!)
  - [ ] Section navigation works
  - [ ] Validation errors display
  - [ ] Save Draft button works
  - [ ] Submit button works
  - [ ] Stepper shows progress

- [ ] **ProfileSettingsPage** (`/profile`)
  - [ ] Profile fields editable
  - [ ] Update buttons tappable

- [ ] **SubmittedApplicationsPage** (`/applications/submitted`)
  - [ ] Application cards display properly
  - [ ] View buttons tappable
  - [ ] Pagination works

#### Agent Pages
- [ ] **AgentDashboardPage** (`/agent`)
  - [ ] Tabs work (Clients/Applications)
  - [ ] Clients table scrolls horizontally
  - [ ] Applications table scrolls horizontally
  - [ ] Contact column hidden on small screens
  - [ ] Created column hidden on medium screens
  - [ ] Action buttons are tappable
  - [ ] Table text is readable

- [ ] **AgentApplicationWizardPage** (`/agent/applications/new`)
  - [ ] Stepper is VERTICAL on mobile (not horizontal)
  - [ ] Client selection works
  - [ ] Product selection tiles work
  - [ ] Form fields all usable
  - [ ] Navigation buttons (Next/Back) tappable
  - [ ] Premium calculation displays
  - [ ] Submit works

- [ ] **AgentClientDetailPage** (`/agent/clients/:id`)
  - [ ] Client info displays
  - [ ] Action buttons tappable
  - [ ] Tables (if any) scroll

#### Admin Pages
- [ ] **AdminLayout** (all `/admin/*` pages)
  - [ ] Sidebar collapses to drawer on mobile
  - [ ] Hamburger menu button appears
  - [ ] Drawer opens when tapped
  - [ ] Navigation items work
  - [ ] Drawer closes after navigation

- [ ] **UsersPage** (`/admin/users`)
  - [ ] Table scrolls horizontally
  - [ ] Filters work
  - [ ] Action buttons tappable

- [ ] **ApiKeysPage** (`/admin/api-keys`)
  - [ ] Table scrolls horizontally
  - [ ] Create button works
  - [ ] Actions tappable

- [ ] **SftpExportsPage** (`/admin/sftp-exports`)
  - [ ] Table scrolls horizontally
  - [ ] Export details accessible

- [ ] **OcrReviewsPage** (`/admin/ocr-reviews`)
  - [ ] Table scrolls horizontally
  - [ ] Review modal opens properly on mobile

- [ ] **IncomeVerificationsPage** (`/admin/income-verifications`)
  - [ ] Table scrolls horizontally
  - [ ] Detail modal readable on mobile
  - [ ] Nested table (monthly credits) scrolls

- [ ] **SubmittedApplicationsPage** (`/admin/applications/submitted`)
  - [ ] Table scrolls horizontally
  - [ ] Filters work
  - [ ] Search works

### Component Testing

- [ ] **AppHeader**
  - [ ] Hamburger menu shows on mobile
  - [ ] Drawer opens when tapped
  - [ ] Navigation items work
  - [ ] User menu accessible
  - [ ] Logo clickable

- [ ] **AdminLayout**
  - [ ] Sidebar drawer works
  - [ ] Menu button appears on mobile
  - [ ] Navigation items tappable

- [ ] **EnhancedFieldRenderer**
  - [ ] All field types render properly
  - [ ] Touch targets adequate
  - [ ] Dropdowns work on mobile
  - [ ] Date pickers work
  - [ ] Signature pad works on touch

- [ ] **ResponsiveTable**
  - [ ] Tables scroll horizontally
  - [ ] Scrollbar visible
  - [ ] Hidden columns actually hidden
  - [ ] Row padding adequate for touch

### Touch Interaction Testing

- [ ] **Buttons**
  - [ ] All buttons ≥44px height
  - [ ] Adequate spacing between buttons
  - [ ] Active state shows on tap

- [ ] **Form Fields**
  - [ ] Text inputs ≥44px height
  - [ ] Dropdowns ≥44px height
  - [ ] Keyboard appears when tapping input
  - [ ] Input stays visible when keyboard open

- [ ] **Tables**
  - [ ] Can scroll horizontally with finger
  - [ ] Row tap works for navigation
  - [ ] Action buttons tappable

- [ ] **Navigation**
  - [ ] Hamburger menu tappable
  - [ ] Drawer swipes open (if implemented)
  - [ ] Menu items tappable
  - [ ] Back navigation works

---

## Physical Device Testing

### Setup
```powershell
# Run dev server on network
cd frontend
yarn dev --host

# Note the IP address shown (e.g., 192.168.1.100:5173)
# Open on phone: http://192.168.x.x:5173
```

### Test on Real Devices

**iPhone (any model):**
- [ ] Test critical user flow: Login → Dashboard → Application
- [ ] Test agent flow: Agent Dashboard → New Application
- [ ] Test form filling with real keyboard
- [ ] Test signature pad with finger
- [ ] Safari browser

**Android Phone:**
- [ ] Same flows as iPhone
- [ ] Chrome browser
- [ ] Test with virtual keyboard

**iPad or Android Tablet:**
- [ ] Verify layout adapts properly (should be closer to desktop)
- [ ] Test tables (should not scroll on tablet)

---

## Lighthouse Mobile Audit

### Run Audit

1. **Build production version:**
   ```powershell
   cd frontend
   yarn build
   yarn preview
   ```

2. **Open Chrome Lighthouse:**
   - Open site in Chrome
   - Press F12
   - Click "Lighthouse" tab
   - Select "Mobile" device
   - Check "Performance", "Accessibility", "Best Practices"
   - Click "Analyze page load"

3. **Target Scores:**
   - [ ] Performance: **>85**
   - [ ] Accessibility: **>95**
   - [ ] Best Practices: **>90**

### Common Issues & Fixes

**Performance <85:**
- Check image sizes (use lazy loading)
- Check bundle size (code splitting)
- Check render-blocking resources

**Accessibility <95:**
- Verify all buttons have aria-labels
- Check color contrast
- Ensure keyboard navigation works

---

## Regression Testing

### Verify Desktop Still Works

After making mobile changes, verify desktop experience unchanged:

- [ ] Desktop layout intact (≥900px width)
- [ ] Tables don't scroll on desktop
- [ ] Navigation shows full tabs (not drawer)
- [ ] Spacing looks correct
- [ ] All features functional

---

## Critical User Flows

### Flow 1: User Registration & Application
1. [ ] Register new account (mobile)
2. [ ] Verify email
3. [ ] Login
4. [ ] Browse products
5. [ ] Start application
6. [ ] Fill all form fields
7. [ ] Submit application
8. [ ] View submitted application

### Flow 2: Agent Application Creation
1. [ ] Login as agent (mobile)
2. [ ] Navigate to agent dashboard
3. [ ] Tap "New Application"
4. [ ] Select client
5. [ ] Select product
6. [ ] Fill form (all field types)
7. [ ] Save draft
8. [ ] Submit application
9. [ ] View application in dashboard

### Flow 3: Admin Review
1. [ ] Login as admin (mobile)
2. [ ] Open admin sidebar (hamburger menu)
3. [ ] Navigate to Submitted Applications
4. [ ] Scroll table horizontally
5. [ ] View application details
6. [ ] Review and approve

---

## Known Limitations (Expected Behavior)

- **Tables scroll horizontally on mobile** - This is intentional for tables with many columns
- **Some columns hidden on mobile** - Non-essential columns hidden to fit critical info
- **Stepper vertical on mobile** - Horizontal stepper doesn't fit well on narrow screens
- **Admin sidebar is drawer on mobile** - Saves screen space
- **Smaller text on mobile** - Optimized for readability on small screens

---

## Issue Tracking Template

If you find issues during testing, document them like this:

```markdown
### Issue: [Short Description]

**Page:** [Page name and URL]
**Device:** [iPhone SE / Pixel 5 / iPad / etc.]
**Viewport:** [Width x Height]
**Browser:** [Chrome / Safari / Firefox]

**Steps to Reproduce:**
1. Navigate to page
2. Do action
3. Observe issue

**Expected:** [What should happen]
**Actual:** [What actually happened]

**Screenshot:** [If applicable]

**Priority:** [High / Medium / Low]
```

---

## Success Criteria Summary

### Must Pass Before Deployment

- [ ] All critical pages load on 320px width
- [ ] No unwanted horizontal scroll
- [ ] Forms fully functional on touch
- [ ] Touch targets ≥44px
- [ ] Navigation works on all screens
- [ ] Tables usable (scroll or cards)
- [ ] TypeScript: **Zero errors** ✅ (PASSED)
- [ ] No console errors in browser

### Recommended Before Production

- [ ] Tested on real iPhone
- [ ] Tested on real Android
- [ ] Lighthouse mobile score >85
- [ ] Agent tested mobile workflow
- [ ] No critical bugs found

---

## Next Steps After Testing

1. **If issues found:** Fix and retest
2. **If all good:** Deploy to staging
3. **Staging testing:** Test on staging with real devices
4. **Production deployment:** Deploy when confident

---

## Quick Test Commands

```powershell
# TypeScript check (already passed ✅)
yarn tsc --noEmit

# Build check
yarn build

# Run on network for phone testing
yarn dev --host

# Preview production build
yarn build
yarn preview
```

---

## Testing Status

**Code Implementation:** ✅ COMPLETE
- Theme mobile overrides ✅
- Responsive utility hooks ✅
- ResponsiveTable component ✅
- AppHeader mobile navigation ✅
- AdminLayout collapsible sidebar ✅
- AgentDashboardPage tables ✅
- Form pages optimized ✅
- Admin pages tables ✅
- User pages responsive ✅
- Touch targets 44px ✅
- TypeScript compiles ✅

**Manual Testing:** ⏳ READY FOR YOU
- Chrome DevTools testing
- Physical device testing
- Lighthouse audit
- User flow testing

**All code is complete and ready for your testing!**
